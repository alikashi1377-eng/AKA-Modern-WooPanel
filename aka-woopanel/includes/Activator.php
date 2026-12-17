<?php
/**
 * Plugin Activation Lifecycle Handler.
 *
 * Creates custom audit table via dbDelta, seeds Persian store defaults,
 * and schedules daily WP-Cron audit log pruning.
 *
 * @package AKA\WooPanel
 */

declare(strict_types=1);

namespace AKA\WooPanel;

use AKA\WooPanel\Database\Schema;
use AKA\WooPanel\Services\ClientSafeModeService;
use AKA\WooPanel\Services\GatewayRegistry;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class Activator {

	/**
	 * Default plugin settings for Iranian WooCommerce stores.
	 *
	 * @return array<string, mixed>
	 */
	public static function default_settings(): array {
		return array(
			'low_stock_threshold'         => (int) get_option( 'woocommerce_notify_low_stock_amount', 5 ),
			'dead_stock_days'             => 45,
			'audit_retention_days'        => 90,
			'analytics_cache_ttl'         => 900,
			'currency_display_mode'       => 'toman',
			'jalali_calendar_enabled'     => true,
			'delete_data_on_uninstall'    => false,
			'deduct_gateway_fees'         => true,
			'gateway_fees'                => GatewayRegistry::get_default_fees(),
			'client_safe_mode'            => ClientSafeModeService::default_config(),
			'disable_wc_blocks_css'       => false,
			'optimize_non_wc_assets'      => false,
			'disable_heavy_admin_widgets' => false,
			'sender'                      => array(
				'store_name'    => (string) get_bloginfo( 'name' ),
				'province'      => 'تهران',
				'city'          => 'تهران',
				'address'       => '',
				'postal_code'   => '',
				'phone'         => '',
				'economic_code' => '',
				'national_id'   => '',
			),
		);
	}

	/**
	 * Execute activation routines.
	 */
	public static function activate(): void {
		if ( version_compare( PHP_VERSION, '8.1', '<' ) ) {
			deactivate_plugins( AKA_WOOPANEL_BASENAME );
			wp_die(
				esc_html__( 'افزونه AKA Modern WooPanel نیازمند PHP نسخه 8.1 یا بالاتر است.', 'aka-woopanel' ),
				esc_html__( 'خطای سازگاری نسخه PHP', 'aka-woopanel' ),
				array( 'back_link' => true )
			);
		}

		Schema::create_tables();

		$existing = get_option( AKA_WOOPANEL_OPTION_KEY, null );
		if ( ! is_array( $existing ) ) {
			add_option( AKA_WOOPANEL_OPTION_KEY, self::default_settings(), '', false );
		} else {
			$defaults                   = self::default_settings();
			$merged                     = wp_parse_args( $existing, $defaults );
			$merged['sender']           = wp_parse_args(
				is_array( $existing['sender'] ?? null ) ? $existing['sender'] : array(),
				$defaults['sender']
			);
			$merged['gateway_fees']     = wp_parse_args(
				is_array( $existing['gateway_fees'] ?? null ) ? $existing['gateway_fees'] : array(),
				$defaults['gateway_fees']
			);
			$merged['client_safe_mode'] = ClientSafeModeService::sanitize_config(
				is_array( $existing['client_safe_mode'] ?? null ) ? $existing['client_safe_mode'] : array()
			);
			update_option( AKA_WOOPANEL_OPTION_KEY, $merged, false );
		}

		if ( false === get_option( 'aka_woopanel_cache_version', false ) ) {
			add_option( 'aka_woopanel_cache_version', 1, '', false );
		}

		if ( ! wp_next_scheduled( AKA_WOOPANEL_CRON_PRUNE_HOOK ) ) {
			wp_schedule_event( time() + HOUR_IN_SECONDS, 'daily', AKA_WOOPANEL_CRON_PRUNE_HOOK );
		}
	}
}

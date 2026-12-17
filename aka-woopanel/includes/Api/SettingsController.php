<?php
/**
 * Essential Store Settings REST Controller (`GET /settings`, `POST /settings`, `POST /settings/flush-cache`).
 *
 * Manages low stock threshold alert, payment gateway toggles, shipping zone method toggles,
 * Iranian sender address/postal code for shipping labels, audit log retention, and cache TTL.
 *
 * @package AKA\WooPanel\Api
 */

declare(strict_types=1);

namespace AKA\WooPanel\Api;

use AKA\WooPanel\Plugin;
use AKA\WooPanel\Services\CacheService;
use AKA\WooPanel\Services\ClientSafeModeService;
use AKA\WooPanel\Services\GatewayRegistry;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class SettingsController extends BaseController {

	private CacheService $cache;

	public function __construct( CacheService $cache ) {
		$this->cache     = $cache;
		$this->rest_base = 'settings';
	}

	/**
	 * Register settings routes.
	 */
	public function register_routes(): void {
		register_rest_route(
			$this->namespace,
			'/' . $this->rest_base,
			array(
				array(
					'methods'             => \WP_REST_Server::READABLE,
					'callback'            => array( $this, 'get_settings' ),
					'permission_callback' => array( $this, 'check_permissions' ),
				),
				array(
					'methods'             => \WP_REST_Server::CREATABLE,
					'callback'            => array( $this, 'update_settings' ),
					'permission_callback' => array( $this, 'check_settings_write_permission' ),
				),
			)
		);

		register_rest_route(
			$this->namespace,
			'/' . $this->rest_base . '/flush-cache',
			array(
				array(
					'methods'             => \WP_REST_Server::CREATABLE,
					'callback'            => array( $this, 'flush_cache' ),
					'permission_callback' => array( $this, 'check_settings_write_permission' ),
				),
			)
		);
	}

	/**
	 * Guard settings mutations & cache flush with Client Safe Mode `settings` lock.
	 */
	public function check_settings_write_permission( \WP_REST_Request $request ): bool|\WP_Error {
		return $this->check_section_permission( $request, 'settings' );
	}

	/**
	 * `GET /settings`
	 */
	public function get_settings(): \WP_REST_Response {
		$settings           = Plugin::get_settings();
		$installed_gateways = $this->get_payment_gateways_list( $settings );

		return $this->respond(
			array(
				'low_stock_threshold'         => (int) $settings['low_stock_threshold'],
				'dead_stock_days'             => (int) $settings['dead_stock_days'],
				'audit_retention_days'        => (int) $settings['audit_retention_days'],
				'analytics_cache_ttl'         => (int) $settings['analytics_cache_ttl'],
				'currency_display_mode'       => (string) $settings['currency_display_mode'],
				'jalali_calendar_enabled'     => (bool) $settings['jalali_calendar_enabled'],
				'delete_data_on_uninstall'    => (bool) $settings['delete_data_on_uninstall'],
				'deduct_gateway_fees'         => (bool) ( $settings['deduct_gateway_fees'] ?? true ),
				'gateway_fees'                => is_array( $settings['gateway_fees'] ?? null ) ? $settings['gateway_fees'] : GatewayRegistry::get_default_fees(),
				'client_safe_mode'            => ClientSafeModeService::get_config(),
				'permissions'                 => ClientSafeModeService::get_permissions_for_current_user(),
				'disable_wc_blocks_css'       => (bool) ( $settings['disable_wc_blocks_css'] ?? false ),
				'optimize_non_wc_assets'      => (bool) ( $settings['optimize_non_wc_assets'] ?? false ),
				'disable_heavy_admin_widgets' => (bool) ( $settings['disable_heavy_admin_widgets'] ?? false ),
				'sender'                      => $settings['sender'],
				'payment_gateways'            => $installed_gateways,
				'bnpl_catalog'                => GatewayRegistry::build_catalog( $installed_gateways, $settings ),
				'shipping_methods'            => $this->get_shipping_methods_list(),
				'system'                      => array(
					'hpos_enabled'      => class_exists( \Automattic\WooCommerce\Utilities\OrderUtil::class )
						&& \Automattic\WooCommerce\Utilities\OrderUtil::custom_orders_table_usage_is_enabled(),
					'cache_version'     => $this->cache->get_version(),
					'next_log_prune_ts' => wp_next_scheduled( AKA_WOOPANEL_CRON_PRUNE_HOOK ) ?: null,
				),
			)
		);
	}

	/**
	 * `POST /settings`
	 */
	public function update_settings( \WP_REST_Request $request ): \WP_REST_Response|\WP_Error {
		$body = $request->get_json_params();
		if ( ! is_array( $body ) ) {
			return new \WP_Error( 'aka_invalid_settings', __( 'فرمت تنظیمات ارسالی نامعتبر است.', 'aka-woopanel' ), array( 'status' => 400 ) );
		}

		$current = Plugin::get_settings();

		if ( array_key_exists( 'low_stock_threshold', $body ) ) {
			$threshold                      = max( 0, absint( $body['low_stock_threshold'] ) );
			$current['low_stock_threshold'] = $threshold;
			update_option( 'woocommerce_notify_low_stock_amount', $threshold );
		}

		if ( array_key_exists( 'dead_stock_days', $body ) ) {
			$current['dead_stock_days'] = max( 7, min( 365, absint( $body['dead_stock_days'] ) ) );
		}

		if ( array_key_exists( 'audit_retention_days', $body ) ) {
			$current['audit_retention_days'] = max( 7, min( 730, absint( $body['audit_retention_days'] ) ) );
		}

		if ( array_key_exists( 'analytics_cache_ttl', $body ) ) {
			$current['analytics_cache_ttl'] = max( 60, min( 86400, absint( $body['analytics_cache_ttl'] ) ) );
		}

		if ( isset( $body['currency_display_mode'] ) ) {
			$mode = sanitize_key( (string) $body['currency_display_mode'] );
			if ( in_array( $mode, array( 'toman', 'rial', 'woocommerce' ), true ) ) {
				$current['currency_display_mode'] = $mode;
			}
		}

		if ( array_key_exists( 'jalali_calendar_enabled', $body ) ) {
			$current['jalali_calendar_enabled'] = (bool) $body['jalali_calendar_enabled'];
		}

		if ( array_key_exists( 'delete_data_on_uninstall', $body ) ) {
			$current['delete_data_on_uninstall'] = (bool) $body['delete_data_on_uninstall'];
		}

		if ( array_key_exists( 'deduct_gateway_fees', $body ) ) {
			$current['deduct_gateway_fees'] = (bool) $body['deduct_gateway_fees'];
		}

		if ( isset( $body['gateway_fees'] ) && is_array( $body['gateway_fees'] ) ) {
			if ( ! is_array( $current['gateway_fees'] ?? null ) ) {
				$current['gateway_fees'] = GatewayRegistry::get_default_fees();
			}
			foreach ( $body['gateway_fees'] as $gw_key => $raw_pct ) {
				$clean_key = sanitize_key( (string) $gw_key );
				if ( '' !== $clean_key && is_numeric( $raw_pct ) ) {
					$current['gateway_fees'][ $clean_key ] = round( max( 0.0, min( 25.0, (float) $raw_pct ) ), 2 );
				}
			}
		}

		// Only full WordPress administrators (`manage_options`) may modify Client Safe Mode rules.
		if ( isset( $body['client_safe_mode'] ) && is_array( $body['client_safe_mode'] ) ) {
			if ( ! current_user_can( 'manage_options' ) ) {
				return new \WP_Error(
					'aka_admin_required',
					__( 'تغییر تنظیمات حالت محافظت کارفرما (Client Safe Mode) فقط برای مدیر کل سایت مجاز است.', 'aka-woopanel' ),
					array( 'status' => 403 )
				);
			}
			$current['client_safe_mode'] = ClientSafeModeService::sanitize_config(
				$body['client_safe_mode'],
				is_array( $current['client_safe_mode'] ?? null ) ? $current['client_safe_mode'] : null
			);
		}

		if ( array_key_exists( 'disable_wc_blocks_css', $body ) ) {
			$current['disable_wc_blocks_css'] = (bool) $body['disable_wc_blocks_css'];
		}

		if ( array_key_exists( 'optimize_non_wc_assets', $body ) ) {
			$current['optimize_non_wc_assets'] = (bool) $body['optimize_non_wc_assets'];
		}

		if ( array_key_exists( 'disable_heavy_admin_widgets', $body ) ) {
			$current['disable_heavy_admin_widgets'] = (bool) $body['disable_heavy_admin_widgets'];
		}

		if ( isset( $body['sender'] ) && is_array( $body['sender'] ) ) {
			$sender_fields = array(
				'store_name',
				'province',
				'city',
				'address',
				'postal_code',
				'phone',
				'economic_code',
				'national_id',
			);
			foreach ( $sender_fields as $key ) {
				if ( array_key_exists( $key, $body['sender'] ) ) {
					$current['sender'][ $key ] = sanitize_text_field( (string) $body['sender'][ $key ] );
				}
			}
		}

		// Toggle WooCommerce payment gateways & optional fee_percent through official gateway settings API.
		if ( ! empty( $body['payment_gateways'] ) && is_array( $body['payment_gateways'] ) ) {
			$this->update_payment_gateways( $body['payment_gateways'], $current );
		}

		update_option( AKA_WOOPANEL_OPTION_KEY, $current, false );

		// Toggle WooCommerce shipping zone methods through official WC_Shipping_Zones API.
		if ( ! empty( $body['shipping_methods'] ) && is_array( $body['shipping_methods'] ) ) {
			$this->update_shipping_methods( $body['shipping_methods'] );
		}

		$this->cache->invalidate_analytics();

		return $this->get_settings();
	}

	/**
	 * `POST /settings/flush-cache`
	 */
	public function flush_cache(): \WP_REST_Response {
		$deleted = $this->cache->flush_all();

		return $this->respond(
			array(
				'flushed'       => true,
				'deleted_keys'  => $deleted,
				'cache_version' => $this->cache->get_version(),
			)
		);
	}

	/**
	 * Retrieve installed WooCommerce payment gateways with enabled state and Cash/BNPL category.
	 *
	 * @param array<string, mixed> $settings Merged plugin settings.
	 * @return array<int, array<string, mixed>>
	 */
	private function get_payment_gateways_list( array $settings = array() ): array {
		if ( empty( $settings ) ) {
			$settings = Plugin::get_settings();
		}
		$gateways = WC()->payment_gateways() ? WC()->payment_gateways()->payment_gateways() : array();
		$list     = array();

		foreach ( $gateways as $gateway ) {
			if ( ! $gateway instanceof \WC_Payment_Gateway ) {
				continue;
			}
			$title      = wp_strip_all_tags( (string) $gateway->get_title() );
			$classified = GatewayRegistry::classify( (string) $gateway->id, $title );
			$list[]     = array(
				'id'             => $gateway->id,
				'canonical_id'   => $classified['canonical_id'],
				'title'          => $title,
				'method_title'   => wp_strip_all_tags( (string) $gateway->get_method_title() ),
				'category'       => $classified['category'],
				'category_label' => $classified['category_label'],
				'fee_percent'    => GatewayRegistry::resolve_fee_percent( (string) $gateway->id, $settings, $title ),
				'installed'      => true,
				'enabled'        => 'yes' === $gateway->enabled,
			);
		}

		return $list;
	}

	/**
	 * Toggle payment gateways safely using WooCommerce's gateway option convention.
	 *
	 * @param array<int|string, mixed> $updates  List of `{id, enabled, fee_percent}` or `[id => bool]`.
	 * @param array<string, mixed>     $settings Plugin settings array passed by reference for optional fee updates.
	 */
	private function update_payment_gateways( array $updates, array &$settings ): void {
		$gateways = WC()->payment_gateways() ? WC()->payment_gateways()->payment_gateways() : array();

		foreach ( $updates as $key => $entry ) {
			$gateway_id = is_array( $entry ) ? sanitize_key( (string) ( $entry['id'] ?? '' ) ) : sanitize_key( (string) $key );
			if ( '' === $gateway_id ) {
				continue;
			}

			if ( is_array( $entry ) && array_key_exists( 'fee_percent', $entry ) && is_numeric( $entry['fee_percent'] ) ) {
				$settings['gateway_fees'][ $gateway_id ] = round( max( 0.0, min( 25.0, (float) $entry['fee_percent'] ) ), 2 );
			}

			if ( ! isset( $gateways[ $gateway_id ] ) ) {
				continue;
			}

			if ( ! is_array( $entry ) || array_key_exists( 'enabled', $entry ) ) {
				$enabled = is_array( $entry ) ? (bool) ( $entry['enabled'] ?? false ) : (bool) $entry;
				$gateways[ $gateway_id ]->update_option( 'enabled', $enabled ? 'yes' : 'no' );
			}
		}
	}

	/**
	 * Retrieve all configured shipping zone methods across all zones (including Rest of World zone 0).
	 *
	 * @return array<int, array<string, mixed>>
	 */
	private function get_shipping_methods_list(): array {
		$list  = array();
		$zones = \WC_Shipping_Zones::get_zones();

		// Append default zone 0 ("Locations not covered by your other zones").
		$default_zone = new \WC_Shipping_Zone( 0 );
		$zones[0]     = array(
			'zone_id'          => 0,
			'zone_name'        => $default_zone->get_zone_name(),
			'shipping_methods' => $default_zone->get_shipping_methods( false, 'admin' ),
		);

		foreach ( $zones as $zone_data ) {
			$zone_id   = (int) ( $zone_data['zone_id'] ?? $zone_data['id'] ?? 0 );
			$zone_name = (string) ( $zone_data['zone_name'] ?? '' );
			$methods   = $zone_data['shipping_methods'] ?? array();

			foreach ( $methods as $method ) {
				if ( ! $method instanceof \WC_Shipping_Method ) {
					continue;
				}
				$list[] = array(
					'instance_id'  => (int) $method->instance_id,
					'method_id'    => $method->id,
					'title'        => wp_strip_all_tags( (string) $method->get_title() ),
					'method_title' => wp_strip_all_tags( (string) $method->get_method_title() ),
					'zone_id'      => $zone_id,
					'zone_name'    => $zone_name,
					'enabled'      => 'yes' === $method->enabled,
				);
			}
		}

		return $list;
	}

	/**
	 * Toggle shipping zone method instances safely via official WooCommerce data store.
	 *
	 * @param array<int, array<string, mixed>> $updates List of `{instance_id, enabled}`.
	 */
	private function update_shipping_methods( array $updates ): void {
		global $wpdb;

		foreach ( $updates as $entry ) {
			if ( ! is_array( $entry ) || empty( $entry['instance_id'] ) ) {
				continue;
			}

			$instance_id = absint( $entry['instance_id'] );
			$enabled     = ! empty( $entry['enabled'] ) ? 1 : 0;
			$method      = \WC_Shipping_Zones::get_shipping_method( $instance_id );

			if ( ! $method instanceof \WC_Shipping_Method ) {
				continue;
			}

			// Update instance enabled flag via WooCommerce shipping zone method hook convention.
			$wpdb->update(
				$wpdb->prefix . 'woocommerce_shipping_zone_methods',
				array( 'is_enabled' => $enabled ),
				array( 'instance_id' => $instance_id ),
				array( '%d' ),
				array( '%d' )
			);

			do_action( 'woocommerce_shipping_zone_method_status_toggled', $instance_id, $method->id, $method->get_instance_id(), $enabled );
		}

		\WC_Cache_Helper::get_transient_version( 'shipping', true );
	}
}

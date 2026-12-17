<?php
/**
 * Client Safe Mode & Role-Scoped Access Guard Service.
 *
 * Allows agencies / site administrators (`manage_options`) to lock sensitive panel
 * sections and destructive REST operations for client `shop_manager` accounts
 * (`manage_woocommerce`) while preserving full access for administrators when
 * `allow_admin_bypass` is enabled.
 *
 * @package AKA\WooPanel\Services
 */

declare(strict_types=1);

namespace AKA\WooPanel\Services;

use AKA\WooPanel\Plugin;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class ClientSafeModeService {

	/**
	 * Canonical section keys that can be locked in Client Safe Mode.
	 *
	 * @var array<int, string>
	 */
	public const LOCKABLE_SECTIONS = array(
		'settings',
		'system_optimizer',
		'logs_prune',
		'bulk_price',
		'delete_products',
	);

	/**
	 * Default Client Safe Mode configuration.
	 *
	 * @return array{enabled: bool, locked_sections: array<int, string>, allow_admin_bypass: bool}
	 */
	public static function default_config(): array {
		return array(
			'enabled'            => false,
			'locked_sections'    => self::LOCKABLE_SECTIONS,
			'allow_admin_bypass' => true,
		);
	}

	/**
	 * Sanitize incoming Client Safe Mode settings payload.
	 *
	 * @param array<string, mixed>      $input   Incoming values.
	 * @param array<string, mixed>|null $current Optional existing config for partial updates.
	 * @return array{enabled: bool, locked_sections: array<int, string>, allow_admin_bypass: bool}
	 */
	public static function sanitize_config( array $input, ?array $current = null ): array {
		$base = is_array( $current )
			? wp_parse_args( $current, self::default_config() )
			: self::default_config();

		$enabled = array_key_exists( 'enabled', $input )
			? (bool) $input['enabled']
			: (bool) $base['enabled'];

		$allow_admin_bypass = array_key_exists( 'allow_admin_bypass', $input )
			? (bool) $input['allow_admin_bypass']
			: (bool) $base['allow_admin_bypass'];

		$locked_sections = is_array( $base['locked_sections'] ?? null )
			? $base['locked_sections']
			: self::LOCKABLE_SECTIONS;

		if ( array_key_exists( 'locked_sections', $input ) && is_array( $input['locked_sections'] ) ) {
			$clean = array();
			foreach ( $input['locked_sections'] as $section ) {
				$key = sanitize_key( (string) $section );
				if ( in_array( $key, self::LOCKABLE_SECTIONS, true ) && ! in_array( $key, $clean, true ) ) {
					$clean[] = $key;
				}
			}
			$locked_sections = $clean;
		}

		return array(
			'enabled'            => $enabled,
			'locked_sections'    => array_values( $locked_sections ),
			'allow_admin_bypass' => $allow_admin_bypass,
		);
	}

	/**
	 * Return merged Client Safe Mode config from plugin settings.
	 *
	 * @return array{enabled: bool, locked_sections: array<int, string>, allow_admin_bypass: bool}
	 */
	public static function get_config(): array {
		$settings = Plugin::get_settings();
		$raw      = is_array( $settings['client_safe_mode'] ?? null ) ? $settings['client_safe_mode'] : array();
		return self::sanitize_config( $raw );
	}

	/**
	 * Whether Client Safe Mode restrictions currently apply to the logged-in user.
	 */
	public static function is_restricted_for_current_user(): bool {
		$config = self::get_config();
		if ( ! $config['enabled'] ) {
			return false;
		}

		if ( $config['allow_admin_bypass'] && current_user_can( 'manage_options' ) ) {
			return false;
		}

		return true;
	}

	/**
	 * Check whether a specific sensitive section is locked for the current user.
	 */
	public static function is_section_locked( string $section ): bool {
		if ( ! self::is_restricted_for_current_user() ) {
			return false;
		}

		$config = self::get_config();
		return in_array( $section, $config['locked_sections'], true );
	}

	/**
	 * Build computed permissions flags exposed in `window.akaWooPanelConfig` and `GET /settings`.
	 *
	 * @return array<string, mixed>
	 */
	public static function get_permissions_for_current_user(): array {
		$config        = self::get_config();
		$is_restricted = self::is_restricted_for_current_user();
		$effective     = $is_restricted ? $config['locked_sections'] : array();

		return array(
			'is_admin'                 => current_user_can( 'manage_options' ),
			'client_safe_mode_enabled' => $config['enabled'],
			'is_restricted'            => $is_restricted,
			'locked_sections'          => array_values( $effective ),
			'can_manage_settings'      => ! in_array( 'settings', $effective, true ),
			'can_use_optimizer'        => ! in_array( 'system_optimizer', $effective, true ),
			'can_prune_logs'           => ! in_array( 'logs_prune', $effective, true ),
			'can_bulk_price'           => ! in_array( 'bulk_price', $effective, true ),
			'can_delete_products'      => ! in_array( 'delete_products', $effective, true ),
		);
	}
}

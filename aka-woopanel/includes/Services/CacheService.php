<?php
/**
 * Versioned WordPress Transient Cache Service.
 *
 * Wraps heavy WooCommerce analytics queries (net profit, 45-day dead stock)
 * in versioned transients and automatically invalidates on order/product mutations.
 *
 * @package AKA\WooPanel\Services
 */

declare(strict_types=1);

namespace AKA\WooPanel\Services;

use AKA\WooPanel\Plugin;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class CacheService {

	private const VERSION_OPTION = 'aka_woopanel_cache_version';
	private const KEY_PREFIX     = 'aka_woopanel_';

	/**
	 * Register automatic cache invalidation hooks across WooCommerce order & product lifecycles.
	 */
	public function register_invalidation_hooks(): void {
		$hooks = array(
			'woocommerce_new_order',
			'woocommerce_update_order',
			'woocommerce_order_status_changed',
			'woocommerce_order_refunded',
			'woocommerce_new_product',
			'woocommerce_update_product',
			'woocommerce_delete_product',
			'woocommerce_trash_product',
			'woocommerce_product_set_stock',
			'woocommerce_variation_set_stock',
		);

		foreach ( $hooks as $hook ) {
			add_action( $hook, array( $this, 'invalidate_analytics' ), 30 );
		}
	}

	/**
	 * Retrieve current monotonic cache version.
	 */
	public function get_version(): int {
		$version = (int) get_option( self::VERSION_OPTION, 1 );
		return $version > 0 ? $version : 1;
	}

	/**
	 * Compute or fetch cached payload from WordPress Transients.
	 *
	 * @template T
	 * @param string        $key_suffix Unique logical key for query parameters.
	 * @param callable(): T $callback   Expensive computation callback.
	 * @param int|null      $ttl        Optional override TTL in seconds.
	 * @return array{data: T, cache_hit: bool, cache_version: int, ttl: int}
	 */
	public function remember( string $key_suffix, callable $callback, ?int $ttl = null ): array {
		$settings = Plugin::get_settings();
		$ttl      = $ttl ?? max( 60, (int) ( $settings['analytics_cache_ttl'] ?? 900 ) );
		$version  = $this->get_version();
		$key      = $this->build_transient_key( $key_suffix, $version );

		$cached = get_transient( $key );
		if ( false !== $cached ) {
			return array(
				'data'          => $cached,
				'cache_hit'     => true,
				'cache_version' => $version,
				'ttl'           => $ttl,
			);
		}

		$computed = $callback();
		set_transient( $key, $computed, $ttl );

		return array(
			'data'          => $computed,
			'cache_hit'     => false,
			'cache_version' => $version,
			'ttl'           => $ttl,
		);
	}

	/**
	 * Atomically bump the cache version so all analytics keys immediately invalidate
	 * without scanning the `wp_options` table on every write.
	 */
	public function invalidate_analytics(): void {
		$next = $this->get_version() + 1;
		update_option( self::VERSION_OPTION, $next, false );
	}

	/**
	 * Explicitly delete all plugin transients from the database and bump version.
	 */
	public function flush_all(): int {
		global $wpdb;

		$this->invalidate_analytics();

		$deleted = $wpdb->query(
			$wpdb->prepare(
				"DELETE FROM {$wpdb->options} WHERE option_name LIKE %s OR option_name LIKE %s",
				$wpdb->esc_like( '_transient_' . self::KEY_PREFIX ) . '%',
				$wpdb->esc_like( '_transient_timeout_' . self::KEY_PREFIX ) . '%'
			)
		);

		return is_int( $deleted ) ? $deleted : 0;
	}

	/**
	 * Build a transient key guaranteed to stay well within WordPress's 172-char limit.
	 */
	private function build_transient_key( string $key_suffix, int $version ): string {
		return self::KEY_PREFIX . 'v' . $version . '_' . md5( $key_suffix );
	}
}

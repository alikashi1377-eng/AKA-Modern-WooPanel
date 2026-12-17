<?php
/**
 * WooCommerce Database Bloat & Frontend Speed Optimizer Service.
 *
 * Provides optional frontend asset dequeuing (`disable_wc_blocks_css`,
 * `optimize_non_wc_assets`, `disable_heavy_admin_widgets`) and safe database
 * inspection/cleanup for expired WC sessions, old Action Scheduler logs,
 * expired transients, and orphaned post meta.
 *
 * @package AKA\WooPanel\Services
 */

declare(strict_types=1);

namespace AKA\WooPanel\Services;

use AKA\WooPanel\Plugin;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class SystemOptimizerService {

	/**
	 * Supported database cleanup categories.
	 *
	 * @var array<int, string>
	 */
	public const CLEANUP_CATEGORIES = array(
		'expired_sessions',
		'old_action_scheduler_logs',
		'expired_transients',
		'orphaned_product_meta',
	);

	/**
	 * Register frontend & wp-admin speed optimization hooks.
	 */
	public function register_hooks(): void {
		add_action( 'wp_enqueue_scripts', array( $this, 'optimize_frontend_assets' ), 999 );
		add_action( 'wp_dashboard_setup', array( $this, 'disable_heavy_admin_widgets' ), 999 );
	}

	/**
	 * Conditionally dequeue heavy WooCommerce styles & scripts on frontend pages.
	 */
	public function optimize_frontend_assets(): void {
		if ( is_admin() ) {
			return;
		}

		$settings = Plugin::get_settings();

		// Toggle 1: Dequeue WooCommerce Blocks stylesheets globally.
		if ( ! empty( $settings['disable_wc_blocks_css'] ) ) {
			$block_styles = array(
				'wc-blocks-style',
				'wc-blocks-vendors-style',
				'wc-blocks-packages-style',
				'wc-all-blocks-style',
			);
			foreach ( $block_styles as $handle ) {
				wp_dequeue_style( $handle );
			}
		}

		// Toggle 2: Dequeue heavy WooCommerce assets on non-shop/non-product/non-checkout pages.
		if ( ! empty( $settings['optimize_non_wc_assets'] ) ) {
			$is_wc_page = ( function_exists( 'is_woocommerce' ) && is_woocommerce() )
				|| ( function_exists( 'is_cart' ) && is_cart() )
				|| ( function_exists( 'is_checkout' ) && is_checkout() )
				|| ( function_exists( 'is_account_page' ) && is_account_page() )
				|| ( function_exists( 'is_shop' ) && is_shop() )
				|| ( function_exists( 'is_product' ) && is_product() )
				|| ( function_exists( 'is_product_taxonomy' ) && is_product_taxonomy() );

			if ( ! $is_wc_page ) {
				$wc_styles = array(
					'woocommerce-general',
					'woocommerce-layout',
					'woocommerce-smallscreen',
					'woocommerce_frontend_styles',
					'woocommerce-inline',
					'select2',
				);
				foreach ( $wc_styles as $style_handle ) {
					wp_dequeue_style( $style_handle );
				}

				$wc_scripts = array(
					'woocommerce',
					'wc-add-to-cart',
					'wc-checkout',
					'wc-add-to-cart-variation',
					'wc-single-product',
					'selectWoo',
					'jquery-blockui',
					'js-cookie',
				);
				foreach ( $wc_scripts as $script_handle ) {
					wp_dequeue_script( $script_handle );
				}

				// Preserve `wc-cart-fragments` whenever the visitor has an active cart.
				$has_active_cart = false;
				if ( function_exists( 'WC' ) && WC()->cart && WC()->cart->get_cart_contents_count() > 0 ) {
					$has_active_cart = true;
				} elseif ( ! empty( $_COOKIE['woocommerce_items_in_cart'] ) ) {
					$has_active_cart = true;
				}

				if ( ! $has_active_cart ) {
					wp_dequeue_script( 'wc-cart-fragments' );
				}
			}
		}
	}

	/**
	 * Remove heavy WooCommerce dashboard widgets on standard `wp-admin` index.
	 */
	public function disable_heavy_admin_widgets(): void {
		$settings = Plugin::get_settings();
		if ( empty( $settings['disable_heavy_admin_widgets'] ) ) {
			return;
		}

		remove_meta_box( 'woocommerce_dashboard_status', 'dashboard', 'normal' );
		remove_meta_box( 'woocommerce_dashboard_recent_reviews', 'dashboard', 'normal' );
		remove_meta_box( 'wc_admin_dashboard_setup', 'dashboard', 'normal' );
	}

	/**
	 * Inspect WooCommerce & WordPress database bloat counts safely.
	 *
	 * @return array<string, mixed>
	 */
	public function inspect_bloat(): array {
		global $wpdb;

		$now = time();

		// 1. Expired WooCommerce sessions.
		$expired_sessions = 0;
		$sessions_table   = $wpdb->prefix . 'woocommerce_sessions';
		if ( $this->table_exists( $sessions_table ) ) {
			// phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
			$expired_sessions = (int) $wpdb->get_var(
				$wpdb->prepare(
					"SELECT COUNT(*) FROM {$sessions_table} WHERE session_expiry < %d",
					$now
				)
			);
		}

		// 2. Action Scheduler logs & completed/failed/canceled actions older than 30 days.
		$old_as_logs = 0;
		$as_cutoff   = gmdate( 'Y-m-d H:i:s', $now - ( 30 * DAY_IN_SECONDS ) );
		$as_logs_tbl = $wpdb->prefix . 'actionscheduler_logs';
		$as_acts_tbl = $wpdb->prefix . 'actionscheduler_actions';

		if ( $this->table_exists( $as_logs_tbl ) ) {
			// phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
			$old_as_logs += (int) $wpdb->get_var(
				$wpdb->prepare(
					"SELECT COUNT(*) FROM {$as_logs_tbl} WHERE log_date_gmt < %s",
					$as_cutoff
				)
			);
		}
		if ( $this->table_exists( $as_acts_tbl ) ) {
			// phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
			$old_as_logs += (int) $wpdb->get_var(
				$wpdb->prepare(
					"SELECT COUNT(*) FROM {$as_acts_tbl} WHERE status IN ('complete', 'failed', 'canceled') AND scheduled_date_gmt < %s",
					$as_cutoff
				)
			);
		}

		// 3. Expired WordPress transients.
		$expired_transients = (int) $wpdb->get_var(
			$wpdb->prepare(
				"SELECT COUNT(*) FROM {$wpdb->options}
				WHERE option_name LIKE %s
				AND CAST(option_value AS UNSIGNED) > 0
				AND CAST(option_value AS UNSIGNED) < %d",
				$wpdb->esc_like( '_transient_timeout_' ) . '%',
				$now
			)
		);

		// 4. Orphaned post/product meta rows.
		$orphaned_meta = (int) $wpdb->get_var(
			"SELECT COUNT(*) FROM {$wpdb->postmeta} pm
			LEFT JOIN {$wpdb->posts} p ON p.ID = pm.post_id
			WHERE p.ID IS NULL"
		);

		$settings = Plugin::get_settings();

		return array(
			'bloat'            => array(
				'expired_sessions'          => $expired_sessions,
				'old_action_scheduler_logs' => $old_as_logs,
				'expired_transients'        => $expired_transients,
				'orphaned_product_meta'     => $orphaned_meta,
			),
			'total_bloat_rows' => $expired_sessions + $old_as_logs + $expired_transients + $orphaned_meta,
			'speed_settings'   => array(
				'disable_wc_blocks_css'       => (bool) ( $settings['disable_wc_blocks_css'] ?? false ),
				'optimize_non_wc_assets'      => (bool) ( $settings['optimize_non_wc_assets'] ?? false ),
				'disable_heavy_admin_widgets' => (bool) ( $settings['disable_heavy_admin_widgets'] ?? false ),
			),
		);
	}

	/**
	 * Safely clean selected database bloat categories using native WP/WC APIs and `$wpdb->prepare()`.
	 *
	 * @param array<int, string> $categories Selected categories (empty = clean all).
	 * @return array<string, mixed>
	 */
	public function run_cleanup( array $categories = array() ): array {
		global $wpdb;

		$targets = array();
		foreach ( $categories as $cat ) {
			$clean_cat = sanitize_key( (string) $cat );
			if ( in_array( $clean_cat, self::CLEANUP_CATEGORIES, true ) && ! in_array( $clean_cat, $targets, true ) ) {
				$targets[] = $clean_cat;
			}
		}

		if ( empty( $targets ) ) {
			$targets = self::CLEANUP_CATEGORIES;
		}

		$cleaned = array(
			'expired_sessions'          => 0,
			'old_action_scheduler_logs' => 0,
			'expired_transients'        => 0,
			'orphaned_product_meta'     => 0,
		);

		$now = time();

		// 1. Expired WooCommerce sessions.
		if ( in_array( 'expired_sessions', $targets, true ) ) {
			$sessions_table = $wpdb->prefix . 'woocommerce_sessions';
			if ( $this->table_exists( $sessions_table ) ) {
				// phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
				$deleted                     = $wpdb->query(
					$wpdb->prepare(
						"DELETE FROM {$sessions_table} WHERE session_expiry < %d",
						$now
					)
				);
				$cleaned['expired_sessions'] = false === $deleted ? 0 : (int) $deleted;
			}
		}

		// 2. Old Action Scheduler logs & finished actions (> 30 days).
		if ( in_array( 'old_action_scheduler_logs', $targets, true ) ) {
			$as_cutoff   = gmdate( 'Y-m-d H:i:s', $now - ( 30 * DAY_IN_SECONDS ) );
			$as_logs_tbl = $wpdb->prefix . 'actionscheduler_logs';
			$as_acts_tbl = $wpdb->prefix . 'actionscheduler_actions';
			$as_deleted  = 0;

			if ( $this->table_exists( $as_logs_tbl ) ) {
				// phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
				$d1 = $wpdb->query(
					$wpdb->prepare(
						"DELETE FROM {$as_logs_tbl} WHERE log_date_gmt < %s",
						$as_cutoff
					)
				);
				$as_deleted += false === $d1 ? 0 : (int) $d1;
			}

			if ( $this->table_exists( $as_acts_tbl ) ) {
				// phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
				$d2 = $wpdb->query(
					$wpdb->prepare(
						"DELETE FROM {$as_acts_tbl} WHERE status IN ('complete', 'failed', 'canceled') AND scheduled_date_gmt < %s",
						$as_cutoff
					)
				);
				$as_deleted += false === $d2 ? 0 : (int) $d2;
			}

			$cleaned['old_action_scheduler_logs'] = $as_deleted;
		}

		// 3. Expired WordPress transients (native WP helper + exact count measurement).
		if ( in_array( 'expired_transients', $targets, true ) ) {
			$before_count = (int) $wpdb->get_var(
				$wpdb->prepare(
					"SELECT COUNT(*) FROM {$wpdb->options}
					WHERE option_name LIKE %s
					AND CAST(option_value AS UNSIGNED) > 0
					AND CAST(option_value AS UNSIGNED) < %d",
					$wpdb->esc_like( '_transient_timeout_' ) . '%',
					$now
				)
			);

			if ( function_exists( 'delete_expired_transients' ) ) {
				delete_expired_transients( true );
			}

			$after_count = (int) $wpdb->get_var(
				$wpdb->prepare(
					"SELECT COUNT(*) FROM {$wpdb->options}
					WHERE option_name LIKE %s
					AND CAST(option_value AS UNSIGNED) > 0
					AND CAST(option_value AS UNSIGNED) < %d",
					$wpdb->esc_like( '_transient_timeout_' ) . '%',
					$now
				)
			);

			$cleaned['expired_transients'] = max( 0, $before_count - $after_count );
		}

		// 4. Orphaned post/product meta.
		if ( in_array( 'orphaned_product_meta', $targets, true ) ) {
			$deleted                          = $wpdb->query(
				"DELETE pm FROM {$wpdb->postmeta} pm
				LEFT JOIN {$wpdb->posts} p ON p.ID = pm.post_id
				WHERE p.ID IS NULL"
			);
			$cleaned['orphaned_product_meta'] = false === $deleted ? 0 : (int) $deleted;
		}

		$inspection = $this->inspect_bloat();

		return array(
			'cleaned_categories' => $targets,
			'cleaned'            => $cleaned,
			'total_cleaned'      => array_sum( $cleaned ),
			'remaining_bloat'    => $inspection['bloat'],
			'total_bloat_rows'   => $inspection['total_bloat_rows'],
		);
	}

	/**
	 * Safely check whether a database table exists before querying it.
	 */
	private function table_exists( string $table_name ): bool {
		global $wpdb;
		$found = $wpdb->get_var( $wpdb->prepare( 'SHOW TABLES LIKE %s', $table_name ) );
		return $found === $table_name;
	}
}

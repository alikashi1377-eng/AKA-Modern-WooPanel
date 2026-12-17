<?php
/**
 * Main Plugin Orchestrator (Singleton).
 *
 * Boots database schema checks, audit hooks, transient cache invalidation,
 * classic WooCommerce cost-price fallback fields, admin screen isolation,
 * WP-Cron log pruning, and REST API routes.
 *
 * @package AKA\WooPanel
 */

declare(strict_types=1);

namespace AKA\WooPanel;

use AKA\WooPanel\Admin\AdminPage;
use AKA\WooPanel\Api\RestRouter;
use AKA\WooPanel\Database\AbandonedCartRepository;
use AKA\WooPanel\Database\AuditLogger;
use AKA\WooPanel\Database\AuditRepository;
use AKA\WooPanel\Database\Schema;
use AKA\WooPanel\Services\AbandonedCartService;
use AKA\WooPanel\Services\CacheService;
use AKA\WooPanel\Services\ClientSafeModeService;
use AKA\WooPanel\Services\JalaliService;
use AKA\WooPanel\Services\ReviewService;
use AKA\WooPanel\Services\SystemOptimizerService;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class Plugin {

	/**
	 * Singleton instance.
	 */
	private static ?self $instance = null;

	/**
	 * Boot guard.
	 */
	private bool $booted = false;

	private AuditRepository $audit_repository;
	private AbandonedCartRepository $abandoned_cart_repository;
	private AuditLogger $audit_logger;
	private CacheService $cache_service;
	private JalaliService $jalali_service;
	private AbandonedCartService $abandoned_cart_service;
	private ReviewService $review_service;
	private SystemOptimizerService $optimizer_service;
	private AdminPage $admin_page;
	private RestRouter $rest_router;

	/**
	 * Retrieve singleton instance.
	 */
	public static function instance(): self {
		if ( null === self::$instance ) {
			self::$instance = new self();
		}

		return self::$instance;
	}

	/**
	 * Private constructor.
	 */
	private function __construct() {
		$this->audit_repository          = new AuditRepository();
		$this->abandoned_cart_repository = new AbandonedCartRepository();
		$this->cache_service             = new CacheService();
		$this->jalali_service            = new JalaliService();
		$this->audit_logger              = new AuditLogger( $this->audit_repository, $this->cache_service );
		$this->abandoned_cart_service    = new AbandonedCartService( $this->abandoned_cart_repository, $this->jalali_service );
		$this->review_service            = new ReviewService( $this->jalali_service );
		$this->optimizer_service         = new SystemOptimizerService();
		$this->admin_page                = new AdminPage( $this->jalali_service );
		$this->rest_router               = new RestRouter(
			$this->audit_repository,
			$this->audit_logger,
			$this->cache_service,
			$this->jalali_service,
			$this->abandoned_cart_service,
			$this->review_service,
			$this->optimizer_service
		);
	}

	/**
	 * Register all WordPress & WooCommerce hooks.
	 */
	public function boot(): void {
		if ( $this->booted ) {
			return;
		}
		$this->booted = true;

		add_action( 'init', array( $this, 'load_textdomain' ) );
		add_action( 'init', array( $this, 'maybe_upgrade_schema' ), 5 );

		// Audit logging & cache invalidation hooks (work inside & outside our panel).
		$this->audit_logger->register_hooks();
		$this->cache_service->register_invalidation_hooks();

		// V2.0 lifecycle hooks: abandoned cart capture, pinned Q&A display, speed optimizer.
		$this->abandoned_cart_service->register_hooks();
		$this->review_service->register_frontend_hooks();
		$this->optimizer_service->register_hooks();

		// WP-Cron scheduled audit log pruning & stale abandoned cart expiration.
		add_action( AKA_WOOPANEL_CRON_PRUNE_HOOK, array( $this, 'handle_scheduled_log_pruning' ) );

		// Admin menu registration & isolated asset mounting.
		$this->admin_page->register_hooks();

		// Classic WooCommerce product/variation cost price input fallback so store admins
		// using the native WooCommerce editor remain fully synchronized.
		$this->register_classic_cost_price_fields();

		// Register REST API namespace `aka-panel/v1`.
		$this->rest_router->register_hooks();
	}

	/**
	 * Load plugin translation files.
	 */
	public function load_textdomain(): void {
		load_plugin_textdomain(
			'aka-woopanel',
			false,
			dirname( AKA_WOOPANEL_BASENAME ) . '/languages'
		);
	}

	/**
	 * Ensure database schema stays in sync after plugin updates.
	 */
	public function maybe_upgrade_schema(): void {
		$installed_version = (string) get_option( 'aka_woopanel_db_version', '' );
		if ( AKA_WOOPANEL_DB_VERSION !== $installed_version ) {
			Schema::create_tables();
		}
	}

	/**
	 * Prune old audit logs and expire stale abandoned carts via daily WP-Cron event.
	 */
	public function handle_scheduled_log_pruning(): void {
		$settings       = self::get_settings();
		$retention_days = max( 7, (int) ( $settings['audit_retention_days'] ?? 90 ) );
		$this->audit_repository->prune_older_than( $retention_days );
		$this->abandoned_cart_repository->expire_stale( 30 );
	}

	/**
	 * Retrieve merged plugin settings with guaranteed defaults.
	 *
	 * @return array<string, mixed>
	 */
	public static function get_settings(): array {
		$defaults = Activator::default_settings();
		$saved    = get_option( AKA_WOOPANEL_OPTION_KEY, array() );

		if ( ! is_array( $saved ) ) {
			return $defaults;
		}

		$merged                     = wp_parse_args( $saved, $defaults );
		$merged['sender']           = wp_parse_args(
			is_array( $saved['sender'] ?? null ) ? $saved['sender'] : array(),
			$defaults['sender']
		);
		$merged['gateway_fees']     = wp_parse_args(
			is_array( $saved['gateway_fees'] ?? null ) ? $saved['gateway_fees'] : array(),
			$defaults['gateway_fees']
		);
		$merged['client_safe_mode'] = ClientSafeModeService::sanitize_config(
			is_array( $saved['client_safe_mode'] ?? null ) ? $saved['client_safe_mode'] : array()
		);

		return $merged;
	}

	/**
	 * Expose `_aka_cost_price` in standard WooCommerce product & variation editors.
	 */
	private function register_classic_cost_price_fields(): void {
		add_action(
			'woocommerce_product_options_pricing',
			static function (): void {
				woocommerce_wp_text_input(
					array(
						'id'          => AKA_WOOPANEL_COST_META_KEY,
						'label'       => sprintf(
							/* translators: %s: WooCommerce currency symbol */
							__( 'قیمت خرید / تمام‌شده (%s)', 'aka-woopanel' ),
							get_woocommerce_currency_symbol()
						),
						'desc_tip'    => true,
						'description' => __( 'برای محاسبه سود خالص و حاشیه سود در AKA Modern WooPanel استفاده می‌شود.', 'aka-woopanel' ),
						'data_type'   => 'price',
					)
				);
			}
		);

		add_action(
			'woocommerce_admin_process_product_object',
			static function ( \WC_Product $product ): void {
				// phpcs:ignore WordPress.Security.NonceVerification.Missing -- Verified by WooCommerce core meta box save.
				if ( isset( $_POST[ AKA_WOOPANEL_COST_META_KEY ] ) ) {
					// phpcs:ignore WordPress.Security.NonceVerification.Missing
					$raw_cost = wc_clean( wp_unslash( (string) $_POST[ AKA_WOOPANEL_COST_META_KEY ] ) );
					$cost     = '' === $raw_cost ? '' : wc_format_decimal( $raw_cost );
					$product->update_meta_data( AKA_WOOPANEL_COST_META_KEY, $cost );
				}
			}
		);

		add_action(
			'woocommerce_variation_options_pricing',
			static function ( int $loop, array $variation_data, \WP_Post $variation ): void {
				$variation_product = wc_get_product( $variation->ID );
				$cost_value        = $variation_product ? (string) $variation_product->get_meta( AKA_WOOPANEL_COST_META_KEY, true ) : '';

				woocommerce_wp_text_input(
					array(
						'id'            => AKA_WOOPANEL_COST_META_KEY . '_' . $loop,
						'name'          => AKA_WOOPANEL_COST_META_KEY . '[' . $loop . ']',
						'value'         => $cost_value,
						'label'         => sprintf(
							/* translators: %s: WooCommerce currency symbol */
							__( 'قیمت خرید متغیر (%s)', 'aka-woopanel' ),
							get_woocommerce_currency_symbol()
						),
						'data_type'     => 'price',
						'wrapper_class' => 'form-row form-row-first',
					)
				);
			},
			10,
			3
		);

		add_action(
			'woocommerce_save_product_variation',
			static function ( int $variation_id, int $loop ): void {
				// phpcs:ignore WordPress.Security.NonceVerification.Missing -- Verified by WooCommerce variation AJAX nonce.
				if ( isset( $_POST[ AKA_WOOPANEL_COST_META_KEY ][ $loop ] ) ) {
					$variation = wc_get_product( $variation_id );
					if ( ! $variation ) {
						return;
					}
					// phpcs:ignore WordPress.Security.NonceVerification.Missing
					$raw_cost = wc_clean( wp_unslash( (string) $_POST[ AKA_WOOPANEL_COST_META_KEY ][ $loop ] ) );
					$cost     = '' === $raw_cost ? '' : wc_format_decimal( $raw_cost );
					$variation->update_meta_data( AKA_WOOPANEL_COST_META_KEY, $cost );
					$variation->save();
				}
			},
			10,
			2
		);
	}
}

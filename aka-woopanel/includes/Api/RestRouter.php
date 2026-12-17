<?php
/**
 * REST API Router & Controller Bootstrapper.
 *
 * Registers all `aka-panel/v1` controllers on `rest_api_init`.
 *
 * @package AKA\WooPanel\Api
 */

declare(strict_types=1);

namespace AKA\WooPanel\Api;

use AKA\WooPanel\Database\AuditLogger;
use AKA\WooPanel\Database\AuditRepository;
use AKA\WooPanel\Services\AbandonedCartService;
use AKA\WooPanel\Services\AnalyticsService;
use AKA\WooPanel\Services\CacheService;
use AKA\WooPanel\Services\CouponService;
use AKA\WooPanel\Services\JalaliService;
use AKA\WooPanel\Services\OrderService;
use AKA\WooPanel\Services\ProductCsvService;
use AKA\WooPanel\Services\ProductService;
use AKA\WooPanel\Services\ReviewService;
use AKA\WooPanel\Services\SystemHealthService;
use AKA\WooPanel\Services\SystemOptimizerService;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class RestRouter {

	private AuditRepository $audit_repository;
	private AuditLogger $audit_logger;
	private CacheService $cache_service;
	private JalaliService $jalali_service;
	private AbandonedCartService $abandoned_cart_service;
	private ReviewService $review_service;
	private SystemOptimizerService $optimizer_service;

	public function __construct(
		AuditRepository $audit_repository,
		AuditLogger $audit_logger,
		CacheService $cache_service,
		JalaliService $jalali_service,
		AbandonedCartService $abandoned_cart_service,
		ReviewService $review_service,
		SystemOptimizerService $optimizer_service
	) {
		$this->audit_repository       = $audit_repository;
		$this->audit_logger           = $audit_logger;
		$this->cache_service          = $cache_service;
		$this->jalali_service         = $jalali_service;
		$this->abandoned_cart_service = $abandoned_cart_service;
		$this->review_service         = $review_service;
		$this->optimizer_service      = $optimizer_service;
	}

	/**
	 * Hook into WordPress REST API initialization.
	 */
	public function register_hooks(): void {
		add_action( 'rest_api_init', array( $this, 'register_controllers' ) );
	}

	/**
	 * Instantiate services and register all REST controllers.
	 */
	public function register_controllers(): void {
		$analytics_service = new AnalyticsService( $this->cache_service, $this->jalali_service );
		$product_service   = new ProductService( $this->audit_logger, $this->cache_service, $this->jalali_service );
		$product_csv       = new ProductCsvService( $this->audit_logger, $this->cache_service, $this->jalali_service );
		$order_service     = new OrderService( $this->cache_service, $this->jalali_service );
		$coupon_service    = new CouponService( $this->cache_service, $this->jalali_service );
		$health_service    = new SystemHealthService( $this->jalali_service );

		$controllers = array(
			new AnalyticsController( $analytics_service ),
			new ProductsController( $product_service, $product_csv ),
			new OrdersController( $order_service ),
			new TaxonomiesController( $this->cache_service ),
			new LogsController( $this->audit_repository, $this->jalali_service ),
			new SettingsController( $this->cache_service ),
			new CouponsController( $coupon_service ),
			new AbandonedCartsController( $this->abandoned_cart_service ),
			new ReviewsController( $this->review_service ),
			new SystemController( $this->optimizer_service, $health_service ),
		);

		foreach ( $controllers as $controller ) {
			$controller->register_routes();
		}
	}
}

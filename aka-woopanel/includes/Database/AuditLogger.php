<?php
/**
 * Automatic WooCommerce Audit Logger.
 *
 * Hooks into WooCommerce product & variation save and stock transition events
 * so changes made inside OR outside AKA Modern WooPanel are reliably recorded.
 *
 * @package AKA\WooPanel\Database
 */

declare(strict_types=1);

namespace AKA\WooPanel\Database;

use AKA\WooPanel\Services\CacheService;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class AuditLogger {

	private AuditRepository $repository;
	private CacheService $cache;

	/**
	 * Pre-save state snapshots keyed by product/variation ID.
	 *
	 * @var array<int, array<string, mixed>>
	 */
	private array $snapshots = array();

	/**
	 * Request-level deduplication tracker to avoid double-logging when
	 * WooCommerce fires both update and set_stock hooks in the same save cycle.
	 *
	 * @var array<string, bool>
	 */
	private array $logged_in_request = array();

	public function __construct( AuditRepository $repository, CacheService $cache ) {
		$this->repository = $repository;
		$this->cache      = $cache;
	}

	/**
	 * Hook into WooCommerce CRUD lifecycle events.
	 */
	public function register_hooks(): void {
		add_action( 'woocommerce_before_product_object_save', array( $this, 'capture_snapshot' ), 10, 1 );
		add_action( 'woocommerce_update_product', array( $this, 'handle_product_update' ), 20, 2 );
		add_action( 'woocommerce_update_product_variation', array( $this, 'handle_product_update' ), 20, 2 );
		add_action( 'woocommerce_product_set_stock', array( $this, 'handle_stock_change' ), 20, 1 );
		add_action( 'woocommerce_variation_set_stock', array( $this, 'handle_stock_change' ), 20, 1 );
	}

	/**
	 * Snapshot existing persisted database values before WooCommerce saves changes.
	 *
	 * @param \WC_Product $product Product about to be saved.
	 */
	public function capture_snapshot( \WC_Product $product ): void {
		$product_id = $product->get_id();
		if ( $product_id <= 0 || isset( $this->snapshots[ $product_id ] ) ) {
			return;
		}

		$persisted = wc_get_product( $product_id );
		if ( ! $persisted ) {
			return;
		}

		$this->snapshots[ $product_id ] = array(
			'regular_price'  => (string) $persisted->get_regular_price( 'edit' ),
			'sale_price'     => (string) $persisted->get_sale_price( 'edit' ),
			'cost_price'     => (string) $persisted->get_meta( AKA_WOOPANEL_COST_META_KEY, true ),
			'stock_quantity' => null === $persisted->get_stock_quantity( 'edit' ) ? '' : (string) $persisted->get_stock_quantity( 'edit' ),
			'stock_status'   => (string) $persisted->get_stock_status( 'edit' ),
		);
	}

	/**
	 * Compare pre-save snapshot against updated values on product/variation update.
	 *
	 * @param int              $product_id Product or variation ID.
	 * @param \WC_Product|null $product    Optional product instance passed by WooCommerce.
	 */
	public function handle_product_update( int $product_id, ?\WC_Product $product = null ): void {
		if ( ! isset( $this->snapshots[ $product_id ] ) ) {
			return;
		}

		$current = $product instanceof \WC_Product ? $product : wc_get_product( $product_id );
		if ( ! $current ) {
			unset( $this->snapshots[ $product_id ] );
			return;
		}

		$old = $this->snapshots[ $product_id ];
		$new = array(
			'regular_price'  => (string) $current->get_regular_price( 'edit' ),
			'sale_price'     => (string) $current->get_sale_price( 'edit' ),
			'cost_price'     => (string) $current->get_meta( AKA_WOOPANEL_COST_META_KEY, true ),
			'stock_quantity' => null === $current->get_stock_quantity( 'edit' ) ? '' : (string) $current->get_stock_quantity( 'edit' ),
			'stock_status'   => (string) $current->get_stock_status( 'edit' ),
		);

		$tracked_fields = array(
			'regular_price',
			'sale_price',
			'cost_price',
			'stock_quantity',
			'stock_status',
		);

		$has_change = false;
		foreach ( $tracked_fields as $field ) {
			if ( $old[ $field ] !== $new[ $field ] ) {
				$this->record_deduplicated( $product_id, $field, $old[ $field ], $new[ $field ] );
				$has_change = true;
			}
		}

		// Refresh snapshot to new persisted values in case save() runs again in the same request.
		$this->snapshots[ $product_id ] = $new;

		if ( $has_change ) {
			$this->cache->invalidate_analytics();
		}
	}

	/**
	 * Log direct stock changes triggered via `wc_update_product_stock()` (orders, REST, CLI, etc.).
	 *
	 * @param \WC_Product $product Product or variation whose stock changed.
	 */
	public function handle_stock_change( \WC_Product $product ): void {
		$product_id = $product->get_id();
		if ( $product_id <= 0 ) {
			return;
		}

		$new_qty = null === $product->get_stock_quantity( 'edit' ) ? '' : (string) $product->get_stock_quantity( 'edit' );
		$old_qty = isset( $this->snapshots[ $product_id ]['stock_quantity'] )
			? (string) $this->snapshots[ $product_id ]['stock_quantity']
			: null;

		if ( null !== $old_qty && $old_qty === $new_qty ) {
			return;
		}

		$this->record_deduplicated( $product_id, 'stock_quantity', $old_qty, $new_qty );

		if ( isset( $this->snapshots[ $product_id ] ) ) {
			$this->snapshots[ $product_id ]['stock_quantity'] = $new_qty;
		}

		$this->cache->invalidate_analytics();
	}

	/**
	 * Explicit logging helper for direct controller operations (e.g. bulk updates).
	 */
	public function log_manual_change(
		int $product_id,
		string $action_type,
		?string $old_value,
		?string $new_value
	): void {
		if ( $old_value === $new_value ) {
			return;
		}

		$this->record_deduplicated( $product_id, $action_type, $old_value, $new_value );
	}

	/**
	 * Persist audit entry once per unique product+field+old+new tuple per request.
	 */
	private function record_deduplicated(
		int $product_id,
		string $action_type,
		?string $old_value,
		?string $new_value
	): void {
		$fingerprint = implode( '|', array( $product_id, $action_type, (string) $old_value, (string) $new_value ) );
		if ( isset( $this->logged_in_request[ $fingerprint ] ) ) {
			return;
		}

		$this->logged_in_request[ $fingerprint ] = true;
		$user_id = get_current_user_id();

		$this->repository->insert( $product_id, $user_id, $action_type, $old_value, $new_value );
	}
}

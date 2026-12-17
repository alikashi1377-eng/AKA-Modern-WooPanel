<?php
/**
 * Smart Campaigns & Profitable Coupons Service.
 *
 * Manages WooCommerce `WC_Coupon` CRUD with quick Iranian e-commerce presets,
 * Jalali/ISO expiration parsing, and HPOS-compatible revenue/discount/net-profit
 * attribution across realized store orders.
 *
 * @package AKA\WooPanel\Services
 */

declare(strict_types=1);

namespace AKA\WooPanel\Services;

use AKA\WooPanel\Plugin;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class CouponService {

	private const PRESET_META_KEY = '_aka_coupon_preset';

	/**
	 * Supported quick campaign presets.
	 *
	 * @var array<string, array<string, mixed>>
	 */
	public const PRESETS = array(
		'first_order'       => array(
			'label'                => 'تخفیف اولین خرید',
			'discount_type'        => 'percent',
			'amount'               => 10.0,
			'usage_limit_per_user' => 1,
			'individual_use'       => true,
			'free_shipping'        => false,
		),
		'free_shipping_min' => array(
			'label'                => 'ارسال رایگان با حداقل خرید',
			'discount_type'        => 'fixed_cart',
			'amount'               => 0.0,
			'usage_limit_per_user' => 0,
			'individual_use'       => false,
			'free_shipping'        => true,
		),
		'influencer_code'   => array(
			'label'                => 'کد اختصاصی اینفلوئنسر',
			'discount_type'        => 'percent',
			'amount'               => 15.0,
			'usage_limit_per_user' => 1,
			'individual_use'       => false,
			'free_shipping'        => false,
		),
		'category_flash'    => array(
			'label'                => 'کمپین فروش ویژه دسته‌بندی',
			'discount_type'        => 'percent',
			'amount'               => 20.0,
			'usage_limit_per_user' => 0,
			'individual_use'       => true,
			'free_shipping'        => false,
		),
	);

	private CacheService $cache;
	private JalaliService $jalali;

	public function __construct( CacheService $cache, JalaliService $jalali ) {
		$this->cache  = $cache;
		$this->jalali = $jalali;
	}

	/**
	 * Paginated list of WooCommerce coupons enriched with discount, net revenue, and net profit metrics.
	 *
	 * @param array<string, mixed> $filters Query parameters.
	 * @return array<string, mixed>
	 */
	public function list_coupons( array $filters ): array {
		$page          = max( 1, (int) ( $filters['page'] ?? 1 ) );
		$per_page      = min( 100, max( 1, (int) ( $filters['per_page'] ?? 20 ) ) );
		$search        = sanitize_text_field( (string) ( $filters['search'] ?? '' ) );
		$discount_type = sanitize_key( (string) ( $filters['discount_type'] ?? '' ) );
		$status_filter = sanitize_key( (string) ( $filters['status'] ?? 'all' ) );
		$preset_filter = sanitize_key( (string) ( $filters['preset'] ?? '' ) );

		$query_args = array(
			'post_type'      => 'shop_coupon',
			'post_status'    => array( 'publish', 'draft', 'pending', 'private' ),
			'posts_per_page' => -1,
			'orderby'        => 'date',
			'order'          => 'DESC',
			'fields'         => 'ids',
		);

		if ( '' !== $search ) {
			$query_args['s'] = $search;
		}

		$query      = new \WP_Query( $query_args );
		$coupon_ids = array_map( 'intval', (array) $query->posts );

		$metrics_index = $this->compute_coupon_financial_metrics();
		$now_ts        = (int) current_time( 'timestamp' );

		$filtered = array();
		foreach ( $coupon_ids as $cid ) {
			$coupon = new \WC_Coupon( $cid );
			if ( ! $coupon->get_id() ) {
				continue;
			}

			$serialized = $this->serialize_coupon( $coupon, $metrics_index, $now_ts );

			if ( '' !== $discount_type && $serialized['discount_type'] !== $discount_type ) {
				continue;
			}

			if ( '' !== $preset_filter && $serialized['preset'] !== $preset_filter ) {
				continue;
			}

			if ( 'active' === $status_filter && ( 'publish' !== $serialized['status'] || $serialized['is_expired'] ) ) {
				continue;
			}
			if ( 'expired' === $status_filter && ! $serialized['is_expired'] ) {
				continue;
			}
			if ( 'draft' === $status_filter && 'publish' === $serialized['status'] ) {
				continue;
			}

			$filtered[] = $serialized;
		}

		$total       = count( $filtered );
		$total_pages = max( 1, (int) ceil( $total / $per_page ) );
		$offset      = ( $page - 1 ) * $per_page;
		$items       = array_slice( $filtered, $offset, $per_page );

		$total_discount_all = 0.0;
		$total_revenue_all  = 0.0;
		$total_profit_all   = 0.0;
		$active_count       = 0;

		foreach ( $filtered as $row ) {
			$total_discount_all += (float) $row['total_discount_given'];
			$total_revenue_all  += (float) $row['total_net_revenue'];
			$total_profit_all   += (float) $row['estimated_net_profit'];
			if ( 'publish' === $row['status'] && ! $row['is_expired'] ) {
				$active_count++;
			}
		}

		return array(
			'items'       => $items,
			'total'       => $total,
			'page'        => $page,
			'per_page'    => $per_page,
			'total_pages' => $total_pages,
			'summary'     => array(
				'active_coupons_count' => $active_count,
				'total_discount_given' => round( $total_discount_all, 2 ),
				'total_net_revenue'    => round( $total_revenue_all, 2 ),
				'estimated_net_profit' => round( $total_profit_all, 2 ),
			),
			'presets'     => self::PRESETS,
		);
	}

	/**
	 * Create or update a WooCommerce coupon via official `WC_Coupon` CRUD.
	 *
	 * @param int|null             $coupon_id Null to create, positive int to update.
	 * @param array<string, mixed> $payload   Request payload.
	 * @return array<string, mixed>|\WP_Error
	 */
	public function save_coupon( ?int $coupon_id, array $payload ): array|\WP_Error {
		$is_update = null !== $coupon_id && $coupon_id > 0;

		if ( $is_update ) {
			$post = get_post( $coupon_id );
			if ( ! $post || 'shop_coupon' !== $post->post_type ) {
				return new \WP_Error(
					'aka_coupon_not_found',
					__( 'کد تخفیف مورد نظر یافت نشد.', 'aka-woopanel' ),
					array( 'status' => 404 )
				);
			}
			$coupon = new \WC_Coupon( $coupon_id );
		} else {
			$coupon = new \WC_Coupon();
		}

		$preset = sanitize_key( (string) ( $payload['preset'] ?? '' ) );
		if ( '' !== $preset && isset( self::PRESETS[ $preset ] ) ) {
			$preset_defaults = self::PRESETS[ $preset ];
			if ( ! $is_update ) {
				$payload = array_merge( $preset_defaults, $payload );
			}
			$coupon->update_meta_data( self::PRESET_META_KEY, $preset );
		} elseif ( array_key_exists( 'preset', $payload ) ) {
			$coupon->update_meta_data( self::PRESET_META_KEY, '' );
		}

		if ( isset( $payload['code'] ) ) {
			$clean_code = wc_format_coupon_code( sanitize_text_field( (string) $payload['code'] ) );
			if ( '' === $clean_code ) {
				return new \WP_Error(
					'aka_invalid_coupon_code',
					__( 'کد تخفیف نمی‌تواند خالی باشد.', 'aka-woopanel' ),
					array( 'status' => 400 )
				);
			}

			$existing_id = wc_get_coupon_id_by_code( $clean_code );
			if ( $existing_id > 0 && $existing_id !== (int) $coupon->get_id() ) {
				return new \WP_Error(
					'aka_duplicate_coupon_code',
					__( 'این کد تخفیف قبلاً در فروشگاه ثبت شده است.', 'aka-woopanel' ),
					array( 'status' => 409 )
				);
			}

			$coupon->set_code( $clean_code );
		} elseif ( ! $is_update ) {
			return new \WP_Error(
				'aka_missing_coupon_code',
				__( 'ارسال کد تخفیف (code) برای ایجاد الزامی است.', 'aka-woopanel' ),
				array( 'status' => 400 )
			);
		}

		if ( array_key_exists( 'description', $payload ) ) {
			$coupon->set_description( sanitize_textarea_field( (string) $payload['description'] ) );
		}

		if ( isset( $payload['discount_type'] ) ) {
			$discount_type = sanitize_key( (string) $payload['discount_type'] );
			if ( ! in_array( $discount_type, array( 'percent', 'fixed_cart', 'fixed_product' ), true ) ) {
				return new \WP_Error(
					'aka_invalid_discount_type',
					__( 'نوع تخفیف نامعتبر است. مقادیر مجاز: percent, fixed_cart, fixed_product', 'aka-woopanel' ),
					array( 'status' => 400 )
				);
			}
			$coupon->set_discount_type( $discount_type );
		}

		if ( array_key_exists( 'amount', $payload ) ) {
			$raw_amount = $this->jalali->to_english_digits( (string) $payload['amount'] );
			$amount     = max( 0.0, (float) wc_format_decimal( $raw_amount ) );
			if ( 'percent' === $coupon->get_discount_type() && $amount > 100.0 ) {
				$amount = 100.0;
			}
			$coupon->set_amount( $amount );
		}

		if ( array_key_exists( 'free_shipping', $payload ) ) {
			$coupon->set_free_shipping( (bool) $payload['free_shipping'] );
		}

		if ( array_key_exists( 'individual_use', $payload ) ) {
			$coupon->set_individual_use( (bool) $payload['individual_use'] );
		}

		if ( array_key_exists( 'exclude_sale_items', $payload ) ) {
			$coupon->set_exclude_sale_items( (bool) $payload['exclude_sale_items'] );
		}

		if ( array_key_exists( 'minimum_amount', $payload ) ) {
			$min_raw = trim( $this->jalali->to_english_digits( (string) $payload['minimum_amount'] ) );
			$coupon->set_minimum_amount( '' === $min_raw ? '' : wc_format_decimal( $min_raw ) );
		}

		if ( array_key_exists( 'maximum_amount', $payload ) ) {
			$max_raw = trim( $this->jalali->to_english_digits( (string) $payload['maximum_amount'] ) );
			$coupon->set_maximum_amount( '' === $max_raw ? '' : wc_format_decimal( $max_raw ) );
		}

		if ( array_key_exists( 'usage_limit', $payload ) ) {
			$coupon->set_usage_limit( max( 0, absint( $payload['usage_limit'] ) ) );
		}

		if ( array_key_exists( 'usage_limit_per_user', $payload ) ) {
			$coupon->set_usage_limit_per_user( max( 0, absint( $payload['usage_limit_per_user'] ) ) );
		}

		if ( array_key_exists( 'product_ids', $payload ) && is_array( $payload['product_ids'] ) ) {
			$coupon->set_product_ids( array_values( array_filter( array_map( 'absint', $payload['product_ids'] ) ) ) );
		}

		if ( array_key_exists( 'excluded_product_ids', $payload ) && is_array( $payload['excluded_product_ids'] ) ) {
			$coupon->set_excluded_product_ids( array_values( array_filter( array_map( 'absint', $payload['excluded_product_ids'] ) ) ) );
		}

		if ( array_key_exists( 'product_categories', $payload ) && is_array( $payload['product_categories'] ) ) {
			$coupon->set_product_categories( array_values( array_filter( array_map( 'absint', $payload['product_categories'] ) ) ) );
		}

		if ( array_key_exists( 'excluded_product_categories', $payload ) && is_array( $payload['excluded_product_categories'] ) ) {
			$coupon->set_excluded_product_categories( array_values( array_filter( array_map( 'absint', $payload['excluded_product_categories'] ) ) ) );
		}

		if ( array_key_exists( 'date_expires', $payload ) ) {
			$parsed_expiry = $this->parse_expiry_date( (string) $payload['date_expires'] );
			if ( is_wp_error( $parsed_expiry ) ) {
				return $parsed_expiry;
			}
			$coupon->set_date_expires( $parsed_expiry );
		}

		$saved_id = $coupon->save();

		if ( isset( $payload['status'] ) ) {
			$post_status = sanitize_key( (string) $payload['status'] );
			if ( in_array( $post_status, array( 'publish', 'draft', 'pending', 'private' ), true ) ) {
				wp_update_post(
					array(
						'ID'          => $saved_id,
						'post_status' => $post_status,
					)
				);
			}
		}

		$this->cache->invalidate_analytics();

		$refreshed     = new \WC_Coupon( $saved_id );
		$metrics_index = $this->compute_coupon_financial_metrics();

		return $this->serialize_coupon( $refreshed, $metrics_index, (int) current_time( 'timestamp' ) );
	}

	/**
	 * Delete or trash a WooCommerce coupon.
	 *
	 * @return array<string, mixed>|\WP_Error
	 */
	public function delete_coupon( int $coupon_id, bool $force = false ): array|\WP_Error {
		$post = get_post( $coupon_id );
		if ( ! $post || 'shop_coupon' !== $post->post_type ) {
			return new \WP_Error(
				'aka_coupon_not_found',
				__( 'کد تخفیف مورد نظر برای حذف یافت نشد.', 'aka-woopanel' ),
				array( 'status' => 404 )
			);
		}

		$coupon = new \WC_Coupon( $coupon_id );
		$code   = $coupon->get_code();
		$coupon->delete( $force );

		$this->cache->invalidate_analytics();

		return array(
			'deleted'   => true,
			'force'     => $force,
			'coupon_id' => $coupon_id,
			'code'      => $code,
		);
	}

	/**
	 * Parse ISO (`YYYY-MM-DD`) or Jalali (`1405/03/25` or Persian digits) expiry date into UTC/ISO string.
	 *
	 * @return string|null|\WP_Error
	 */
	private function parse_expiry_date( string $raw ): string|null|\WP_Error {
		$clean = trim( $this->jalali->to_english_digits( $raw ) );
		if ( '' === $clean ) {
			return null;
		}

		// Jalali date format: 13xx/mm/dd or 14xx/mm/dd (slash or dash).
		if ( preg_match( '/^(1[34]\d{2})[\/\-](\d{1,2})[\/\-](\d{1,2})$/', $clean, $m ) ) {
			$jy = (int) $m[1];
			$jm = (int) $m[2];
			$jd = (int) $m[3];
			if ( $jm < 1 || $jm > 12 || $jd < 1 || $jd > 31 ) {
				return new \WP_Error(
					'aka_invalid_expiry_date',
					__( 'تاریخ انقضای شمسی نامعتبر است.', 'aka-woopanel' ),
					array( 'status' => 400 )
				);
			}
			list( $gy, $gm, $gd ) = $this->jalali->jalali_to_gregorian( $jy, $jm, $jd );
			return sprintf( '%04d-%02d-%02d 23:59:59', $gy, $gm, $gd );
		}

		// ISO date or datetime string.
		$ts = strtotime( $clean );
		if ( false === $ts ) {
			return new \WP_Error(
				'aka_invalid_expiry_date',
				__( 'فرمت تاریخ انقضا نامعتبر است (مثال: 2026-12-31 یا 1405/10/10).', 'aka-woopanel' ),
				array( 'status' => 400 )
			);
		}

		if ( preg_match( '/^\d{4}-\d{2}-\d{2}$/', $clean ) ) {
			return $clean . ' 23:59:59';
		}

		return gmdate( 'Y-m-d H:i:s', $ts );
	}

	/**
	 * Compute HPOS-safe financial metrics per coupon code across paid orders.
	 *
	 * @return array<string, array{orders_count: int, total_discount_given: float, total_net_revenue: float, estimated_net_profit: float}>
	 */
	private function compute_coupon_financial_metrics(): array {
		$settings    = Plugin::get_settings();
		$deduct_fees = (bool) ( $settings['deduct_gateway_fees'] ?? true );

		$orders = wc_get_orders(
			array(
				'type'   => 'shop_order',
				'status' => array( 'wc-processing', 'wc-completed', 'wc-on-hold' ),
				'limit'  => -1,
				'return' => 'objects',
			)
		);

		/** @var array<string, array{orders_count: int, total_discount_given: float, total_net_revenue: float, estimated_net_profit: float}> $index */
		$index = array();
		/** @var array<int, float> $cost_memo */
		$cost_memo = array();

		foreach ( $orders as $order ) {
			if ( ! $order instanceof \WC_Order ) {
				continue;
			}

			$coupon_items = $order->get_items( 'coupon' );
			if ( empty( $coupon_items ) ) {
				continue;
			}

			$order_total    = (float) $order->get_total();
			$order_refunded = (float) $order->get_total_refunded();
			$order_tax      = (float) $order->get_total_tax() - (float) $order->get_total_tax_refunded();
			$order_shipping = (float) $order->get_shipping_total() - (float) $order->get_total_shipping_refunded();
			$order_gross    = max( 0.0, $order_total - $order_refunded );
			$order_net      = max( 0.0, $order_total - $order_refunded - $order_tax - $order_shipping );

			// Compute post-discount net profit of the order (`$item->get_total()` already reflects coupon discounts).
			$order_profit = 0.0;
			foreach ( $order->get_items( 'line_item' ) as $item ) {
				if ( ! $item instanceof \WC_Order_Item_Product ) {
					continue;
				}
				$refunded_qty = abs( (int) $order->get_qty_refunded_for_item( $item->get_id() ) );
				$net_qty      = max( 0, $item->get_quantity() - $refunded_qty );
				if ( $net_qty <= 0 ) {
					continue;
				}
				$item_net = max( 0.0, (float) $item->get_total() - (float) $order->get_total_refunded_for_item( $item->get_id() ) );
				$target   = $item->get_variation_id() > 0 ? $item->get_variation_id() : $item->get_product_id();
				$cost     = $this->resolve_unit_cost( $target, $item->get_product_id(), $cost_memo );
				$order_profit += ( $item_net - ( $cost * $net_qty ) );
			}

			if ( $deduct_fees ) {
				$fee           = GatewayRegistry::calculate_fee( $order_gross, (string) $order->get_payment_method(), $settings, (string) $order->get_payment_method_title() );
				$order_profit -= $fee;
			}

			$coupon_count = max( 1, count( $coupon_items ) );
			foreach ( $coupon_items as $c_item ) {
				if ( ! $c_item instanceof \WC_Order_Item_Coupon ) {
					continue;
				}
				$code = wc_format_coupon_code( (string) $c_item->get_code() );
				if ( '' === $code ) {
					continue;
				}

				if ( ! isset( $index[ $code ] ) ) {
					$index[ $code ] = array(
						'orders_count'         => 0,
						'total_discount_given' => 0.0,
						'total_net_revenue'    => 0.0,
						'estimated_net_profit' => 0.0,
					);
				}

				$index[ $code ]['orders_count']         += 1;
				$index[ $code ]['total_discount_given'] += (float) $c_item->get_discount();
				$index[ $code ]['total_net_revenue']    += ( $order_net / $coupon_count );
				$index[ $code ]['estimated_net_profit'] += ( $order_profit / $coupon_count );
			}
		}

		return $index;
	}

	/**
	 * Resolve `_aka_cost_price` for a variation or parent product.
	 *
	 * @param array<int, float> $memo Request-scoped memoization.
	 */
	private function resolve_unit_cost( int $target_id, int $parent_id, array &$memo ): float {
		if ( isset( $memo[ $target_id ] ) ) {
			return $memo[ $target_id ];
		}

		$product = wc_get_product( $target_id );
		$raw     = $product ? $product->get_meta( AKA_WOOPANEL_COST_META_KEY, true ) : '';

		if ( '' === $raw && $target_id !== $parent_id && $parent_id > 0 ) {
			$parent = wc_get_product( $parent_id );
			$raw    = $parent ? $parent->get_meta( AKA_WOOPANEL_COST_META_KEY, true ) : '';
		}

		$memo[ $target_id ] = is_numeric( $raw ) ? max( 0.0, (float) $raw ) : 0.0;
		return $memo[ $target_id ];
	}

	/**
	 * Serialize a `WC_Coupon` with profitability analytics.
	 *
	 * @param array<string, array<string, float|int>> $metrics_index Financial metrics map keyed by coupon code.
	 * @return array<string, mixed>
	 */
	private function serialize_coupon( \WC_Coupon $coupon, array $metrics_index, int $now_ts ): array {
		$code        = wc_format_coupon_code( $coupon->get_code() );
		$metrics     = $metrics_index[ $code ] ?? array(
			'orders_count'         => 0,
			'total_discount_given' => 0.0,
			'total_net_revenue'    => 0.0,
			'estimated_net_profit' => 0.0,
		);
		$expires     = $coupon->get_date_expires();
		$is_expired  = $expires instanceof \WC_DateTime && $expires->getTimestamp() < $now_ts;
		$post_status = get_post_status( $coupon->get_id() ) ?: 'publish';
		$preset      = (string) $coupon->get_meta( self::PRESET_META_KEY, true );

		return array(
			'id'                          => $coupon->get_id(),
			'code'                        => $coupon->get_code(),
			'description'                 => $coupon->get_description(),
			'status'                      => $post_status,
			'preset'                      => $preset,
			'preset_label'                => self::PRESETS[ $preset ]['label'] ?? '',
			'discount_type'               => $coupon->get_discount_type(),
			'amount'                      => (float) $coupon->get_amount(),
			'free_shipping'               => $coupon->get_free_shipping(),
			'individual_use'              => $coupon->get_individual_use(),
			'exclude_sale_items'          => $coupon->get_exclude_sale_items(),
			'minimum_amount'              => '' === (string) $coupon->get_minimum_amount() ? null : (float) $coupon->get_minimum_amount(),
			'maximum_amount'              => '' === (string) $coupon->get_maximum_amount() ? null : (float) $coupon->get_maximum_amount(),
			'usage_count'                 => (int) $coupon->get_usage_count(),
			'usage_limit'                 => (int) $coupon->get_usage_limit(),
			'usage_limit_per_user'        => (int) $coupon->get_usage_limit_per_user(),
			'product_ids'                 => array_values( array_map( 'intval', $coupon->get_product_ids() ) ),
			'excluded_product_ids'        => array_values( array_map( 'intval', $coupon->get_excluded_product_ids() ) ),
			'product_categories'          => array_values( array_map( 'intval', $coupon->get_product_categories() ) ),
			'excluded_product_categories' => array_values( array_map( 'intval', $coupon->get_excluded_product_categories() ) ),
			'date_expires'                => $expires ? $expires->date( 'Y-m-d' ) : null,
			'jalali_expires'              => $expires ? $this->jalali->format_date( $expires ) : null,
			'is_expired'                  => $is_expired,
			'date_created'                => $coupon->get_date_created()?->date( 'c' ),
			'jalali_created'              => $this->jalali->format_date( $coupon->get_date_created(), true ),
			'attributed_orders_count'     => (int) $metrics['orders_count'],
			'total_discount_given'        => round( (float) $metrics['total_discount_given'], 2 ),
			'total_net_revenue'           => round( (float) $metrics['total_net_revenue'], 2 ),
			'estimated_net_profit'        => round( (float) $metrics['estimated_net_profit'], 2 ),
		);
	}
}

<?php
/**
 * HPOS-Compatible Analytics & Financial Reporting Service.
 *
 * Computes gross sales, net sales, calculated net profit (`_aka_cost_price`),
 * daily Jalali/ISO sales charts, top 5 selling products, low-stock alerts,
 * and 45-day dead-stock inventory strictly through WooCommerce CRUD APIs.
 *
 * @package AKA\WooPanel\Services
 */

declare(strict_types=1);

namespace AKA\WooPanel\Services;

use AKA\WooPanel\Plugin;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class AnalyticsService {

	private CacheService $cache;
	private JalaliService $jalali;

	/**
	 * Order statuses counted as realized revenue.
	 *
	 * @var array<int, string>
	 */
	private const PAID_STATUSES = array( 'processing', 'completed', 'on-hold' );

	/**
	 * Order statuses counted toward failed/cancelled rate.
	 *
	 * @var array<int, string>
	 */
	private const FAILED_STATUSES = array( 'cancelled', 'failed', 'refunded' );

	public function __construct( CacheService $cache, JalaliService $jalali ) {
		$this->cache  = $cache;
		$this->jalali = $jalali;
	}

	/**
	 * Build or retrieve cached analytics overview payload.
	 *
	 * @param string $start_date    ISO date YYYY-MM-DD.
	 * @param string $end_date      ISO date YYYY-MM-DD.
	 * @param string $period        Period preset (today, 7d, 30d, 90d, custom).
	 * @param bool   $bypass_cache  Skip transient read when explicitly requested.
	 * @param string $payment_group Payment category filter (all, bnpl, online, offline).
	 * @return array<string, mixed>
	 */
	public function get_overview(
		string $start_date = '',
		string $end_date = '',
		string $period = '30d',
		bool $bypass_cache = false,
		string $payment_group = 'all'
	): array {
		$clean_group = in_array( $payment_group, array( 'all', 'bnpl', 'online', 'offline' ), true ) ? $payment_group : 'all';
		list( $resolved_start, $resolved_end, $resolved_period ) = $this->resolve_date_range( $start_date, $end_date, $period );

		$cache_key = sprintf( 'analytics_overview_%s_%s_%s_%s', $resolved_start, $resolved_end, $resolved_period, $clean_group );

		if ( $bypass_cache ) {
			$data = $this->compute_overview( $resolved_start, $resolved_end, $resolved_period, $clean_group );
			return array_merge(
				$data,
				array(
					'cache' => array(
						'hit'     => false,
						'version' => $this->cache->get_version(),
					),
				)
			);
		}

		$cached = $this->cache->remember(
			$cache_key,
			fn(): array => $this->compute_overview( $resolved_start, $resolved_end, $resolved_period, $clean_group )
		);

		return array_merge(
			$cached['data'],
			array(
				'cache' => array(
					'hit'     => $cached['cache_hit'],
					'version' => $cached['cache_version'],
					'ttl'     => $cached['ttl'],
				),
			)
		);
	}

	/**
	 * Resolve ISO start/end dates from explicit values or period preset.
	 *
	 * @return array{0: string, 1: string, 2: string}
	 */
	private function resolve_date_range( string $start_date, string $end_date, string $period ): array {
		$now_ts = (int) current_time( 'timestamp' );
		$today  = gmdate( 'Y-m-d', $now_ts );

		$is_valid_start = (bool) preg_match( '/^\d{4}-\d{2}-\d{2}$/', $start_date );
		$is_valid_end   = (bool) preg_match( '/^\d{4}-\d{2}-\d{2}$/', $end_date );

		if ( $is_valid_start && $is_valid_end ) {
			if ( strtotime( $start_date ) > strtotime( $end_date ) ) {
				return array( $end_date, $start_date, 'custom' );
			}
			return array( $start_date, $end_date, '' !== $period ? $period : 'custom' );
		}

		$days_back = match ( $period ) {
			'today' => 0,
			'7d'    => 6,
			'90d'   => 89,
			default => 29,
		};

		$computed_start = gmdate( 'Y-m-d', $now_ts - ( $days_back * DAY_IN_SECONDS ) );

		return array( $computed_start, $today, $period ?: '30d' );
	}

	/**
	 * Execute full HPOS-compatible analytics computation.
	 *
	 * @return array<string, mixed>
	 */
	private function compute_overview( string $start_date, string $end_date, string $period, string $payment_group = 'all' ): array {
		$settings            = Plugin::get_settings();
		$low_stock_threshold = max( 0, (int) ( $settings['low_stock_threshold'] ?? 5 ) );
		$dead_stock_days     = max( 1, (int) ( $settings['dead_stock_days'] ?? 45 ) );
		$deduct_fees         = (bool) ( $settings['deduct_gateway_fees'] ?? true );

		// Pre-populate zero-filled daily chart map.
		$daily_map = $this->initialize_daily_chart_map( $start_date, $end_date );

		// Fetch all orders within range via official HPOS-compatible `wc_get_orders`.
		$orders = wc_get_orders(
			array(
				'type'         => 'shop_order',
				'status'       => array( 'wc-processing', 'wc-completed', 'wc-on-hold', 'wc-pending', 'wc-cancelled', 'wc-failed', 'wc-refunded' ),
				'date_created' => $start_date . '...' . $end_date . ' 23:59:59',
				'limit'        => -1,
				'return'       => 'objects',
			)
		);

		$gross_sales             = 0.0;
		$net_sales               = 0.0;
		$total_cost_of_goods     = 0.0;
		$gross_profit_before_fee = 0.0;
		$estimated_gateway_fees  = 0.0;
		$total_orders_count      = 0;
		$paid_orders_count       = 0;
		$failed_cancelled_count  = 0;

		$cash_online_total       = 0.0;
		$bnpl_total              = 0.0;
		$offline_total           = 0.0;
		$all_gateway_fees_total  = 0.0;

		/** @var array<string, array<string, mixed>> $gateway_breakdown_map */
		$gateway_breakdown_map = array();

		/** @var array<int, array<string, mixed>> $product_sales_index */
		$product_sales_index = array();

		/** @var array<int, float> $cost_memo */
		$cost_memo = array();

		$rma_total_orders     = 0;
		$rma_return_count     = 0;
		$rma_exchange_count   = 0;
		$rma_returned_qty     = 0;
		/** @var array<string, int> $rma_reasons_map */
		$rma_reasons_map      = array();
		/** @var array<int, array<string, mixed>> $rma_products_map */
		$rma_products_map     = array();

		foreach ( $orders as $order ) {
			if ( ! $order instanceof \WC_Order ) {
				continue;
			}

			$pm_id       = (string) $order->get_payment_method();
			$pm_title    = (string) $order->get_payment_method_title();
			$classified  = GatewayRegistry::classify( $pm_id, $pm_title );
			$pm_category = $classified['category'];

			$status      = $order->get_status();
			$matches_grp = 'all' === $payment_group || $pm_category === $payment_group;

			if ( $matches_grp ) {
				$total_orders_count++;

				// Track RMA statistics across all statuses (including refunded).
				$rma_meta = $order->get_meta( AKA_WOOPANEL_RMA_META_KEY, true );
				if ( is_array( $rma_meta ) && ! empty( $rma_meta ) ) {
					$rma_total_orders++;
					$events = is_array( $rma_meta['history'] ?? null ) ? $rma_meta['history'] : array( $rma_meta );
					foreach ( $events as $ev ) {
						if ( ! is_array( $ev ) ) {
							continue;
						}
						$ev_type   = (string) ( $ev['type'] ?? '' );
						$ev_reason = (string) ( $ev['reason'] ?? 'other' );
						if ( 'return' === $ev_type ) {
							$rma_return_count++;
						} elseif ( 'exchange' === $ev_type ) {
							$rma_exchange_count++;
						}
						$rma_reasons_map[ $ev_reason ] = ( $rma_reasons_map[ $ev_reason ] ?? 0 ) + 1;

						if ( is_array( $ev['items'] ?? null ) ) {
							foreach ( $ev['items'] as $r_item ) {
								if ( ! is_array( $r_item ) ) {
									continue;
								}
								$r_pid = absint( $r_item['product_id'] ?? 0 );
								$r_qty = max( 1, absint( $r_item['qty'] ?? 1 ) );
								$rma_returned_qty += $r_qty;
								if ( $r_pid <= 0 ) {
									continue;
								}
								if ( ! isset( $rma_products_map[ $r_pid ] ) ) {
									$rma_products_map[ $r_pid ] = array(
										'product_id'   => $r_pid,
										'name'         => (string) ( $r_item['name'] ?? '' ),
										'sku'          => (string) ( $r_item['sku'] ?? '' ),
										'returned_qty' => 0,
										'rma_count'    => 0,
									);
								}
								$rma_products_map[ $r_pid ]['returned_qty'] += $r_qty;
								$rma_products_map[ $r_pid ]['rma_count']    += 1;
							}
						}
					}
				}
			}

			if ( in_array( $status, self::FAILED_STATUSES, true ) ) {
				if ( $matches_grp ) {
					$failed_cancelled_count++;
				}
				continue;
			}

			if ( ! in_array( $status, self::PAID_STATUSES, true ) ) {
				continue;
			}

			$order_total    = (float) $order->get_total();
			$order_refunded = (float) $order->get_total_refunded();
			$order_tax      = (float) $order->get_total_tax() - (float) $order->get_total_tax_refunded();
			$order_shipping = (float) $order->get_shipping_total() - (float) $order->get_total_shipping_refunded();

			$order_gross = max( 0.0, $order_total - $order_refunded );
			$order_net   = max( 0.0, $order_total - $order_refunded - $order_tax - $order_shipping );

			$fee_percent = GatewayRegistry::resolve_fee_percent( $pm_id, $settings, $pm_title );
			$order_fee   = GatewayRegistry::calculate_fee( $order_gross, $pm_id, $settings, $pm_title );

			// Always accumulate full Cash vs BNPL breakdown across all paid orders in period.
			if ( GatewayRegistry::CATEGORY_BNPL === $pm_category ) {
				$bnpl_total += $order_gross;
			} elseif ( GatewayRegistry::CATEGORY_OFFLINE === $pm_category ) {
				$offline_total += $order_gross;
			} else {
				$cash_online_total += $order_gross;
			}
			$all_gateway_fees_total += $order_fee;

			$gw_key = '' !== $pm_id ? $pm_id : $classified['canonical_id'];
			if ( ! isset( $gateway_breakdown_map[ $gw_key ] ) ) {
				$gateway_breakdown_map[ $gw_key ] = array(
					'id'             => $gw_key,
					'canonical_id'   => $classified['canonical_id'],
					'title'          => '' !== $pm_title ? wp_strip_all_tags( $pm_title ) : $gw_key,
					'category'       => $pm_category,
					'category_label' => $classified['category_label'],
					'orders_count'   => 0,
					'gross_sales'    => 0.0,
					'fee_percent'    => $fee_percent,
					'estimated_fee'  => 0.0,
					'net_after_fee'  => 0.0,
				);
			}
			$gateway_breakdown_map[ $gw_key ]['orders_count']  += 1;
			$gateway_breakdown_map[ $gw_key ]['gross_sales']   += $order_gross;
			$gateway_breakdown_map[ $gw_key ]['estimated_fee'] += $order_fee;
			$gateway_breakdown_map[ $gw_key ]['net_after_fee'] += max( 0.0, $order_gross - $order_fee );

			if ( ! $matches_grp ) {
				continue;
			}

			$paid_orders_count++;

			$order_cogs   = 0.0;
			$order_profit = 0.0;

			foreach ( $order->get_items( 'line_item' ) as $item ) {
				if ( ! $item instanceof \WC_Order_Item_Product ) {
					continue;
				}

				$product_id   = $item->get_product_id();
				$variation_id = $item->get_variation_id();
				$target_id    = $variation_id > 0 ? $variation_id : $product_id;

				$refunded_qty = abs( (int) $order->get_qty_refunded_for_item( $item->get_id() ) );
				$net_qty      = max( 0, $item->get_quantity() - $refunded_qty );

				if ( $net_qty <= 0 ) {
					continue;
				}

				$item_refund_amt = (float) $order->get_total_refunded_for_item( $item->get_id() );
				$item_net_total  = max( 0.0, (float) $item->get_total() - $item_refund_amt );

				$unit_cost = $this->resolve_unit_cost_price( $target_id, $product_id, $cost_memo );
				$line_cogs = $unit_cost * $net_qty;
				$line_prof = $item_net_total - $line_cogs;

				$order_cogs   += $line_cogs;
				$order_profit += $line_prof;

				if ( ! isset( $product_sales_index[ $product_id ] ) ) {
					$parent_product                     = wc_get_product( $product_id );
					$product_sales_index[ $product_id ] = array(
						'product_id'     => $product_id,
						'name'           => $parent_product ? $parent_product->get_name() : $item->get_name(),
						'sku'            => $parent_product ? (string) $parent_product->get_sku() : '',
						'qty_sold'       => 0,
						'revenue'        => 0.0,
						'net_profit'     => 0.0,
						'stock_quantity' => $parent_product ? $parent_product->get_stock_quantity() : null,
					);
				}

				$product_sales_index[ $product_id ]['qty_sold']   += $net_qty;
				$product_sales_index[ $product_id ]['revenue']    += $item_net_total;
				$product_sales_index[ $product_id ]['net_profit'] += $line_prof;
			}

			$order_profit_final       = $deduct_fees ? ( $order_profit - $order_fee ) : $order_profit;
			$gross_sales             += $order_gross;
			$net_sales               += $order_net;
			$total_cost_of_goods     += $order_cogs;
			$gross_profit_before_fee += $order_profit;
			$estimated_gateway_fees  += $order_fee;

			$created = $order->get_date_created();
			if ( $created ) {
				$day_key = $created->date_i18n( 'Y-m-d' );
				if ( isset( $daily_map[ $day_key ] ) ) {
					$daily_map[ $day_key ]['gross_sales']  += $order_gross;
					$daily_map[ $day_key ]['net_sales']    += $order_net;
					$daily_map[ $day_key ]['net_profit']   += $order_profit_final;
					$daily_map[ $day_key ]['orders_count'] += 1;
				}
			}
		}

		$calculated_net_profit = $deduct_fees
			? ( $gross_profit_before_fee - $estimated_gateway_fees )
			: $gross_profit_before_fee;

		// Sort top 5 selling products by quantity sold, then revenue.
		$top_products = array_values( $product_sales_index );
		usort(
			$top_products,
			static function ( array $a, array $b ): int {
				if ( $b['qty_sold'] !== $a['qty_sold'] ) {
					return $b['qty_sold'] <=> $a['qty_sold'];
				}
				return $b['revenue'] <=> $a['revenue'];
			}
		);
		$top_5_products = array_slice( $top_products, 0, 5 );

		foreach ( $top_5_products as &$prod_row ) {
			$prod_row['revenue']    = round( (float) $prod_row['revenue'], 2 );
			$prod_row['net_profit'] = round( (float) $prod_row['net_profit'], 2 );
		}
		unset( $prod_row );

		$daily_chart = array_values(
			array_map(
				static function ( array $day ): array {
					$day['gross_sales'] = round( (float) $day['gross_sales'], 2 );
					$day['net_sales']   = round( (float) $day['net_sales'], 2 );
					$day['net_profit']  = round( (float) $day['net_profit'], 2 );
					return $day;
				},
				$daily_map
			)
		);

		$gateway_rows = array_values( $gateway_breakdown_map );
		usort(
			$gateway_rows,
			static fn( array $a, array $b ): int => $b['gross_sales'] <=> $a['gross_sales']
		);
		foreach ( $gateway_rows as &$gw_row ) {
			$gw_row['gross_sales']   = round( (float) $gw_row['gross_sales'], 2 );
			$gw_row['estimated_fee'] = round( (float) $gw_row['estimated_fee'], 2 );
			$gw_row['net_after_fee'] = round( (float) $gw_row['net_after_fee'], 2 );
		}
		unset( $gw_row );

		$failed_rate = $total_orders_count > 0
			? round( ( $failed_cancelled_count / $total_orders_count ) * 100, 2 )
			: 0.0;

		$profit_margin = $net_sales > 0
			? round( ( $calculated_net_profit / $net_sales ) * 100, 2 )
			: 0.0;

		$low_stock_items     = $this->get_low_stock_items( $low_stock_threshold );
		$dead_stock_products = $this->get_dead_stock_products( $dead_stock_days );

		$top_returned_products = array_values( $rma_products_map );
		usort(
			$top_returned_products,
			static fn( array $a, array $b ): int => $b['returned_qty'] <=> $a['returned_qty']
		);
		$top_returned_products = array_slice( $top_returned_products, 0, 5 );

		$rma_reasons_breakdown = array();
		foreach ( $rma_reasons_map as $reason_key => $reason_cnt ) {
			$rma_reasons_breakdown[] = array(
				'reason' => $reason_key,
				'label'  => OrderService::RMA_REASONS_FA[ $reason_key ] ?? $reason_key,
				'count'  => $reason_cnt,
			);
		}
		usort(
			$rma_reasons_breakdown,
			static fn( array $a, array $b ): int => $b['count'] <=> $a['count']
		);

		return array(
			'range'                 => array(
				'period'        => $period,
				'payment_group' => $payment_group,
				'start_date'    => $start_date,
				'end_date'      => $end_date,
				'start_jalali'  => $this->jalali->format_date( $start_date ),
				'end_jalali'    => $this->jalali->format_date( $end_date ),
			),
			'currency'              => array(
				'code'   => get_woocommerce_currency(),
				'symbol' => html_entity_decode( get_woocommerce_currency_symbol(), ENT_QUOTES, 'UTF-8' ),
			),
			'summary'               => array(
				'gross_sales'              => round( $gross_sales, 2 ),
				'net_sales'                => round( $net_sales, 2 ),
				'total_cost_of_goods'      => round( $total_cost_of_goods, 2 ),
				'gross_profit_before_fees' => round( $gross_profit_before_fee, 2 ),
				'estimated_gateway_fees'   => round( $estimated_gateway_fees, 2 ),
				'deduct_gateway_fees'      => $deduct_fees,
				'calculated_net_profit'    => round( $calculated_net_profit, 2 ),
				'profit_margin_percent'    => $profit_margin,
				'total_orders_count'       => $total_orders_count,
				'paid_orders_count'        => $paid_orders_count,
				'failed_cancelled_count'   => $failed_cancelled_count,
				'failed_cancelled_rate'    => $failed_rate,
				'average_order_value'      => $paid_orders_count > 0 ? round( $net_sales / $paid_orders_count, 2 ) : 0.0,
			),
			'payment_breakdown'     => array(
				'cash_online_total'  => round( $cash_online_total, 2 ),
				'bnpl_total'         => round( $bnpl_total, 2 ),
				'offline_total'      => round( $offline_total, 2 ),
				'total_gateway_fees' => round( $all_gateway_fees_total, 2 ),
				'gateways'           => $gateway_rows,
			),
			'action_counts'         => array(
				'processing_orders'  => (int) wc_orders_count( 'processing' ),
				'on_hold_orders'     => (int) wc_orders_count( 'on-hold' ),
				'low_stock_count'    => count( $low_stock_items ),
				'missing_cost_count' => $this->count_products_missing_cost(),
				'dead_stock_count'   => count( $dead_stock_products ),
			),
			'daily_sales_chart'     => $daily_chart,
			'top_selling_products'  => $top_5_products,
			'low_stock_items'       => $low_stock_items,
			'dead_stock_products'   => $dead_stock_products,
			'rma_summary'           => array(
				'total_rma_orders'         => $rma_total_orders,
				'return_count'             => $rma_return_count,
				'exchange_count'           => $rma_exchange_count,
				'total_returned_items_qty' => $rma_returned_qty,
				'top_returned_products'    => $top_returned_products,
				'reasons_breakdown'        => $rma_reasons_breakdown,
			),
		);
	}

	/**
	 * Resolve unit cost price from variation meta `_aka_cost_price`, falling back to parent product.
	 *
	 * @param array<int, float> $memo Request-scoped memoization cache.
	 */
	private function resolve_unit_cost_price( int $target_id, int $parent_id, array &$memo ): float {
		if ( isset( $memo[ $target_id ] ) ) {
			return $memo[ $target_id ];
		}

		$product = wc_get_product( $target_id );
		$raw     = $product ? $product->get_meta( AKA_WOOPANEL_COST_META_KEY, true ) : '';

		if ( '' === $raw && $target_id !== $parent_id && $parent_id > 0 ) {
			$parent = wc_get_product( $parent_id );
			$raw    = $parent ? $parent->get_meta( AKA_WOOPANEL_COST_META_KEY, true ) : '';
		}

		$cost               = is_numeric( $raw ) ? max( 0.0, (float) $raw ) : 0.0;
		$memo[ $target_id ] = $cost;

		return $cost;
	}

	/**
	 * Generate a continuous date range array with Jalali equivalents.
	 *
	 * @return array<string, array<string, mixed>>
	 */
	private function initialize_daily_chart_map( string $start_date, string $end_date ): array {
		$map     = array();
		$current = strtotime( $start_date );
		$end_ts  = strtotime( $end_date );

		if ( false === $current || false === $end_ts ) {
			return $map;
		}

		$guard = 0;
		while ( $current <= $end_ts && $guard < 366 ) {
			$iso         = gmdate( 'Y-m-d', $current );
			$map[ $iso ] = array(
				'date'         => $iso,
				'jalali_date'  => $this->jalali->format_date( $iso ),
				'gross_sales'  => 0.0,
				'net_sales'    => 0.0,
				'net_profit'   => 0.0,
				'orders_count' => 0,
			);
			$current += DAY_IN_SECONDS;
			$guard++;
		}

		return $map;
	}

	/**
	 * Fetch published simple products & variations whose managed stock is at or below threshold.
	 *
	 * @return array<int, array<string, mixed>>
	 */
	private function get_low_stock_items( int $threshold ): array {
		$products = wc_get_products(
			array(
				'status' => 'publish',
				'type'   => array( 'simple', 'variation' ),
				'limit'  => -1,
				'return' => 'objects',
			)
		);

		$low_stock = array();

		foreach ( $products as $product ) {
			if ( ! $product instanceof \WC_Product || ! $product->managing_stock() ) {
				continue;
			}

			$qty = $product->get_stock_quantity();
			if ( null === $qty || $qty > $threshold ) {
				continue;
			}

			$low_stock[] = array(
				'product_id'     => $product->get_id(),
				'parent_id'      => $product->get_parent_id(),
				'name'           => $product->get_name(),
				'sku'            => (string) $product->get_sku(),
				'type'           => $product->get_type(),
				'stock_quantity' => (int) $qty,
				'stock_status'   => $product->get_stock_status(),
				'threshold'      => $threshold,
			);
		}

		usort(
			$low_stock,
			static fn( array $a, array $b ): int => $a['stock_quantity'] <=> $b['stock_quantity']
		);

		return array_slice( $low_stock, 0, 25 );
	}

	/**
	 * Identify dead-stock products (stock > 0 and 0 sales in the last N days, default 45).
	 *
	 * @return array<int, array<string, mixed>>
	 */
	private function get_dead_stock_products( int $days = 45 ): array {
		$cutoff_date = gmdate( 'Y-m-d', (int) current_time( 'timestamp' ) - ( $days * DAY_IN_SECONDS ) );

		// Collect all product & variation IDs sold during the last N days via HPOS-safe wc_get_orders.
		$recent_orders = wc_get_orders(
			array(
				'type'         => 'shop_order',
				'status'       => array( 'wc-processing', 'wc-completed', 'wc-on-hold' ),
				'date_created' => '>=' . $cutoff_date,
				'limit'        => -1,
				'return'       => 'objects',
			)
		);

		$sold_ids = array();
		foreach ( $recent_orders as $order ) {
			if ( ! $order instanceof \WC_Order ) {
				continue;
			}
			foreach ( $order->get_items( 'line_item' ) as $item ) {
				if ( ! $item instanceof \WC_Order_Item_Product ) {
					continue;
				}
				if ( $item->get_product_id() > 0 ) {
					$sold_ids[ $item->get_product_id() ] = true;
				}
				if ( $item->get_variation_id() > 0 ) {
					$sold_ids[ $item->get_variation_id() ] = true;
				}
			}
		}

		$catalog = wc_get_products(
			array(
				'status' => 'publish',
				'type'   => array( 'simple', 'variable' ),
				'limit'  => -1,
				'return' => 'objects',
			)
		);

		$dead_stock = array();
		foreach ( $catalog as $product ) {
			if ( ! $product instanceof \WC_Product ) {
				continue;
			}

			$pid = $product->get_id();
			if ( isset( $sold_ids[ $pid ] ) ) {
				continue;
			}

			$total_stock = $this->calculate_effective_stock( $product );
			if ( $total_stock <= 0 ) {
				continue;
			}

			$cost_price      = (float) $product->get_meta( AKA_WOOPANEL_COST_META_KEY, true );
			$regular_price   = (float) $product->get_regular_price();
			$locked_capital  = $cost_price > 0 ? $cost_price * $total_stock : $regular_price * $total_stock;

			$dead_stock[] = array(
				'product_id'         => $pid,
				'name'               => $product->get_name(),
				'sku'                => (string) $product->get_sku(),
				'type'               => $product->get_type(),
				'stock_quantity'     => $total_stock,
				'regular_price'      => $regular_price,
				'_aka_cost_price'    => $cost_price,
				'locked_capital'     => round( $locked_capital, 2 ),
				'days_without_sales' => $days,
			);
		}

		usort(
			$dead_stock,
			static fn( array $a, array $b ): int => $b['locked_capital'] <=> $a['locked_capital']
		);

		return array_slice( $dead_stock, 0, 25 );
	}

	/**
	 * Calculate total available stock across simple or variable product children.
	 */
	private function calculate_effective_stock( \WC_Product $product ): int {
		if ( $product->is_type( 'variable' ) ) {
			$sum = 0;
			foreach ( $product->get_children() as $child_id ) {
				$variation = wc_get_product( $child_id );
				if ( $variation && $variation->managing_stock() ) {
					$sum += max( 0, (int) $variation->get_stock_quantity() );
				}
			}
			return $sum;
		}

		if ( $product->managing_stock() ) {
			return max( 0, (int) $product->get_stock_quantity() );
		}

		return 'instock' === $product->get_stock_status() ? 1 : 0;
	}

	/**
	 * Count published products that do not yet have `_aka_cost_price` set.
	 */
	private function count_products_missing_cost(): int {
		$results = wc_get_products(
			array(
				'status'     => array( 'publish', 'draft' ),
				'type'       => array( 'simple', 'variable' ),
				'limit'      => 1,
				'paginate'   => true,
				'return'     => 'ids',
				'meta_query' => array(
					'relation' => 'OR',
					array(
						'key'     => AKA_WOOPANEL_COST_META_KEY,
						'compare' => 'NOT EXISTS',
					),
					array(
						'key'     => AKA_WOOPANEL_COST_META_KEY,
						'value'   => array( '', '0' ),
						'compare' => 'IN',
					),
				),
			)
		);

		return is_object( $results ) && isset( $results->total ) ? (int) $results->total : 0;
	}
}

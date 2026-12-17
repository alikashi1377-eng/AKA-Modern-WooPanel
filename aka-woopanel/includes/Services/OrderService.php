<?php
/**
 * HPOS-Compatible Order Management, CRM Badges & Persian Print Data Service.
 *
 * Uses `wc_get_orders()` and `wc_get_order()` exclusively so it works seamlessly
 * with both HPOS (`wc_orders`) and legacy CPT order storage.
 *
 * @package AKA\WooPanel\Services
 */

declare(strict_types=1);

namespace AKA\WooPanel\Services;

use AKA\WooPanel\Plugin;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class OrderService {

	private CacheService $cache;
	private JalaliService $jalali;

	/**
	 * Supported WooCommerce order status tabs.
	 *
	 * @var array<int, string>
	 */
	public const STATUS_TABS = array(
		'processing',
		'on-hold',
		'pending',
		'completed',
		'cancelled',
		'refunded',
	);

	/**
	 * Persian display labels for order statuses.
	 *
	 * @var array<string, string>
	 */
	private const STATUS_LABELS_FA = array(
		'processing' => 'در حال انجام',
		'on-hold'    => 'در انتظار بررسی',
		'pending'    => 'در انتظار پرداخت',
		'completed'  => 'تکمیل شده',
		'cancelled'  => 'لغو شده',
		'refunded'   => 'مسترد شده',
		'failed'     => 'ناموفق',
	);

	/**
	 * Persian display labels for RMA reasons.
	 *
	 * @var array<string, string>
	 */
	public const RMA_REASONS_FA = array(
		'size_mismatch' => 'عدم تناسب سایز / اندازه',
		'damaged'       => 'آسیب‌دیدگی یا خرابی کالا',
		'wrong_item'    => 'ارسال کالای اشتباه',
		'changed_mind'  => 'انصراف مشتری از خرید',
		'other'         => 'سایر دلایل',
	);

	/**
	 * Persian display labels for RMA request types.
	 *
	 * @var array<string, string>
	 */
	public const RMA_TYPES_FA = array(
		'return'   => 'مرجوعی کالا',
		'exchange' => 'تعویض کالا',
	);

	public function __construct( CacheService $cache, JalaliService $jalali ) {
		$this->cache  = $cache;
		$this->jalali = $jalali;
	}

	/**
	 * Paginated orders list with status tabs, search by order ID/name/phone,
	 * and per-customer CRM Badge counts.
	 *
	 * @param array<string, mixed> $filters Query parameters.
	 * @return array<string, mixed>
	 */
	public function list_orders( array $filters ): array {
		$page           = max( 1, (int) ( $filters['page'] ?? 1 ) );
		$per_page       = min( 100, max( 1, (int) ( $filters['per_page'] ?? 20 ) ) );
		$status         = sanitize_key( (string) ( $filters['status'] ?? '' ) );
		$search         = trim( $this->jalali->to_english_digits( sanitize_text_field( (string) ( $filters['search'] ?? '' ) ) ) );
		$payment_group  = sanitize_key( (string) ( $filters['payment_group'] ?? '' ) );
		$payment_method = sanitize_key( (string) ( $filters['payment_method'] ?? '' ) );

		$has_payment_filter = ( '' !== $payment_group && 'all' !== $payment_group ) || '' !== $payment_method;

		$query_args = array(
			'type'     => 'shop_order',
			'paginate' => ! $has_payment_filter,
			'page'     => $page,
			'limit'    => $has_payment_filter ? -1 : $per_page,
			'orderby'  => 'date',
			'order'    => 'DESC',
		);

		if ( '' !== $status && 'all' !== $status && in_array( $status, self::STATUS_TABS, true ) ) {
			$query_args['status'] = array( 'wc-' . $status );
		} else {
			$query_args['status'] = array_map( static fn( string $s ): string => 'wc-' . $s, self::STATUS_TABS );
		}

		// Handle direct numeric Order ID search, phone search, or customer name search HPOS-safely.
		if ( '' !== $search ) {
			$numeric_search = ltrim( $search, '#' );
			if ( ctype_digit( $numeric_search ) && strlen( $numeric_search ) <= 9 ) {
				$direct_order = wc_get_order( (int) $numeric_search );
				if ( $direct_order instanceof \WC_Order ) {
					$crm_memo = array();
					return array(
						'items'         => array( $this->serialize_order_summary( $direct_order, $crm_memo ) ),
						'total'         => 1,
						'page'          => 1,
						'per_page'      => $per_page,
						'total_pages'   => 1,
						'status_counts' => $this->get_status_tab_counts(),
					);
				}
			}

			// Official WC_Order_Query `s` supports HPOS search across billing name, email, phone & address.
			$query_args['s'] = $search;
		}

		$settings = Plugin::get_settings();
		/** @var array<string, array<string, mixed>> $crm_memo */
		$crm_memo = array();

		if ( $has_payment_filter ) {
			/** @var array<int, \WC_Order> $all_orders */
			$all_orders = wc_get_orders( $query_args );
			$filtered   = array();

			foreach ( $all_orders as $order ) {
				if ( ! $order instanceof \WC_Order ) {
					continue;
				}
				$pm_id      = (string) $order->get_payment_method();
				$pm_title   = (string) $order->get_payment_method_title();
				$classified = GatewayRegistry::classify( $pm_id, $pm_title );

				if ( '' !== $payment_group && 'all' !== $payment_group && $classified['category'] !== $payment_group ) {
					continue;
				}
				if ( '' !== $payment_method && $pm_id !== $payment_method && $classified['canonical_id'] !== $payment_method ) {
					continue;
				}
				$filtered[] = $order;
			}

			$total       = count( $filtered );
			$total_pages = max( 1, (int) ceil( $total / $per_page ) );
			$offset      = ( $page - 1 ) * $per_page;
			$slice       = array_slice( $filtered, $offset, $per_page );
			$items       = array();

			foreach ( $slice as $order ) {
				$items[] = $this->serialize_order_summary( $order, $crm_memo, $settings );
			}

			return array(
				'items'         => $items,
				'total'         => $total,
				'page'          => $page,
				'per_page'      => $per_page,
				'total_pages'   => $total_pages,
				'status_counts' => $this->get_status_tab_counts(),
			);
		}

		/** @var \stdClass $results */
		$results = wc_get_orders( $query_args );
		$items   = array();

		foreach ( $results->orders as $order ) {
			if ( $order instanceof \WC_Order ) {
				$items[] = $this->serialize_order_summary( $order, $crm_memo, $settings );
			}
		}

		return array(
			'items'         => $items,
			'total'         => (int) $results->total,
			'page'          => $page,
			'per_page'      => $per_page,
			'total_pages'   => (int) $results->max_num_pages,
			'status_counts' => $this->get_status_tab_counts(),
		);
	}

	/**
	 * Fetch complete order details, line items, addresses, payment info, notes, and CRM badge.
	 *
	 * @return array<string, mixed>|\WP_Error
	 */
	public function get_order_detail( int $order_id ): array|\WP_Error {
		$order = wc_get_order( $order_id );
		if ( ! $order instanceof \WC_Order ) {
			return new \WP_Error(
				'aka_order_not_found',
				__( 'سفارش مورد نظر یافت نشد.', 'aka-woopanel' ),
				array( 'status' => 404 )
			);
		}

		$crm_memo = array();
		$summary  = $this->serialize_order_summary( $order, $crm_memo );

		$line_items = array();
		foreach ( $order->get_items( 'line_item' ) as $item ) {
			if ( ! $item instanceof \WC_Order_Item_Product ) {
				continue;
			}

			$product   = $item->get_product();
			$unit_cost = $product ? (float) $product->get_meta( AKA_WOOPANEL_COST_META_KEY, true ) : 0.0;
			if ( $unit_cost <= 0 && $item->get_variation_id() > 0 ) {
				$parent    = wc_get_product( $item->get_product_id() );
				$unit_cost = $parent ? (float) $parent->get_meta( AKA_WOOPANEL_COST_META_KEY, true ) : 0.0;
			}

			$qty        = $item->get_quantity();
			$line_total = (float) $item->get_total();

			$line_items[] = array(
				'item_id'        => $item->get_id(),
				'product_id'     => $item->get_product_id(),
				'variation_id'   => $item->get_variation_id(),
				'name'           => $item->get_name(),
				'sku'            => $product ? (string) $product->get_sku() : '',
				'quantity'       => $qty,
				'unit_price'     => $qty > 0 ? round( (float) $item->get_subtotal() / $qty, 2 ) : 0.0,
				'subtotal'       => (float) $item->get_subtotal(),
				'total'          => $line_total,
				'tax'            => (float) $item->get_total_tax(),
				'unit_cost'      => $unit_cost,
				'estimated_profit' => round( $line_total - ( $unit_cost * $qty ), 2 ),
			);
		}

		$raw_notes = wc_get_order_notes( array( 'order_id' => $order_id ) );
		$notes     = array();
		foreach ( $raw_notes as $note ) {
			$notes[] = array(
				'id'            => (int) $note->id,
				'content'       => wp_strip_all_tags( (string) $note->content ),
				'author'        => (string) $note->added_by,
				'customer_note' => (bool) $note->customer_note,
				'date_created'  => $note->date_created?->date( 'c' ),
				'jalali_date'   => $this->jalali->format_date( $note->date_created, true ),
			);
		}

		return array_merge(
			$summary,
			array(
				'billing'              => $order->get_address( 'billing' ),
				'shipping'             => $order->get_address( 'shipping' ),
				'payment_method'       => $order->get_payment_method(),
				'payment_method_title' => $order->get_payment_method_title(),
				'transaction_id'       => $order->get_transaction_id(),
				'shipping_method'      => $order->get_shipping_method(),
				'subtotal'             => (float) $order->get_subtotal(),
				'discount_total'       => (float) $order->get_discount_total(),
				'shipping_total'       => (float) $order->get_shipping_total(),
				'tax_total'            => (float) $order->get_total_tax(),
				'total_refunded'       => (float) $order->get_total_refunded(),
				'customer_note'        => $order->get_customer_note(),
				'line_items'           => $line_items,
				'order_notes'          => $notes,
			)
		);
	}

	/**
	 * Fast 1-click order status transition with optional postal tracking code & SMS action hook.
	 *
	 * @return array<string, mixed>|\WP_Error
	 */
	public function update_status(
		int $order_id,
		string $new_status,
		?string $tracking_code = null,
		?string $note = null
	): array|\WP_Error {
		$order = wc_get_order( $order_id );
		if ( ! $order instanceof \WC_Order ) {
			return new \WP_Error(
				'aka_order_not_found',
				__( 'سفارش مورد نظر یافت نشد.', 'aka-woopanel' ),
				array( 'status' => 404 )
			);
		}

		$clean_status = str_replace( 'wc-', '', sanitize_key( $new_status ) );
		$allowed      = array_merge( self::STATUS_TABS, array( 'failed' ) );

		if ( '' !== $clean_status && ! in_array( $clean_status, $allowed, true ) ) {
			return new \WP_Error(
				'aka_invalid_order_status',
				__( 'وضعیت سفارش ارسال‌شده معتبر نیست.', 'aka-woopanel' ),
				array( 'status' => 400 )
			);
		}

		$previous_status   = $order->get_status();
		$tracking_attached = false;
		$clean_tracking    = '';

		if ( null !== $tracking_code && '' !== trim( $tracking_code ) ) {
			$clean_tracking = $this->jalali->to_english_digits( sanitize_text_field( trim( $tracking_code ) ) );
			$order->update_meta_data( AKA_WOOPANEL_TRACKING_META_KEY, $clean_tracking );
			$order->add_order_note(
				sprintf(
					/* translators: %s: postal tracking code */
					__( 'کد رهگیری پستی ثبت شد: %s', 'aka-woopanel' ),
					$clean_tracking
				),
				1,
				true
			);
			$tracking_attached = true;
		}

		if ( '' !== $clean_status && $clean_status !== $previous_status ) {
			$status_note = null !== $note && '' !== trim( $note )
				? sanitize_textarea_field( $note )
				: __( 'تغییر وضعیت از طریق AKA Modern WooPanel انجام شد.', 'aka-woopanel' );
			$order->update_status( $clean_status, $status_note, true );
		} else {
			$order->save();
		}

		if ( $tracking_attached ) {
			/**
			 * Fires when a postal tracking code is attached to an order via AKA Modern WooPanel.
			 * Third-party Iranian SMS plugins (Melipayamak, Kavenegar, IPPanel, FarazSMS) can hook here.
			 *
			 * @param int       $order_id       Order ID.
			 * @param string    $clean_tracking Sanitized tracking code.
			 * @param \WC_Order $order          Updated WooCommerce order object.
			 */
			do_action( 'aka_woopanel_tracking_added', $order_id, $clean_tracking, $order );
		}

		$this->cache->invalidate_analytics();

		return array(
			'order_id'          => $order_id,
			'previous_status'   => $previous_status,
			'status'            => $order->get_status(),
			'status_label'      => self::STATUS_LABELS_FA[ $order->get_status() ] ?? $order->get_status(),
			AKA_WOOPANEL_TRACKING_META_KEY => (string) $order->get_meta( AKA_WOOPANEL_TRACKING_META_KEY, true ),
			'tracking_hook_fired' => $tracking_attached,
			'updated_at'        => $order->get_date_modified()?->date( 'c' ),
		);
	}

	/**
	 * Build structured JSON payload for rendering a printable Persian invoice & Iranian Post shipping label.
	 *
	 * @return array<string, mixed>|\WP_Error
	 */
	public function get_print_data( int $order_id ): array|\WP_Error {
		$order = wc_get_order( $order_id );
		if ( ! $order instanceof \WC_Order ) {
			return new \WP_Error(
				'aka_order_not_found',
				__( 'سفارش برای دریافت اطلاعات چاپ یافت نشد.', 'aka-woopanel' ),
				array( 'status' => 404 )
			);
		}

		$settings = Plugin::get_settings();
		$sender   = is_array( $settings['sender'] ?? null ) ? $settings['sender'] : array();

		$recipient_name = trim( $order->get_shipping_first_name() . ' ' . $order->get_shipping_last_name() );
		if ( '' === $recipient_name ) {
			$recipient_name = trim( $order->get_billing_first_name() . ' ' . $order->get_billing_last_name() );
		}

		$dest_province = $order->get_shipping_state() ?: $order->get_billing_state();
		$dest_city     = $order->get_shipping_city() ?: $order->get_billing_city();
		$dest_address  = trim( ( $order->get_shipping_address_1() ?: $order->get_billing_address_1() ) . ' ' . ( $order->get_shipping_address_2() ?: $order->get_billing_address_2() ) );
		$dest_postcode = $order->get_shipping_postcode() ?: $order->get_billing_postcode();
		$dest_phone    = $order->get_shipping_phone() ?: $order->get_billing_phone();

		$invoice_items = array();
		$row_number    = 1;
		$total_weight  = 0.0;

		foreach ( $order->get_items( 'line_item' ) as $item ) {
			if ( ! $item instanceof \WC_Order_Item_Product ) {
				continue;
			}
			$product    = $item->get_product();
			$qty        = $item->get_quantity();
			$subtotal   = (float) $item->get_subtotal();
			$total      = (float) $item->get_total();
			$discount   = max( 0.0, $subtotal - $total );
			$unit_price = $qty > 0 ? round( $subtotal / $qty, 2 ) : 0.0;

			if ( $product && is_numeric( $product->get_weight() ) ) {
				$total_weight += (float) $product->get_weight() * $qty;
			}

			$invoice_items[] = array(
				'row'        => $row_number++,
				'product_id' => $item->get_product_id(),
				'sku'        => $product ? (string) $product->get_sku() : '',
				'name'       => $item->get_name(),
				'quantity'   => $qty,
				'unit_price' => $unit_price,
				'discount'   => round( $discount, 2 ),
				'tax'        => round( (float) $item->get_total_tax(), 2 ),
				'line_total' => round( $total + (float) $item->get_total_tax(), 2 ),
			);
		}

		$tracking_code = (string) $order->get_meta( AKA_WOOPANEL_TRACKING_META_KEY, true );
		$currency_sym  = html_entity_decode( get_woocommerce_currency_symbol( $order->get_currency() ), ENT_QUOTES, 'UTF-8' );

		return array(
			'order_id'      => $order->get_id(),
			'order_number'  => $order->get_order_number(),
			'invoice_no'    => 'AKA-' . $order->get_order_number(),
			'dates'         => array(
				'iso'          => $order->get_date_created()?->date( 'c' ),
				'jalali'       => $this->jalali->format_date( $order->get_date_created(), true ),
				'jalali_human' => $this->jalali->format_human_date( $order->get_date_created() ),
				'printed_at'   => $this->jalali->format_date( (int) current_time( 'timestamp' ), true ),
			),
			'currency'      => array(
				'code'   => $order->get_currency(),
				'symbol' => $currency_sym,
			),
			'sender'        => array(
				'store_name'    => (string) ( $sender['store_name'] ?? get_bloginfo( 'name' ) ),
				'province'      => (string) ( $sender['province'] ?? '' ),
				'city'          => (string) ( $sender['city'] ?? '' ),
				'address'       => (string) ( $sender['address'] ?? '' ),
				'postal_code'   => (string) ( $sender['postal_code'] ?? '' ),
				'phone'         => (string) ( $sender['phone'] ?? '' ),
				'economic_code' => (string) ( $sender['economic_code'] ?? '' ),
				'national_id'   => (string) ( $sender['national_id'] ?? '' ),
			),
			'recipient'     => array(
				'full_name'   => $recipient_name,
				'province'    => $dest_province,
				'city'        => $dest_city,
				'address'     => $dest_address,
				'postal_code' => $dest_postcode,
				'phone'       => $dest_phone,
				'email'       => $order->get_billing_email(),
			),
			'invoice'       => array(
				'items'          => $invoice_items,
				'subtotal'       => round( (float) $order->get_subtotal(), 2 ),
				'discount_total' => round( (float) $order->get_discount_total(), 2 ),
				'shipping_total' => round( (float) $order->get_shipping_total(), 2 ),
				'tax_total'      => round( (float) $order->get_total_tax(), 2 ),
				'grand_total'    => round( (float) $order->get_total(), 2 ),
				'payment_method' => $order->get_payment_method_title(),
				'is_paid'        => $order->is_paid(),
				'customer_note'  => $order->get_customer_note(),
			),
			'shipping_label' => array(
				'carrier'        => $order->get_shipping_method() ?: __( 'پست پیشتاز جمهوری اسلامی ایران', 'aka-woopanel' ),
				'tracking_code'  => $tracking_code,
				'barcode_value'  => '' !== $tracking_code ? $tracking_code : 'AKA' . str_pad( (string) $order->get_id(), 10, '0', STR_PAD_LEFT ),
				'package_weight' => round( $total_weight, 3 ),
				'weight_unit'    => (string) get_option( 'woocommerce_weight_unit', 'kg' ),
				'cod_amount'     => 'cod' === $order->get_payment_method() ? round( (float) $order->get_total(), 2 ) : 0.0,
				'items_count'    => $order->get_item_count(),
			),
		);
	}

	/**
	 * Process a 1-click Return or Exchange (RMA) on an order HPOS-safely.
	 *
	 * Saves `_aka_rma_data` order meta, adds a Persian order note, optionally restores
	 * stock via `wc_update_product_stock()`, and optionally transitions full returns to `refunded`.
	 *
	 * @param int                  $order_id Target WooCommerce order ID.
	 * @param array<string, mixed> $payload  RMA payload (`type`, `reason`, `notes`, `restock_items`, `items`, `mark_refunded`).
	 * @return array<string, mixed>|\WP_Error
	 */
	public function process_rma( int $order_id, array $payload ): array|\WP_Error {
		$order = wc_get_order( $order_id );
		if ( ! $order instanceof \WC_Order ) {
			return new \WP_Error(
				'aka_order_not_found',
				__( 'سفارش مورد نظر برای ثبت مرجوعی/تعویض یافت نشد.', 'aka-woopanel' ),
				array( 'status' => 404 )
			);
		}

		$type   = sanitize_key( (string) ( $payload['type'] ?? '' ) );
		$reason = sanitize_key( (string) ( $payload['reason'] ?? '' ) );

		if ( ! array_key_exists( $type, self::RMA_TYPES_FA ) ) {
			return new \WP_Error(
				'aka_invalid_rma_type',
				__( 'نوع درخواست RMA نامعتبر است. مقادیر مجاز: return, exchange', 'aka-woopanel' ),
				array( 'status' => 400 )
			);
		}

		if ( ! array_key_exists( $reason, self::RMA_REASONS_FA ) ) {
			return new \WP_Error(
				'aka_invalid_rma_reason',
				__( 'دلیل مرجوعی/تعویض نامعتبر است. مقادیر مجاز: size_mismatch, damaged, wrong_item, changed_mind, other', 'aka-woopanel' ),
				array( 'status' => 400 )
			);
		}

		$notes         = sanitize_textarea_field( (string) ( $payload['notes'] ?? '' ) );
		$restock_items = array_key_exists( 'restock_items', $payload ) ? (bool) $payload['restock_items'] : true;

		// Index order line items by item_id for strict validation.
		/** @var array<int, \WC_Order_Item_Product> $order_items_map */
		$order_items_map = array();
		$total_order_qty = 0;
		foreach ( $order->get_items( 'line_item' ) as $order_item ) {
			if ( $order_item instanceof \WC_Order_Item_Product ) {
				$order_items_map[ $order_item->get_id() ] = $order_item;
				$total_order_qty                          += max( 0, $order_item->get_quantity() );
			}
		}

		$requested_items = isset( $payload['items'] ) && is_array( $payload['items'] ) ? $payload['items'] : array();
		$processed_items = array();
		$restocked_qty   = 0;
		$returned_qty    = 0;

		if ( empty( $requested_items ) ) {
			foreach ( $order_items_map as $item_id => $order_item ) {
				$requested_items[] = array(
					'item_id' => $item_id,
					'qty'     => max( 1, $order_item->get_quantity() ),
				);
			}
		}

		foreach ( $requested_items as $entry ) {
			if ( ! is_array( $entry ) ) {
				continue;
			}
			$item_id = absint( $entry['item_id'] ?? 0 );
			$req_qty = max( 1, absint( $entry['qty'] ?? 1 ) );

			if ( ! isset( $order_items_map[ $item_id ] ) ) {
				continue;
			}

			$order_item = $order_items_map[ $item_id ];
			$clamped    = min( $req_qty, max( 1, $order_item->get_quantity() ) );
			$product    = $order_item->get_product();
			$restocked  = false;

			if ( $restock_items && $product instanceof \WC_Product && $product->managing_stock() ) {
				wc_update_product_stock( $product, $clamped, 'increase' );
				$restocked      = true;
				$restocked_qty += $clamped;
			}

			$returned_qty     += $clamped;
			$processed_items[] = array(
				'item_id'      => $item_id,
				'product_id'   => $order_item->get_product_id(),
				'variation_id' => $order_item->get_variation_id(),
				'name'         => $order_item->get_name(),
				'sku'          => $product ? (string) $product->get_sku() : '',
				'qty'          => $clamped,
				'restocked'    => $restocked,
			);
		}

		if ( empty( $processed_items ) ) {
			return new \WP_Error(
				'aka_invalid_rma_items',
				__( 'هیچ آیتم معتبری از این سفارش برای مرجوعی/تعویض انتخاب نشده است.', 'aka-woopanel' ),
				array( 'status' => 400 )
			);
		}

		$is_full_return = 'return' === $type && $total_order_qty > 0 && $returned_qty >= $total_order_qty;
		$mark_refunded  = array_key_exists( 'mark_refunded', $payload )
			? (bool) $payload['mark_refunded']
			: $is_full_return;

		$now_iso      = current_time( 'c' );
		$now_jalali   = $this->jalali->format_date( (int) current_time( 'timestamp' ), true );
		$current_user = wp_get_current_user();

		$existing_meta = $order->get_meta( AKA_WOOPANEL_RMA_META_KEY, true );
		$history       = is_array( $existing_meta ) && is_array( $existing_meta['history'] ?? null )
			? $existing_meta['history']
			: array();

		$event_entry = array(
			'type'                => $type,
			'type_label'          => self::RMA_TYPES_FA[ $type ],
			'reason'              => $reason,
			'reason_label'        => self::RMA_REASONS_FA[ $reason ],
			'notes'               => $notes,
			'restock_items'       => $restock_items,
			'restocked_total_qty' => $restocked_qty,
			'returned_total_qty'  => $returned_qty,
			'items'               => $processed_items,
			'mark_refunded'       => 'return' === $type && $mark_refunded,
			'processed_by'        => $current_user->ID,
			'processed_by_name'   => $current_user->display_name ?: '',
			'processed_at'        => $now_iso,
			'jalali_processed_at' => $now_jalali,
		);

		$history[] = $event_entry;

		$rma_meta            = $event_entry;
		$rma_meta['history'] = $history;

		$order->update_meta_data( AKA_WOOPANEL_RMA_META_KEY, $rma_meta );

		$note_parts = array(
			sprintf(
				/* translators: 1: RMA type label, 2: RMA reason label */
				__( 'ثبت %1$s از طریق AKA Modern WooPanel — دلیل: %2$s', 'aka-woopanel' ),
				self::RMA_TYPES_FA[ $type ],
				self::RMA_REASONS_FA[ $reason ]
			),
			sprintf(
				/* translators: %d: total returned/exchanged items qty */
				__( 'تعداد اقلام: %d', 'aka-woopanel' ),
				$returned_qty
			),
		);

		if ( $restock_items ) {
			$note_parts[] = sprintf(
				/* translators: %d: restocked quantity */
				__( 'موجودی بازگردانده‌شده به انبار: %d عدد', 'aka-woopanel' ),
				$restocked_qty
			);
		}
		if ( '' !== $notes ) {
			$note_parts[] = sprintf( __( 'توضیحات: %s', 'aka-woopanel' ), $notes );
		}

		$order_note_text = implode( ' | ', $note_parts );

		if ( 'return' === $type && $mark_refunded && 'refunded' !== $order->get_status() ) {
			$order->update_status( 'refunded', $order_note_text, true );
		} else {
			$order->add_order_note( $order_note_text, 0, true );
			$order->save();
		}

		$this->cache->invalidate_analytics();

		return array(
			'order_id'                  => $order_id,
			'status'                    => $order->get_status(),
			'status_label'              => self::STATUS_LABELS_FA[ $order->get_status() ] ?? $order->get_status(),
			AKA_WOOPANEL_RMA_META_KEY   => $rma_meta,
		);
	}

	/**
	 * Serialize an order row with Customer CRM Badge & Cash/BNPL payment classification.
	 *
	 * @param array<string, array<string, mixed>> $crm_memo Per-request CRM cache.
	 * @param array<string, mixed>|null           $settings Optional pre-fetched plugin settings.
	 * @return array<string, mixed>
	 */
	private function serialize_order_summary( \WC_Order $order, array &$crm_memo = array(), ?array $settings = null ): array {
		$status      = $order->get_status();
		$settings    = $settings ?? Plugin::get_settings();
		$pm_id       = (string) $order->get_payment_method();
		$pm_title    = (string) $order->get_payment_method_title();
		$classified  = GatewayRegistry::classify( $pm_id, $pm_title );
		$order_total = (float) $order->get_total();
		$fee_percent = GatewayRegistry::resolve_fee_percent( $pm_id, $settings, $pm_title );
		$raw_rma     = $order->get_meta( AKA_WOOPANEL_RMA_META_KEY, true );
		$rma_data    = is_array( $raw_rma ) && ! empty( $raw_rma ) ? $raw_rma : null;

		return array(
			'id'                           => $order->get_id(),
			'order_number'                 => $order->get_order_number(),
			'status'                       => $status,
			'status_label'                 => self::STATUS_LABELS_FA[ $status ] ?? $status,
			'total'                        => $order_total,
			'currency'                     => $order->get_currency(),
			'items_count'                  => $order->get_item_count(),
			'payment_method'               => $pm_id,
			'payment_method_title'         => $pm_title,
			'payment_category'             => $classified['category'],
			'payment_category_label'       => $classified['category_label'],
			'fee_percent'                  => $fee_percent,
			'estimated_gateway_fee'        => GatewayRegistry::calculate_fee( $order_total, $pm_id, $settings, $pm_title ),
			AKA_WOOPANEL_TRACKING_META_KEY => (string) $order->get_meta( AKA_WOOPANEL_TRACKING_META_KEY, true ),
			'has_rma'                      => null !== $rma_data,
			AKA_WOOPANEL_RMA_META_KEY      => $rma_data,
			'customer'                     => array(
				'user_id'   => $order->get_customer_id(),
				'full_name' => trim( $order->get_billing_first_name() . ' ' . $order->get_billing_last_name() ),
				'phone'     => $order->get_billing_phone(),
				'email'     => $order->get_billing_email(),
				'city'      => $order->get_billing_city(),
			),
			'crm_badge'                    => $this->compute_customer_crm_badge( $order, $crm_memo ),
			'date_created'                 => $order->get_date_created()?->date( 'c' ),
			'jalali_date'                  => $this->jalali->format_date( $order->get_date_created(), true ),
		);
	}

	/**
	 * Aggregate customer's historical completed vs cancelled/refunded orders HPOS-safely.
	 *
	 * @param array<string, array<string, mixed>> $memo Request-scoped memoization.
	 * @return array<string, mixed>
	 */
	private function compute_customer_crm_badge( \WC_Order $order, array &$memo ): array {
		$user_id = $order->get_customer_id();
		$email   = strtolower( trim( $order->get_billing_email() ) );
		$phone   = preg_replace( '/\s+/', '', $this->jalali->to_english_digits( $order->get_billing_phone() ) ) ?? '';

		$identity_key = $user_id > 0
			? 'u_' . $user_id
			: ( '' !== $phone ? 'p_' . $phone : ( '' !== $email ? 'e_' . $email : 'o_' . $order->get_id() ) );

		if ( isset( $memo[ $identity_key ] ) ) {
			return $memo[ $identity_key ];
		}

		$matched_ids = array();

		if ( $user_id > 0 ) {
			$by_user = wc_get_orders(
				array(
					'customer_id' => $user_id,
					'status'      => array( 'wc-completed', 'wc-cancelled', 'wc-refunded' ),
					'limit'       => -1,
					'return'      => 'ids',
				)
			);
			foreach ( $by_user as $oid ) {
				$matched_ids[ (int) $oid ] = true;
			}
		}

		if ( '' !== $email ) {
			$by_email = wc_get_orders(
				array(
					'billing_email' => $email,
					'status'        => array( 'wc-completed', 'wc-cancelled', 'wc-refunded' ),
					'limit'         => -1,
					'return'        => 'ids',
				)
			);
			foreach ( $by_email as $oid ) {
				$matched_ids[ (int) $oid ] = true;
			}
		}

		if ( '' !== $phone ) {
			$by_phone = wc_get_orders(
				array(
					'billing_phone' => $phone,
					'status'        => array( 'wc-completed', 'wc-cancelled', 'wc-refunded' ),
					'limit'         => -1,
					'return'        => 'ids',
				)
			);
			foreach ( $by_phone as $oid ) {
				$matched_ids[ (int) $oid ] = true;
			}
		}

		$completed_count          = 0;
		$cancelled_refunded_count = 0;
		$total_spent              = 0.0;

		foreach ( array_keys( $matched_ids ) as $oid ) {
			$hist = wc_get_order( $oid );
			if ( ! $hist instanceof \WC_Order ) {
				continue;
			}
			$st = $hist->get_status();
			if ( 'completed' === $st ) {
				$completed_count++;
				$total_spent += (float) $hist->get_total();
			} elseif ( 'cancelled' === $st || 'refunded' === $st ) {
				$cancelled_refunded_count++;
			}
		}

		$tier = match ( true ) {
			$completed_count >= 5 => 'vip',
			$completed_count >= 2 => 'returning',
			default               => 'new',
		};

		$risk_flag = $cancelled_refunded_count >= 2 && $cancelled_refunded_count >= $completed_count;

		$badge = array(
			'completed_orders_count'   => $completed_count,
			'cancelled_refunded_count' => $cancelled_refunded_count,
			'total_spent'              => round( $total_spent, 2 ),
			'loyalty_tier'             => $tier,
			'high_return_risk'         => $risk_flag,
		);

		$memo[ $identity_key ] = $badge;
		return $badge;
	}

	/**
	 * Count orders per status tab using HPOS-compatible `wc_orders_count()`.
	 *
	 * @return array<string, int>
	 */
	private function get_status_tab_counts(): array {
		$counts = array();
		foreach ( self::STATUS_TABS as $tab ) {
			$counts[ $tab ] = (int) wc_orders_count( $tab );
		}
		return $counts;
	}
}

<?php
/**
 * Abandoned Carts & Failed Order Recovery Service.
 *
 * Captures active WooCommerce carts into `{prefix}aka_abandoned_carts`, marks them
 * `recovered` when checkout completes, merges failed/pending HPOS orders for a unified
 * recovery inbox, and dispatches `aka_woopanel_send_recovery_sms` action hooks.
 *
 * @package AKA\WooPanel\Services
 */

declare(strict_types=1);

namespace AKA\WooPanel\Services;

use AKA\WooPanel\Database\AbandonedCartRepository;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class AbandonedCartService {

	private const ORDER_REMINDER_META_KEY = '_aka_recovery_reminder_count';

	private AbandonedCartRepository $repository;
	private JalaliService $jalali;

	public function __construct( AbandonedCartRepository $repository, JalaliService $jalali ) {
		$this->repository = $repository;
		$this->jalali     = $jalali;
	}

	/**
	 * Register WooCommerce cart & checkout lifecycle hooks.
	 */
	public function register_hooks(): void {
		add_action( 'woocommerce_add_to_cart', array( $this, 'capture_active_cart' ), 20 );
		add_action( 'woocommerce_cart_updated', array( $this, 'capture_active_cart' ), 20 );
		add_action( 'woocommerce_checkout_update_order_review', array( $this, 'capture_checkout_fields' ), 20, 1 );
		add_action( 'woocommerce_checkout_order_processed', array( $this, 'handle_order_processed' ), 20, 3 );
		add_action( 'woocommerce_order_status_processing', array( $this, 'handle_order_paid' ), 20, 1 );
		add_action( 'woocommerce_order_status_completed', array( $this, 'handle_order_paid' ), 20, 1 );
	}

	/**
	 * Capture current WooCommerce cart snapshot whenever items are added or updated.
	 */
	public function capture_active_cart(): void {
		if ( is_admin() && ! wp_doing_ajax() ) {
			return;
		}
		if ( ! function_exists( 'WC' ) || ! WC()->cart || ! WC()->session ) {
			return;
		}

		$session_key = $this->resolve_session_key();
		if ( '' === $session_key ) {
			return;
		}

		$cart_contents = WC()->cart->get_cart();
		if ( empty( $cart_contents ) ) {
			$this->repository->delete_by_session( $session_key );
			return;
		}

		$items = array();
		foreach ( $cart_contents as $cart_item ) {
			$product = $cart_item['data'] ?? null;
			if ( ! $product instanceof \WC_Product ) {
				continue;
			}
			$items[] = array(
				'product_id'   => (int) ( $cart_item['product_id'] ?? $product->get_id() ),
				'variation_id' => (int) ( $cart_item['variation_id'] ?? 0 ),
				'name'         => $product->get_name(),
				'quantity'     => (int) ( $cart_item['quantity'] ?? 1 ),
				'line_total'   => round( (float) ( $cart_item['line_total'] ?? 0.0 ), 2 ),
			);
		}

		if ( empty( $items ) ) {
			return;
		}

		$user_id       = get_current_user_id();
		$customer_name = '';
		$phone         = '';
		$email         = '';

		if ( WC()->customer ) {
			$customer_name = trim( WC()->customer->get_billing_first_name() . ' ' . WC()->customer->get_billing_last_name() );
			$phone         = (string) WC()->customer->get_billing_phone();
			$email         = (string) WC()->customer->get_billing_email();
		}

		if ( $user_id > 0 ) {
			$user = get_userdata( $user_id );
			if ( $user ) {
				if ( '' === $customer_name ) {
					$customer_name = (string) $user->display_name;
				}
				if ( '' === $email ) {
					$email = (string) $user->user_email;
				}
				if ( '' === $phone ) {
					$phone = (string) get_user_meta( $user_id, 'billing_phone', true );
				}
			}
		}

		$phone      = $this->jalali->to_english_digits( trim( $phone ) );
		$cart_total = (float) WC()->cart->get_total( 'edit' );
		if ( $cart_total <= 0 ) {
			$cart_total = (float) WC()->cart->get_subtotal();
		}

		$this->repository->upsert_cart(
			array(
				'session_key'     => $session_key,
				'user_id'         => $user_id,
				'customer_name'   => $customer_name,
				'phone'           => $phone,
				'email'           => $email,
				'cart_items_json' => wp_json_encode( $items, JSON_UNESCAPED_UNICODE ) ?: '[]',
				'cart_total'      => $cart_total,
				'status'          => 'abandoned',
			)
		);
	}

	/**
	 * Capture guest phone/email typed into the WooCommerce checkout form before payment.
	 */
	public function capture_checkout_fields( string $posted_data ): void {
		$parsed = array();
		parse_str( $posted_data, $parsed );

		if ( WC()->customer ) {
			if ( ! empty( $parsed['billing_phone'] ) ) {
				WC()->customer->set_billing_phone( sanitize_text_field( (string) $parsed['billing_phone'] ) );
			}
			if ( ! empty( $parsed['billing_email'] ) ) {
				WC()->customer->set_billing_email( sanitize_email( (string) $parsed['billing_email'] ) );
			}
			if ( ! empty( $parsed['billing_first_name'] ) ) {
				WC()->customer->set_billing_first_name( sanitize_text_field( (string) $parsed['billing_first_name'] ) );
			}
			if ( ! empty( $parsed['billing_last_name'] ) ) {
				WC()->customer->set_billing_last_name( sanitize_text_field( (string) $parsed['billing_last_name'] ) );
			}
		}

		$this->capture_active_cart();
	}

	/**
	 * Mark abandoned cart recovered when checkout creates a successful order.
	 *
	 * @param int                  $order_id    Order ID.
	 * @param array<string, mixed> $posted_data Checkout data.
	 * @param \WC_Order|null       $order       Created order.
	 */
	public function handle_order_processed( int $order_id, array $posted_data = array(), ?\WC_Order $order = null ): void {
		unset( $posted_data );
		$order = $order instanceof \WC_Order ? $order : wc_get_order( $order_id );
		if ( ! $order instanceof \WC_Order ) {
			return;
		}

		// Keep cart tracked if order immediately failed; mark recovered otherwise.
		if ( 'failed' === $order->get_status() ) {
			return;
		}

		$this->repository->mark_recovered(
			$this->resolve_session_key(),
			$order->get_customer_id(),
			$this->jalali->to_english_digits( trim( $order->get_billing_phone() ) ),
			trim( $order->get_billing_email() )
		);
	}

	/**
	 * Mark abandoned cart recovered once an order transitions to processing/completed.
	 */
	public function handle_order_paid( int $order_id ): void {
		$order = wc_get_order( $order_id );
		if ( ! $order instanceof \WC_Order ) {
			return;
		}

		$this->repository->mark_recovered(
			'',
			$order->get_customer_id(),
			$this->jalali->to_english_digits( trim( $order->get_billing_phone() ) ),
			trim( $order->get_billing_email() )
		);
	}

	/**
	 * Paginated list combining abandoned carts and failed/pending orders.
	 *
	 * @param array<string, mixed> $filters Query parameters.
	 * @return array<string, mixed>
	 */
	public function list_items( array $filters ): array {
		$page      = max( 1, (int) ( $filters['page'] ?? 1 ) );
		$per_page  = min( 100, max( 1, (int) ( $filters['per_page'] ?? 20 ) ) );
		$source    = sanitize_key( (string) ( $filters['source'] ?? 'all' ) );
		$status    = sanitize_key( (string) ( $filters['status'] ?? 'abandoned' ) );
		$search    = trim( $this->jalali->to_english_digits( sanitize_text_field( (string) ( $filters['search'] ?? '' ) ) ) );
		$has_phone = in_array( strtolower( (string) ( $filters['has_phone'] ?? '' ) ), array( '1', 'true', 'yes' ), true );

		$combined = array();

		// 1. Custom table abandoned carts.
		if ( in_array( $source, array( 'all', '', 'cart' ), true ) ) {
			$cart_rows = $this->repository->fetch_all(
				array(
					'status'    => $status,
					'search'    => $search,
					'has_phone' => $has_phone,
				)
			);

			foreach ( $cart_rows as $row ) {
				$decoded_items = json_decode( (string) ( $row['cart_items_json'] ?? '[]' ), true );
				$items_list    = is_array( $decoded_items ) ? $decoded_items : array();
				$items_count   = 0;
				foreach ( $items_list as $ci ) {
					$items_count += max( 1, (int) ( $ci['quantity'] ?? 1 ) );
				}

				$combined[] = array(
					'id'                  => (int) $row['id'],
					'record_key'          => 'cart_' . (int) $row['id'],
					'source'              => 'cart',
					'order_id'            => null,
					'session_key'         => (string) $row['session_key'],
					'user_id'             => (int) $row['user_id'],
					'customer_name'       => (string) $row['customer_name'],
					'phone'               => (string) $row['phone'],
					'email'               => (string) $row['email'],
					'items'               => $items_list,
					'items_count'         => $items_count,
					'items_summary'       => $this->build_items_summary( $items_list ),
					'cart_total'          => round( (float) $row['cart_total'], 2 ),
					'status'              => (string) $row['status'],
					'reminder_sent_count' => (int) $row['reminder_sent_count'],
					'updated_at'          => (string) $row['updated_at'],
					'jalali_updated_at'   => $this->jalali->format_date( (string) $row['updated_at'], true ),
					'_sort_ts'            => (int) strtotime( (string) $row['updated_at'] ),
				);
			}
		}

		// 2. Failed & Pending Payment HPOS orders (included when viewing abandoned or all).
		if ( in_array( $source, array( 'all', '', 'failed_order', 'pending_order' ), true ) && in_array( $status, array( 'all', 'abandoned', '' ), true ) ) {
			$wc_statuses = match ( $source ) {
				'failed_order'  => array( 'wc-failed' ),
				'pending_order' => array( 'wc-pending' ),
				default         => array( 'wc-failed', 'wc-pending' ),
			};

			$order_args = array(
				'type'    => 'shop_order',
				'status'  => $wc_statuses,
				'limit'   => 200,
				'orderby' => 'date',
				'order'   => 'DESC',
				'return'  => 'objects',
			);
			if ( '' !== $search ) {
				$order_args['s'] = $search;
			}

			$orders = wc_get_orders( $order_args );
			foreach ( $orders as $order ) {
				if ( ! $order instanceof \WC_Order ) {
					continue;
				}
				$phone = $this->jalali->to_english_digits( trim( $order->get_billing_phone() ) );
				if ( $has_phone && '' === $phone ) {
					continue;
				}

				$items_list = array();
				foreach ( $order->get_items( 'line_item' ) as $item ) {
					if ( ! $item instanceof \WC_Order_Item_Product ) {
						continue;
					}
					$items_list[] = array(
						'product_id'   => $item->get_product_id(),
						'variation_id' => $item->get_variation_id(),
						'name'         => $item->get_name(),
						'quantity'     => $item->get_quantity(),
						'line_total'   => round( (float) $item->get_total(), 2 ),
					);
				}

				$updated_dt  = $order->get_date_modified() ?: $order->get_date_created();
				$updated_iso = $updated_dt ? $updated_dt->date( 'c' ) : current_time( 'c' );
				$order_src   = 'failed' === $order->get_status() ? 'failed_order' : 'pending_order';

				$combined[] = array(
					'id'                  => $order->get_id(),
					'record_key'          => 'order_' . $order->get_id(),
					'source'              => $order_src,
					'order_id'            => $order->get_id(),
					'session_key'         => '',
					'user_id'             => $order->get_customer_id(),
					'customer_name'       => trim( $order->get_billing_first_name() . ' ' . $order->get_billing_last_name() ),
					'phone'               => $phone,
					'email'               => $order->get_billing_email(),
					'items'               => $items_list,
					'items_count'         => $order->get_item_count(),
					'items_summary'       => $this->build_items_summary( $items_list ),
					'cart_total'          => round( (float) $order->get_total(), 2 ),
					'status'              => 'abandoned',
					'order_status'        => $order->get_status(),
					'reminder_sent_count' => (int) $order->get_meta( self::ORDER_REMINDER_META_KEY, true ),
					'updated_at'          => $updated_iso,
					'jalali_updated_at'   => $this->jalali->format_date( $updated_dt, true ),
					'_sort_ts'            => $updated_dt ? $updated_dt->getTimestamp() : 0,
				);
			}
		}

		usort(
			$combined,
			static fn( array $a, array $b ): int => $b['_sort_ts'] <=> $a['_sort_ts']
		);

		$total_lost_value      = 0.0;
		$abandoned_carts_count = 0;
		$failed_orders_count   = 0;
		$with_phone_count      = 0;

		foreach ( $combined as &$entry ) {
			unset( $entry['_sort_ts'] );
			if ( 'abandoned' === $entry['status'] ) {
				$total_lost_value += (float) $entry['cart_total'];
			}
			if ( 'cart' === $entry['source'] ) {
				$abandoned_carts_count++;
			} else {
				$failed_orders_count++;
			}
			if ( '' !== $entry['phone'] ) {
				$with_phone_count++;
			}
		}
		unset( $entry );

		$total       = count( $combined );
		$total_pages = max( 1, (int) ceil( $total / $per_page ) );
		$offset      = ( $page - 1 ) * $per_page;

		return array(
			'items'       => array_slice( $combined, $offset, $per_page ),
			'total'       => $total,
			'page'        => $page,
			'per_page'    => $per_page,
			'total_pages' => $total_pages,
			'summary'     => array(
				'total_lost_value'             => round( $total_lost_value, 2 ),
				'abandoned_carts_count'        => $abandoned_carts_count,
				'failed_pending_orders_count'  => $failed_orders_count,
				'recoverable_with_phone_count' => $with_phone_count,
			),
		);
	}

	/**
	 * Increment reminder counter and fire `aka_woopanel_send_recovery_sms` hook.
	 *
	 * Accepts either numeric cart ID (`42`), `cart_42`, `order_1050`, or `source: 'order'` in body.
	 *
	 * @param string               $raw_id  Path ID parameter.
	 * @param array<string, mixed> $payload Optional request body (`source`, `coupon_code`, `message`).
	 * @return array<string, mixed>|\WP_Error
	 */
	public function send_reminder( string $raw_id, array $payload = array() ): array|\WP_Error {
		$source      = sanitize_key( (string) ( $payload['source'] ?? '' ) );
		$coupon_code = sanitize_text_field( (string) ( $payload['coupon_code'] ?? '' ) );
		$custom_msg  = sanitize_textarea_field( (string) ( $payload['message'] ?? '' ) );

		$is_order = 'order' === $source || 'failed_order' === $source || 'pending_order' === $source || str_starts_with( $raw_id, 'order_' );
		$numeric  = absint( preg_replace( '/[^0-9]/', '', $raw_id ) ?? '0' );

		if ( $numeric <= 0 ) {
			return new \WP_Error(
				'aka_invalid_cart_id',
				__( 'شناسه سبد خرید یا سفارش نامعتبر است.', 'aka-woopanel' ),
				array( 'status' => 400 )
			);
		}

		if ( $is_order ) {
			$order = wc_get_order( $numeric );
			if ( ! $order instanceof \WC_Order ) {
				return new \WP_Error(
					'aka_order_not_found',
					__( 'سفارش ناموفق/در انتظار پرداخت مورد نظر یافت نشد.', 'aka-woopanel' ),
					array( 'status' => 404 )
				);
			}

			$phone = $this->jalali->to_english_digits( trim( $order->get_billing_phone() ) );
			if ( '' === $phone ) {
				return new \WP_Error(
					'aka_missing_customer_phone',
					__( 'شماره موبایل مشتری برای ارسال پیامک یادآوری ثبت نشده است.', 'aka-woopanel' ),
					array( 'status' => 400 )
				);
			}

			$count = (int) $order->get_meta( self::ORDER_REMINDER_META_KEY, true ) + 1;
			$order->update_meta_data( self::ORDER_REMINDER_META_KEY, $count );
			$order->add_order_note(
				sprintf(
					/* translators: %d: reminder count */
					__( 'یادآوری بازیابی سفارش ناموفق/در انتظار پرداخت (نوبت %d) ارسال شد.', 'aka-woopanel' ),
					$count
				),
				0,
				true
			);
			$order->save();

			$items_list = array();
			foreach ( $order->get_items( 'line_item' ) as $item ) {
				if ( $item instanceof \WC_Order_Item_Product ) {
					$items_list[] = array(
						'product_id' => $item->get_product_id(),
						'name'       => $item->get_name(),
						'quantity'   => $item->get_quantity(),
						'line_total' => round( (float) $item->get_total(), 2 ),
					);
				}
			}

			$cart_data = array(
				'id'                  => $order->get_id(),
				'record_key'          => 'order_' . $order->get_id(),
				'source'              => 'failed' === $order->get_status() ? 'failed_order' : 'pending_order',
				'order_id'            => $order->get_id(),
				'customer_name'       => trim( $order->get_billing_first_name() . ' ' . $order->get_billing_last_name() ),
				'phone'               => $phone,
				'email'               => $order->get_billing_email(),
				'cart_total'          => round( (float) $order->get_total(), 2 ),
				'items'               => $items_list,
				'checkout_url'        => $order->get_checkout_payment_url(),
				'coupon_code'         => $coupon_code,
				'custom_message'      => $custom_msg,
				'reminder_sent_count' => $count,
			);

			/**
			 * Fires when an admin triggers a recovery SMS reminder for an abandoned cart or failed/pending order.
			 * Iranian SMS plugins (Melipayamak, Kavenegar, IPPanel, FarazSMS) can hook into this action.
			 *
			 * @param array<string, mixed> $cart_data Structured cart/order recovery payload.
			 */
			do_action( 'aka_woopanel_send_recovery_sms', $cart_data );

			return array(
				'reminded'            => true,
				'hook_fired'          => 'aka_woopanel_send_recovery_sms',
				'id'                  => $order->get_id(),
				'record_key'          => 'order_' . $order->get_id(),
				'source'              => $cart_data['source'],
				'phone'               => $phone,
				'reminder_sent_count' => $count,
			);
		}

		// Standard `{prefix}aka_abandoned_carts` row.
		$row = $this->repository->find_by_id( $numeric );
		if ( ! $row ) {
			return new \WP_Error(
				'aka_abandoned_cart_not_found',
				__( 'سبد خرید رهاشده مورد نظر یافت نشد.', 'aka-woopanel' ),
				array( 'status' => 404 )
			);
		}

		$phone = $this->jalali->to_english_digits( trim( (string) $row['phone'] ) );
		if ( '' === $phone ) {
			return new \WP_Error(
				'aka_missing_customer_phone',
				__( 'شماره موبایل مشتری در این سبد خرید ثبت نشده است.', 'aka-woopanel' ),
				array( 'status' => 400 )
			);
		}

		$new_count     = $this->repository->increment_reminder( $numeric );
		$decoded_items = json_decode( (string) ( $row['cart_items_json'] ?? '[]' ), true );

		$cart_data = array(
			'id'                  => (int) $row['id'],
			'record_key'          => 'cart_' . (int) $row['id'],
			'source'              => 'cart',
			'order_id'            => null,
			'session_key'         => (string) $row['session_key'],
			'user_id'             => (int) $row['user_id'],
			'customer_name'       => (string) $row['customer_name'],
			'phone'               => $phone,
			'email'               => (string) $row['email'],
			'cart_total'          => round( (float) $row['cart_total'], 2 ),
			'items'               => is_array( $decoded_items ) ? $decoded_items : array(),
			'checkout_url'        => function_exists( 'wc_get_checkout_url' ) ? wc_get_checkout_url() : home_url( '/checkout/' ),
			'coupon_code'         => $coupon_code,
			'custom_message'      => $custom_msg,
			'reminder_sent_count' => $new_count,
		);

		do_action( 'aka_woopanel_send_recovery_sms', $cart_data );

		return array(
			'reminded'            => true,
			'hook_fired'          => 'aka_woopanel_send_recovery_sms',
			'id'                  => (int) $row['id'],
			'record_key'          => 'cart_' . (int) $row['id'],
			'source'              => 'cart',
			'phone'               => $phone,
			'reminder_sent_count' => $new_count,
		);
	}

	/**
	 * Resolve stable WooCommerce session key.
	 */
	private function resolve_session_key(): string {
		if ( function_exists( 'WC' ) && WC()->session ) {
			$customer_id = WC()->session->get_customer_id();
			if ( ! empty( $customer_id ) ) {
				return (string) $customer_id;
			}
		}

		$user_id = get_current_user_id();
		return $user_id > 0 ? 'user_' . $user_id : '';
	}

	/**
	 * Build a concise Persian items summary string.
	 *
	 * @param array<int, array<string, mixed>> $items Cart items list.
	 */
	private function build_items_summary( array $items ): string {
		if ( empty( $items ) ) {
			return '';
		}
		$parts = array();
		foreach ( array_slice( $items, 0, 3 ) as $item ) {
			$name = (string) ( $item['name'] ?? '' );
			$qty  = max( 1, (int) ( $item['quantity'] ?? 1 ) );
			if ( '' !== $name ) {
				$parts[] = $qty > 1 ? sprintf( '%s (×%d)', $name, $qty ) : $name;
			}
		}
		$summary = implode( '، ', $parts );
		if ( count( $items ) > 3 ) {
			$summary .= sprintf( ' و %d قلم دیگر', count( $items ) - 3 );
		}
		return $summary;
	}
}

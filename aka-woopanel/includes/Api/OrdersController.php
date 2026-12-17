<?php
/**
 * Order Management & Fulfillment REST Controller (`/orders`).
 *
 * @package AKA\WooPanel\Api
 */

declare(strict_types=1);

namespace AKA\WooPanel\Api;

use AKA\WooPanel\Services\OrderService;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class OrdersController extends BaseController {

	private OrderService $orders;

	public function __construct( OrderService $orders ) {
		$this->orders    = $orders;
		$this->rest_base = 'orders';
	}

	/**
	 * Register all order endpoints under `aka-panel/v1/orders`.
	 */
	public function register_routes(): void {
		// GET /orders
		register_rest_route(
			$this->namespace,
			'/' . $this->rest_base,
			array(
				array(
					'methods'             => \WP_REST_Server::READABLE,
					'callback'            => array( $this, 'get_items' ),
					'permission_callback' => array( $this, 'check_permissions' ),
					'args'                => array(
						'page'     => array(
							'type'              => 'integer',
							'default'           => 1,
							'minimum'           => 1,
							'sanitize_callback' => 'absint',
						),
						'per_page' => array(
							'type'              => 'integer',
							'default'           => 20,
							'minimum'           => 1,
							'maximum'           => 100,
							'sanitize_callback' => 'absint',
						),
						'status'   => array(
							'type'              => 'string',
							'default'           => 'all',
							'enum'              => array( 'all', 'processing', 'on-hold', 'pending', 'completed', 'cancelled', 'refunded' ),
							'sanitize_callback' => 'sanitize_key',
						),
						'search'         => array(
							'type'              => 'string',
							'default'           => '',
							'sanitize_callback' => 'sanitize_text_field',
						),
						'payment_group'  => array(
							'type'              => 'string',
							'default'           => 'all',
							'enum'              => array( 'all', '', 'bnpl', 'online', 'offline' ),
							'sanitize_callback' => 'sanitize_key',
						),
						'payment_method' => array(
							'type'              => 'string',
							'default'           => '',
							'sanitize_callback' => 'sanitize_key',
						),
					),
				),
			)
		);

		// GET /orders/{id}
		register_rest_route(
			$this->namespace,
			'/' . $this->rest_base . '/(?P<id>[\d]+)',
			array(
				array(
					'methods'             => \WP_REST_Server::READABLE,
					'callback'            => array( $this, 'get_item' ),
					'permission_callback' => array( $this, 'check_permissions' ),
					'args'                => array(
						'id' => array(
							'type'              => 'integer',
							'required'          => true,
							'sanitize_callback' => 'absint',
						),
					),
				),
			)
		);

		// PATCH /orders/{id}/status
		register_rest_route(
			$this->namespace,
			'/' . $this->rest_base . '/(?P<id>[\d]+)/status',
			array(
				array(
					'methods'             => 'PATCH',
					'callback'            => array( $this, 'update_status' ),
					'permission_callback' => array( $this, 'check_permissions' ),
					'args'                => array(
						'id' => array(
							'type'              => 'integer',
							'required'          => true,
							'sanitize_callback' => 'absint',
						),
					),
				),
			)
		);

		// GET /orders/{id}/print-data
		register_rest_route(
			$this->namespace,
			'/' . $this->rest_base . '/(?P<id>[\d]+)/print-data',
			array(
				array(
					'methods'             => \WP_REST_Server::READABLE,
					'callback'            => array( $this, 'get_print_data' ),
					'permission_callback' => array( $this, 'check_permissions' ),
					'args'                => array(
						'id' => array(
							'type'              => 'integer',
							'required'          => true,
							'sanitize_callback' => 'absint',
						),
					),
				),
			)
		);

		// POST /orders/{id}/rma
		register_rest_route(
			$this->namespace,
			'/' . $this->rest_base . '/(?P<id>[\d]+)/rma',
			array(
				array(
					'methods'             => \WP_REST_Server::CREATABLE,
					'callback'            => array( $this, 'process_rma' ),
					'permission_callback' => array( $this, 'check_permissions' ),
					'args'                => array(
						'id' => array(
							'type'              => 'integer',
							'required'          => true,
							'sanitize_callback' => 'absint',
						),
					),
				),
			)
		);
	}

	/**
	 * `GET /orders`
	 */
	public function get_items( $request ): \WP_REST_Response {
		$result = $this->orders->list_orders( $request->get_params() );
		return $this->respond(
			$result,
			200,
			array(
				'X-WP-Total'      => $result['total'],
				'X-WP-TotalPages' => $result['total_pages'],
			)
		);
	}

	/**
	 * `GET /orders/{id}`
	 */
	public function get_item( $request ): \WP_REST_Response|\WP_Error {
		$id = absint( $request->get_param( 'id' ) );
		return $this->respond_or_error( $this->orders->get_order_detail( $id ) );
	}

	/**
	 * `PATCH /orders/{id}/status`
	 */
	public function update_status( \WP_REST_Request $request ): \WP_REST_Response|\WP_Error {
		$id   = absint( $request->get_param( 'id' ) );
		$body = $request->get_json_params();
		if ( ! is_array( $body ) ) {
			$body = $request->get_params();
		}

		$status        = (string) ( $body['status'] ?? '' );
		$tracking_code = isset( $body[ AKA_WOOPANEL_TRACKING_META_KEY ] )
			? (string) $body[ AKA_WOOPANEL_TRACKING_META_KEY ]
			: ( isset( $body['tracking_code'] ) ? (string) $body['tracking_code'] : null );
		$note          = isset( $body['note'] ) ? (string) $body['note'] : null;

		if ( '' === $status && ( null === $tracking_code || '' === trim( $tracking_code ) ) ) {
			return new \WP_Error(
				'aka_missing_status_or_tracking',
				__( 'ارسال وضعیت جدید یا کد رهگیری پستی الزامی است.', 'aka-woopanel' ),
				array( 'status' => 400 )
			);
		}

		return $this->respond_or_error( $this->orders->update_status( $id, $status, $tracking_code, $note ) );
	}

	/**
	 * `GET /orders/{id}/print-data`
	 */
	public function get_print_data( \WP_REST_Request $request ): \WP_REST_Response|\WP_Error {
		$id = absint( $request->get_param( 'id' ) );
		return $this->respond_or_error( $this->orders->get_print_data( $id ) );
	}

	/**
	 * `POST /orders/{id}/rma`
	 */
	public function process_rma( \WP_REST_Request $request ): \WP_REST_Response|\WP_Error {
		$id   = absint( $request->get_param( 'id' ) );
		$body = $request->get_json_params();
		if ( ! is_array( $body ) ) {
			return new \WP_Error( 'aka_invalid_json', __( 'بدنه JSON نامعتبر است.', 'aka-woopanel' ), array( 'status' => 400 ) );
		}

		return $this->respond_or_error( $this->orders->process_rma( $id, $body ) );
	}
}

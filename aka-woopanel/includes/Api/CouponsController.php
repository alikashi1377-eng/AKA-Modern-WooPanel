<?php
/**
 * Smart Campaigns & Profitable Coupons REST Controller (`/coupons`).
 *
 * @package AKA\WooPanel\Api
 */

declare(strict_types=1);

namespace AKA\WooPanel\Api;

use AKA\WooPanel\Services\CouponService;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class CouponsController extends BaseController {

	private CouponService $coupons;

	public function __construct( CouponService $coupons ) {
		$this->coupons   = $coupons;
		$this->rest_base = 'coupons';
	}

	/**
	 * Register coupon routes under `aka-panel/v1/coupons`.
	 */
	public function register_routes(): void {
		// GET /coupons & POST /coupons
		register_rest_route(
			$this->namespace,
			'/' . $this->rest_base,
			array(
				array(
					'methods'             => \WP_REST_Server::READABLE,
					'callback'            => array( $this, 'get_items' ),
					'permission_callback' => array( $this, 'check_permissions' ),
					'args'                => array(
						'page'          => array(
							'type'              => 'integer',
							'default'           => 1,
							'minimum'           => 1,
							'sanitize_callback' => 'absint',
						),
						'per_page'      => array(
							'type'              => 'integer',
							'default'           => 20,
							'minimum'           => 1,
							'maximum'           => 100,
							'sanitize_callback' => 'absint',
						),
						'search'        => array(
							'type'              => 'string',
							'default'           => '',
							'sanitize_callback' => 'sanitize_text_field',
						),
						'discount_type' => array(
							'type'              => 'string',
							'default'           => '',
							'enum'              => array( '', 'percent', 'fixed_cart', 'fixed_product' ),
							'sanitize_callback' => 'sanitize_key',
						),
						'status'        => array(
							'type'              => 'string',
							'default'           => 'all',
							'enum'              => array( 'all', 'active', 'expired', 'draft' ),
							'sanitize_callback' => 'sanitize_key',
						),
						'preset'        => array(
							'type'              => 'string',
							'default'           => '',
							'enum'              => array( '', 'first_order', 'free_shipping_min', 'influencer_code', 'category_flash' ),
							'sanitize_callback' => 'sanitize_key',
						),
					),
				),
				array(
					'methods'             => \WP_REST_Server::CREATABLE,
					'callback'            => array( $this, 'create_item' ),
					'permission_callback' => array( $this, 'check_permissions' ),
				),
			)
		);

		// PUT /coupons/{id} & DELETE /coupons/{id}
		register_rest_route(
			$this->namespace,
			'/' . $this->rest_base . '/(?P<id>[\d]+)',
			array(
				'args' => array(
					'id' => array(
						'type'              => 'integer',
						'required'          => true,
						'sanitize_callback' => 'absint',
					),
				),
				array(
					'methods'             => \WP_REST_Server::EDITABLE,
					'callback'            => array( $this, 'update_item' ),
					'permission_callback' => array( $this, 'check_permissions' ),
				),
				array(
					'methods'             => \WP_REST_Server::DELETABLE,
					'callback'            => array( $this, 'delete_item' ),
					'permission_callback' => array( $this, 'check_permissions' ),
					'args'                => array(
						'force' => array(
							'type'    => 'boolean',
							'default' => false,
						),
					),
				),
			)
		);
	}

	/**
	 * `GET /coupons`
	 */
	public function get_items( $request ): \WP_REST_Response {
		$result = $this->coupons->list_coupons( $request->get_params() );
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
	 * `POST /coupons`
	 */
	public function create_item( $request ): \WP_REST_Response|\WP_Error {
		$body = $request->get_json_params();
		if ( ! is_array( $body ) ) {
			return new \WP_Error( 'aka_invalid_json', __( 'بدنه JSON نامعتبر است.', 'aka-woopanel' ), array( 'status' => 400 ) );
		}

		return $this->respond_or_error( $this->coupons->save_coupon( null, $body ), 201 );
	}

	/**
	 * `PUT /coupons/{id}`
	 */
	public function update_item( $request ): \WP_REST_Response|\WP_Error {
		$id   = absint( $request->get_param( 'id' ) );
		$body = $request->get_json_params();
		if ( ! is_array( $body ) ) {
			$body = $request->get_params();
		}

		return $this->respond_or_error( $this->coupons->save_coupon( $id, $body ) );
	}

	/**
	 * `DELETE /coupons/{id}`
	 */
	public function delete_item( $request ): \WP_REST_Response|\WP_Error {
		$id    = absint( $request->get_param( 'id' ) );
		$force = (bool) $request->get_param( 'force' );
		return $this->respond_or_error( $this->coupons->delete_coupon( $id, $force ) );
	}
}

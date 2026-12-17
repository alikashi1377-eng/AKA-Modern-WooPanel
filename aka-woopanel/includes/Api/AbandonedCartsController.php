<?php
/**
 * Abandoned Carts & Failed Order Recovery REST Controller (`/abandoned-carts`).
 *
 * @package AKA\WooPanel\Api
 */

declare(strict_types=1);

namespace AKA\WooPanel\Api;

use AKA\WooPanel\Services\AbandonedCartService;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class AbandonedCartsController extends BaseController {

	private AbandonedCartService $carts;

	public function __construct( AbandonedCartService $carts ) {
		$this->carts     = $carts;
		$this->rest_base = 'abandoned-carts';
	}

	/**
	 * Register abandoned cart recovery routes under `aka-panel/v1/abandoned-carts`.
	 */
	public function register_routes(): void {
		// GET /abandoned-carts
		register_rest_route(
			$this->namespace,
			'/' . $this->rest_base,
			array(
				array(
					'methods'             => \WP_REST_Server::READABLE,
					'callback'            => array( $this, 'get_items' ),
					'permission_callback' => array( $this, 'check_permissions' ),
					'args'                => array(
						'page'      => array(
							'type'              => 'integer',
							'default'           => 1,
							'minimum'           => 1,
							'sanitize_callback' => 'absint',
						),
						'per_page'  => array(
							'type'              => 'integer',
							'default'           => 20,
							'minimum'           => 1,
							'maximum'           => 100,
							'sanitize_callback' => 'absint',
						),
						'source'    => array(
							'type'              => 'string',
							'default'           => 'all',
							'enum'              => array( 'all', 'cart', 'failed_order', 'pending_order' ),
							'sanitize_callback' => 'sanitize_key',
						),
						'status'    => array(
							'type'              => 'string',
							'default'           => 'abandoned',
							'enum'              => array( 'all', 'abandoned', 'recovered', 'expired' ),
							'sanitize_callback' => 'sanitize_key',
						),
						'has_phone' => array(
							'type'              => 'string',
							'default'           => '',
							'sanitize_callback' => 'sanitize_key',
						),
						'search'    => array(
							'type'              => 'string',
							'default'           => '',
							'sanitize_callback' => 'sanitize_text_field',
						),
					),
				),
			)
		);

		// POST /abandoned-carts/{id}/remind
		register_rest_route(
			$this->namespace,
			'/' . $this->rest_base . '/(?P<id>[a-zA-Z0-9_-]+)/remind',
			array(
				array(
					'methods'             => \WP_REST_Server::CREATABLE,
					'callback'            => array( $this, 'remind_item' ),
					'permission_callback' => array( $this, 'check_permissions' ),
					'args'                => array(
						'id' => array(
							'type'              => 'string',
							'required'          => true,
							'sanitize_callback' => 'sanitize_text_field',
						),
					),
				),
			)
		);
	}

	/**
	 * `GET /abandoned-carts`
	 */
	public function get_items( $request ): \WP_REST_Response {
		$result = $this->carts->list_items( $request->get_params() );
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
	 * `POST /abandoned-carts/{id}/remind`
	 */
	public function remind_item( \WP_REST_Request $request ): \WP_REST_Response|\WP_Error {
		$id   = (string) $request->get_param( 'id' );
		$body = $request->get_json_params();
		if ( ! is_array( $body ) ) {
			$body = array();
		}

		return $this->respond_or_error( $this->carts->send_reminder( $id, $body ) );
	}
}

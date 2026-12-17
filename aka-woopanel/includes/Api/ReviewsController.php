<?php
/**
 * Product Reviews & Pre-Sale Q&A Hub REST Controller (`/reviews`).
 *
 * @package AKA\WooPanel\Api
 */

declare(strict_types=1);

namespace AKA\WooPanel\Api;

use AKA\WooPanel\Services\ReviewService;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class ReviewsController extends BaseController {

	private ReviewService $reviews;

	public function __construct( ReviewService $reviews ) {
		$this->reviews   = $reviews;
		$this->rest_base = 'reviews';
	}

	/**
	 * Register product review & Q&A endpoints under `aka-panel/v1/reviews`.
	 */
	public function register_routes(): void {
		// GET /reviews
		register_rest_route(
			$this->namespace,
			'/' . $this->rest_base,
			array(
				array(
					'methods'             => \WP_REST_Server::READABLE,
					'callback'            => array( $this, 'get_items' ),
					'permission_callback' => array( $this, 'check_permissions' ),
					'args'                => array(
						'page'        => array(
							'type'              => 'integer',
							'default'           => 1,
							'minimum'           => 1,
							'sanitize_callback' => 'absint',
						),
						'per_page'    => array(
							'type'              => 'integer',
							'default'           => 20,
							'minimum'           => 1,
							'maximum'           => 100,
							'sanitize_callback' => 'absint',
						),
						'status'      => array(
							'type'              => 'string',
							'default'           => 'all',
							'enum'              => array( 'all', 'approved', 'hold', 'spam', 'trash' ),
							'sanitize_callback' => 'sanitize_key',
						),
						'product_id'  => array(
							'type'              => 'integer',
							'default'           => 0,
							'sanitize_callback' => 'absint',
						),
						'rating'      => array(
							'type'              => 'integer',
							'default'           => 0,
							'minimum'           => 0,
							'maximum'           => 5,
							'sanitize_callback' => 'absint',
						),
						'pinned_only' => array(
							'type'              => 'string',
							'default'           => '',
							'sanitize_callback' => 'sanitize_key',
						),
						'search'      => array(
							'type'              => 'string',
							'default'           => '',
							'sanitize_callback' => 'sanitize_text_field',
						),
					),
				),
			)
		);

		// POST /reviews/{id}/reply
		register_rest_route(
			$this->namespace,
			'/' . $this->rest_base . '/(?P<id>[\d]+)/reply',
			array(
				array(
					'methods'             => \WP_REST_Server::CREATABLE,
					'callback'            => array( $this, 'reply_item' ),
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

		// PATCH /reviews/{id}/status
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
	}

	/**
	 * `GET /reviews`
	 */
	public function get_items( $request ): \WP_REST_Response {
		$result = $this->reviews->list_reviews( $request->get_params() );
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
	 * `POST /reviews/{id}/reply`
	 */
	public function reply_item( \WP_REST_Request $request ): \WP_REST_Response|\WP_Error {
		$id   = absint( $request->get_param( 'id' ) );
		$body = $request->get_json_params();
		if ( ! is_array( $body ) ) {
			return new \WP_Error( 'aka_invalid_json', __( 'بدنه JSON نامعتبر است.', 'aka-woopanel' ), array( 'status' => 400 ) );
		}

		$content        = (string) ( $body['content'] ?? '' );
		$approve_parent = array_key_exists( 'approve_parent', $body ) ? (bool) $body['approve_parent'] : true;

		return $this->respond_or_error( $this->reviews->reply_review( $id, $content, $approve_parent ), 201 );
	}

	/**
	 * `PATCH /reviews/{id}/status`
	 */
	public function update_status( \WP_REST_Request $request ): \WP_REST_Response|\WP_Error {
		$id   = absint( $request->get_param( 'id' ) );
		$body = $request->get_json_params();
		if ( ! is_array( $body ) ) {
			return new \WP_Error( 'aka_invalid_json', __( 'بدنه JSON نامعتبر است.', 'aka-woopanel' ), array( 'status' => 400 ) );
		}

		$status    = array_key_exists( 'status', $body ) && null !== $body['status'] ? (string) $body['status'] : null;
		$pinned_qa = null;
		if ( array_key_exists( AKA_WOOPANEL_PINNED_QA_META_KEY, $body ) ) {
			$pinned_qa = (bool) $body[ AKA_WOOPANEL_PINNED_QA_META_KEY ];
		} elseif ( array_key_exists( 'is_pinned_qa', $body ) ) {
			$pinned_qa = (bool) $body['is_pinned_qa'];
		}

		return $this->respond_or_error( $this->reviews->update_review_status( $id, $status, $pinned_qa ) );
	}
}

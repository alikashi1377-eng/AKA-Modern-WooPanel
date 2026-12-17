<?php
/**
 * Abstract Base REST Controller for `aka-panel/v1`.
 *
 * Enforces `current_user_can('manage_woocommerce')` and `X-WP-Nonce` verification
 * on every single endpoint registered under the namespace.
 *
 * @package AKA\WooPanel\Api
 */

declare(strict_types=1);

namespace AKA\WooPanel\Api;

use AKA\WooPanel\Services\ClientSafeModeService;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

abstract class BaseController extends \WP_REST_Controller {

	/**
	 * REST API namespace.
	 *
	 * @var string
	 */
	protected $namespace = AKA_WOOPANEL_REST_NAMESPACE;

	/**
	 * Strict permission callback required on all endpoints.
	 *
	 * Verifies both WooCommerce management capability and valid `X-WP-Nonce` header.
	 *
	 * @param \WP_REST_Request $request Incoming REST request.
	 */
	public function check_permissions( \WP_REST_Request $request ): bool|\WP_Error {
		if ( ! is_user_logged_in() || ! current_user_can( 'manage_woocommerce' ) ) {
			return new \WP_Error(
				'aka_forbidden',
				__( 'شما مجوز دسترسی به مدیریت فروشگاه را ندارید.', 'aka-woopanel' ),
				array( 'status' => 403 )
			);
		}

		$nonce = (string) $request->get_header( 'X-WP-Nonce' );
		if ( '' === $nonce ) {
			$nonce = (string) $request->get_param( '_wpnonce' );
		}

		if ( '' === $nonce || ! wp_verify_nonce( $nonce, 'wp_rest' ) ) {
			return new \WP_Error(
				'aka_invalid_nonce',
				__( 'توکن امنیتی درخواست (X-WP-Nonce) نامعتبر یا منقضی شده است.', 'aka-woopanel' ),
				array( 'status' => 403 )
			);
		}

		return true;
	}

	/**
	 * Verify base WooCommerce + nonce permissions AND Client Safe Mode lock for a section.
	 */
	protected function check_section_permission( \WP_REST_Request $request, string $section ): bool|\WP_Error {
		$base = $this->check_permissions( $request );
		if ( is_wp_error( $base ) ) {
			return $base;
		}

		if ( ClientSafeModeService::is_section_locked( $section ) ) {
			return new \WP_Error(
				'aka_client_safe_mode_locked',
				__( 'این بخش در حالت محافظت کارفرما (Client Safe Mode) قفل شده است.', 'aka-woopanel' ),
				array(
					'status'  => 403,
					'section' => $section,
				)
			);
		}

		return true;
	}

	/**
	 * Wrap successful responses in a consistent envelope.
	 *
	 * @param mixed                $data    Response payload.
	 * @param int                  $status  HTTP status code.
	 * @param array<string, mixed> $headers Optional response headers.
	 */
	protected function respond( mixed $data, int $status = 200, array $headers = array() ): \WP_REST_Response {
		$response = new \WP_REST_Response(
			array(
				'success' => true,
				'data'    => $data,
			),
			$status
		);

		foreach ( $headers as $key => $value ) {
			$response->header( $key, (string) $value );
		}

		return $response;
	}

	/**
	 * Convert a service result (array or WP_Error) into a REST response.
	 */
	protected function respond_or_error( mixed $result, int $success_status = 200 ): \WP_REST_Response|\WP_Error {
		if ( is_wp_error( $result ) ) {
			return $result;
		}

		return $this->respond( $result, $success_status );
	}
}

<?php
/**
 * System Optimization & Live Store Health REST Controller (`/system/*`).
 *
 * Exposes:
 * - `GET /system/optimize`   (guarded by Client Safe Mode `system_optimizer`)
 * - `POST /system/optimize`  (guarded by Client Safe Mode `system_optimizer`)
 * - `GET /system/health`
 *
 * @package AKA\WooPanel\Api
 */

declare(strict_types=1);

namespace AKA\WooPanel\Api;

use AKA\WooPanel\Services\SystemHealthService;
use AKA\WooPanel\Services\SystemOptimizerService;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class SystemController extends BaseController {

	private SystemOptimizerService $optimizer;
	private SystemHealthService $health;

	public function __construct( SystemOptimizerService $optimizer, SystemHealthService $health ) {
		$this->optimizer = $optimizer;
		$this->health    = $health;
		$this->rest_base = 'system';
	}

	/**
	 * Register system optimizer and health check routes under `aka-panel/v1/system`.
	 */
	public function register_routes(): void {
		// GET /system/optimize & POST /system/optimize
		register_rest_route(
			$this->namespace,
			'/' . $this->rest_base . '/optimize',
			array(
				array(
					'methods'             => \WP_REST_Server::READABLE,
					'callback'            => array( $this, 'inspect_bloat' ),
					'permission_callback' => array( $this, 'check_optimizer_permission' ),
				),
				array(
					'methods'             => \WP_REST_Server::CREATABLE,
					'callback'            => array( $this, 'run_cleanup' ),
					'permission_callback' => array( $this, 'check_optimizer_permission' ),
				),
			)
		);

		// GET /system/health
		register_rest_route(
			$this->namespace,
			'/' . $this->rest_base . '/health',
			array(
				array(
					'methods'             => \WP_REST_Server::READABLE,
					'callback'            => array( $this, 'get_health' ),
					'permission_callback' => array( $this, 'check_permissions' ),
				),
			)
		);
	}

	/**
	 * Permission callback enforcing Client Safe Mode lock for `system_optimizer`.
	 */
	public function check_optimizer_permission( \WP_REST_Request $request ): bool|\WP_Error {
		return $this->check_section_permission( $request, 'system_optimizer' );
	}

	/**
	 * `GET /system/optimize`
	 */
	public function inspect_bloat(): \WP_REST_Response {
		return $this->respond( $this->optimizer->inspect_bloat() );
	}

	/**
	 * `POST /system/optimize`
	 */
	public function run_cleanup( \WP_REST_Request $request ): \WP_REST_Response {
		$body       = $request->get_json_params();
		$categories = is_array( $body ) && isset( $body['categories'] ) && is_array( $body['categories'] )
			? $body['categories']
			: array();

		return $this->respond( $this->optimizer->run_cleanup( $categories ) );
	}

	/**
	 * `GET /system/health`
	 */
	public function get_health(): \WP_REST_Response {
		return $this->respond( $this->health->run_diagnostics() );
	}
}

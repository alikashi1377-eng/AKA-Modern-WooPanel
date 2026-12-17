<?php
/**
 * Analytics & Reports REST Controller (`GET /analytics/overview`).
 *
 * @package AKA\WooPanel\Api
 */

declare(strict_types=1);

namespace AKA\WooPanel\Api;

use AKA\WooPanel\Services\AnalyticsService;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class AnalyticsController extends BaseController {

	private AnalyticsService $analytics;

	public function __construct( AnalyticsService $analytics ) {
		$this->analytics = $analytics;
		$this->rest_base = 'analytics';
	}

	/**
	 * Register analytics routes.
	 */
	public function register_routes(): void {
		register_rest_route(
			$this->namespace,
			'/' . $this->rest_base . '/overview',
			array(
				array(
					'methods'             => \WP_REST_Server::READABLE,
					'callback'            => array( $this, 'get_overview' ),
					'permission_callback' => array( $this, 'check_permissions' ),
					'args'                => array(
						'start_date' => array(
							'type'              => 'string',
							'required'          => false,
							'default'           => '',
							'sanitize_callback' => 'sanitize_text_field',
							'validate_callback' => static fn( mixed $val ): bool => '' === (string) $val || (bool) preg_match( '/^\d{4}-\d{2}-\d{2}$/', (string) $val ),
						),
						'end_date'   => array(
							'type'              => 'string',
							'required'          => false,
							'default'           => '',
							'sanitize_callback' => 'sanitize_text_field',
							'validate_callback' => static fn( mixed $val ): bool => '' === (string) $val || (bool) preg_match( '/^\d{4}-\d{2}-\d{2}$/', (string) $val ),
						),
						'period'        => array(
							'type'              => 'string',
							'required'          => false,
							'default'           => '30d',
							'enum'              => array( 'today', '7d', '30d', '90d', 'custom' ),
							'sanitize_callback' => 'sanitize_key',
						),
						'payment_group' => array(
							'type'              => 'string',
							'required'          => false,
							'default'           => 'all',
							'enum'              => array( 'all', 'bnpl', 'online', 'offline' ),
							'sanitize_callback' => 'sanitize_key',
						),
						'fresh'         => array(
							'type'     => 'boolean',
							'required' => false,
							'default'  => false,
						),
					),
				),
			)
		);
	}

	/**
	 * Handle `GET /aka-panel/v1/analytics/overview`.
	 */
	public function get_overview( \WP_REST_Request $request ): \WP_REST_Response {
		$start_date    = (string) $request->get_param( 'start_date' );
		$end_date      = (string) $request->get_param( 'end_date' );
		$period        = (string) $request->get_param( 'period' );
		$payment_group = (string) $request->get_param( 'payment_group' );
		$bypass_cache  = (bool) $request->get_param( 'fresh' );

		$payload = $this->analytics->get_overview( $start_date, $end_date, $period, $bypass_cache, $payment_group );

		$cache_status = ! empty( $payload['cache']['hit'] ) ? 'HIT' : 'MISS';

		return $this->respond(
			$payload,
			200,
			array( 'X-AKA-Cache' => $cache_status )
		);
	}
}

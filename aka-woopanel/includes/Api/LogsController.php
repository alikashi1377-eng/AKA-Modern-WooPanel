<?php
/**
 * Audit Logs REST Controller (`GET /logs` & `POST /logs/prune`).
 *
 * @package AKA\WooPanel\Api
 */

declare(strict_types=1);

namespace AKA\WooPanel\Api;

use AKA\WooPanel\Database\AuditRepository;
use AKA\WooPanel\Plugin;
use AKA\WooPanel\Services\JalaliService;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class LogsController extends BaseController {

	private AuditRepository $repository;
	private JalaliService $jalali;

	/**
	 * Persian action type labels for audit records.
	 *
	 * @var array<string, string>
	 */
	private const ACTION_LABELS = array(
		'regular_price'  => 'تغییر قیمت اصلی',
		'sale_price'     => 'تغییر قیمت فروش ویژه',
		'cost_price'     => 'تغییر قیمت خرید',
		'stock_quantity' => 'تغییر تعداد موجودی',
		'stock_status'   => 'تغییر وضعیت انبار',
	);

	public function __construct( AuditRepository $repository, JalaliService $jalali ) {
		$this->repository = $repository;
		$this->jalali     = $jalali;
		$this->rest_base  = 'logs';
	}

	/**
	 * Register audit log endpoints.
	 */
	public function register_routes(): void {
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
						'product_id'  => array(
							'type'              => 'integer',
							'default'           => 0,
							'sanitize_callback' => 'absint',
						),
						'user_id'     => array(
							'type'              => 'integer',
							'default'           => 0,
							'sanitize_callback' => 'absint',
						),
						'action_type' => array(
							'type'              => 'string',
							'default'           => '',
							'sanitize_callback' => 'sanitize_key',
						),
						'start_date'  => array(
							'type'              => 'string',
							'default'           => '',
							'sanitize_callback' => 'sanitize_text_field',
						),
						'end_date'    => array(
							'type'              => 'string',
							'default'           => '',
							'sanitize_callback' => 'sanitize_text_field',
						),
					),
				),
			)
		);

		register_rest_route(
			$this->namespace,
			'/' . $this->rest_base . '/prune',
			array(
				array(
					'methods'             => \WP_REST_Server::CREATABLE,
					'callback'            => array( $this, 'prune_logs' ),
					'permission_callback' => array( $this, 'check_prune_permission' ),
				),
			)
		);
	}

	/**
	 * Permission callback guarding log pruning under Client Safe Mode.
	 */
	public function check_prune_permission( \WP_REST_Request $request ): bool|\WP_Error {
		return $this->check_section_permission( $request, 'logs_prune' );
	}

	/**
	 * `GET /logs`
	 */
	public function get_items( $request ): \WP_REST_Response {
		$result = $this->repository->query( $request->get_params() );

		foreach ( $result['items'] as &$item ) {
			$item['action_label'] = self::ACTION_LABELS[ $item['action_type'] ] ?? $item['action_type'];
			$item['jalali_date']  = $this->jalali->format_date( $item['created_at'], true );
		}
		unset( $item );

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
	 * `POST /logs/prune` — Trigger manual pruning based on retention days.
	 */
	public function prune_logs( \WP_REST_Request $request ): \WP_REST_Response {
		$body           = $request->get_json_params();
		$settings       = Plugin::get_settings();
		$retention_days = max( 1, (int) ( $body['retention_days'] ?? $settings['audit_retention_days'] ?? 90 ) );

		$deleted = $this->repository->prune_older_than( $retention_days );

		return $this->respond(
			array(
				'pruned_rows'    => $deleted,
				'retention_days' => $retention_days,
			)
		);
	}
}

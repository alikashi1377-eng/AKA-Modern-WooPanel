<?php
/**
 * Full Product Management REST Controller (`/products`).
 *
 * Exposes CRUD for Simple, Variable, Grouped, and External products,
 * automatic variation generation, inline quick/bulk updates, deep duplication,
 * and trash/force deletion.
 *
 * @package AKA\WooPanel\Api
 */

declare(strict_types=1);

namespace AKA\WooPanel\Api;

use AKA\WooPanel\Services\ClientSafeModeService;
use AKA\WooPanel\Services\ProductCsvService;
use AKA\WooPanel\Services\ProductService;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class ProductsController extends BaseController {

	private ProductService $products;
	private ProductCsvService $csv;

	public function __construct( ProductService $products, ProductCsvService $csv ) {
		$this->products  = $products;
		$this->csv       = $csv;
		$this->rest_base = 'products';
	}

	/**
	 * Register all product routes under `aka-panel/v1/products`.
	 */
	public function register_routes(): void {
		// GET /products & POST /products
		register_rest_route(
			$this->namespace,
			'/' . $this->rest_base,
			array(
				array(
					'methods'             => \WP_REST_Server::READABLE,
					'callback'            => array( $this, 'get_items' ),
					'permission_callback' => array( $this, 'check_permissions' ),
					'args'                => array(
						'page'         => array(
							'type'              => 'integer',
							'default'           => 1,
							'minimum'           => 1,
							'sanitize_callback' => 'absint',
						),
						'per_page'     => array(
							'type'              => 'integer',
							'default'           => 20,
							'minimum'           => 1,
							'maximum'           => 100,
							'sanitize_callback' => 'absint',
						),
						'search'       => array(
							'type'              => 'string',
							'default'           => '',
							'sanitize_callback' => 'sanitize_text_field',
						),
						'category'     => array(
							'type'              => 'string',
							'default'           => '',
							'sanitize_callback' => 'sanitize_text_field',
						),
						'stock_status' => array(
							'type'              => 'string',
							'default'           => '',
							'enum'              => array( '', 'instock', 'outofstock', 'onbackorder' ),
							'sanitize_callback' => 'sanitize_key',
						),
						'type'         => array(
							'type'              => 'string',
							'default'           => '',
							'enum'              => array( '', 'simple', 'variable', 'grouped', 'external' ),
							'sanitize_callback' => 'sanitize_key',
						),
						'status'       => array(
							'type'              => 'string',
							'default'           => '',
							'sanitize_callback' => 'sanitize_key',
						),
						'missing_cost' => array(
							'type'              => 'string',
							'default'           => '',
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

		// PATCH /products/quick-update
		register_rest_route(
			$this->namespace,
			'/' . $this->rest_base . '/quick-update',
			array(
				array(
					'methods'             => 'PATCH',
					'callback'            => array( $this, 'quick_update' ),
					'permission_callback' => array( $this, 'check_permissions' ),
				),
			)
		);

		// GET /products/export-csv
		register_rest_route(
			$this->namespace,
			'/' . $this->rest_base . '/export-csv',
			array(
				array(
					'methods'             => \WP_REST_Server::READABLE,
					'callback'            => array( $this, 'export_csv' ),
					'permission_callback' => array( $this, 'check_permissions' ),
					'args'                => array(
						'category'           => array(
							'type'              => 'string',
							'default'           => '',
							'sanitize_callback' => 'sanitize_text_field',
						),
						'status'             => array(
							'type'              => 'string',
							'default'           => '',
							'sanitize_callback' => 'sanitize_key',
						),
						'type'               => array(
							'type'              => 'string',
							'default'           => '',
							'sanitize_callback' => 'sanitize_key',
						),
						'include_variations' => array(
							'type'              => 'string',
							'default'           => 'true',
							'sanitize_callback' => 'sanitize_key',
						),
					),
				),
			)
		);

		// POST /products/import-csv
		register_rest_route(
			$this->namespace,
			'/' . $this->rest_base . '/import-csv',
			array(
				array(
					'methods'             => \WP_REST_Server::CREATABLE,
					'callback'            => array( $this, 'import_csv' ),
					'permission_callback' => array( $this, 'check_bulk_price_permission' ),
				),
			)
		);

		// GET /products/{id}, PUT /products/{id}, DELETE /products/{id}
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
					'methods'             => \WP_REST_Server::READABLE,
					'callback'            => array( $this, 'get_item' ),
					'permission_callback' => array( $this, 'check_permissions' ),
				),
				array(
					'methods'             => \WP_REST_Server::EDITABLE,
					'callback'            => array( $this, 'update_item' ),
					'permission_callback' => array( $this, 'check_permissions' ),
				),
				array(
					'methods'             => \WP_REST_Server::DELETABLE,
					'callback'            => array( $this, 'delete_item' ),
					'permission_callback' => array( $this, 'check_delete_permission' ),
					'args'                => array(
						'force' => array(
							'type'    => 'boolean',
							'default' => false,
						),
					),
				),
			)
		);

		// POST /products/{id}/generate-variations
		register_rest_route(
			$this->namespace,
			'/' . $this->rest_base . '/(?P<id>[\d]+)/generate-variations',
			array(
				array(
					'methods'             => \WP_REST_Server::CREATABLE,
					'callback'            => array( $this, 'generate_variations' ),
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

		// POST /products/{id}/duplicate
		register_rest_route(
			$this->namespace,
			'/' . $this->rest_base . '/(?P<id>[\d]+)/duplicate',
			array(
				array(
					'methods'             => \WP_REST_Server::CREATABLE,
					'callback'            => array( $this, 'duplicate_item' ),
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
	 * `GET /products`
	 */
	public function get_items( $request ): \WP_REST_Response {
		$result = $this->products->list_products( $request->get_params() );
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
	 * `GET /products/{id}`
	 */
	public function get_item( $request ): \WP_REST_Response|\WP_Error {
		$id = absint( $request->get_param( 'id' ) );
		return $this->respond_or_error( $this->products->get_product_detail( $id ) );
	}

	/**
	 * `POST /products`
	 */
	public function create_item( $request ): \WP_REST_Response|\WP_Error {
		$body = $request->get_json_params();
		if ( ! is_array( $body ) || empty( $body['name'] ) ) {
			return new \WP_Error(
				'aka_missing_product_name',
				__( 'نام محصول برای ایجاد الزامی است.', 'aka-woopanel' ),
				array( 'status' => 400 )
			);
		}

		return $this->respond_or_error( $this->products->save_product( null, $body ), 201 );
	}

	/**
	 * `PUT /products/{id}`
	 */
	public function update_item( $request ): \WP_REST_Response|\WP_Error {
		$id   = absint( $request->get_param( 'id' ) );
		$body = $request->get_json_params();
		if ( ! is_array( $body ) ) {
			$body = $request->get_params();
		}

		return $this->respond_or_error( $this->products->save_product( $id, $body ) );
	}

	/**
	 * `POST /products/{id}/generate-variations`
	 */
	public function generate_variations( \WP_REST_Request $request ): \WP_REST_Response|\WP_Error {
		$id   = absint( $request->get_param( 'id' ) );
		$body = $request->get_json_params();
		if ( ! is_array( $body ) ) {
			$body = array();
		}

		return $this->respond_or_error( $this->products->generate_variations( $id, $body ), 201 );
	}

	/**
	 * Permission callback guarding product deletion under Client Safe Mode.
	 */
	public function check_delete_permission( \WP_REST_Request $request ): bool|\WP_Error {
		return $this->check_section_permission( $request, 'delete_products' );
	}

	/**
	 * Permission callback guarding bulk price / CSV batch imports under Client Safe Mode.
	 */
	public function check_bulk_price_permission( \WP_REST_Request $request ): bool|\WP_Error {
		return $this->check_section_permission( $request, 'bulk_price' );
	}

	/**
	 * `PATCH /products/quick-update`
	 */
	public function quick_update( \WP_REST_Request $request ): \WP_REST_Response|\WP_Error {
		$body = $request->get_json_params();
		if ( ! is_array( $body ) ) {
			return new \WP_Error( 'aka_invalid_json', __( 'بدنه JSON نامعتبر است.', 'aka-woopanel' ), array( 'status' => 400 ) );
		}

		// Enforce Client Safe Mode `bulk_price` lock on category-wide or multi-product bulk price edits.
		$is_bulk_price = ! empty( $body['bulk_category_adjustment'] )
			|| ( ! empty( $body['product_ids'] ) && is_array( $body['product_ids'] ) && count( $body['product_ids'] ) > 1 );

		if ( $is_bulk_price && ClientSafeModeService::is_section_locked( 'bulk_price' ) ) {
			return new \WP_Error(
				'aka_client_safe_mode_locked',
				__( 'تغییر قیمت گروهی در حالت محافظت کارفرما (Client Safe Mode) قفل شده است.', 'aka-woopanel' ),
				array(
					'status'  => 403,
					'section' => 'bulk_price',
				)
			);
		}

		return $this->respond_or_error( $this->products->quick_update( $body ) );
	}

	/**
	 * `GET /products/export-csv` — Streams UTF-8 with BOM CSV file directly.
	 */
	public function export_csv( \WP_REST_Request $request ): \WP_REST_Response {
		$export = $this->csv->build_export_csv( $request->get_params() );

		$response = new \WP_REST_Response( $export['content'], 200 );
		$response->header( 'Content-Type', 'text/csv; charset=utf-8' );
		$response->header( 'Content-Disposition', 'attachment; filename="' . $export['filename'] . '"' );
		$response->header( 'X-AKA-Export-Rows', (string) $export['row_count'] );
		$response->header( 'X-AKA-Raw-CSV', '1' );

		add_filter(
			'rest_pre_serve_request',
			static function ( bool $served, \WP_HTTP_Response $result ): bool {
				$headers = $result->get_headers();
				if ( isset( $headers['X-AKA-Raw-CSV'] ) && '1' === (string) $headers['X-AKA-Raw-CSV'] ) {
					// phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- Raw CSV download stream.
					echo (string) $result->get_data();
					return true;
				}
				return $served;
			},
			10,
			2
		);

		return $response;
	}

	/**
	 * `POST /products/import-csv` — Accepts `multipart/form-data` CSV upload (`file`).
	 */
	public function import_csv( \WP_REST_Request $request ): \WP_REST_Response|\WP_Error {
		$files = $request->get_file_params();
		$file  = isset( $files['file'] ) && is_array( $files['file'] ) ? $files['file'] : array();

		return $this->respond_or_error( $this->csv->import_csv( $file ) );
	}

	/**
	 * `POST /products/{id}/duplicate`
	 */
	public function duplicate_item( \WP_REST_Request $request ): \WP_REST_Response|\WP_Error {
		$id = absint( $request->get_param( 'id' ) );
		return $this->respond_or_error( $this->products->duplicate_product( $id ), 201 );
	}

	/**
	 * `DELETE /products/{id}`
	 */
	public function delete_item( $request ): \WP_REST_Response|\WP_Error {
		$id    = absint( $request->get_param( 'id' ) );
		$force = (bool) $request->get_param( 'force' );
		return $this->respond_or_error( $this->products->delete_product( $id, $force ) );
	}
}

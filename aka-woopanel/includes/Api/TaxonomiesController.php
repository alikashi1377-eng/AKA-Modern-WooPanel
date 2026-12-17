<?php
/**
 * Taxonomies & Global Attributes REST Controller (`/taxonomies`).
 *
 * Provides full CRUD endpoints for Product Categories (`product_cat`),
 * Product Tags (`product_tag`), and Global WooCommerce Attributes (`pa_*` + terms).
 *
 * @package AKA\WooPanel\Api
 */

declare(strict_types=1);

namespace AKA\WooPanel\Api;

use AKA\WooPanel\Services\CacheService;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class TaxonomiesController extends BaseController {

	private CacheService $cache;

	public function __construct( CacheService $cache ) {
		$this->cache     = $cache;
		$this->rest_base = 'taxonomies';
	}

	/**
	 * Register taxonomy CRUD routes.
	 */
	public function register_routes(): void {
		// Categories CRUD: GET/POST /taxonomies/categories & PUT/DELETE /taxonomies/categories/{id}
		register_rest_route(
			$this->namespace,
			'/' . $this->rest_base . '/categories',
			array(
				array(
					'methods'             => \WP_REST_Server::READABLE,
					'callback'            => array( $this, 'list_categories' ),
					'permission_callback' => array( $this, 'check_permissions' ),
				),
				array(
					'methods'             => \WP_REST_Server::CREATABLE,
					'callback'            => array( $this, 'create_category' ),
					'permission_callback' => array( $this, 'check_permissions' ),
				),
			)
		);

		register_rest_route(
			$this->namespace,
			'/' . $this->rest_base . '/categories/(?P<id>[\d]+)',
			array(
				array(
					'methods'             => \WP_REST_Server::EDITABLE,
					'callback'            => array( $this, 'update_category' ),
					'permission_callback' => array( $this, 'check_permissions' ),
				),
				array(
					'methods'             => \WP_REST_Server::DELETABLE,
					'callback'            => array( $this, 'delete_category' ),
					'permission_callback' => array( $this, 'check_permissions' ),
				),
			)
		);

		// Tags CRUD: GET/POST /taxonomies/tags & PUT/DELETE /taxonomies/tags/{id}
		register_rest_route(
			$this->namespace,
			'/' . $this->rest_base . '/tags',
			array(
				array(
					'methods'             => \WP_REST_Server::READABLE,
					'callback'            => array( $this, 'list_tags' ),
					'permission_callback' => array( $this, 'check_permissions' ),
				),
				array(
					'methods'             => \WP_REST_Server::CREATABLE,
					'callback'            => array( $this, 'create_tag' ),
					'permission_callback' => array( $this, 'check_permissions' ),
				),
			)
		);

		register_rest_route(
			$this->namespace,
			'/' . $this->rest_base . '/tags/(?P<id>[\d]+)',
			array(
				array(
					'methods'             => \WP_REST_Server::EDITABLE,
					'callback'            => array( $this, 'update_tag' ),
					'permission_callback' => array( $this, 'check_permissions' ),
				),
				array(
					'methods'             => \WP_REST_Server::DELETABLE,
					'callback'            => array( $this, 'delete_tag' ),
					'permission_callback' => array( $this, 'check_permissions' ),
				),
			)
		);

		// Global Attributes (`pa_*`) CRUD
		register_rest_route(
			$this->namespace,
			'/' . $this->rest_base . '/attributes',
			array(
				array(
					'methods'             => \WP_REST_Server::READABLE,
					'callback'            => array( $this, 'list_attributes' ),
					'permission_callback' => array( $this, 'check_permissions' ),
				),
				array(
					'methods'             => \WP_REST_Server::CREATABLE,
					'callback'            => array( $this, 'create_attribute' ),
					'permission_callback' => array( $this, 'check_permissions' ),
				),
			)
		);

		register_rest_route(
			$this->namespace,
			'/' . $this->rest_base . '/attributes/(?P<id>[\d]+)',
			array(
				array(
					'methods'             => \WP_REST_Server::EDITABLE,
					'callback'            => array( $this, 'update_attribute' ),
					'permission_callback' => array( $this, 'check_permissions' ),
				),
				array(
					'methods'             => \WP_REST_Server::DELETABLE,
					'callback'            => array( $this, 'delete_attribute' ),
					'permission_callback' => array( $this, 'check_permissions' ),
				),
			)
		);

		// Global Attribute Terms CRUD: POST /taxonomies/attributes/{id}/terms & DELETE /taxonomies/attributes/{id}/terms/{term_id}
		register_rest_route(
			$this->namespace,
			'/' . $this->rest_base . '/attributes/(?P<id>[\d]+)/terms',
			array(
				array(
					'methods'             => \WP_REST_Server::CREATABLE,
					'callback'            => array( $this, 'create_attribute_term' ),
					'permission_callback' => array( $this, 'check_permissions' ),
				),
			)
		);

		register_rest_route(
			$this->namespace,
			'/' . $this->rest_base . '/attributes/(?P<id>[\d]+)/terms/(?P<term_id>[\d]+)',
			array(
				array(
					'methods'             => \WP_REST_Server::DELETABLE,
					'callback'            => array( $this, 'delete_attribute_term' ),
					'permission_callback' => array( $this, 'check_permissions' ),
				),
			)
		);
	}

	/**
	 * `GET /taxonomies/categories`
	 */
	public function list_categories( \WP_REST_Request $request ): \WP_REST_Response|\WP_Error {
		$search = sanitize_text_field( (string) $request->get_param( 'search' ) );
		$terms  = get_terms(
			array(
				'taxonomy'   => 'product_cat',
				'hide_empty' => false,
				'search'     => $search,
				'orderby'    => 'name',
				'order'      => 'ASC',
			)
		);

		if ( is_wp_error( $terms ) ) {
			return $terms;
		}

		$items = array();
		foreach ( $terms as $term ) {
			$thumb_id = (int) get_term_meta( $term->term_id, 'thumbnail_id', true );
			$items[]  = array(
				'id'           => (int) $term->term_id,
				'name'         => $term->name,
				'slug'         => $term->slug,
				'parent'       => (int) $term->parent,
				'description'  => $term->description,
				'count'        => (int) $term->count,
				'thumbnail_id' => $thumb_id,
				'image_url'    => $thumb_id ? (string) wp_get_attachment_image_url( $thumb_id, 'thumbnail' ) : '',
			);
		}

		return $this->respond( array( 'items' => $items, 'total' => count( $items ) ) );
	}

	/**
	 * `POST /taxonomies/categories`
	 */
	public function create_category( \WP_REST_Request $request ): \WP_REST_Response|\WP_Error {
		$body = $request->get_json_params();
		$name = sanitize_text_field( (string) ( $body['name'] ?? '' ) );
		if ( '' === $name ) {
			return new \WP_Error( 'aka_missing_name', __( 'نام دسته‌بندی الزامی است.', 'aka-woopanel' ), array( 'status' => 400 ) );
		}

		$args = array(
			'slug'        => sanitize_title( (string) ( $body['slug'] ?? '' ) ),
			'parent'      => absint( $body['parent'] ?? 0 ),
			'description' => sanitize_textarea_field( (string) ( $body['description'] ?? '' ) ),
		);

		$created = wp_insert_term( $name, 'product_cat', $args );
		if ( is_wp_error( $created ) ) {
			return new \WP_Error( 'aka_category_create_failed', $created->get_error_message(), array( 'status' => 400 ) );
		}

		$term_id = (int) $created['term_id'];
		if ( ! empty( $body['thumbnail_id'] ) ) {
			update_term_meta( $term_id, 'thumbnail_id', absint( $body['thumbnail_id'] ) );
		}

		$term = get_term( $term_id, 'product_cat' );
		return $this->respond(
			array(
				'id'          => $term_id,
				'name'        => $term->name,
				'slug'        => $term->slug,
				'parent'      => (int) $term->parent,
				'description' => $term->description,
				'count'       => (int) $term->count,
			),
			201
		);
	}

	/**
	 * `PUT /taxonomies/categories/{id}`
	 */
	public function update_category( \WP_REST_Request $request ): \WP_REST_Response|\WP_Error {
		$term_id = absint( $request->get_param( 'id' ) );
		$body    = $request->get_json_params();
		$args    = array();

		if ( isset( $body['name'] ) ) {
			$args['name'] = sanitize_text_field( (string) $body['name'] );
		}
		if ( isset( $body['slug'] ) ) {
			$args['slug'] = sanitize_title( (string) $body['slug'] );
		}
		if ( array_key_exists( 'parent', $body ) ) {
			$args['parent'] = absint( $body['parent'] );
		}
		if ( isset( $body['description'] ) ) {
			$args['description'] = sanitize_textarea_field( (string) $body['description'] );
		}

		$updated = wp_update_term( $term_id, 'product_cat', $args );
		if ( is_wp_error( $updated ) ) {
			return new \WP_Error( 'aka_category_update_failed', $updated->get_error_message(), array( 'status' => 400 ) );
		}

		if ( array_key_exists( 'thumbnail_id', $body ) ) {
			update_term_meta( $term_id, 'thumbnail_id', absint( $body['thumbnail_id'] ) );
		}

		$term = get_term( $term_id, 'product_cat' );
		return $this->respond(
			array(
				'id'          => $term_id,
				'name'        => $term->name,
				'slug'        => $term->slug,
				'parent'      => (int) $term->parent,
				'description' => $term->description,
				'count'       => (int) $term->count,
			)
		);
	}

	/**
	 * `DELETE /taxonomies/categories/{id}`
	 */
	public function delete_category( \WP_REST_Request $request ): \WP_REST_Response|\WP_Error {
		$term_id = absint( $request->get_param( 'id' ) );
		$deleted = wp_delete_term( $term_id, 'product_cat' );

		if ( is_wp_error( $deleted ) || ! $deleted ) {
			return new \WP_Error( 'aka_category_delete_failed', __( 'حذف دسته‌بندی ناموفق بود.', 'aka-woopanel' ), array( 'status' => 400 ) );
		}

		return $this->respond( array( 'deleted' => true, 'id' => $term_id ) );
	}

	/**
	 * `GET /taxonomies/tags`
	 */
	public function list_tags( \WP_REST_Request $request ): \WP_REST_Response|\WP_Error {
		$search = sanitize_text_field( (string) $request->get_param( 'search' ) );
		$terms  = get_terms(
			array(
				'taxonomy'   => 'product_tag',
				'hide_empty' => false,
				'search'     => $search,
				'orderby'    => 'name',
				'order'      => 'ASC',
			)
		);

		if ( is_wp_error( $terms ) ) {
			return $terms;
		}

		$items = array_map(
			static fn( \WP_Term $t ): array => array(
				'id'          => (int) $t->term_id,
				'name'        => $t->name,
				'slug'        => $t->slug,
				'description' => $t->description,
				'count'       => (int) $t->count,
			),
			$terms
		);

		return $this->respond( array( 'items' => $items, 'total' => count( $items ) ) );
	}

	/**
	 * `POST /taxonomies/tags`
	 */
	public function create_tag( \WP_REST_Request $request ): \WP_REST_Response|\WP_Error {
		$body = $request->get_json_params();
		$name = sanitize_text_field( (string) ( $body['name'] ?? '' ) );
		if ( '' === $name ) {
			return new \WP_Error( 'aka_missing_tag_name', __( 'نام برچسب الزامی است.', 'aka-woopanel' ), array( 'status' => 400 ) );
		}

		$created = wp_insert_term(
			$name,
			'product_tag',
			array(
				'slug'        => sanitize_title( (string) ( $body['slug'] ?? '' ) ),
				'description' => sanitize_textarea_field( (string) ( $body['description'] ?? '' ) ),
			)
		);

		if ( is_wp_error( $created ) ) {
			return new \WP_Error( 'aka_tag_create_failed', $created->get_error_message(), array( 'status' => 400 ) );
		}

		$term = get_term( (int) $created['term_id'], 'product_tag' );
		return $this->respond(
			array(
				'id'          => (int) $term->term_id,
				'name'        => $term->name,
				'slug'        => $term->slug,
				'description' => $term->description,
				'count'       => (int) $term->count,
			),
			201
		);
	}

	/**
	 * `PUT /taxonomies/tags/{id}`
	 */
	public function update_tag( \WP_REST_Request $request ): \WP_REST_Response|\WP_Error {
		$term_id = absint( $request->get_param( 'id' ) );
		$body    = $request->get_json_params();
		$args    = array();

		if ( isset( $body['name'] ) ) {
			$args['name'] = sanitize_text_field( (string) $body['name'] );
		}
		if ( isset( $body['slug'] ) ) {
			$args['slug'] = sanitize_title( (string) $body['slug'] );
		}
		if ( isset( $body['description'] ) ) {
			$args['description'] = sanitize_textarea_field( (string) $body['description'] );
		}

		$updated = wp_update_term( $term_id, 'product_tag', $args );
		if ( is_wp_error( $updated ) ) {
			return new \WP_Error( 'aka_tag_update_failed', $updated->get_error_message(), array( 'status' => 400 ) );
		}

		$term = get_term( $term_id, 'product_tag' );
		return $this->respond(
			array(
				'id'          => (int) $term->term_id,
				'name'        => $term->name,
				'slug'        => $term->slug,
				'description' => $term->description,
				'count'       => (int) $term->count,
			)
		);
	}

	/**
	 * `DELETE /taxonomies/tags/{id}`
	 */
	public function delete_tag( \WP_REST_Request $request ): \WP_REST_Response|\WP_Error {
		$term_id = absint( $request->get_param( 'id' ) );
		$deleted = wp_delete_term( $term_id, 'product_tag' );

		if ( is_wp_error( $deleted ) || ! $deleted ) {
			return new \WP_Error( 'aka_tag_delete_failed', __( 'حذف برچسب ناموفق بود.', 'aka-woopanel' ), array( 'status' => 400 ) );
		}

		return $this->respond( array( 'deleted' => true, 'id' => $term_id ) );
	}

	/**
	 * `GET /taxonomies/attributes`
	 */
	public function list_attributes(): \WP_REST_Response {
		$taxonomies = wc_get_attribute_taxonomies();
		$items      = array();

		foreach ( $taxonomies as $attr ) {
			$taxonomy = wc_attribute_taxonomy_name( $attr->attribute_name );
			$terms    = taxonomy_exists( $taxonomy )
				? get_terms(
					array(
						'taxonomy'   => $taxonomy,
						'hide_empty' => false,
					)
				)
				: array();

			$serialized_terms = array();
			if ( is_array( $terms ) ) {
				foreach ( $terms as $term ) {
					$serialized_terms[] = array(
						'id'    => (int) $term->term_id,
						'name'  => $term->name,
						'slug'  => $term->slug,
						'count' => (int) $term->count,
					);
				}
			}

			$items[] = array(
				'id'           => (int) $attr->attribute_id,
				'name'         => $attr->attribute_label,
				'slug'         => $taxonomy,
				'raw_slug'     => $attr->attribute_name,
				'type'         => $attr->attribute_type,
				'order_by'     => $attr->attribute_orderby,
				'has_archives' => (bool) $attr->attribute_public,
				'terms'        => $serialized_terms,
			);
		}

		return $this->respond( array( 'items' => $items, 'total' => count( $items ) ) );
	}

	/**
	 * `POST /taxonomies/attributes`
	 */
	public function create_attribute( \WP_REST_Request $request ): \WP_REST_Response|\WP_Error {
		$body = $request->get_json_params();
		$name = sanitize_text_field( (string) ( $body['name'] ?? '' ) );
		if ( '' === $name ) {
			return new \WP_Error( 'aka_missing_attr_name', __( 'عنوان ویژگی الزامی است.', 'aka-woopanel' ), array( 'status' => 400 ) );
		}

		$slug = wc_sanitize_taxonomy_name( (string) ( $body['slug'] ?? $name ) );
		$slug = preg_replace( '/^pa_/', '', $slug ) ?? $slug;

		$attr_id = wc_create_attribute(
			array(
				'name'         => $name,
				'slug'         => $slug,
				'type'         => sanitize_key( (string) ( $body['type'] ?? 'select' ) ),
				'order_by'     => sanitize_key( (string) ( $body['order_by'] ?? 'menu_order' ) ),
				'has_archives' => (bool) ( $body['has_archives'] ?? false ),
			)
		);

		if ( is_wp_error( $attr_id ) ) {
			return new \WP_Error( 'aka_attr_create_failed', $attr_id->get_error_message(), array( 'status' => 400 ) );
		}

		delete_transient( 'wc_attribute_taxonomies' );
		$taxonomy = wc_attribute_taxonomy_name( $slug );

		if ( ! taxonomy_exists( $taxonomy ) ) {
			register_taxonomy( $taxonomy, array( 'product' ), array( 'hierarchical' => false ) );
		}

		$created_terms = array();
		if ( ! empty( $body['terms'] ) && is_array( $body['terms'] ) ) {
			foreach ( $body['terms'] as $term_name ) {
				$clean_term = sanitize_text_field( (string) $term_name );
				if ( '' === $clean_term ) {
					continue;
				}
				$inserted = wp_insert_term( $clean_term, $taxonomy );
				if ( ! is_wp_error( $inserted ) ) {
					$t               = get_term( (int) $inserted['term_id'], $taxonomy );
					$created_terms[] = array(
						'id'   => (int) $t->term_id,
						'name' => $t->name,
						'slug' => $t->slug,
					);
				}
			}
		}

		return $this->respond(
			array(
				'id'       => (int) $attr_id,
				'name'     => $name,
				'slug'     => $taxonomy,
				'raw_slug' => $slug,
				'terms'    => $created_terms,
			),
			201
		);
	}

	/**
	 * `PUT /taxonomies/attributes/{id}`
	 */
	public function update_attribute( \WP_REST_Request $request ): \WP_REST_Response|\WP_Error {
		$attr_id  = absint( $request->get_param( 'id' ) );
		$existing = wc_get_attribute( $attr_id );
		if ( ! $existing ) {
			return new \WP_Error( 'aka_attr_not_found', __( 'ویژگی مورد نظر یافت نشد.', 'aka-woopanel' ), array( 'status' => 404 ) );
		}

		$body    = $request->get_json_params();
		$updated = wc_update_attribute(
			$attr_id,
			array(
				'name'         => sanitize_text_field( (string) ( $body['name'] ?? $existing->name ) ),
				'slug'         => preg_replace( '/^pa_/', '', wc_sanitize_taxonomy_name( (string) ( $body['slug'] ?? $existing->slug ) ) ),
				'type'         => sanitize_key( (string) ( $body['type'] ?? $existing->type ) ),
				'order_by'     => sanitize_key( (string) ( $body['order_by'] ?? $existing->order_by ) ),
				'has_archives' => array_key_exists( 'has_archives', $body ) ? (bool) $body['has_archives'] : $existing->has_archives,
			)
		);

		if ( is_wp_error( $updated ) ) {
			return new \WP_Error( 'aka_attr_update_failed', $updated->get_error_message(), array( 'status' => 400 ) );
		}

		delete_transient( 'wc_attribute_taxonomies' );
		$refreshed = wc_get_attribute( $attr_id );

		return $this->respond(
			array(
				'id'           => $attr_id,
				'name'         => $refreshed ? $refreshed->name : '',
				'slug'         => $refreshed ? $refreshed->slug : '',
				'type'         => $refreshed ? $refreshed->type : 'select',
				'order_by'     => $refreshed ? $refreshed->order_by : 'menu_order',
				'has_archives' => $refreshed ? (bool) $refreshed->has_archives : false,
			)
		);
	}

	/**
	 * `DELETE /taxonomies/attributes/{id}`
	 */
	public function delete_attribute( \WP_REST_Request $request ): \WP_REST_Response|\WP_Error {
		$attr_id = absint( $request->get_param( 'id' ) );
		$deleted = wc_delete_attribute( $attr_id );

		if ( ! $deleted ) {
			return new \WP_Error( 'aka_attr_delete_failed', __( 'حذف ویژگی سراسری ناموفق بود.', 'aka-woopanel' ), array( 'status' => 400 ) );
		}

		delete_transient( 'wc_attribute_taxonomies' );
		$this->cache->invalidate_analytics();

		return $this->respond( array( 'deleted' => true, 'id' => $attr_id ) );
	}

	/**
	 * `POST /taxonomies/attributes/{id}/terms`
	 */
	public function create_attribute_term( \WP_REST_Request $request ): \WP_REST_Response|\WP_Error {
		$attr_id = absint( $request->get_param( 'id' ) );
		$attr    = wc_get_attribute( $attr_id );
		if ( ! $attr ) {
			return new \WP_Error( 'aka_attr_not_found', __( 'ویژگی مورد نظر یافت نشد.', 'aka-woopanel' ), array( 'status' => 404 ) );
		}

		$body = $request->get_json_params();
		$name = sanitize_text_field( (string) ( $body['name'] ?? '' ) );
		if ( '' === $name ) {
			return new \WP_Error( 'aka_missing_term_name', __( 'نام مقدار ویژگی الزامی است.', 'aka-woopanel' ), array( 'status' => 400 ) );
		}

		$created = wp_insert_term(
			$name,
			$attr->slug,
			array(
				'slug' => sanitize_title( (string) ( $body['slug'] ?? '' ) ),
			)
		);

		if ( is_wp_error( $created ) ) {
			return new \WP_Error( 'aka_attr_term_failed', $created->get_error_message(), array( 'status' => 400 ) );
		}

		$term = get_term( (int) $created['term_id'], $attr->slug );
		return $this->respond(
			array(
				'id'       => (int) $term->term_id,
				'name'     => $term->name,
				'slug'     => $term->slug,
				'taxonomy' => $attr->slug,
			),
			201
		);
	}

	/**
	 * `DELETE /taxonomies/attributes/{id}/terms/{term_id}`
	 */
	public function delete_attribute_term( \WP_REST_Request $request ): \WP_REST_Response|\WP_Error {
		$attr_id = absint( $request->get_param( 'id' ) );
		$term_id = absint( $request->get_param( 'term_id' ) );
		$attr    = wc_get_attribute( $attr_id );

		if ( ! $attr ) {
			return new \WP_Error( 'aka_attr_not_found', __( 'ویژگی مورد نظر یافت نشد.', 'aka-woopanel' ), array( 'status' => 404 ) );
		}

		$deleted = wp_delete_term( $term_id, $attr->slug );
		if ( is_wp_error( $deleted ) || ! $deleted ) {
			return new \WP_Error( 'aka_attr_term_delete_failed', __( 'حذف مقدار ویژگی ناموفق بود.', 'aka-woopanel' ), array( 'status' => 400 ) );
		}

		return $this->respond( array( 'deleted' => true, 'term_id' => $term_id, 'attribute_id' => $attr_id ) );
	}
}

<?php
/**
 * Full WooCommerce CRUD Product Service.
 *
 * Manages Simple, Variable, Variation, Grouped, and External products
 * exclusively through official WooCommerce CRUD classes.
 *
 * @package AKA\WooPanel\Services
 */

declare(strict_types=1);

namespace AKA\WooPanel\Services;

use AKA\WooPanel\Database\AuditLogger;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class ProductService {

	private AuditLogger $audit_logger;
	private CacheService $cache;
	private JalaliService $jalali;

	public function __construct( AuditLogger $audit_logger, CacheService $cache, JalaliService $jalali ) {
		$this->audit_logger = $audit_logger;
		$this->cache        = $cache;
		$this->jalali       = $jalali;
	}

	/**
	 * Paginated product catalog list with search, category, stock status, type filters,
	 * and calculated profit margin per product.
	 *
	 * @param array<string, mixed> $filters Request query filters.
	 * @return array<string, mixed>
	 */
	public function list_products( array $filters ): array {
		$page         = max( 1, (int) ( $filters['page'] ?? 1 ) );
		$per_page     = min( 100, max( 1, (int) ( $filters['per_page'] ?? 20 ) ) );
		$search       = sanitize_text_field( (string) ( $filters['search'] ?? '' ) );
		$category     = sanitize_text_field( (string) ( $filters['category'] ?? '' ) );
		$stock_status = sanitize_key( (string) ( $filters['stock_status'] ?? '' ) );
		$type         = sanitize_key( (string) ( $filters['type'] ?? '' ) );
		$status       = sanitize_key( (string) ( $filters['status'] ?? '' ) );
		$missing_cost = sanitize_key( (string) ( $filters['missing_cost'] ?? '' ) );
		$orderby      = sanitize_key( (string) ( $filters['orderby'] ?? 'date' ) );
		$order        = 'ASC' === strtoupper( (string) ( $filters['order'] ?? 'DESC' ) ) ? 'ASC' : 'DESC';

		$query_args = array(
			'paginate' => true,
			'page'     => $page,
			'limit'    => $per_page,
			'orderby'  => in_array( $orderby, array( 'date', 'title', 'ID', 'modified', 'price' ), true ) ? $orderby : 'date',
			'order'    => $order,
			'status'   => '' !== $status ? array( $status ) : array( 'publish', 'draft', 'pending', 'private' ),
			'type'     => '' !== $type ? array( $type ) : array( 'simple', 'variable', 'grouped', 'external' ),
		);

		if ( '' !== $search ) {
			$query_args['s'] = $search;
		}

		if ( '' !== $category ) {
			if ( is_numeric( $category ) ) {
				$term = get_term( (int) $category, 'product_cat' );
				if ( $term && ! is_wp_error( $term ) ) {
					$query_args['category'] = array( $term->slug );
				}
			} else {
				$query_args['category'] = array( $category );
			}
		}

		if ( in_array( $stock_status, array( 'instock', 'outofstock', 'onbackorder' ), true ) ) {
			$query_args['stock_status'] = $stock_status;
		}

		if ( in_array( $missing_cost, array( '1', 'true', 'yes' ), true ) ) {
			$query_args['meta_query'] = array(
				'relation' => 'OR',
				array(
					'key'     => AKA_WOOPANEL_COST_META_KEY,
					'compare' => 'NOT EXISTS',
				),
				array(
					'key'     => AKA_WOOPANEL_COST_META_KEY,
					'value'   => array( '', '0' ),
					'compare' => 'IN',
				),
			);
		}

		/** @var \stdClass $results */
		$results = wc_get_products( $query_args );
		$items   = array();

		foreach ( $results->products as $product ) {
			if ( $product instanceof \WC_Product ) {
				$items[] = $this->serialize_summary( $product );
			}
		}

		return array(
			'items'       => $items,
			'total'       => (int) $results->total,
			'page'        => $page,
			'per_page'    => $per_page,
			'total_pages' => (int) $results->max_num_pages,
		);
	}

	/**
	 * Fetch complete product details including all WooCommerce fields & variations.
	 *
	 * @return array<string, mixed>|\WP_Error
	 */
	public function get_product_detail( int $product_id ): array|\WP_Error {
		$product = wc_get_product( $product_id );
		if ( ! $product instanceof \WC_Product ) {
			return new \WP_Error(
				'aka_product_not_found',
				__( 'محصول مورد نظر یافت نشد.', 'aka-woopanel' ),
				array( 'status' => 404 )
			);
		}

		return $this->serialize_full( $product );
	}

	/**
	 * Create or update any WooCommerce product type via CRUD classes.
	 *
	 * @param int|null             $product_id Null to create, positive int to update.
	 * @param array<string, mixed> $payload    Sanitized request payload.
	 * @return array<string, mixed>|\WP_Error
	 */
	public function save_product( ?int $product_id, array $payload ): array|\WP_Error {
		$requested_type = sanitize_key( (string) ( $payload['type'] ?? 'simple' ) );
		if ( ! in_array( $requested_type, array( 'simple', 'variable', 'grouped', 'external' ), true ) ) {
			$requested_type = 'simple';
		}

		if ( null !== $product_id && $product_id > 0 ) {
			$existing = wc_get_product( $product_id );
			if ( ! $existing instanceof \WC_Product ) {
				return new \WP_Error(
					'aka_product_not_found',
					__( 'محصول مورد نظر برای ویرایش یافت نشد.', 'aka-woopanel' ),
					array( 'status' => 404 )
				);
			}

			if ( isset( $payload['type'] ) && $existing->get_type() !== $requested_type ) {
				$classname = \WC_Product_Factory::get_product_classname( $product_id, $requested_type );
				$product   = new $classname( $product_id );
			} else {
				$product = $existing;
			}
		} else {
			$product = match ( $requested_type ) {
				'variable' => new \WC_Product_Variable(),
				'grouped'  => new \WC_Product_Grouped(),
				'external' => new \WC_Product_External(),
				default    => new \WC_Product_Simple(),
			};
		}

		// Core identity fields.
		if ( isset( $payload['name'] ) ) {
			$product->set_name( sanitize_text_field( (string) $payload['name'] ) );
		}
		if ( isset( $payload['slug'] ) ) {
			$product->set_slug( sanitize_title( (string) $payload['slug'] ) );
		}
		if ( isset( $payload['status'] ) ) {
			$status = sanitize_key( (string) $payload['status'] );
			if ( in_array( $status, array( 'publish', 'draft', 'pending', 'private' ), true ) ) {
				$product->set_status( $status );
			}
		}
		if ( isset( $payload['description'] ) ) {
			$product->set_description( wp_kses_post( (string) $payload['description'] ) );
		}
		if ( isset( $payload['short_description'] ) ) {
			$product->set_short_description( wp_kses_post( (string) $payload['short_description'] ) );
		}

		// Pricing & sale schedule.
		if ( array_key_exists( 'regular_price', $payload ) ) {
			$reg = $this->normalize_price_input( $payload['regular_price'] );
			$product->set_regular_price( $reg );
		}
		if ( array_key_exists( 'sale_price', $payload ) ) {
			$sale = $this->normalize_price_input( $payload['sale_price'] );
			$product->set_sale_price( $sale );
		}
		if ( isset( $payload['sale_dates'] ) && is_array( $payload['sale_dates'] ) ) {
			$from = sanitize_text_field( (string) ( $payload['sale_dates']['from'] ?? '' ) );
			$to   = sanitize_text_field( (string) ( $payload['sale_dates']['to'] ?? '' ) );
			$product->set_date_on_sale_from( '' !== $from ? $from : null );
			$product->set_date_on_sale_to( '' !== $to ? $to : null );
		}
		if ( array_key_exists( AKA_WOOPANEL_COST_META_KEY, $payload ) ) {
			$cost = $this->normalize_price_input( $payload[ AKA_WOOPANEL_COST_META_KEY ] );
			$product->update_meta_data( AKA_WOOPANEL_COST_META_KEY, $cost );
		}

		// Inventory & SKU.
		if ( array_key_exists( 'sku', $payload ) ) {
			$sku = sanitize_text_field( (string) $payload['sku'] );
			try {
				$product->set_sku( $sku );
			} catch ( \WC_Data_Exception $e ) {
				return new \WP_Error( 'aka_invalid_sku', $e->getMessage(), array( 'status' => 400 ) );
			}
		}
		if ( array_key_exists( 'manage_stock', $payload ) ) {
			$product->set_manage_stock( (bool) $payload['manage_stock'] );
		}
		if ( array_key_exists( 'stock_quantity', $payload ) ) {
			$qty = null === $payload['stock_quantity'] || '' === $payload['stock_quantity']
				? null
				: (int) $payload['stock_quantity'];
			$product->set_stock_quantity( $qty );
		}
		if ( isset( $payload['stock_status'] ) ) {
			$stock_status = sanitize_key( (string) $payload['stock_status'] );
			if ( in_array( $stock_status, array( 'instock', 'outofstock', 'onbackorder' ), true ) ) {
				$product->set_stock_status( $stock_status );
			}
		}
		if ( isset( $payload['backorders'] ) ) {
			$backorders = sanitize_key( (string) $payload['backorders'] );
			if ( in_array( $backorders, array( 'no', 'notify', 'yes' ), true ) ) {
				$product->set_backorders( $backorders );
			}
		}

		// Shipping & dimensions.
		if ( array_key_exists( 'weight', $payload ) ) {
			$product->set_weight( wc_format_decimal( (string) $payload['weight'] ) );
		}
		if ( isset( $payload['dimensions'] ) && is_array( $payload['dimensions'] ) ) {
			if ( array_key_exists( 'length', $payload['dimensions'] ) ) {
				$product->set_length( wc_format_decimal( (string) $payload['dimensions']['length'] ) );
			}
			if ( array_key_exists( 'width', $payload['dimensions'] ) ) {
				$product->set_width( wc_format_decimal( (string) $payload['dimensions']['width'] ) );
			}
			if ( array_key_exists( 'height', $payload['dimensions'] ) ) {
				$product->set_height( wc_format_decimal( (string) $payload['dimensions']['height'] ) );
			}
		}
		if ( array_key_exists( 'shipping_class_id', $payload ) ) {
			$product->set_shipping_class_id( absint( $payload['shipping_class_id'] ) );
		} elseif ( isset( $payload['shipping_class'] ) && '' !== $payload['shipping_class'] ) {
			$term = get_term_by( 'slug', sanitize_title( (string) $payload['shipping_class'] ), 'product_shipping_class' );
			if ( $term && ! is_wp_error( $term ) ) {
				$product->set_shipping_class_id( (int) $term->term_id );
			}
		}

		// Taxonomies & media.
		if ( isset( $payload['categories'] ) && is_array( $payload['categories'] ) ) {
			$product->set_category_ids( array_values( array_filter( array_map( 'absint', $payload['categories'] ) ) ) );
		}
		if ( isset( $payload['tags'] ) && is_array( $payload['tags'] ) ) {
			$product->set_tag_ids( array_values( array_filter( array_map( 'absint', $payload['tags'] ) ) ) );
		}
		if ( array_key_exists( 'image_id', $payload ) ) {
			$product->set_image_id( absint( $payload['image_id'] ) );
		}
		if ( isset( $payload['gallery_ids'] ) && is_array( $payload['gallery_ids'] ) ) {
			$product->set_gallery_image_ids( array_values( array_filter( array_map( 'absint', $payload['gallery_ids'] ) ) ) );
		}

		// Linked products & advanced flags.
		if ( isset( $payload['upsell_ids'] ) && is_array( $payload['upsell_ids'] ) ) {
			$product->set_upsell_ids( array_values( array_filter( array_map( 'absint', $payload['upsell_ids'] ) ) ) );
		}
		if ( isset( $payload['cross_sell_ids'] ) && is_array( $payload['cross_sell_ids'] ) ) {
			$product->set_cross_sell_ids( array_values( array_filter( array_map( 'absint', $payload['cross_sell_ids'] ) ) ) );
		}
		if ( array_key_exists( 'virtual', $payload ) ) {
			$product->set_virtual( (bool) $payload['virtual'] );
		}
		if ( array_key_exists( 'downloadable', $payload ) ) {
			$product->set_downloadable( (bool) $payload['downloadable'] );
		}
		if ( isset( $payload['downloads'] ) && is_array( $payload['downloads'] ) ) {
			$downloads = array();
			foreach ( $payload['downloads'] as $dl ) {
				if ( ! is_array( $dl ) || empty( $dl['file'] ) ) {
					continue;
				}
				$download = new \WC_Product_Download();
				$download->set_id( sanitize_text_field( (string) ( $dl['id'] ?? wp_generate_uuid4() ) ) );
				$download->set_name( sanitize_text_field( (string) ( $dl['name'] ?? basename( (string) $dl['file'] ) ) ) );
				$download->set_file( esc_url_raw( (string) $dl['file'] ) );
				$downloads[] = $download;
			}
			$product->set_downloads( $downloads );
		}
		if ( array_key_exists( 'purchase_note', $payload ) ) {
			$product->set_purchase_note( wp_kses_post( (string) $payload['purchase_note'] ) );
		}

		// Type-specific fields.
		if ( $product instanceof \WC_Product_Grouped && isset( $payload['grouped_products'] ) && is_array( $payload['grouped_products'] ) ) {
			$product->set_children( array_values( array_filter( array_map( 'absint', $payload['grouped_products'] ) ) ) );
		}
		if ( $product instanceof \WC_Product_External ) {
			if ( isset( $payload['external_url'] ) ) {
				$product->set_product_url( esc_url_raw( (string) $payload['external_url'] ) );
			}
			if ( isset( $payload['button_text'] ) ) {
				$product->set_button_text( sanitize_text_field( (string) $payload['button_text'] ) );
			}
		}

		// Attributes.
		if ( isset( $payload['attributes'] ) && is_array( $payload['attributes'] ) ) {
			$product->set_attributes( $this->build_product_attributes( $payload['attributes'] ) );
		}

		$saved_id = $product->save();

		// Persist inline variations updates when saving a Variable product.
		if ( $product instanceof \WC_Product_Variable && isset( $payload['variations'] ) && is_array( $payload['variations'] ) ) {
			$this->sync_inline_variations( $saved_id, $payload['variations'] );
			\WC_Product_Variable::sync( $saved_id );
		}

		$this->cache->invalidate_analytics();

		$refreshed = wc_get_product( $saved_id );
		if ( ! $refreshed instanceof \WC_Product ) {
			return new \WP_Error( 'aka_product_save_failed', __( 'خطا در ذخیره‌سازی محصول.', 'aka-woopanel' ), array( 'status' => 500 ) );
		}

		return $this->serialize_full( $refreshed );
	}

	/**
	 * Automatically generate all Cartesian combinations of variations for a Variable product.
	 *
	 * @param int                  $product_id Parent variable product ID.
	 * @param array<string, mixed> $payload    Optional attribute overrides and default pricing/stock.
	 * @return array<string, mixed>|\WP_Error
	 */
	public function generate_variations( int $product_id, array $payload ): array|\WP_Error {
		$product = wc_get_product( $product_id );
		if ( ! $product instanceof \WC_Product_Variable ) {
			return new \WP_Error(
				'aka_not_variable_product',
				__( 'تولید خودکار متغیر فقط برای محصولات متغیر (Variable) امکان‌پذیر است.', 'aka-woopanel' ),
				array( 'status' => 400 )
			);
		}

		// If caller supplied attributes in the request, attach them to the parent first.
		if ( ! empty( $payload['attributes'] ) && is_array( $payload['attributes'] ) ) {
			$attrs_with_variation_flag = array_map(
				static function ( array $attr ): array {
					$attr['variation'] = true;
					$attr['visible']   = $attr['visible'] ?? true;
					return $attr;
				},
				$payload['attributes']
			);
			$product->set_attributes( $this->build_product_attributes( $attrs_with_variation_flag ) );
			$product->save();
			$product = wc_get_product( $product_id );
		}

		/** @var array<string, array<int, string>> $variation_options */
		$variation_options = array();
		foreach ( $product->get_attributes() as $attribute ) {
			if ( ! $attribute instanceof \WC_Product_Attribute || ! $attribute->get_variation() ) {
				continue;
			}

			$attr_key = sanitize_title( $attribute->get_name() );
			if ( $attribute->is_taxonomy() ) {
				$slugs = array();
				foreach ( $attribute->get_options() as $term_id ) {
					$term = get_term( (int) $term_id, $attribute->get_name() );
					if ( $term && ! is_wp_error( $term ) ) {
						$slugs[] = $term->slug;
					}
				}
				if ( ! empty( $slugs ) ) {
					$variation_options[ $attr_key ] = array_values( array_unique( $slugs ) );
				}
			} else {
				$values = array_values( array_unique( array_filter( array_map( 'trim', $attribute->get_options() ) ) ) );
				if ( ! empty( $values ) ) {
					$variation_options[ $attr_key ] = $values;
				}
			}
		}

		if ( empty( $variation_options ) ) {
			return new \WP_Error(
				'aka_no_variation_attributes',
				__( 'هیچ ویژگی قابل متغیرسازی با مقدار معتبر برای این محصول تعریف نشده است.', 'aka-woopanel' ),
				array( 'status' => 400 )
			);
		}

		$combinations = $this->cartesian_product( $variation_options );
		$max_limit    = max( 1, min( 200, (int) ( $payload['limit'] ?? 100 ) ) );
		$combinations = array_slice( $combinations, 0, $max_limit );

		// Build signature index of already existing variations to prevent duplicates.
		$existing_signatures = array();
		foreach ( $product->get_children() as $child_id ) {
			$child = wc_get_product( $child_id );
			if ( $child instanceof \WC_Product_Variation ) {
				$existing_signatures[ $this->variation_signature( $child->get_attributes() ) ] = $child_id;
			}
		}

		$default_regular = isset( $payload['default_regular_price'] )
			? $this->normalize_price_input( $payload['default_regular_price'] )
			: (string) $product->get_regular_price();
		$default_cost    = isset( $payload['default_cost_price'] )
			? $this->normalize_price_input( $payload['default_cost_price'] )
			: (string) $product->get_meta( AKA_WOOPANEL_COST_META_KEY, true );
		$default_stock   = array_key_exists( 'default_stock_quantity', $payload )
			? (int) $payload['default_stock_quantity']
			: null;

		$created_ids = array();
		$skipped     = 0;

		foreach ( $combinations as $combo ) {
			$sig = $this->variation_signature( $combo );
			if ( isset( $existing_signatures[ $sig ] ) ) {
				$skipped++;
				continue;
			}

			$variation = new \WC_Product_Variation();
			$variation->set_parent_id( $product_id );
			$variation->set_status( 'publish' );
			$variation->set_attributes( $combo );

			if ( '' !== $default_regular ) {
				$variation->set_regular_price( $default_regular );
			}
			if ( '' !== $default_cost ) {
				$variation->update_meta_data( AKA_WOOPANEL_COST_META_KEY, $default_cost );
			}
			if ( null !== $default_stock ) {
				$variation->set_manage_stock( true );
				$variation->set_stock_quantity( $default_stock );
				$variation->set_stock_status( $default_stock > 0 ? 'instock' : 'outofstock' );
			}

			$created_ids[] = $variation->save();
		}

		\WC_Product_Variable::sync( $product_id );
		$this->cache->invalidate_analytics();

		$updated_parent = wc_get_product( $product_id );

		return array(
			'product_id'    => $product_id,
			'created_count' => count( $created_ids ),
			'skipped_count' => $skipped,
			'created_ids'   => $created_ids,
			'variations'    => $updated_parent instanceof \WC_Product_Variable ? $this->serialize_variations( $updated_parent ) : array(),
		);
	}

	/**
	 * Inline quick edit for single/multiple product IDs AND category-wide percentage/fixed price adjustment.
	 *
	 * @param array<string, mixed> $payload Request body.
	 * @return array<string, mixed>|\WP_Error
	 */
	public function quick_update( array $payload ): array|\WP_Error {
		$updated_items = array();
		$errors        = array();

		// Mode A: Explicit array of inline item edits (`items: [{id, regular_price, sale_price, _aka_cost_price, stock_quantity, status}]`).
		if ( ! empty( $payload['items'] ) && is_array( $payload['items'] ) ) {
			foreach ( $payload['items'] as $entry ) {
				if ( ! is_array( $entry ) || empty( $entry['id'] ) ) {
					continue;
				}
				$res = $this->apply_quick_fields_to_product( (int) $entry['id'], $entry );
				if ( is_wp_error( $res ) ) {
					$errors[] = array(
						'id'      => (int) $entry['id'],
						'message' => $res->get_error_message(),
					);
				} else {
					$updated_items[] = $res;
				}
			}
		}

		// Mode B: Shared field update applied across multiple `product_ids`.
		if ( ! empty( $payload['product_ids'] ) && is_array( $payload['product_ids'] ) ) {
			$shared_fields = array_intersect_key(
				$payload,
				array_flip( array( 'regular_price', 'sale_price', AKA_WOOPANEL_COST_META_KEY, 'stock_quantity', 'status' ) )
			);
			foreach ( $payload['product_ids'] as $pid ) {
				$res = $this->apply_quick_fields_to_product( absint( $pid ), $shared_fields );
				if ( is_wp_error( $res ) ) {
					$errors[] = array(
						'id'      => absint( $pid ),
						'message' => $res->get_error_message(),
					);
				} else {
					$updated_items[] = $res;
				}
			}
		}

		// Mode C: Percentage or fixed-amount bulk price adjustment by category.
		$bulk_summary = null;
		if ( ! empty( $payload['bulk_category_adjustment'] ) && is_array( $payload['bulk_category_adjustment'] ) ) {
			$bulk_result = $this->apply_category_bulk_price_adjustment( $payload['bulk_category_adjustment'] );
			if ( is_wp_error( $bulk_result ) ) {
				return $bulk_result;
			}
			$bulk_summary  = $bulk_result;
			$updated_items = array_merge( $updated_items, $bulk_result['updated_products'] );
		}

		if ( empty( $updated_items ) && empty( $errors ) && null === $bulk_summary ) {
			return new \WP_Error(
				'aka_empty_quick_update',
				__( 'هیچ محصول یا قانون ویرایش گروهی در درخواست ارسال نشده است.', 'aka-woopanel' ),
				array( 'status' => 400 )
			);
		}

		$this->cache->invalidate_analytics();

		return array(
			'updated_count'    => count( $updated_items ),
			'updated_items'    => $updated_items,
			'bulk_adjustment'  => $bulk_summary,
			'errors'           => $errors,
		);
	}

	/**
	 * Deep clone a product including attributes, variations, gallery, taxonomies, and `_aka_cost_price`.
	 *
	 * @return array<string, mixed>|\WP_Error
	 */
	public function duplicate_product( int $product_id ): array|\WP_Error {
		$source = wc_get_product( $product_id );
		if ( ! $source instanceof \WC_Product ) {
			return new \WP_Error(
				'aka_product_not_found',
				__( 'محصول مبدا برای کپی یافت نشد.', 'aka-woopanel' ),
				array( 'status' => 404 )
			);
		}

		$type  = $source->get_type();
		$clone = match ( $type ) {
			'variable' => new \WC_Product_Variable(),
			'grouped'  => new \WC_Product_Grouped(),
			'external' => new \WC_Product_External(),
			default    => new \WC_Product_Simple(),
		};

		$clone->set_name( sprintf( '%s (%s)', $source->get_name(), __( 'کپی', 'aka-woopanel' ) ) );
		$clone->set_status( 'draft' );
		$clone->set_description( $source->get_description() );
		$clone->set_short_description( $source->get_short_description() );
		$clone->set_regular_price( $source->get_regular_price( 'edit' ) );
		$clone->set_sale_price( $source->get_sale_price( 'edit' ) );
		$clone->set_date_on_sale_from( $source->get_date_on_sale_from( 'edit' ) );
		$clone->set_date_on_sale_to( $source->get_date_on_sale_to( 'edit' ) );
		$clone->set_manage_stock( $source->get_manage_stock( 'edit' ) );
		$clone->set_stock_quantity( $source->get_stock_quantity( 'edit' ) );
		$clone->set_stock_status( $source->get_stock_status( 'edit' ) );
		$clone->set_backorders( $source->get_backorders( 'edit' ) );
		$clone->set_weight( $source->get_weight( 'edit' ) );
		$clone->set_length( $source->get_length( 'edit' ) );
		$clone->set_width( $source->get_width( 'edit' ) );
		$clone->set_height( $source->get_height( 'edit' ) );
		$clone->set_shipping_class_id( $source->get_shipping_class_id( 'edit' ) );
		$clone->set_category_ids( $source->get_category_ids() );
		$clone->set_tag_ids( $source->get_tag_ids() );
		$clone->set_image_id( $source->get_image_id() );
		$clone->set_gallery_image_ids( $source->get_gallery_image_ids() );
		$clone->set_upsell_ids( $source->get_upsell_ids() );
		$clone->set_cross_sell_ids( $source->get_cross_sell_ids() );
		$clone->set_virtual( $source->get_virtual() );
		$clone->set_downloadable( $source->get_downloadable() );
		$clone->set_downloads( $source->get_downloads() );
		$clone->set_download_limit( $source->get_download_limit() );
		$clone->set_download_expiry( $source->get_download_expiry() );
		$clone->set_purchase_note( $source->get_purchase_note() );
		$clone->set_attributes( $source->get_attributes() );

		if ( $source instanceof \WC_Product_Grouped && $clone instanceof \WC_Product_Grouped ) {
			$clone->set_children( $source->get_children() );
		}
		if ( $source instanceof \WC_Product_External && $clone instanceof \WC_Product_External ) {
			$clone->set_product_url( $source->get_product_url() );
			$clone->set_button_text( $source->get_button_text() );
		}

		// Preserve unique SKU with suffix when original has an SKU.
		$source_sku = (string) $source->get_sku();
		if ( '' !== $source_sku ) {
			$candidate_sku = $source_sku . '-COPY-' . wp_rand( 100, 999 );
			if ( ! wc_get_product_id_by_sku( $candidate_sku ) ) {
				$clone->set_sku( $candidate_sku );
			}
		}

		// Preserve `_aka_cost_price`.
		$source_cost = $source->get_meta( AKA_WOOPANEL_COST_META_KEY, true );
		if ( '' !== $source_cost ) {
			$clone->update_meta_data( AKA_WOOPANEL_COST_META_KEY, $source_cost );
		}

		$new_product_id = $clone->save();

		// Deep clone all variations if source is a Variable product.
		if ( $source instanceof \WC_Product_Variable && $clone instanceof \WC_Product_Variable ) {
			foreach ( $source->get_children() as $var_id ) {
				$src_var = wc_get_product( $var_id );
				if ( ! $src_var instanceof \WC_Product_Variation ) {
					continue;
				}

				$new_var = new \WC_Product_Variation();
				$new_var->set_parent_id( $new_product_id );
				$new_var->set_status( $src_var->get_status() );
				$new_var->set_attributes( $src_var->get_attributes() );
				$new_var->set_regular_price( $src_var->get_regular_price( 'edit' ) );
				$new_var->set_sale_price( $src_var->get_sale_price( 'edit' ) );
				$new_var->set_date_on_sale_from( $src_var->get_date_on_sale_from( 'edit' ) );
				$new_var->set_date_on_sale_to( $src_var->get_date_on_sale_to( 'edit' ) );
				$new_var->set_manage_stock( $src_var->get_manage_stock( 'edit' ) );
				$new_var->set_stock_quantity( $src_var->get_stock_quantity( 'edit' ) );
				$new_var->set_stock_status( $src_var->get_stock_status( 'edit' ) );
				$new_var->set_backorders( $src_var->get_backorders( 'edit' ) );
				$new_var->set_weight( $src_var->get_weight( 'edit' ) );
				$new_var->set_length( $src_var->get_length( 'edit' ) );
				$new_var->set_width( $src_var->get_width( 'edit' ) );
				$new_var->set_height( $src_var->get_height( 'edit' ) );
				$new_var->set_image_id( $src_var->get_image_id() );
				$new_var->set_virtual( $src_var->get_virtual() );
				$new_var->set_downloadable( $src_var->get_downloadable() );
				$new_var->set_downloads( $src_var->get_downloads() );

				$var_sku = (string) $src_var->get_sku();
				if ( '' !== $var_sku ) {
					$new_var_sku = $var_sku . '-COPY-' . wp_rand( 100, 999 );
					if ( ! wc_get_product_id_by_sku( $new_var_sku ) ) {
						$new_var->set_sku( $new_var_sku );
					}
				}

				$var_cost = $src_var->get_meta( AKA_WOOPANEL_COST_META_KEY, true );
				if ( '' !== $var_cost ) {
					$new_var->update_meta_data( AKA_WOOPANEL_COST_META_KEY, $var_cost );
				}

				$new_var->save();
			}

			\WC_Product_Variable::sync( $new_product_id );
		}

		$this->cache->invalidate_analytics();

		$duplicated = wc_get_product( $new_product_id );
		return $duplicated instanceof \WC_Product
			? $this->serialize_full( $duplicated )
			: new \WP_Error( 'aka_duplicate_failed', __( 'خطا در کپی محصول.', 'aka-woopanel' ), array( 'status' => 500 ) );
	}

	/**
	 * Move product to trash or permanently delete it.
	 *
	 * @return array<string, mixed>|\WP_Error
	 */
	public function delete_product( int $product_id, bool $force = false ): array|\WP_Error {
		$product = wc_get_product( $product_id );
		if ( ! $product instanceof \WC_Product ) {
			return new \WP_Error(
				'aka_product_not_found',
				__( 'محصول مورد نظر برای حذف یافت نشد.', 'aka-woopanel' ),
				array( 'status' => 404 )
			);
		}

		$name    = $product->get_name();
		$deleted = $product->delete( $force );

		if ( ! $deleted ) {
			return new \WP_Error(
				'aka_delete_failed',
				__( 'امکان حذف محصول وجود نداشت.', 'aka-woopanel' ),
				array( 'status' => 500 )
			);
		}

		$this->cache->invalidate_analytics();

		return array(
			'deleted'    => true,
			'force'      => $force,
			'product_id' => $product_id,
			'name'       => $name,
		);
	}

	/**
	 * Apply inline quick-edit fields to a single product or variation.
	 *
	 * @param array<string, mixed> $fields Allowed quick fields.
	 * @return array<string, mixed>|\WP_Error
	 */
	private function apply_quick_fields_to_product( int $product_id, array $fields ): array|\WP_Error {
		$product = wc_get_product( $product_id );
		if ( ! $product instanceof \WC_Product ) {
			return new \WP_Error( 'aka_product_not_found', sprintf( 'محصول #%d یافت نشد.', $product_id ) );
		}

		if ( array_key_exists( 'regular_price', $fields ) ) {
			$product->set_regular_price( $this->normalize_price_input( $fields['regular_price'] ) );
		}
		if ( array_key_exists( 'sale_price', $fields ) ) {
			$product->set_sale_price( $this->normalize_price_input( $fields['sale_price'] ) );
		}
		if ( array_key_exists( AKA_WOOPANEL_COST_META_KEY, $fields ) ) {
			$product->update_meta_data( AKA_WOOPANEL_COST_META_KEY, $this->normalize_price_input( $fields[ AKA_WOOPANEL_COST_META_KEY ] ) );
		}
		if ( array_key_exists( 'stock_quantity', $fields ) ) {
			$qty = null === $fields['stock_quantity'] || '' === $fields['stock_quantity']
				? null
				: (int) $fields['stock_quantity'];
			if ( null !== $qty ) {
				$product->set_manage_stock( true );
				$product->set_stock_quantity( $qty );
				$product->set_stock_status( $qty > 0 ? 'instock' : 'outofstock' );
			}
		}
		if ( isset( $fields['status'] ) ) {
			$status = sanitize_key( (string) $fields['status'] );
			if ( in_array( $status, array( 'publish', 'draft', 'pending', 'private' ), true ) ) {
				$product->set_status( $status );
			}
		}

		$product->save();

		if ( $product instanceof \WC_Product_Variation && $product->get_parent_id() > 0 ) {
			\WC_Product_Variable::sync( $product->get_parent_id() );
		}

		return $this->serialize_summary( $product );
	}

	/**
	 * Adjust prices across an entire category by percentage or fixed amount.
	 *
	 * @param array<string, mixed> $rule Bulk adjustment parameters.
	 * @return array<string, mixed>|\WP_Error
	 */
	private function apply_category_bulk_price_adjustment( array $rule ): array|\WP_Error {
		$category_id = absint( $rule['category_id'] ?? 0 );
		$operation   = sanitize_key( (string) ( $rule['operation'] ?? '' ) );
		$amount      = (float) ( $rule['amount'] ?? 0 );
		$field       = sanitize_key( (string) ( $rule['target_field'] ?? 'regular_price' ) );
		$round_to    = max( 0, (int) ( $rule['round_to'] ?? 0 ) );

		$valid_ops = array( 'increase_percent', 'decrease_percent', 'increase_fixed', 'decrease_fixed' );
		if ( $category_id <= 0 || ! in_array( $operation, $valid_ops, true ) || $amount <= 0 ) {
			return new \WP_Error(
				'aka_invalid_bulk_rule',
				__( 'پارامترهای تغییر قیمت گروهی دسته‌بندی نامعتبر است.', 'aka-woopanel' ),
				array( 'status' => 400 )
			);
		}

		$term = get_term( $category_id, 'product_cat' );
		if ( ! $term || is_wp_error( $term ) ) {
			return new \WP_Error( 'aka_category_not_found', __( 'دسته‌بندی انتخاب‌شده یافت نشد.', 'aka-woopanel' ), array( 'status' => 404 ) );
		}

		$products = wc_get_products(
			array(
				'category' => array( $term->slug ),
				'status'   => array( 'publish', 'draft', 'pending', 'private' ),
				'limit'    => -1,
				'return'   => 'objects',
			)
		);

		$updated_products = array();

		foreach ( $products as $product ) {
			if ( ! $product instanceof \WC_Product ) {
				continue;
			}

			if ( $product->is_type( 'variable' ) ) {
				foreach ( $product->get_children() as $var_id ) {
					$variation = wc_get_product( $var_id );
					if ( $variation instanceof \WC_Product_Variation ) {
						$this->adjust_single_product_price( $variation, $field, $operation, $amount, $round_to );
					}
				}
				\WC_Product_Variable::sync( $product->get_id() );
				$refreshed = wc_get_product( $product->get_id() );
				if ( $refreshed ) {
					$updated_products[] = $this->serialize_summary( $refreshed );
				}
			} else {
				$this->adjust_single_product_price( $product, $field, $operation, $amount, $round_to );
				$updated_products[] = $this->serialize_summary( $product );
			}
		}

		return array(
			'category_id'      => $category_id,
			'category_name'    => $term->name,
			'operation'        => $operation,
			'amount'           => $amount,
			'target_field'     => $field,
			'affected_count'   => count( $updated_products ),
			'updated_products' => $updated_products,
		);
	}

	/**
	 * Compute and persist adjusted price on a single product/variation.
	 */
	private function adjust_single_product_price(
		\WC_Product $product,
		string $field,
		string $operation,
		float $amount,
		int $round_to
	): void {
		$current_raw = match ( $field ) {
			'sale_price'               => (string) $product->get_sale_price( 'edit' ),
			AKA_WOOPANEL_COST_META_KEY => (string) $product->get_meta( AKA_WOOPANEL_COST_META_KEY, true ),
			default                    => (string) $product->get_regular_price( 'edit' ),
		};

		if ( '' === $current_raw || ! is_numeric( $current_raw ) ) {
			return;
		}

		$current = (float) $current_raw;
		$next    = match ( $operation ) {
			'increase_percent' => $current * ( 1 + ( $amount / 100 ) ),
			'decrease_percent' => $current * max( 0.0, 1 - ( $amount / 100 ) ),
			'increase_fixed'   => $current + $amount,
			'decrease_fixed'   => max( 0.0, $current - $amount ),
			default            => $current,
		};

		if ( $round_to > 0 ) {
			$next = round( $next / $round_to ) * $round_to;
		} else {
			$next = round( $next, wc_get_price_decimals() );
		}

		$formatted = wc_format_decimal( $next );

		if ( 'sale_price' === $field ) {
			$product->set_sale_price( $formatted );
		} elseif ( AKA_WOOPANEL_COST_META_KEY === $field ) {
			$product->update_meta_data( AKA_WOOPANEL_COST_META_KEY, $formatted );
		} else {
			$product->set_regular_price( $formatted );
		}

		$product->save();
	}

	/**
	 * Convert raw payload attributes array into `WC_Product_Attribute[]`.
	 *
	 * @param array<int, array<string, mixed>> $raw_attributes Attribute definitions.
	 * @return array<int, \WC_Product_Attribute>
	 */
	private function build_product_attributes( array $raw_attributes ): array {
		$result   = array();
		$position = 0;

		foreach ( $raw_attributes as $raw ) {
			if ( ! is_array( $raw ) || empty( $raw['name'] ) ) {
				continue;
			}

			$attribute = new \WC_Product_Attribute();
			$name      = sanitize_text_field( (string) $raw['name'] );
			$options   = is_array( $raw['options'] ?? null ) ? $raw['options'] : array();
			$taxonomy  = taxonomy_exists( $name ) ? $name : ( taxonomy_exists( 'pa_' . sanitize_title( $name ) ) ? 'pa_' . sanitize_title( $name ) : '' );

			if ( '' !== $taxonomy ) {
				$attr_id  = wc_attribute_taxonomy_id_by_name( $taxonomy );
				$term_ids = array();
				foreach ( $options as $opt ) {
					if ( is_numeric( $opt ) ) {
						$term_ids[] = (int) $opt;
					} else {
						$term = get_term_by( 'slug', sanitize_title( (string) $opt ), $taxonomy );
						if ( ! $term ) {
							$term = get_term_by( 'name', sanitize_text_field( (string) $opt ), $taxonomy );
						}
						if ( ! $term ) {
							$created = wp_insert_term( sanitize_text_field( (string) $opt ), $taxonomy );
							if ( ! is_wp_error( $created ) ) {
								$term_ids[] = (int) $created['term_id'];
							}
						} elseif ( ! is_wp_error( $term ) ) {
							$term_ids[] = (int) $term->term_id;
						}
					}
				}
				$attribute->set_id( $attr_id );
				$attribute->set_name( $taxonomy );
				$attribute->set_options( array_values( array_unique( $term_ids ) ) );
			} else {
				$attribute->set_id( 0 );
				$attribute->set_name( $name );
				$attribute->set_options( array_values( array_filter( array_map( 'sanitize_text_field', array_map( 'strval', $options ) ) ) ) );
			}

			$attribute->set_position( $position++ );
			$attribute->set_visible( (bool) ( $raw['visible'] ?? true ) );
			$attribute->set_variation( (bool) ( $raw['variation'] ?? false ) );

			$result[] = $attribute;
		}

		return $result;
	}

	/**
	 * Create or update inline variations passed inside `PUT /products/{id}`.
	 *
	 * @param array<int, array<string, mixed>> $variations Variations list.
	 */
	private function sync_inline_variations( int $parent_id, array $variations ): void {
		foreach ( $variations as $var_data ) {
			if ( ! is_array( $var_data ) ) {
				continue;
			}

			$var_id    = absint( $var_data['id'] ?? 0 );
			$variation = $var_id > 0 ? wc_get_product( $var_id ) : new \WC_Product_Variation();

			if ( ! $variation instanceof \WC_Product_Variation ) {
				continue;
			}

			$variation->set_parent_id( $parent_id );

			if ( isset( $var_data['attributes'] ) && is_array( $var_data['attributes'] ) ) {
				$clean_attrs = array();
				foreach ( $var_data['attributes'] as $k => $v ) {
					$clean_attrs[ sanitize_title( (string) $k ) ] = sanitize_text_field( (string) $v );
				}
				$variation->set_attributes( $clean_attrs );
			}
			if ( array_key_exists( 'regular_price', $var_data ) ) {
				$variation->set_regular_price( $this->normalize_price_input( $var_data['regular_price'] ) );
			}
			if ( array_key_exists( 'sale_price', $var_data ) ) {
				$variation->set_sale_price( $this->normalize_price_input( $var_data['sale_price'] ) );
			}
			if ( array_key_exists( AKA_WOOPANEL_COST_META_KEY, $var_data ) ) {
				$variation->update_meta_data( AKA_WOOPANEL_COST_META_KEY, $this->normalize_price_input( $var_data[ AKA_WOOPANEL_COST_META_KEY ] ) );
			}
			if ( array_key_exists( 'sku', $var_data ) ) {
				try {
					$variation->set_sku( sanitize_text_field( (string) $var_data['sku'] ) );
				} catch ( \WC_Data_Exception $e ) {
					unset( $e );
				}
			}
			if ( array_key_exists( 'manage_stock', $var_data ) ) {
				$variation->set_manage_stock( (bool) $var_data['manage_stock'] );
			}
			if ( array_key_exists( 'stock_quantity', $var_data ) ) {
				$qty = null === $var_data['stock_quantity'] || '' === $var_data['stock_quantity'] ? null : (int) $var_data['stock_quantity'];
				$variation->set_stock_quantity( $qty );
			}
			if ( isset( $var_data['stock_status'] ) ) {
				$variation->set_stock_status( sanitize_key( (string) $var_data['stock_status'] ) );
			}
			if ( isset( $var_data['status'] ) ) {
				$variation->set_status( sanitize_key( (string) $var_data['status'] ) );
			}

			$variation->save();
		}
	}

	/**
	 * Serialize concise product row for paginated list + calculated profit margin.
	 *
	 * @return array<string, mixed>
	 */
	private function serialize_summary( \WC_Product $product ): array {
		$cost_raw      = (string) $product->get_meta( AKA_WOOPANEL_COST_META_KEY, true );
		$cost          = is_numeric( $cost_raw ) ? (float) $cost_raw : 0.0;
		$active_price  = (float) $product->get_price();
		$profit_amount = $active_price > 0 && $cost > 0 ? round( $active_price - $cost, 2 ) : null;
		$profit_margin = $active_price > 0 && $cost > 0 ? round( ( ( $active_price - $cost ) / $active_price ) * 100, 2 ) : null;

		$image_id = (int) $product->get_image_id();

		return array(
			'id'                    => $product->get_id(),
			'name'                  => $product->get_name(),
			'slug'                  => $product->get_slug(),
			'status'                => $product->get_status(),
			'type'                  => $product->get_type(),
			'sku'                   => (string) $product->get_sku(),
			'regular_price'         => (string) $product->get_regular_price(),
			'sale_price'            => (string) $product->get_sale_price(),
			'price'                 => (string) $product->get_price(),
			AKA_WOOPANEL_COST_META_KEY => $cost_raw,
			'profit_amount'         => $profit_amount,
			'profit_margin_percent' => $profit_margin,
			'manage_stock'          => $product->get_manage_stock(),
			'stock_quantity'        => $product->get_stock_quantity(),
			'stock_status'          => $product->get_stock_status(),
			'image_url'             => $image_id ? (string) wp_get_attachment_image_url( $image_id, 'thumbnail' ) : '',
			'categories'            => $this->serialize_terms( $product->get_category_ids(), 'product_cat' ),
			'date_modified'         => $product->get_date_modified()?->date( 'c' ),
			'jalali_modified'       => $this->jalali->format_date( $product->get_date_modified(), true ),
		);
	}

	/**
	 * Serialize full WooCommerce product structure with every requested field.
	 *
	 * @return array<string, mixed>
	 */
	private function serialize_full( \WC_Product $product ): array {
		$summary = $this->serialize_summary( $product );

		$attributes = array();
		foreach ( $product->get_attributes() as $attribute ) {
			if ( ! $attribute instanceof \WC_Product_Attribute ) {
				continue;
			}
			$options = $attribute->is_taxonomy()
				? array_map(
					static function ( int $term_id ) use ( $attribute ): array {
						$term = get_term( $term_id, $attribute->get_name() );
						return array(
							'id'   => $term_id,
							'name' => $term && ! is_wp_error( $term ) ? $term->name : '',
							'slug' => $term && ! is_wp_error( $term ) ? $term->slug : '',
						);
					},
					$attribute->get_options()
				)
				: $attribute->get_options();

			$attributes[] = array(
				'id'          => $attribute->get_id(),
				'name'        => $attribute->get_name(),
				'label'       => wc_attribute_label( $attribute->get_name(), $product ),
				'is_taxonomy' => $attribute->is_taxonomy(),
				'position'    => $attribute->get_position(),
				'visible'     => $attribute->get_visible(),
				'variation'   => $attribute->get_variation(),
				'options'     => $options,
			);
		}

		$downloads = array();
		foreach ( $product->get_downloads() as $dl ) {
			$downloads[] = array(
				'id'   => $dl->get_id(),
				'name' => $dl->get_name(),
				'file' => $dl->get_file(),
			);
		}

		return array_merge(
			$summary,
			array(
				'description'       => $product->get_description(),
				'short_description' => $product->get_short_description(),
				'sale_dates'        => array(
					'from'        => $product->get_date_on_sale_from()?->date( 'Y-m-d' ),
					'to'          => $product->get_date_on_sale_to()?->date( 'Y-m-d' ),
					'from_jalali' => $this->jalali->format_date( $product->get_date_on_sale_from() ),
					'to_jalali'   => $this->jalali->format_date( $product->get_date_on_sale_to() ),
				),
				'backorders'        => $product->get_backorders(),
				'weight'            => (string) $product->get_weight(),
				'dimensions'        => array(
					'length' => (string) $product->get_length(),
					'width'  => (string) $product->get_width(),
					'height' => (string) $product->get_height(),
				),
				'shipping_class_id' => $product->get_shipping_class_id(),
				'shipping_class'    => $product->get_shipping_class(),
				'tags'              => $this->serialize_terms( $product->get_tag_ids(), 'product_tag' ),
				'image_id'          => (int) $product->get_image_id(),
				'gallery_ids'       => array_values( array_map( 'intval', $product->get_gallery_image_ids() ) ),
				'attributes'        => $attributes,
				'variations'        => $product instanceof \WC_Product_Variable ? $this->serialize_variations( $product ) : array(),
				'grouped_products'  => $product instanceof \WC_Product_Grouped ? array_values( array_map( 'intval', $product->get_children() ) ) : array(),
				'external_url'      => $product instanceof \WC_Product_External ? $product->get_product_url() : '',
				'button_text'       => $product instanceof \WC_Product_External ? $product->get_button_text() : '',
				'upsell_ids'        => array_values( array_map( 'intval', $product->get_upsell_ids() ) ),
				'cross_sell_ids'    => array_values( array_map( 'intval', $product->get_cross_sell_ids() ) ),
				'virtual'           => $product->is_virtual(),
				'downloadable'      => $product->is_downloadable(),
				'downloads'         => $downloads,
				'download_limit'    => $product->get_download_limit(),
				'download_expiry'   => $product->get_download_expiry(),
				'purchase_note'     => $product->get_purchase_note(),
				'date_created'      => $product->get_date_created()?->date( 'c' ),
				'jalali_created'    => $this->jalali->format_date( $product->get_date_created(), true ),
			)
		);
	}

	/**
	 * Serialize all variations belonging to a variable product.
	 *
	 * @return array<int, array<string, mixed>>
	 */
	private function serialize_variations( \WC_Product_Variable $parent ): array {
		$items = array();
		foreach ( $parent->get_children() as $child_id ) {
			$var = wc_get_product( $child_id );
			if ( ! $var instanceof \WC_Product_Variation ) {
				continue;
			}
			$cost_raw = (string) $var->get_meta( AKA_WOOPANEL_COST_META_KEY, true );
			$price    = (float) $var->get_price();
			$cost     = is_numeric( $cost_raw ) ? (float) $cost_raw : 0.0;

			$items[] = array(
				'id'                    => $var->get_id(),
				'sku'                   => (string) $var->get_sku(),
				'status'                => $var->get_status(),
				'attributes'            => $var->get_attributes(),
				'regular_price'         => (string) $var->get_regular_price(),
				'sale_price'            => (string) $var->get_sale_price(),
				'price'                 => (string) $var->get_price(),
				AKA_WOOPANEL_COST_META_KEY => $cost_raw,
				'profit_margin_percent' => $price > 0 && $cost > 0 ? round( ( ( $price - $cost ) / $price ) * 100, 2 ) : null,
				'manage_stock'          => $var->get_manage_stock(),
				'stock_quantity'        => $var->get_stock_quantity(),
				'stock_status'          => $var->get_stock_status(),
				'weight'                => (string) $var->get_weight(),
				'image_id'              => (int) $var->get_image_id(),
			);
		}
		return $items;
	}

	/**
	 * Serialize term IDs into `{id, name, slug}` objects.
	 *
	 * @param array<int, int> $term_ids Term IDs.
	 * @return array<int, array{id: int, name: string, slug: string}>
	 */
	private function serialize_terms( array $term_ids, string $taxonomy ): array {
		$out = array();
		foreach ( $term_ids as $tid ) {
			$term = get_term( (int) $tid, $taxonomy );
			if ( $term && ! is_wp_error( $term ) ) {
				$out[] = array(
					'id'   => (int) $term->term_id,
					'name' => $term->name,
					'slug' => $term->slug,
				);
			}
		}
		return $out;
	}

	/**
	 * Compute Cartesian product of attribute options map.
	 *
	 * @param array<string, array<int, string>> $sets Attribute slug => values list.
	 * @return array<int, array<string, string>>
	 */
	private function cartesian_product( array $sets ): array {
		$result = array( array() );
		foreach ( $sets as $key => $values ) {
			$append = array();
			foreach ( $result as $product ) {
				foreach ( $values as $item ) {
					$product[ $key ] = $item;
					$append[]        = $product;
				}
			}
			$result = $append;
		}
		return $result;
	}

	/**
	 * Build canonical signature for variation attributes deduplication.
	 *
	 * @param array<string, string> $attributes Variation attributes.
	 */
	private function variation_signature( array $attributes ): string {
		ksort( $attributes );
		return wp_json_encode( $attributes ) ?: '';
	}

	/**
	 * Normalize Persian/English decimal price inputs safely.
	 */
	private function normalize_price_input( mixed $value ): string {
		if ( null === $value || '' === $value ) {
			return '';
		}
		$clean = $this->jalali->to_english_digits( (string) $value );
		return wc_format_decimal( sanitize_text_field( $clean ) );
	}
}

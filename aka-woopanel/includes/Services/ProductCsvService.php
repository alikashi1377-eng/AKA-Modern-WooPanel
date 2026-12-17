<?php
/**
 * Persian-Safe CSV/Excel Export & Import Service.
 *
 * Streams UTF-8 with BOM (`\xEF\xBB\xBF`) CSV files so Microsoft Excel renders
 * Persian characters without mojibake, neutralizes CSV formula injection, and
 * batch-imports price, `_aka_cost_price`, stock, and status updates while
 * converting Persian/Arabic numerals and recording every change in `{prefix}aka_audit_logs`.
 *
 * @package AKA\WooPanel\Services
 */

declare(strict_types=1);

namespace AKA\WooPanel\Services;

use AKA\WooPanel\Database\AuditLogger;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class ProductCsvService {

	private const MAX_UPLOAD_BYTES = 5242880; // 5 MB

	/**
	 * Ordered CSV export columns.
	 *
	 * @var array<int, string>
	 */
	public const EXPORT_COLUMNS = array(
		'id',
		'sku',
		'name',
		'type',
		'status',
		'regular_price',
		'sale_price',
		AKA_WOOPANEL_COST_META_KEY,
		'stock_quantity',
	);

	private AuditLogger $audit_logger;
	private CacheService $cache;
	private JalaliService $jalali;

	public function __construct( AuditLogger $audit_logger, CacheService $cache, JalaliService $jalali ) {
		$this->audit_logger = $audit_logger;
		$this->cache        = $cache;
		$this->jalali       = $jalali;
	}

	/**
	 * Build UTF-8 BOM CSV string for products & variations.
	 *
	 * @param array<string, mixed> $filters Optional filters (`category`, `status`, `type`, `include_variations`).
	 * @return array{filename: string, content: string, row_count: int}
	 */
	public function build_export_csv( array $filters = array() ): array {
		$status             = sanitize_key( (string) ( $filters['status'] ?? '' ) );
		$type               = sanitize_key( (string) ( $filters['type'] ?? '' ) );
		$category           = sanitize_text_field( (string) ( $filters['category'] ?? '' ) );
		$include_variations = ! in_array( strtolower( (string) ( $filters['include_variations'] ?? 'true' ) ), array( '0', 'false', 'no' ), true );

		$types = '' !== $type && in_array( $type, array( 'simple', 'variable', 'grouped', 'external', 'variation' ), true )
			? array( $type )
			: array( 'simple', 'variable', 'grouped', 'external' );

		$query_args = array(
			'status'  => '' !== $status ? array( $status ) : array( 'publish', 'draft', 'pending', 'private' ),
			'type'    => $types,
			'limit'   => -1,
			'orderby' => 'ID',
			'order'   => 'ASC',
			'return'  => 'objects',
		);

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

		$products = wc_get_products( $query_args );
		$handle   = fopen( 'php://temp', 'r+' );
		if ( false === $handle ) {
			return array(
				'filename'  => 'aka-products-export.csv',
				'content'   => "\xEF\xBB\xBF",
				'row_count' => 0,
			);
		}

		// Write UTF-8 BOM for Microsoft Excel Persian compatibility.
		fwrite( $handle, "\xEF\xBB\xBF" );
		fputcsv( $handle, self::EXPORT_COLUMNS );

		$row_count = 0;

		foreach ( $products as $product ) {
			if ( ! $product instanceof \WC_Product ) {
				continue;
			}

			$this->write_product_csv_row( $handle, $product );
			$row_count++;

			if ( $include_variations && $product instanceof \WC_Product_Variable ) {
				foreach ( $product->get_children() as $var_id ) {
					$variation = wc_get_product( $var_id );
					if ( $variation instanceof \WC_Product_Variation ) {
						$this->write_product_csv_row( $handle, $variation );
						$row_count++;
					}
				}
			}
		}

		rewind( $handle );
		$csv_content = (string) stream_get_contents( $handle );
		fclose( $handle );

		$filename = sprintf( 'aka-products-%s.csv', gmdate( 'Y-m-d-Hi' ) );

		return array(
			'filename'  => $filename,
			'content'   => $csv_content,
			'row_count' => $row_count,
		);
	}

	/**
	 * Process an uploaded CSV file (`$_FILES['file']`), normalize Persian/Arabic digits,
	 * match products by `id` or `sku`, batch-update fields, and log every change to `{prefix}aka_audit_logs`.
	 *
	 * @param array<string, mixed> $file Uploaded file array from `$request->get_file_params()`.
	 * @return array<string, mixed>|\WP_Error
	 */
	public function import_csv( array $file ): array|\WP_Error {
		if ( empty( $file['tmp_name'] ) || ! is_string( $file['tmp_name'] ) || ! is_readable( $file['tmp_name'] ) ) {
			return new \WP_Error(
				'aka_missing_csv_file',
				__( 'فایل CSV معتبر ارسال نشده است (کلید multipart باید file باشد).', 'aka-woopanel' ),
				array( 'status' => 400 )
			);
		}

		$upload_error = (int) ( $file['error'] ?? UPLOAD_ERR_OK );
		if ( UPLOAD_ERR_OK !== $upload_error ) {
			return new \WP_Error(
				'aka_csv_upload_error',
				__( 'خطا در آپلود فایل CSV رخ داد.', 'aka-woopanel' ),
				array( 'status' => 400 )
			);
		}

		$size = (int) ( $file['size'] ?? 0 );
		if ( $size <= 0 || $size > self::MAX_UPLOAD_BYTES ) {
			return new \WP_Error(
				'aka_csv_size_invalid',
				__( 'حجم فایل CSV باید بین ۱ بایت تا ۵ مگابایت باشد.', 'aka-woopanel' ),
				array( 'status' => 400 )
			);
		}

		$filename  = sanitize_file_name( (string) ( $file['name'] ?? '' ) );
		$extension = strtolower( pathinfo( $filename, PATHINFO_EXTENSION ) );
		if ( 'csv' !== $extension ) {
			return new \WP_Error(
				'aka_invalid_csv_extension',
				__( 'فقط فایل‌هایی با پسوند .csv مجاز هستند.', 'aka-woopanel' ),
				array( 'status' => 400 )
			);
		}

		$allowed_mimes = array(
			'text/csv',
			'text/plain',
			'application/csv',
			'application/vnd.ms-excel',
			'text/comma-separated-values',
			'application/octet-stream',
		);
		$detected_mime = '';
		if ( function_exists( 'mime_content_type' ) ) {
			$detected_mime = (string) mime_content_type( $file['tmp_name'] );
		}
		if ( '' !== $detected_mime && ! in_array( $detected_mime, $allowed_mimes, true ) ) {
			return new \WP_Error(
				'aka_invalid_csv_mime',
				__( 'نوع محتوای فایل آپلودشده معتبر نیست.', 'aka-woopanel' ),
				array( 'status' => 400 )
			);
		}

		$handle = fopen( $file['tmp_name'], 'r' );
		if ( false === $handle ) {
			return new \WP_Error(
				'aka_csv_open_failed',
				__( 'امکان خواندن فایل CSV وجود نداشت.', 'aka-woopanel' ),
				array( 'status' => 500 )
			);
		}

		$raw_headers = fgetcsv( $handle );
		if ( ! is_array( $raw_headers ) || empty( $raw_headers ) ) {
			fclose( $handle );
			return new \WP_Error(
				'aka_empty_csv',
				__( 'فایل CSV خالی است یا سطر سرستون ندارد.', 'aka-woopanel' ),
				array( 'status' => 400 )
			);
		}

		// Strip UTF-8 BOM from first column if present and normalize headers.
		$raw_headers[0] = preg_replace( '/^\xEF\xBB\xBF/', '', (string) $raw_headers[0] ) ?? (string) $raw_headers[0];
		$headers        = array_map(
			static fn( mixed $h ): string => strtolower( trim( (string) $h ) ),
			$raw_headers
		);

		if ( ! in_array( 'id', $headers, true ) && ! in_array( 'sku', $headers, true ) ) {
			fclose( $handle );
			return new \WP_Error(
				'aka_missing_identifier_column',
				__( 'فایل CSV باید حداقل یکی از ستون‌های id یا sku را برای تطبیق محصول داشته باشد.', 'aka-woopanel' ),
				array( 'status' => 400 )
			);
		}

		$updated_count  = 0;
		$skipped_count  = 0;
		$total_rows     = 0;
		$errors         = array();
		$parents_to_sync = array();
		$line_number    = 1;

		while ( ( $row = fgetcsv( $handle ) ) !== false ) {
			$line_number++;

			// Ignore completely empty lines.
			if ( array( null ) === $row || '' === trim( implode( '', array_map( 'strval', $row ) ) ) ) {
				continue;
			}

			$total_rows++;
			$assoc = array();
			foreach ( $headers as $idx => $col_name ) {
				if ( '' !== $col_name ) {
					$assoc[ $col_name ] = isset( $row[ $idx ] ) ? trim( (string) $row[ $idx ] ) : '';
				}
			}

			$product = $this->resolve_product_from_row( $assoc );
			if ( ! $product instanceof \WC_Product ) {
				$skipped_count++;
				$errors[] = array(
					'row'     => $line_number,
					'message' => __( 'محصولی با شناسه (id) یا کد (sku) مشخص‌شده یافت نشد.', 'aka-woopanel' ),
				);
				continue;
			}

			$pid      = $product->get_id();
			$changed  = false;
			$old_reg  = (string) $product->get_regular_price( 'edit' );
			$old_sale = (string) $product->get_sale_price( 'edit' );
			$old_cost = (string) $product->get_meta( AKA_WOOPANEL_COST_META_KEY, true );
			$old_qty  = null === $product->get_stock_quantity( 'edit' ) ? '' : (string) $product->get_stock_quantity( 'edit' );
			$old_st   = (string) $product->get_status( 'edit' );

			$manual_logs = array();

			// 1. regular_price
			if ( array_key_exists( 'regular_price', $assoc ) && '' !== $assoc['regular_price'] ) {
				$new_reg = $this->normalize_numeric_string( $assoc['regular_price'] );
				if ( null === $new_reg ) {
					$errors[] = array(
						'row'     => $line_number,
						'id'      => $pid,
						'message' => __( 'مقدار regular_price عددی و معتبر نیست.', 'aka-woopanel' ),
					);
				} elseif ( $new_reg !== $old_reg ) {
					$product->set_regular_price( $new_reg );
					$manual_logs[] = array( 'regular_price', $old_reg, $new_reg );
					$changed       = true;
				}
			}

			// 2. sale_price (empty string clears sale price ONLY if column exists and explicitly "-" or "0" is not intended; allow clearing via empty if column exists and old was non-empty? Keep safe: empty leaves untouched unless value is "clear" or numeric)
			if ( array_key_exists( 'sale_price', $assoc ) && '' !== $assoc['sale_price'] ) {
				if ( in_array( strtolower( $assoc['sale_price'] ), array( 'none', 'clear', '-' ), true ) ) {
					if ( '' !== $old_sale ) {
						$product->set_sale_price( '' );
						$manual_logs[] = array( 'sale_price', $old_sale, '' );
						$changed       = true;
					}
				} else {
					$new_sale = $this->normalize_numeric_string( $assoc['sale_price'] );
					if ( null === $new_sale ) {
						$errors[] = array(
							'row'     => $line_number,
							'id'      => $pid,
							'message' => __( 'مقدار sale_price عددی و معتبر نیست.', 'aka-woopanel' ),
						);
					} elseif ( $new_sale !== $old_sale ) {
						$product->set_sale_price( $new_sale );
						$manual_logs[] = array( 'sale_price', $old_sale, $new_sale );
						$changed       = true;
					}
				}
			}

			// 3. _aka_cost_price (also accept alias `cost_price`)
			$cost_col = array_key_exists( AKA_WOOPANEL_COST_META_KEY, $assoc )
				? AKA_WOOPANEL_COST_META_KEY
				: ( array_key_exists( 'cost_price', $assoc ) ? 'cost_price' : '' );
			if ( '' !== $cost_col && '' !== $assoc[ $cost_col ] ) {
				$new_cost = $this->normalize_numeric_string( $assoc[ $cost_col ] );
				if ( null === $new_cost ) {
					$errors[] = array(
						'row'     => $line_number,
						'id'      => $pid,
						'message' => __( 'مقدار _aka_cost_price عددی و معتبر نیست.', 'aka-woopanel' ),
					);
				} elseif ( $new_cost !== $old_cost ) {
					$product->update_meta_data( AKA_WOOPANEL_COST_META_KEY, $new_cost );
					$manual_logs[] = array( 'cost_price', $old_cost, $new_cost );
					$changed       = true;
				}
			}

			// 4. stock_quantity
			if ( array_key_exists( 'stock_quantity', $assoc ) && '' !== $assoc['stock_quantity'] ) {
				$norm_qty = $this->normalize_numeric_string( $assoc['stock_quantity'] );
				if ( null === $norm_qty ) {
					$errors[] = array(
						'row'     => $line_number,
						'id'      => $pid,
						'message' => __( 'مقدار stock_quantity عددی و معتبر نیست.', 'aka-woopanel' ),
					);
				} else {
					$int_qty = (int) round( (float) $norm_qty );
					if ( (string) $int_qty !== $old_qty ) {
						$product->set_manage_stock( true );
						$product->set_stock_quantity( $int_qty );
						$product->set_stock_status( $int_qty > 0 ? 'instock' : 'outofstock' );
						$manual_logs[] = array( 'stock_quantity', $old_qty, (string) $int_qty );
						$changed       = true;
					}
				}
			}

			// 5. status
			if ( array_key_exists( 'status', $assoc ) && '' !== $assoc['status'] ) {
				$new_status = sanitize_key( $assoc['status'] );
				if ( in_array( $new_status, array( 'publish', 'draft', 'pending', 'private' ), true ) ) {
					if ( $new_status !== $old_st ) {
						$product->set_status( $new_status );
						$changed = true;
					}
				} else {
					$errors[] = array(
						'row'     => $line_number,
						'id'      => $pid,
						'message' => __( 'مقدار ستون status نامعتبر است (مجاز: publish, draft, pending, private).', 'aka-woopanel' ),
					);
				}
			}

			if ( ! $changed ) {
				$skipped_count++;
				continue;
			}

			$product->save();

			foreach ( $manual_logs as $log_tuple ) {
				$this->audit_logger->log_manual_change( $pid, $log_tuple[0], $log_tuple[1], $log_tuple[2] );
			}

			if ( $product instanceof \WC_Product_Variation && $product->get_parent_id() > 0 ) {
				$parents_to_sync[ $product->get_parent_id() ] = true;
			}

			$updated_count++;
		}

		fclose( $handle );

		foreach ( array_keys( $parents_to_sync ) as $parent_id ) {
			\WC_Product_Variable::sync( $parent_id );
		}

		if ( $updated_count > 0 ) {
			$this->cache->invalidate_analytics();
		}

		return array(
			'updated_count' => $updated_count,
			'skipped_count' => $skipped_count,
			'total_rows'    => $total_rows,
			'errors'        => $errors,
		);
	}

	/**
	 * Write a single WooCommerce product or variation row to CSV stream.
	 *
	 * @param resource $handle Open temp file handle.
	 */
	private function write_product_csv_row( $handle, \WC_Product $product ): void {
		$qty = $product->managing_stock() && null !== $product->get_stock_quantity()
			? (string) $product->get_stock_quantity()
			: '';

		$row = array(
			(string) $product->get_id(),
			$this->neutralize_csv_cell( (string) $product->get_sku() ),
			$this->neutralize_csv_cell( $product->get_name() ),
			$product->get_type(),
			$product->get_status(),
			(string) $product->get_regular_price( 'edit' ),
			(string) $product->get_sale_price( 'edit' ),
			(string) $product->get_meta( AKA_WOOPANEL_COST_META_KEY, true ),
			$qty,
		);

		fputcsv( $handle, $row );
	}

	/**
	 * Neutralize spreadsheet formula injection (`=`, `+`, `-`, `@`, TAB, CR) in text cells.
	 */
	private function neutralize_csv_cell( string $value ): string {
		if ( '' === $value ) {
			return '';
		}
		if ( preg_match( '/^[=+\-@\t\r]/', $value ) ) {
			return "'" . $value;
		}
		return $value;
	}

	/**
	 * Resolve WooCommerce product by `id` (primary) or `sku` (fallback).
	 *
	 * @param array<string, string> $row Normalized associative CSV row.
	 */
	private function resolve_product_from_row( array $row ): ?\WC_Product {
		if ( isset( $row['id'] ) && '' !== $row['id'] ) {
			$clean_id = $this->jalali->to_english_digits( $row['id'] );
			if ( ctype_digit( $clean_id ) && (int) $clean_id > 0 ) {
				$product = wc_get_product( (int) $clean_id );
				if ( $product instanceof \WC_Product ) {
					return $product;
				}
			}
		}

		if ( isset( $row['sku'] ) && '' !== $row['sku'] ) {
			$sku     = ltrim( sanitize_text_field( $row['sku'] ), "'" );
			$pid     = wc_get_product_id_by_sku( $sku );
			$product = $pid > 0 ? wc_get_product( $pid ) : null;
			if ( $product instanceof \WC_Product ) {
				return $product;
			}
		}

		return null;
	}

	/**
	 * Convert Persian/Arabic digits and strip thousand separators into a clean WooCommerce decimal string.
	 */
	private function normalize_numeric_string( string $raw ): ?string {
		$en = $this->jalali->to_english_digits( trim( $raw ) );
		// Strip thousands commas (Latin `,`, Arabic `٬`, Persian `،`) and spaces.
		$cleaned = str_replace( array( ',', '٬', '،', ' ', "\xC2\xA0" ), '', $en );
		if ( '' === $cleaned || ! is_numeric( $cleaned ) ) {
			return null;
		}
		return wc_format_decimal( $cleaned );
	}
}

<?php
/**
 * Audit Logs Database Repository.
 *
 * All queries strictly use `$wpdb->prepare()` and operate exclusively
 * on the plugin's lightweight custom table `{prefix}aka_audit_logs`.
 *
 * @package AKA\WooPanel\Database
 */

declare(strict_types=1);

namespace AKA\WooPanel\Database;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class AuditRepository {

	/**
	 * Insert a new audit record.
	 */
	public function insert(
		int $product_id,
		int $user_id,
		string $action_type,
		?string $old_value,
		?string $new_value
	): int {
		global $wpdb;

		$table = Schema::audit_logs_table();

		$inserted = $wpdb->insert(
			$table,
			array(
				'product_id'  => $product_id,
				'user_id'     => $user_id,
				'action_type' => sanitize_key( $action_type ),
				'old_value'   => null !== $old_value ? mb_substr( sanitize_text_field( $old_value ), 0, 191 ) : null,
				'new_value'   => null !== $new_value ? mb_substr( sanitize_text_field( $new_value ), 0, 191 ) : null,
				'created_at'  => current_time( 'mysql' ),
			),
			array( '%d', '%d', '%s', '%s', '%s', '%s' )
		);

		return false !== $inserted ? (int) $wpdb->insert_id : 0;
	}

	/**
	 * Query paginated audit logs joined with WordPress user display names.
	 *
	 * @param array<string, mixed> $args Query filter parameters.
	 * @return array{items: array<int, array<string, mixed>>, total: int, page: int, per_page: int, total_pages: int}
	 */
	public function query( array $args = array() ): array {
		global $wpdb;

		$table       = Schema::audit_logs_table();
		$users_table = $wpdb->users;

		$page        = max( 1, (int) ( $args['page'] ?? 1 ) );
		$per_page    = min( 100, max( 1, (int) ( $args['per_page'] ?? 20 ) ) );
		$offset      = ( $page - 1 ) * $per_page;
		$product_id  = (int) ( $args['product_id'] ?? 0 );
		$user_id     = (int) ( $args['user_id'] ?? 0 );
		$action_type = sanitize_key( (string) ( $args['action_type'] ?? '' ) );
		$date_from   = sanitize_text_field( (string) ( $args['start_date'] ?? '' ) );
		$date_to     = sanitize_text_field( (string) ( $args['end_date'] ?? '' ) );

		$where_clauses = array( '1=1' );
		$params        = array();

		if ( $product_id > 0 ) {
			$where_clauses[] = 'l.product_id = %d';
			$params[]        = $product_id;
		}

		if ( $user_id > 0 ) {
			$where_clauses[] = 'l.user_id = %d';
			$params[]        = $user_id;
		}

		if ( '' !== $action_type ) {
			$where_clauses[] = 'l.action_type = %s';
			$params[]        = $action_type;
		}

		if ( '' !== $date_from ) {
			$where_clauses[] = 'l.created_at >= %s';
			$params[]        = $date_from . ' 00:00:00';
		}

		if ( '' !== $date_to ) {
			$where_clauses[] = 'l.created_at <= %s';
			$params[]        = $date_to . ' 23:59:59';
		}

		$where_sql = implode( ' AND ', $where_clauses );

		// Count total rows.
		$count_sql = "SELECT COUNT(*) FROM {$table} AS l WHERE {$where_sql}";
		if ( ! empty( $params ) ) {
			// phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared
			$total = (int) $wpdb->get_var( $wpdb->prepare( $count_sql, ...$params ) );
		} else {
			// phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared
			$total = (int) $wpdb->get_var( $count_sql );
		}

		// Fetch page items.
		$select_sql = "SELECT l.id, l.product_id, l.user_id, l.action_type, l.old_value, l.new_value, l.created_at,
				COALESCE(u.display_name, %s) AS user_display_name
			FROM {$table} AS l
			LEFT JOIN {$users_table} AS u ON l.user_id = u.ID
			WHERE {$where_sql}
			ORDER BY l.created_at DESC, l.id DESC
			LIMIT %d OFFSET %d";

		$select_params = array_merge(
			array( __( 'سیستم / خودکار', 'aka-woopanel' ) ),
			$params,
			array( $per_page, $offset )
		);

		// phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared
		$rows = $wpdb->get_results( $wpdb->prepare( $select_sql, ...$select_params ), ARRAY_A );
		$rows = is_array( $rows ) ? $rows : array();

		$items = array();
		foreach ( $rows as $row ) {
			$pid          = (int) $row['product_id'];
			$product      = wc_get_product( $pid );
			$product_name = $product ? $product->get_name() : sprintf( '#%d (حذف‌شده)', $pid );

			$items[] = array(
				'id'                => (int) $row['id'],
				'product_id'        => $pid,
				'product_name'      => $product_name,
				'product_sku'       => $product ? (string) $product->get_sku() : '',
				'user_id'           => (int) $row['user_id'],
				'user_display_name' => (string) $row['user_display_name'],
				'action_type'       => (string) $row['action_type'],
				'old_value'         => $row['old_value'],
				'new_value'         => $row['new_value'],
				'created_at'        => (string) $row['created_at'],
			);
		}

		return array(
			'items'       => $items,
			'total'       => $total,
			'page'        => $page,
			'per_page'    => $per_page,
			'total_pages' => (int) ceil( $total / $per_page ),
		);
	}

	/**
	 * Delete audit log entries older than the given number of days.
	 */
	public function prune_older_than( int $days ): int {
		global $wpdb;

		$table  = Schema::audit_logs_table();
		$cutoff = gmdate( 'Y-m-d H:i:s', time() - ( max( 1, $days ) * DAY_IN_SECONDS ) );

		$deleted = $wpdb->query(
			$wpdb->prepare(
				// phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
				"DELETE FROM {$table} WHERE created_at < %s",
				$cutoff
			)
		);

		return is_int( $deleted ) ? $deleted : 0;
	}
}

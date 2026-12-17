<?php
/**
 * Abandoned Carts Custom Table Repository (`{prefix}aka_abandoned_carts`).
 *
 * Uses parameterized `$wpdb->prepare()` queries exclusively for upserting,
 * querying, recovering, and incrementing reminder counts.
 *
 * @package AKA\WooPanel\Database
 */

declare(strict_types=1);

namespace AKA\WooPanel\Database;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class AbandonedCartRepository {

	/**
	 * Insert or update an active abandoned cart record keyed by `session_key`.
	 *
	 * @param array<string, mixed> $data Cart snapshot fields.
	 */
	public function upsert_cart( array $data ): bool {
		global $wpdb;

		$table = Schema::abandoned_carts_table();
		$now   = current_time( 'mysql' );

		$session_key     = mb_substr( sanitize_text_field( (string) ( $data['session_key'] ?? '' ) ), 0, 191 );
		$user_id         = absint( $data['user_id'] ?? 0 );
		$customer_name   = mb_substr( sanitize_text_field( (string) ( $data['customer_name'] ?? '' ) ), 0, 191 );
		$phone           = mb_substr( sanitize_text_field( (string) ( $data['phone'] ?? '' ) ), 0, 40 );
		$email           = mb_substr( sanitize_email( (string) ( $data['email'] ?? '' ) ), 0, 191 );
		$cart_items_json = (string) ( $data['cart_items_json'] ?? '[]' );
		$cart_total      = round( max( 0.0, (float) ( $data['cart_total'] ?? 0.0 ) ), 2 );
		$status          = in_array( (string) ( $data['status'] ?? 'abandoned' ), array( 'abandoned', 'recovered', 'expired' ), true )
			? (string) $data['status']
			: 'abandoned';

		if ( '' === $session_key ) {
			return false;
		}

		// phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		$sql = $wpdb->prepare(
			"INSERT INTO {$table}
				(session_key, user_id, customer_name, phone, email, cart_items_json, cart_total, status, reminder_sent_count, updated_at)
			VALUES
				(%s, %d, %s, %s, %s, %s, %f, %s, 0, %s)
			ON DUPLICATE KEY UPDATE
				user_id = IF(VALUES(user_id) > 0, VALUES(user_id), user_id),
				customer_name = IF(VALUES(customer_name) <> '', VALUES(customer_name), customer_name),
				phone = IF(VALUES(phone) <> '', VALUES(phone), phone),
				email = IF(VALUES(email) <> '', VALUES(email), email),
				cart_items_json = VALUES(cart_items_json),
				cart_total = VALUES(cart_total),
				status = IF(status = 'recovered', 'abandoned', VALUES(status)),
				updated_at = VALUES(updated_at)",
			$session_key,
			$user_id,
			$customer_name,
			$phone,
			$email,
			$cart_items_json,
			$cart_total,
			$status,
			$now
		);

		return false !== $wpdb->query( $sql );
	}

	/**
	 * Delete an abandoned cart row when customer explicitly empties their cart.
	 */
	public function delete_by_session( string $session_key ): void {
		global $wpdb;

		if ( '' === $session_key ) {
			return;
		}

		$table = Schema::abandoned_carts_table();
		$wpdb->delete( $table, array( 'session_key' => $session_key ), array( '%s' ) );
	}

	/**
	 * Mark matching abandoned carts as `recovered` once checkout completes.
	 */
	public function mark_recovered( string $session_key = '', int $user_id = 0, string $phone = '', string $email = '' ): int {
		global $wpdb;

		$table      = Schema::abandoned_carts_table();
		$conditions = array();
		$params     = array( current_time( 'mysql' ) );

		if ( '' !== $session_key ) {
			$conditions[] = 'session_key = %s';
			$params[]     = $session_key;
		}
		if ( $user_id > 0 ) {
			$conditions[] = 'user_id = %d';
			$params[]     = $user_id;
		}
		if ( '' !== $phone ) {
			$conditions[] = 'phone = %s';
			$params[]     = $phone;
		}
		if ( '' !== $email ) {
			$conditions[] = 'email = %s';
			$params[]     = $email;
		}

		if ( empty( $conditions ) ) {
			return 0;
		}

		$or_clause = implode( ' OR ', $conditions );

		// phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		$sql = $wpdb->prepare(
			"UPDATE {$table} SET status = 'recovered', updated_at = %s WHERE status = 'abandoned' AND ({$or_clause})",
			...$params
		);

		$updated = $wpdb->query( $sql );
		return false === $updated ? 0 : (int) $updated;
	}

	/**
	 * Fetch a single cart row by primary key ID.
	 *
	 * @return array<string, mixed>|null
	 */
	public function find_by_id( int $id ): ?array {
		global $wpdb;

		$table = Schema::abandoned_carts_table();
		// phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		$row = $wpdb->get_row(
			$wpdb->prepare( "SELECT * FROM {$table} WHERE id = %d LIMIT 1", $id ),
			ARRAY_A
		);

		return is_array( $row ) ? $row : null;
	}

	/**
	 * Increment reminder sent counter for an abandoned cart row.
	 */
	public function increment_reminder( int $id ): int {
		global $wpdb;

		$table = Schema::abandoned_carts_table();
		// phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		$wpdb->query(
			$wpdb->prepare(
				"UPDATE {$table} SET reminder_sent_count = reminder_sent_count + 1, updated_at = %s WHERE id = %d",
				current_time( 'mysql' ),
				$id
			)
		);

		$row = $this->find_by_id( $id );
		return $row ? (int) $row['reminder_sent_count'] : 0;
	}

	/**
	 * Fetch abandoned cart rows matching optional filters.
	 *
	 * @param array<string, mixed> $filters Filter criteria (`status`, `search`, `has_phone`).
	 * @return array<int, array<string, mixed>>
	 */
	public function fetch_all( array $filters = array() ): array {
		global $wpdb;

		$table  = Schema::abandoned_carts_table();
		$where  = array( '1=1' );
		$params = array();

		$status = sanitize_key( (string) ( $filters['status'] ?? 'abandoned' ) );
		if ( '' !== $status && 'all' !== $status && in_array( $status, array( 'abandoned', 'recovered', 'expired' ), true ) ) {
			$where[]  = 'status = %s';
			$params[] = $status;
		}

		if ( ! empty( $filters['has_phone'] ) ) {
			$where[] = "phone <> ''";
		}

		$search = trim( sanitize_text_field( (string) ( $filters['search'] ?? '' ) ) );
		if ( '' !== $search ) {
			$like     = '%' . $wpdb->esc_like( $search ) . '%';
			$where[]  = '(customer_name LIKE %s OR phone LIKE %s OR email LIKE %s)';
			$params[] = $like;
			$params[] = $like;
			$params[] = $like;
		}

		$where_sql = implode( ' AND ', $where );
		$sql       = "SELECT * FROM {$table} WHERE {$where_sql} ORDER BY updated_at DESC LIMIT 500";

		if ( ! empty( $params ) ) {
			// phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared
			$sql = $wpdb->prepare( $sql, ...$params );
		}

		// phpcs:ignore WordPress.DB.PreparedSQL.NotPrepared
		$rows = $wpdb->get_results( $sql, ARRAY_A );
		return is_array( $rows ) ? $rows : array();
	}

	/**
	 * Mark abandoned carts older than N days as expired.
	 */
	public function expire_stale( int $days = 30 ): int {
		global $wpdb;

		$table  = Schema::abandoned_carts_table();
		$cutoff = gmdate( 'Y-m-d H:i:s', time() - ( max( 1, $days ) * DAY_IN_SECONDS ) );

		// phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
		$updated = $wpdb->query(
			$wpdb->prepare(
				"UPDATE {$table} SET status = 'expired' WHERE status = 'abandoned' AND updated_at < %s",
				$cutoff
			)
		);

		return false === $updated ? 0 : (int) $updated;
	}
}

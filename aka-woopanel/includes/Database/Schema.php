<?php
/**
 * Custom Database Schema Manager.
 *
 * Creates and maintains `{prefix}aka_audit_logs` using WordPress `dbDelta`.
 *
 * @package AKA\WooPanel\Database
 */

declare(strict_types=1);

namespace AKA\WooPanel\Database;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class Schema {

	/**
	 * Return fully prefixed audit log table name.
	 */
	public static function audit_logs_table(): string {
		global $wpdb;
		return $wpdb->prefix . 'aka_audit_logs';
	}

	/**
	 * Return fully prefixed abandoned carts table name.
	 */
	public static function abandoned_carts_table(): string {
		global $wpdb;
		return $wpdb->prefix . 'aka_abandoned_carts';
	}

	/**
	 * Create or migrate custom tables with dbDelta.
	 */
	public static function create_tables(): void {
		global $wpdb;

		require_once ABSPATH . 'wp-admin/includes/upgrade.php';

		$audit_table     = self::audit_logs_table();
		$carts_table     = self::abandoned_carts_table();
		$charset_collate = $wpdb->get_charset_collate();

		$sql_audit = "CREATE TABLE {$audit_table} (
			id BIGINT(20) UNSIGNED NOT NULL AUTO_INCREMENT,
			product_id BIGINT(20) UNSIGNED NOT NULL,
			user_id BIGINT(20) UNSIGNED NOT NULL DEFAULT 0,
			action_type VARCHAR(50) NOT NULL,
			old_value VARCHAR(191) DEFAULT NULL,
			new_value VARCHAR(191) DEFAULT NULL,
			created_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
			PRIMARY KEY  (id),
			KEY idx_product_id (product_id),
			KEY idx_user_id (user_id),
			KEY idx_action_type (action_type),
			KEY idx_created_at (created_at)
		) {$charset_collate};";

		$sql_carts = "CREATE TABLE {$carts_table} (
			id BIGINT(20) UNSIGNED NOT NULL AUTO_INCREMENT,
			session_key VARCHAR(191) NOT NULL,
			user_id BIGINT(20) UNSIGNED NOT NULL DEFAULT 0,
			customer_name VARCHAR(191) NOT NULL DEFAULT '',
			phone VARCHAR(40) NOT NULL DEFAULT '',
			email VARCHAR(191) NOT NULL DEFAULT '',
			cart_items_json LONGTEXT NOT NULL,
			cart_total DECIMAL(18,2) NOT NULL DEFAULT 0.00,
			status VARCHAR(20) NOT NULL DEFAULT 'abandoned',
			reminder_sent_count INT(11) UNSIGNED NOT NULL DEFAULT 0,
			updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
			PRIMARY KEY  (id),
			UNIQUE KEY idx_session_key (session_key),
			KEY idx_user_id (user_id),
			KEY idx_phone (phone),
			KEY idx_status (status),
			KEY idx_updated_at (updated_at)
		) {$charset_collate};";

		dbDelta( $sql_audit );
		dbDelta( $sql_carts );

		update_option( 'aka_woopanel_db_version', AKA_WOOPANEL_DB_VERSION, false );
	}
}

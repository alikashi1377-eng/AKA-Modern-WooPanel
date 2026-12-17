<?php
/**
 * Plugin Uninstall Handler.
 *
 * Cleans up custom options, transients, cron hooks, and optionally drops the
 * custom audit log table if configured to remove data on uninstall.
 *
 * @package AKA\WooPanel
 */

declare(strict_types=1);

if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
	exit;
}

$settings = get_option( 'aka_woopanel_settings', array() );

// Clear scheduled cron hook.
wp_clear_scheduled_hook( 'aka_woopanel_prune_audit_logs' );

// Delete plugin transient cache entries safely.
global $wpdb;
$wpdb->query(
	$wpdb->prepare(
		"DELETE FROM {$wpdb->options} WHERE option_name LIKE %s OR option_name LIKE %s",
		$wpdb->esc_like( '_transient_aka_woopanel_' ) . '%',
		$wpdb->esc_like( '_transient_timeout_aka_woopanel_' ) . '%'
	)
);

if ( is_array( $settings ) && ! empty( $settings['delete_data_on_uninstall'] ) ) {
	$audit_table = $wpdb->prefix . 'aka_audit_logs';
	$carts_table = $wpdb->prefix . 'aka_abandoned_carts';
	// phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
	$wpdb->query( "DROP TABLE IF EXISTS {$audit_table}" );
	// phpcs:ignore WordPress.DB.PreparedSQL.InterpolatedNotPrepared
	$wpdb->query( "DROP TABLE IF EXISTS {$carts_table}" );
	delete_option( 'aka_woopanel_settings' );
	delete_option( 'aka_woopanel_db_version' );
	delete_option( 'aka_woopanel_cache_version' );
}

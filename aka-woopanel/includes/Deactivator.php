<?php
/**
 * Plugin Deactivation Lifecycle Handler.
 *
 * @package AKA\WooPanel
 */

declare(strict_types=1);

namespace AKA\WooPanel;

use AKA\WooPanel\Services\CacheService;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class Deactivator {

	/**
	 * Unschedule background cron tasks and flush analytics transients.
	 */
	public static function deactivate(): void {
		$timestamp = wp_next_scheduled( AKA_WOOPANEL_CRON_PRUNE_HOOK );
		if ( $timestamp ) {
			wp_unschedule_event( $timestamp, AKA_WOOPANEL_CRON_PRUNE_HOOK );
		}
		wp_clear_scheduled_hook( AKA_WOOPANEL_CRON_PRUNE_HOOK );

		$cache = new CacheService();
		$cache->flush_all();
	}
}

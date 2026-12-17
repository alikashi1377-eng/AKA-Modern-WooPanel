<?php
/**
 * Plugin Name:       AKA Modern WooPanel
 * Plugin URI:        https://aka-woopanel.ir
 * Description:       پنل مدیریت مدرن، پرسرعت و سازگار با HPOS برای ووکامرس با محاسبه سود خالص، تقویم شمسی، کمپین‌های کوپن، سبدهای رهاشده، مدیریت مرجوعی (RMA)، پرسش و پاسخ، خروجی/ورودی CSV فارسی و بهینه‌ساز سرعت.
 * Version:           2.0.0
 * Requires at least: 6.5
 * Requires PHP:      8.1
 * Author:            AKA Commerce Engineering
 * Author URI:        https://aka-woopanel.ir
 * License:           GPL-2.0-or-later
 * License URI:       https://www.gnu.org/licenses/gpl-2.0.html
 * Text Domain:       aka-woopanel
 * Domain Path:       /languages
 * WC requires at least: 8.0
 * WC tested up to:   9.6
 */

declare(strict_types=1);

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'AKA_WOOPANEL_VERSION', '2.0.0' );
define( 'AKA_WOOPANEL_DB_VERSION', '2.0.0' );
define( 'AKA_WOOPANEL_FILE', __FILE__ );
define( 'AKA_WOOPANEL_PATH', plugin_dir_path( __FILE__ ) );
define( 'AKA_WOOPANEL_URL', plugin_dir_url( __FILE__ ) );
define( 'AKA_WOOPANEL_BASENAME', plugin_basename( __FILE__ ) );
define( 'AKA_WOOPANEL_REST_NAMESPACE', 'aka-panel/v1' );
define( 'AKA_WOOPANEL_COST_META_KEY', '_aka_cost_price' );
define( 'AKA_WOOPANEL_TRACKING_META_KEY', '_aka_tracking_code' );
define( 'AKA_WOOPANEL_RMA_META_KEY', '_aka_rma_data' );
define( 'AKA_WOOPANEL_PINNED_QA_META_KEY', '_aka_is_pinned_qa' );
define( 'AKA_WOOPANEL_OPTION_KEY', 'aka_woopanel_settings' );
define( 'AKA_WOOPANEL_CRON_PRUNE_HOOK', 'aka_woopanel_prune_audit_logs' );

// Register zero-dependency PSR-4 autoloader.
require_once AKA_WOOPANEL_PATH . 'includes/Autoloader.php';
\AKA\WooPanel\Autoloader::register();

// Explicitly declare compatibility with WooCommerce High-Performance Order Storage (HPOS).
add_action(
	'before_woocommerce_init',
	static function (): void {
		if ( class_exists( \Automattic\WooCommerce\Utilities\FeaturesUtil::class ) ) {
			\Automattic\WooCommerce\Utilities\FeaturesUtil::declare_compatibility(
				'custom_order_tables',
				AKA_WOOPANEL_FILE,
				true
			);
		}
	}
);

// Activation and deactivation lifecycle hooks.
register_activation_hook( AKA_WOOPANEL_FILE, array( \AKA\WooPanel\Activator::class, 'activate' ) );
register_deactivation_hook( AKA_WOOPANEL_FILE, array( \AKA\WooPanel\Deactivator::class, 'deactivate' ) );

// Bootstrap plugin after all plugins are loaded.
add_action(
	'plugins_loaded',
	static function (): void {
		if ( ! class_exists( 'WooCommerce' ) ) {
			add_action(
				'admin_notices',
				static function (): void {
					printf(
						'<div class="notice notice-error"><p>%s</p></div>',
						esc_html__( 'افزونه AKA Modern WooPanel برای اجرا نیازمند فعال بودن ووکامرس است.', 'aka-woopanel' )
					);
				}
			);
			return;
		}

		\AKA\WooPanel\Plugin::instance()->boot();
	},
	20
);

<?php
/**
 * Admin Page Registration & Screen-Scoped Asset Isolation.
 *
 * Registers top-level admin menu `مدیریت فروشگاه` right above WooCommerce (position 55),
 * dequeues conflicting third-party admin styles/notices strictly on `toplevel_page_aka-woopanel`,
 * enqueues `wp_enqueue_media()`, loads isolated Tailwind (`akap-`) + ES6 module SPA (`type="module"`),
 * renders `<div id="aka-woopanel-app"></div>`, and passes `akaWooPanelConfig`.
 *
 * @package AKA\WooPanel\Admin
 */

declare(strict_types=1);

namespace AKA\WooPanel\Admin;

use AKA\WooPanel\Plugin;
use AKA\WooPanel\Services\JalaliService;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class AdminPage {

	public const MENU_SLUG   = 'aka-woopanel';
	public const SCREEN_HOOK = 'toplevel_page_aka-woopanel';

	private JalaliService $jalali;

	/**
	 * Core WordPress/plugin style handles allowed to remain enqueued on our isolated screen.
	 *
	 * @var array<int, string>
	 */
	private const ALLOWED_STYLE_HANDLES = array(
		'aka-woopanel-font',
		'aka-woopanel-panel',
		'admin-bar',
		'dashicons',
		'wp-auth-check',
		'media-views',
		'imgareaselect',
		'wp-components',
	);

	public function __construct( JalaliService $jalali ) {
		$this->jalali = $jalali;
	}

	/**
	 * Register WordPress admin lifecycle hooks.
	 */
	public function register_hooks(): void {
		add_action( 'admin_menu', array( $this, 'register_menu' ), 9 );
		add_action( 'admin_enqueue_scripts', array( $this, 'enqueue_and_isolate_assets' ), 999 );
		add_filter( 'script_loader_tag', array( $this, 'mark_module_script_tag' ), 10, 3 );
		add_action( 'in_admin_header', array( $this, 'suppress_third_party_notices' ), 999 );
		add_filter( 'admin_body_class', array( $this, 'add_body_class' ) );
	}

	/**
	 * Register top-level admin menu positioned right above WooCommerce (55).
	 * Standard WordPress & WooCommerce menus remain completely untouched as a fallback.
	 */
	public function register_menu(): void {
		add_menu_page(
			__( 'مدیریت فروشگاه — AKA Modern WooPanel', 'aka-woopanel' ),
			__( 'مدیریت فروشگاه', 'aka-woopanel' ),
			'manage_woocommerce',
			self::MENU_SLUG,
			array( $this, 'render_app_container' ),
			'dashicons-store',
			55
		);
	}

	/**
	 * Render clean full-screen SPA mount container.
	 */
	public function render_app_container(): void {
		if ( ! current_user_can( 'manage_woocommerce' ) ) {
			wp_die( esc_html__( 'شما مجوز دسترسی به این صفحه را ندارید.', 'aka-woopanel' ) );
		}

		echo '<div id="aka-woopanel-app" class="aka-woopanel-mount" dir="rtl"></div>';
	}

	/**
	 * Enqueue isolated SPA assets, WordPress media uploader, and dequeue conflicting
	 * third-party admin stylesheets exclusively on `toplevel_page_aka-woopanel`.
	 */
	public function enqueue_and_isolate_assets( string $hook_suffix ): void {
		if ( self::SCREEN_HOOK !== $hook_suffix ) {
			return;
		}

		// Enable native WordPress media picker (`wp.media`) for product & category images.
		wp_enqueue_media();

		// Dequeue conflicting third-party plugin & theme admin stylesheets on this screen only.
		global $wp_styles;
		if ( $wp_styles instanceof \WP_Styles ) {
			foreach ( (array) $wp_styles->queue as $handle ) {
				if ( in_array( $handle, self::ALLOWED_STYLE_HANDLES, true ) ) {
					continue;
				}

				$src = isset( $wp_styles->registered[ $handle ] ) ? (string) $wp_styles->registered[ $handle ]->src : '';
				if ( '' !== $src && ( str_contains( $src, '/wp-content/plugins/' ) || str_contains( $src, '/wp-content/themes/' ) ) ) {
					if ( ! str_contains( $src, 'aka-woopanel' ) ) {
						wp_dequeue_style( $handle );
					}
				}
			}
		}

		// Vazirmatn font + isolated panel CSS (CSS variables, @media print, shimmer, fallback utilities).
		wp_enqueue_style(
			'aka-woopanel-font',
			'https://fonts.googleapis.com/css2?family=Vazirmatn:wght@400;500;600;700;800&display=swap',
			array(),
			AKA_WOOPANEL_VERSION
		);

		wp_enqueue_style(
			'aka-woopanel-panel',
			AKA_WOOPANEL_URL . 'assets/css/panel.css',
			array( 'aka-woopanel-font' ),
			AKA_WOOPANEL_VERSION
		);

		// Scoped Tailwind CSS Play CDN (`akap-` prefix + `important: '#aka-woopanel-app'`).
		wp_enqueue_script(
			'aka-woopanel-tailwind',
			'https://cdn.tailwindcss.com',
			array(),
			'3.4.16',
			false
		);

		wp_add_inline_script(
			'aka-woopanel-tailwind',
			"window.tailwind = window.tailwind || {}; window.tailwind.config = { prefix: 'akap-', important: '#aka-woopanel-app', darkMode: 'class', corePlugins: { preflight: false }, theme: { extend: { fontFamily: { sans: ['Vazirmatn', 'Tahoma', 'sans-serif'] } } } };",
			'after'
		);

		// Zero-build native ES6 module entry point (`type="module"` attached via `script_loader_tag`).
		wp_enqueue_script(
			'aka-woopanel-app',
			AKA_WOOPANEL_URL . 'assets/js/app.js',
			array(),
			AKA_WOOPANEL_VERSION,
			true
		);

		$settings = Plugin::get_settings();

		wp_localize_script(
			'aka-woopanel-app',
			'akaWooPanelConfig',
			array(
				'version'        => AKA_WOOPANEL_VERSION,
				'restUrl'        => esc_url_raw( rest_url( AKA_WOOPANEL_REST_NAMESPACE . '/' ) ),
				'nonce'          => wp_create_nonce( 'wp_rest' ),
				'currencyCode'   => get_woocommerce_currency(),
				'currencySymbol' => html_entity_decode( get_woocommerce_currency_symbol(), ENT_QUOTES, 'UTF-8' ),
				'wpAdminUrl'     => esc_url_raw( admin_url() ),
				'wcOrdersUrl'    => esc_url_raw( admin_url( 'admin.php?page=wc-orders' ) ),
				'wcProductsUrl'  => esc_url_raw( admin_url( 'edit.php?post_type=product' ) ),
				'siteName'       => get_bloginfo( 'name' ),
				'locale'         => get_user_locale(),
				'isRtl'          => is_rtl(),
				'settings'       => array(
					'lowStockThreshold'   => (int) $settings['low_stock_threshold'],
					'currencyDisplayMode' => (string) $settings['currency_display_mode'],
				),
				'clientSafeMode' => \AKA\WooPanel\Services\ClientSafeModeService::get_config(),
				'permissions'    => \AKA\WooPanel\Services\ClientSafeModeService::get_permissions_for_current_user(),
				'jalali'         => $this->jalali->get_frontend_helpers(),
			)
		);
	}

	/**
	 * Add `type="module"` to the SPA entry script tag.
	 */
	public function mark_module_script_tag( string $tag, string $handle, string $src ): string {
		if ( 'aka-woopanel-app' !== $handle ) {
			return $tag;
		}

		return sprintf(
			'<script type="module" src="%s" id="%s-js"></script>' . "\n",
			esc_url( $src ),
			esc_attr( $handle )
		);
	}

	/**
	 * Remove noisy third-party admin notices solely inside our full-screen app route.
	 */
	public function suppress_third_party_notices(): void {
		$screen = get_current_screen();
		if ( ! $screen || self::SCREEN_HOOK !== $screen->id ) {
			return;
		}

		remove_all_actions( 'admin_notices' );
		remove_all_actions( 'all_admin_notices' );
		remove_all_actions( 'user_admin_notices' );
		remove_all_actions( 'network_admin_notices' );
	}

	/**
	 * Add dedicated isolation body class for full-screen shell rendering.
	 */
	public function add_body_class( string $classes ): string {
		$screen = get_current_screen();
		if ( $screen && self::SCREEN_HOOK === $screen->id ) {
			$classes .= ' aka-woopanel-fullscreen-screen';
		}
		return $classes;
	}
}

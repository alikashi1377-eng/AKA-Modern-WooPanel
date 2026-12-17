<?php
/**
 * Live Store & Checkout Health Check Service.
 *
 * Runs automated diagnostics across core WooCommerce pages, HTTPS/SSL, WP-Cron,
 * HPOS status, active payment gateways, active shipping methods, and PHP/Memory limits.
 *
 * @package AKA\WooPanel\Services
 */

declare(strict_types=1);

namespace AKA\WooPanel\Services;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class SystemHealthService {

	private JalaliService $jalali;

	public function __construct( JalaliService $jalali ) {
		$this->jalali = $jalali;
	}

	/**
	 * Execute all store & checkout health checks and return pass/warn/fail diagnostics.
	 *
	 * @return array<string, mixed>
	 */
	public function run_diagnostics(): array {
		$checks = array(
			$this->check_wc_page( 'cart_page', 'cart', __( 'صفحه سبد خرید (Cart)', 'aka-woopanel' ) ),
			$this->check_wc_page( 'checkout_page', 'checkout', __( 'صفحه تسویه‌حساب (Checkout)', 'aka-woopanel' ) ),
			$this->check_wc_page( 'myaccount_page', 'myaccount', __( 'صفحه حساب کاربری (My Account)', 'aka-woopanel' ) ),
			$this->check_ssl(),
			$this->check_wp_cron(),
			$this->check_hpos(),
			$this->check_payment_gateways(),
			$this->check_shipping_methods(),
			$this->check_php_and_memory(),
		);

		$pass_count = 0;
		$warn_count = 0;
		$fail_count = 0;

		foreach ( $checks as $c ) {
			if ( 'pass' === $c['status'] ) {
				$pass_count++;
			} elseif ( 'warn' === $c['status'] ) {
				$warn_count++;
			} else {
				$fail_count++;
			}
		}

		$overall = $fail_count > 0 ? 'fail' : ( $warn_count > 0 ? 'warn' : 'pass' );
		$now_ts  = (int) current_time( 'timestamp' );

		return array(
			'overall_status'    => $overall,
			'summary'           => array(
				'pass'  => $pass_count,
				'warn'  => $warn_count,
				'fail'  => $fail_count,
				'total' => count( $checks ),
			),
			'checked_at'        => current_time( 'c' ),
			'jalali_checked_at' => $this->jalali->format_date( $now_ts, true ),
			'checks'            => $checks,
		);
	}

	/**
	 * Verify a required WooCommerce page is assigned and published.
	 *
	 * @return array<string, mixed>
	 */
	private function check_wc_page( string $check_id, string $wc_page_key, string $title ): array {
		$page_id = function_exists( 'wc_get_page_id' ) ? (int) wc_get_page_id( $wc_page_key ) : 0;
		$post    = $page_id > 0 ? get_post( $page_id ) : null;

		if ( $post instanceof \WP_Post && 'publish' === $post->post_status ) {
			return array(
				'id'          => $check_id,
				'title'       => $title,
				'status'      => 'pass',
				'value'       => get_permalink( $page_id ) ?: ( '#' . $page_id ),
				'message'     => __( 'صفحه به‌درستی تنظیم و منتشر شده است.', 'aka-woopanel' ),
				'action_hint' => '',
			);
		}

		$is_critical = in_array( $wc_page_key, array( 'cart', 'checkout' ), true );

		return array(
			'id'          => $check_id,
			'title'       => $title,
			'status'      => $is_critical ? 'fail' : 'warn',
			'value'       => $page_id > 0 ? sprintf( 'ID #%d (%s)', $page_id, $post ? $post->post_status : 'missing' ) : 'not_set',
			'message'     => __( 'صفحه در تنظیمات ووکامرس تعیین نشده یا منتشر نیست.', 'aka-woopanel' ),
			'action_hint' => __( 'از مسیر ووکامرس ← پیکربندی ← پیشرفته، صفحه معتبر و منتشرشده را انتخاب کنید.', 'aka-woopanel' ),
		);
	}

	/**
	 * Verify HTTPS / SSL is active for checkout security.
	 *
	 * @return array<string, mixed>
	 */
	private function check_ssl(): array {
		$ssl_active = is_ssl() || str_starts_with( strtolower( (string) home_url() ), 'https://' );

		return array(
			'id'          => 'ssl_https',
			'title'       => __( 'گواهی امنیتی SSL / HTTPS', 'aka-woopanel' ),
			'status'      => $ssl_active ? 'pass' : 'fail',
			'value'       => $ssl_active ? 'HTTPS' : 'HTTP',
			'message'     => $ssl_active
				? __( 'ارتباط امن HTTPS روی فروشگاه فعال است.', 'aka-woopanel' )
				: __( 'فروشگاه روی پروتکل ناامن HTTP اجرا می‌شود؛ درگاه‌های پرداخت ممکن است مسدود شوند.', 'aka-woopanel' ),
			'action_hint' => $ssl_active ? '' : __( 'گواهی SSL را روی هاست فعال کرده و نشانی سایت را به https تغییر دهید.', 'aka-woopanel' ),
		);
	}

	/**
	 * Verify WP-Cron availability for scheduled cleanup & WooCommerce background tasks.
	 *
	 * @return array<string, mixed>
	 */
	private function check_wp_cron(): array {
		$disabled = defined( 'DISABLE_WP_CRON' ) && DISABLE_WP_CRON;

		return array(
			'id'          => 'wp_cron',
			'title'       => __( 'زمان‌بندی خودکار (WP-Cron)', 'aka-woopanel' ),
			'status'      => $disabled ? 'warn' : 'pass',
			'value'       => $disabled ? 'disabled' : 'enabled',
			'message'     => $disabled
				? __( 'مقدار DISABLE_WP_CRON فعال است. اطمینان حاصل کنید Cron سیستمی هاست تنظیم شده باشد.', 'aka-woopanel' )
				: __( 'WP-Cron فعال و آماده اجرای وظایف پس‌زمینه است.', 'aka-woopanel' ),
			'action_hint' => $disabled ? __( 'در صورت نداشتن System Cron روی سرور، DISABLE_WP_CRON را در wp-config.php غیرفعال کنید.', 'aka-woopanel' ) : '',
		);
	}

	/**
	 * Verify WooCommerce High-Performance Order Storage (HPOS) status.
	 *
	 * @return array<string, mixed>
	 */
	private function check_hpos(): array {
		$hpos_enabled = class_exists( \Automattic\WooCommerce\Utilities\OrderUtil::class )
			&& \Automattic\WooCommerce\Utilities\OrderUtil::custom_orders_table_usage_is_enabled();

		return array(
			'id'          => 'hpos',
			'title'       => __( 'ذخیره‌سازی پرسرعت سفارش‌ها (HPOS)', 'aka-woopanel' ),
			'status'      => $hpos_enabled ? 'pass' : 'warn',
			'value'       => $hpos_enabled ? 'enabled' : 'legacy_cpt',
			'message'     => $hpos_enabled
				? __( 'جداول اختصاصی HPOS فعال بوده و سرعت گزارش‌گیری در بالاترین سطح است.', 'aka-woopanel' )
				: __( 'فروشگاه هنوز از حالت قدیمی wp_posts برای سفارش‌ها استفاده می‌کند.', 'aka-woopanel' ),
			'action_hint' => $hpos_enabled ? '' : __( 'برای افزایش سرعت، از مسیر ووکامرس ← پیکربندی ← پیشرفته ← ویژگی‌ها، HPOS را فعال کنید.', 'aka-woopanel' ),
		);
	}

	/**
	 * Verify at least one active WooCommerce payment gateway exists.
	 *
	 * @return array<string, mixed>
	 */
	private function check_payment_gateways(): array {
		$available = WC()->payment_gateways() ? WC()->payment_gateways()->get_available_payment_gateways() : array();
		$count     = is_array( $available ) ? count( $available ) : 0;

		return array(
			'id'          => 'payment_gateways',
			'title'       => __( 'درگاه‌های پرداخت فعال', 'aka-woopanel' ),
			'status'      => $count >= 1 ? 'pass' : 'fail',
			'value'       => $count,
			'message'     => $count >= 1
				? sprintf( __( '%d درگاه پرداخت فعال و آماده پذیرش سفارش است.', 'aka-woopanel' ), $count )
				: __( 'هیچ درگاه پرداخت فعالی وجود ندارد؛ مشتریان قادر به تکمیل خرید نیستند.', 'aka-woopanel' ),
			'action_hint' => $count >= 1 ? '' : __( 'از بخش تنظیمات پنل، حداقل یک درگاه پرداخت (مانند زرین‌پال یا پرداخت در محل) را فعال کنید.', 'aka-woopanel' ),
		);
	}

	/**
	 * Verify at least one active shipping method is configured across shipping zones.
	 *
	 * @return array<string, mixed>
	 */
	private function check_shipping_methods(): array {
		$active_count = 0;
		$zones        = \WC_Shipping_Zones::get_zones();
		$default_zone = new \WC_Shipping_Zone( 0 );
		$zones[0]     = array(
			'shipping_methods' => $default_zone->get_shipping_methods( true ),
		);

		foreach ( $zones as $zone ) {
			$methods = $zone['shipping_methods'] ?? array();
			foreach ( $methods as $method ) {
				if ( $method instanceof \WC_Shipping_Method && 'yes' === $method->enabled ) {
					$active_count++;
				}
			}
		}

		return array(
			'id'          => 'shipping_methods',
			'title'       => __( 'روش‌های حمل‌ونقل فعال', 'aka-woopanel' ),
			'status'      => $active_count >= 1 ? 'pass' : 'fail',
			'value'       => $active_count,
			'message'     => $active_count >= 1
				? sprintf( __( '%d روش ارسال فعال در مناطق حمل‌ونقل تعریف شده است.', 'aka-woopanel' ), $active_count )
				: __( 'هیچ روش ارسال فعالی پیکربندی نشده است؛ صفحه تسویه‌حساب با خطا مواجه می‌شود.', 'aka-woopanel' ),
			'action_hint' => $active_count >= 1 ? '' : __( 'حداقل یک روش ارسال (پست پیشتاز، پیک یا ارسال رایگان) را فعال کنید.', 'aka-woopanel' ),
		);
	}

	/**
	 * Verify PHP version (>= 8.1) and WordPress Memory Limit (>= 256M recommended).
	 *
	 * @return array<string, mixed>
	 */
	private function check_php_and_memory(): array {
		$php_version    = PHP_VERSION;
		$wp_memory_raw  = defined( 'WP_MEMORY_LIMIT' ) ? (string) WP_MEMORY_LIMIT : (string) ini_get( 'memory_limit' );
		$memory_bytes   = wp_convert_hr_to_bytes( $wp_memory_raw );
		$memory_mb      = (int) round( $memory_bytes / MB_IN_BYTES );
		$php_ok         = version_compare( $php_version, '8.1', '>=' );

		$status = 'pass';
		if ( ! $php_ok || ( $memory_mb > 0 && $memory_mb < 128 ) ) {
			$status = 'fail';
		} elseif ( $memory_mb > 0 && $memory_mb < 256 ) {
			$status = 'warn';
		}

		$message = 'pass' === $status
			? sprintf( __( 'نسخه PHP (%1$s) و حافظه اختصاص‌یافته (%2$s) برای اجرای روان ووکامرس مناسب هستند.', 'aka-woopanel' ), $php_version, $wp_memory_raw )
			: sprintf( __( 'نسخه PHP (%1$s) یا حافظه وردپرس (%2$s) کمتر از حد پیشنهادی (PHP 8.1+ و حداقل 256M) است.', 'aka-woopanel' ), $php_version, $wp_memory_raw );

		return array(
			'id'          => 'php_memory',
			'title'       => __( 'نسخه PHP و محدودیت حافظه وردپرس', 'aka-woopanel' ),
			'status'      => $status,
			'value'       => array(
				'php_version'     => $php_version,
				'wp_memory_limit' => $wp_memory_raw,
				'memory_mb'       => $memory_mb,
			),
			'message'     => $message,
			'action_hint' => 'pass' === $status ? '' : __( 'مقدار WP_MEMORY_LIMIT را در wp-config.php به 256M یا بیشتر افزایش دهید.', 'aka-woopanel' ),
		);
	}
}

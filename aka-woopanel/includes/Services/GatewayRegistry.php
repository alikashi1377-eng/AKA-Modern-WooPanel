<?php
/**
 * Iranian Cash & BNPL (Installment) Payment Gateway Registry & Fee Calculator.
 *
 * Classifies WooCommerce payment gateways (TorobPay, SnappPay, DigiPay, Tara, AzkiVam,
 * Iranian PSPs, BACS, COD) and computes per-gateway commission percentages.
 *
 * @package AKA\WooPanel\Services
 */

declare(strict_types=1);

namespace AKA\WooPanel\Services;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class GatewayRegistry {

	public const CATEGORY_BNPL    = 'bnpl';
	public const CATEGORY_ONLINE  = 'online';
	public const CATEGORY_OFFLINE = 'offline';

	/**
	 * Known Iranian BNPL, PSP, and offline payment methods catalog.
	 *
	 * @var array<string, array{title_fa: string, category: string, default_fee: float, keywords: array<int, string>}>
	 */
	private const KNOWN_GATEWAYS = array(
		'torobpay' => array(
			'title_fa'    => 'ترب‌پی (پرداخت اقساطی ترب)',
			'category'    => self::CATEGORY_BNPL,
			'default_fee' => 4.0,
			'keywords'    => array( 'torobpay', 'torob_pay', 'torob-pay', 'torob', 'ترب‌پی', 'ترب پی' ),
		),
		'snapppay' => array(
			'title_fa'    => 'اسنپ‌پی (پرداخت اقساطی اسنپ)',
			'category'    => self::CATEGORY_BNPL,
			'default_fee' => 4.0,
			'keywords'    => array( 'snapppay', 'snapp_pay', 'snapp-pay', 'snapp', 'اسنپ‌پی', 'اسنپ پی' ),
		),
		'digipay'  => array(
			'title_fa'    => 'دیجی‌پی (اعتباری و اقساطی)',
			'category'    => self::CATEGORY_BNPL,
			'default_fee' => 4.0,
			'keywords'    => array( 'digipay', 'digi_pay', 'digi-pay', 'دیجی‌پی', 'دیجی پی' ),
		),
		'tara'     => array(
			'title_fa'    => 'تارا (پرداخت اقساطی)',
			'category'    => self::CATEGORY_BNPL,
			'default_fee' => 3.5,
			'keywords'    => array( 'tara', 'tarapay', 'تارا' ),
		),
		'azkivam'  => array(
			'title_fa'    => 'ازکی‌وام (خرید اقساطی)',
			'category'    => self::CATEGORY_BNPL,
			'default_fee' => 4.5,
			'keywords'    => array( 'azkivam', 'azki_vam', 'azki', 'ازکی‌وام', 'ازکی وام' ),
		),
		'lendo'    => array(
			'title_fa'    => 'لندو (تسهیلات اقساطی)',
			'category'    => self::CATEGORY_BNPL,
			'default_fee' => 4.5,
			'keywords'    => array( 'lendo', 'لندو' ),
		),
		'zarinpal' => array(
			'title_fa'    => 'زرین‌پال (پرداخت نقدی آنلاین)',
			'category'    => self::CATEGORY_ONLINE,
			'default_fee' => 1.0,
			'keywords'    => array( 'zarinpal', 'zarin', 'زرین‌پال', 'زرین پال' ),
		),
		'zibal'    => array(
			'title_fa'    => 'زیبال (پرداخت نقدی آنلاین)',
			'category'    => self::CATEGORY_ONLINE,
			'default_fee' => 1.0,
			'keywords'    => array( 'zibal', 'زیبال' ),
		),
		'idpay'    => array(
			'title_fa'    => 'آیدی‌پی (پرداخت نقدی آنلاین)',
			'category'    => self::CATEGORY_ONLINE,
			'default_fee' => 1.0,
			'keywords'    => array( 'idpay', 'آیدی‌پی', 'آیدی پی' ),
		),
		'mellat'   => array(
			'title_fa'    => 'به‌پرداخت ملت (شاپرک)',
			'category'    => self::CATEGORY_ONLINE,
			'default_fee' => 0.0,
			'keywords'    => array( 'mellat', 'behpardakht', 'ملت', 'به پرداخت' ),
		),
		'saman'    => array(
			'title_fa'    => 'سپ / بانک سامان (شاپرک)',
			'category'    => self::CATEGORY_ONLINE,
			'default_fee' => 0.0,
			'keywords'    => array( 'saman', 'sep', 'سامان' ),
		),
		'bacs'     => array(
			'title_fa'    => 'انتقال مستقیم بانکی / کارت به کارت',
			'category'    => self::CATEGORY_OFFLINE,
			'default_fee' => 0.0,
			'keywords'    => array( 'bacs', 'card_to_card', 'cart_to_cart', 'کارت به کارت', 'حواله' ),
		),
		'cod'      => array(
			'title_fa'    => 'پرداخت در محل',
			'category'    => self::CATEGORY_OFFLINE,
			'default_fee' => 0.0,
			'keywords'    => array( 'cod', 'cash_on_delivery', 'پرداخت در محل' ),
		),
	);

	/**
	 * Default gateway commission percentages map keyed by canonical slug.
	 *
	 * @return array<string, float>
	 */
	public static function get_default_fees(): array {
		$defaults = array();
		foreach ( self::KNOWN_GATEWAYS as $slug => $meta ) {
			$defaults[ $slug ] = $meta['default_fee'];
		}
		return $defaults;
	}

	/**
	 * Persian category labels.
	 */
	public static function get_category_label( string $category ): string {
		return match ( $category ) {
			self::CATEGORY_BNPL    => 'اقساطی / اعتباری (BNPL)',
			self::CATEGORY_OFFLINE => 'آفلاین / کارت‌به‌کارت',
			default                => 'نقدی آنلاین',
		};
	}

	/**
	 * Classify a WooCommerce payment gateway ID + title into canonical slug and payment category.
	 *
	 * @return array{canonical_id: string, category: string, category_label: string, default_fee_percent: float}
	 */
	public static function classify( string $gateway_id, string $title = '' ): array {
		$clean_id = strtolower( trim( $gateway_id ) );
		$haystack = strtolower( trim( $gateway_id . ' ' . $title ) );

		if ( '' !== $clean_id && isset( self::KNOWN_GATEWAYS[ $clean_id ] ) ) {
			$meta = self::KNOWN_GATEWAYS[ $clean_id ];
			return array(
				'canonical_id'        => $clean_id,
				'category'            => $meta['category'],
				'category_label'      => self::get_category_label( $meta['category'] ),
				'default_fee_percent' => $meta['default_fee'],
			);
		}

		foreach ( self::KNOWN_GATEWAYS as $slug => $meta ) {
			foreach ( $meta['keywords'] as $kw ) {
				if ( '' !== $kw && str_contains( $haystack, strtolower( $kw ) ) ) {
					return array(
						'canonical_id'        => $slug,
						'category'            => $meta['category'],
						'category_label'      => self::get_category_label( $meta['category'] ),
						'default_fee_percent' => $meta['default_fee'],
					);
				}
			}
		}

		if ( '' === $clean_id || 'other' === $clean_id || 'cheque' === $clean_id ) {
			$cat = '' === $clean_id ? self::CATEGORY_OFFLINE : ( 'cheque' === $clean_id ? self::CATEGORY_OFFLINE : self::CATEGORY_ONLINE );
			return array(
				'canonical_id'        => '' !== $clean_id ? $clean_id : 'unknown',
				'category'            => $cat,
				'category_label'      => self::get_category_label( $cat ),
				'default_fee_percent' => 0.0,
			);
		}

		return array(
			'canonical_id'        => $clean_id,
			'category'            => self::CATEGORY_ONLINE,
			'category_label'      => self::get_category_label( self::CATEGORY_ONLINE ),
			'default_fee_percent' => 1.0,
		);
	}

	/**
	 * Resolve effective commission percentage for a gateway ID from plugin settings.
	 *
	 * @param array<string, mixed> $settings Merged plugin settings.
	 */
	public static function resolve_fee_percent( string $gateway_id, array $settings, string $title = '' ): float {
		$fees       = is_array( $settings['gateway_fees'] ?? null ) ? $settings['gateway_fees'] : array();
		$clean_id   = strtolower( trim( $gateway_id ) );
		$classified = self::classify( $gateway_id, $title );
		$canonical  = $classified['canonical_id'];

		if ( '' !== $clean_id && array_key_exists( $clean_id, $fees ) && is_numeric( $fees[ $clean_id ] ) ) {
			return max( 0.0, min( 25.0, (float) $fees[ $clean_id ] ) );
		}

		if ( array_key_exists( $canonical, $fees ) && is_numeric( $fees[ $canonical ] ) ) {
			return max( 0.0, min( 25.0, (float) $fees[ $canonical ] ) );
		}

		return $classified['default_fee_percent'];
	}

	/**
	 * Compute estimated gateway fee for a transaction amount.
	 *
	 * @param array<string, mixed> $settings Merged plugin settings.
	 */
	public static function calculate_fee( float $amount, string $gateway_id, array $settings, string $title = '' ): float {
		if ( $amount <= 0.0 ) {
			return 0.0;
		}
		$percent = self::resolve_fee_percent( $gateway_id, $settings, $title );
		return round( ( $amount * $percent ) / 100.0, 2 );
	}

	/**
	 * Build full Iranian Cash & BNPL gateway catalog merging installed WC gateways and known presets.
	 *
	 * @param array<int, array<string, mixed>> $installed_list Serialized installed WC gateways.
	 * @param array<string, mixed>             $settings       Plugin settings.
	 * @return array<int, array<string, mixed>>
	 */
	public static function build_catalog( array $installed_list, array $settings ): array {
		$catalog        = array();
		$matched_presets = array();

		foreach ( $installed_list as $gw ) {
			$gw_id      = (string) ( $gw['id'] ?? '' );
			$gw_title   = (string) ( $gw['title'] ?? '' );
			$classified = self::classify( $gw_id, $gw_title );
			$matched_presets[ $classified['canonical_id'] ] = true;

			$catalog[] = array(
				'id'             => $gw_id,
				'canonical_id'   => $classified['canonical_id'],
				'title'          => '' !== $gw_title ? $gw_title : ( self::KNOWN_GATEWAYS[ $classified['canonical_id'] ]['title_fa'] ?? $gw_id ),
				'method_title'   => (string) ( $gw['method_title'] ?? '' ),
				'category'       => $classified['category'],
				'category_label' => $classified['category_label'],
				'fee_percent'    => self::resolve_fee_percent( $gw_id, $settings, $gw_title ),
				'installed'      => true,
				'enabled'        => ! empty( $gw['enabled'] ),
			);
		}

		foreach ( self::KNOWN_GATEWAYS as $slug => $meta ) {
			if ( isset( $matched_presets[ $slug ] ) ) {
				continue;
			}
			$catalog[] = array(
				'id'             => $slug,
				'canonical_id'   => $slug,
				'title'          => $meta['title_fa'],
				'method_title'   => $meta['title_fa'],
				'category'       => $meta['category'],
				'category_label' => self::get_category_label( $meta['category'] ),
				'fee_percent'    => self::resolve_fee_percent( $slug, $settings, $meta['title_fa'] ),
				'installed'      => false,
				'enabled'        => false,
			);
		}

		return $catalog;
	}
}

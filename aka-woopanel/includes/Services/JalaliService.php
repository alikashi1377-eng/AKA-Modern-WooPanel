<?php
/**
 * Pure-PHP Jalali (Shamsi) Calendar & Persian Formatting Service.
 *
 * Zero external dependencies. Converts Gregorian <-> Jalali dates accurately,
 * formats Persian numbers & Iranian currency, and exposes frontend helpers.
 *
 * @package AKA\WooPanel\Services
 */

declare(strict_types=1);

namespace AKA\WooPanel\Services;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class JalaliService {

	/**
	 * Persian month names (1-indexed).
	 *
	 * @var array<int, string>
	 */
	public const MONTHS = array(
		1  => 'فروردین',
		2  => 'اردیبهشت',
		3  => 'خرداد',
		4  => 'تیر',
		5  => 'مرداد',
		6  => 'شهریور',
		7  => 'مهر',
		8  => 'آبان',
		9  => 'آذر',
		10 => 'دی',
		11 => 'بهمن',
		12 => 'اسفند',
	);

	/**
	 * Persian weekday names (0 = Sunday .. 6 = Saturday).
	 *
	 * @var array<int, string>
	 */
	public const WEEKDAYS = array(
		0 => 'یکشنبه',
		1 => 'دوشنبه',
		2 => 'سه‌شنبه',
		3 => 'چهارشنبه',
		4 => 'پنج‌شنبه',
		5 => 'جمعه',
		6 => 'شنبه',
	);

	/**
	 * Convert Gregorian date (Y, m, d) to Jalali [jy, jm, jd].
	 *
	 * @return array{0: int, 1: int, 2: int}
	 */
	public function gregorian_to_jalali( int $gy, int $gm, int $gd ): array {
		$g_d_m = array( 0, 31, 59, 90, 120, 151, 181, 212, 243, 273, 304, 334 );
		$gy2   = ( $gm > 2 ) ? ( $gy + 1 ) : $gy;
		$days  = 355666 + ( 365 * $gy ) + intdiv( $gy2 + 3, 4 ) - intdiv( $gy2 + 99, 100 ) + intdiv( $gy2 + 399, 400 ) + $gd + $g_d_m[ $gm - 1 ];
		$jy    = -1595 + ( 33 * intdiv( $days, 12053 ) );
		$days %= 12053;
		$jy   += 4 * intdiv( $days, 1461 );
		$days %= 1461;

		if ( $days > 365 ) {
			$jy   += intdiv( $days - 1, 365 );
			$days  = ( $days - 1 ) % 365;
		}

		if ( $days < 186 ) {
			$jm = 1 + intdiv( $days, 31 );
			$jd = 1 + ( $days % 31 );
		} else {
			$jm = 7 + intdiv( $days - 186, 30 );
			$jd = 1 + ( ( $days - 186 ) % 30 );
		}

		return array( $jy, $jm, $jd );
	}

	/**
	 * Convert Jalali date (jy, jm, jd) to Gregorian [gy, gm, gd].
	 *
	 * @return array{0: int, 1: int, 2: int}
	 */
	public function jalali_to_gregorian( int $jy, int $jm, int $jd ): array {
		$jy   += 1595;
		$days  = -355668 + ( 365 * $jy ) + ( intdiv( $jy, 33 ) * 8 ) + intdiv( ( $jy % 33 ) + 3, 4 ) + $jd + ( ( $jm < 7 ) ? ( $jm - 1 ) * 31 : ( ( $jm - 7 ) * 30 ) + 186 );
		$gy    = 400 * intdiv( $days, 146097 );
		$days %= 146097;

		if ( $days > 36524 ) {
			$gy   += 100 * intdiv( --$days, 36524 );
			$days %= 36524;
			if ( $days >= 365 ) {
				$days++;
			}
		}

		$gy   += 4 * intdiv( $days, 1461 );
		$days %= 1461;

		if ( $days > 365 ) {
			$gy   += intdiv( $days - 1, 365 );
			$days  = ( $days - 1 ) % 365;
		}

		$gd    = $days + 1;
		$sal_a = array(
			0,
			31,
			( ( 0 === $gy % 4 && 0 !== $gy % 100 ) || ( 0 === $gy % 400 ) ) ? 29 : 28,
			31,
			30,
			31,
			30,
			31,
			31,
			30,
			31,
			30,
			31,
		);

		$gm = 0;
		for ( $gm = 1; $gm <= 12 && $gd > $sal_a[ $gm ]; $gm++ ) {
			$gd -= $sal_a[ $gm ];
		}

		return array( $gy, $gm, $gd );
	}

	/**
	 * Format a MySQL/ISO datetime string or timestamp into Jalali string.
	 *
	 * @param string|int|\WC_DateTime|null $date         Input date.
	 * @param bool                         $include_time Include H:i time component.
	 */
	public function format_date( string|int|\WC_DateTime|null $date, bool $include_time = false ): string {
		if ( null === $date || '' === $date ) {
			return '';
		}

		if ( $date instanceof \WC_DateTime ) {
			$timestamp = $date->getOffsetTimestamp();
		} elseif ( is_int( $date ) ) {
			$timestamp = $date;
		} else {
			$parsed = strtotime( $date );
			if ( false === $parsed ) {
				return (string) $date;
			}
			$timestamp = $parsed;
		}

		$gy = (int) gmdate( 'Y', $timestamp );
		$gm = (int) gmdate( 'n', $timestamp );
		$gd = (int) gmdate( 'j', $timestamp );

		list( $jy, $jm, $jd ) = $this->gregorian_to_jalali( $gy, $gm, $gd );

		$formatted = sprintf( '%04d/%02d/%02d', $jy, $jm, $jd );
		if ( $include_time ) {
			$formatted .= ' ' . gmdate( 'H:i', $timestamp );
		}

		return $formatted;
	}

	/**
	 * Format a date into long Persian readable format (e.g. `۱۵ آذر ۱۴۰۵`).
	 */
	public function format_human_date( string|int|\WC_DateTime|null $date ): string {
		if ( null === $date || '' === $date ) {
			return '';
		}

		$timestamp = $date instanceof \WC_DateTime
			? $date->getOffsetTimestamp()
			: ( is_int( $date ) ? $date : (int) strtotime( (string) $date ) );

		if ( $timestamp <= 0 ) {
			return '';
		}

		list( $jy, $jm, $jd ) = $this->gregorian_to_jalali(
			(int) gmdate( 'Y', $timestamp ),
			(int) gmdate( 'n', $timestamp ),
			(int) gmdate( 'j', $timestamp )
		);

		$month_name = self::MONTHS[ $jm ] ?? '';
		return $this->to_persian_digits( sprintf( '%d %s %d', $jd, $month_name, $jy ) );
	}

	/**
	 * Convert ASCII digits to Persian digits.
	 */
	public function to_persian_digits( string|int|float $input ): string {
		$en = array( '0', '1', '2', '3', '4', '5', '6', '7', '8', '9' );
		$fa = array( '۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹' );
		return str_replace( $en, $fa, (string) $input );
	}

	/**
	 * Convert Persian/Arabic numerals to ASCII digits for safe backend processing.
	 */
	public function to_english_digits( string $input ): string {
		$fa = array( '۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹' );
		$ar = array( '٠', '١', '٢', '٣', '٤', '٥', '٦', '٧', '٨', '٩' );
		$en = array( '0', '1', '2', '3', '4', '5', '6', '7', '8', '9' );
		return str_replace( array_merge( $fa, $ar ), array_merge( $en, $en ), $input );
	}

	/**
	 * Build localized Jalali helper metadata for `wp_localize_script`.
	 *
	 * @return array<string, mixed>
	 */
	public function get_frontend_helpers(): array {
		$now_ts = (int) current_time( 'timestamp' );
		list( $jy, $jm, $jd ) = $this->gregorian_to_jalali(
			(int) gmdate( 'Y', $now_ts ),
			(int) gmdate( 'n', $now_ts ),
			(int) gmdate( 'j', $now_ts )
		);

		return array(
			'enabled'        => true,
			'todayIso'       => gmdate( 'Y-m-d', $now_ts ),
			'todayJalali'    => sprintf( '%04d/%02d/%02d', $jy, $jm, $jd ),
			'todayHuman'     => $this->format_human_date( $now_ts ),
			'currentYear'    => $jy,
			'currentMonth'   => $jm,
			'currentDay'     => $jd,
			'months'         => array_values( self::MONTHS ),
			'weekdays'       => array_values( self::WEEKDAYS ),
			'firstDayOfWeek' => 6, // Saturday (شنبه)
		);
	}
}

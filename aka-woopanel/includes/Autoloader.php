<?php
/**
 * Zero-Dependency PSR-4 Autoloader for AKA Modern WooPanel.
 *
 * Maps the `AKA\WooPanel\` namespace directly to the `/includes/` directory.
 *
 * @package AKA\WooPanel
 */

declare(strict_types=1);

namespace AKA\WooPanel;

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

final class Autoloader {

	/**
	 * Root namespace prefix.
	 */
	private const NAMESPACE_PREFIX = 'AKA\\WooPanel\\';

	/**
	 * Whether the autoloader has already been registered.
	 */
	private static bool $registered = false;

	/**
	 * Register the SPL autoloader callback.
	 */
	public static function register(): void {
		if ( self::$registered ) {
			return;
		}

		spl_autoload_register( array( self::class, 'autoload' ) );
		self::$registered = true;
	}

	/**
	 * Resolve a fully qualified class name to its file path.
	 *
	 * @param string $class Fully qualified class name.
	 */
	public static function autoload( string $class ): void {
		if ( strncmp( self::NAMESPACE_PREFIX, $class, strlen( self::NAMESPACE_PREFIX ) ) !== 0 ) {
			return;
		}

		$relative_class = substr( $class, strlen( self::NAMESPACE_PREFIX ) );
		$relative_path  = str_replace( '\\', DIRECTORY_SEPARATOR, $relative_class ) . '.php';
		$file_path      = AKA_WOOPANEL_PATH . 'includes' . DIRECTORY_SEPARATOR . $relative_path;

		if ( is_readable( $file_path ) ) {
			require_once $file_path;
		}
	}
}

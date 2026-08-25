<?php
/**
 * Plugin Name: Bizscal Fraud Prevention
 * Description: Multi-layer COD fraud prevention for WooCommerce — honeypot, IP rate limit, device fingerprint, cooldown, phone order limits, courier history, VPN detection, risk scoring, Smart OTP, alerts and webhooks.
 * Version:     1.2.1
 * Author:      Maxbles Digital
 * Text Domain: bizscal-fraud
 * Requires PHP: 7.4
 */

if ( ! defined( 'ABSPATH' ) ) {
	exit;
}

define( 'BFP_VERSION', '1.2.1' );
define( 'BFP_FILE', __FILE__ );
define( 'BFP_DIR', plugin_dir_path( __FILE__ ) );
define( 'BFP_URL', plugin_dir_url( __FILE__ ) );

require_once BFP_DIR . 'includes/class-bfp-db.php';
require_once BFP_DIR . 'includes/class-bfp-settings.php';
require_once BFP_DIR . 'includes/class-bfp-utils.php';
require_once BFP_DIR . 'includes/class-bfp-lists.php';
require_once BFP_DIR . 'includes/class-bfp-log.php';
require_once BFP_DIR . 'includes/class-bfp-checks.php';
require_once BFP_DIR . 'includes/class-bfp-otp.php';
require_once BFP_DIR . 'includes/class-bfp-alerts.php';
require_once BFP_DIR . 'includes/class-bfp-woo.php';
require_once BFP_DIR . 'includes/class-bfp-capi.php';
require_once BFP_DIR . 'includes/class-bfp-license.php';
require_once BFP_DIR . 'includes/class-bfp-courier.php';
require_once BFP_DIR . 'includes/class-bfp-rest.php';
require_once BFP_DIR . 'includes/class-bfp-admin.php';

register_activation_hook( __FILE__, array( 'BFP_DB', 'install' ) );
register_activation_hook( __FILE__, array( 'BFP_Settings', 'install_defaults' ) );
add_filter( 'cron_schedules', array( 'BFP_Capi', 'cron_schedule' ) );
register_activation_hook( __FILE__, 'bfp_schedule_cron' );
register_deactivation_hook( __FILE__, 'bfp_unschedule_cron' );

function bfp_schedule_cron() {
	if ( ! wp_next_scheduled( 'bfp_cleanup_event' ) ) {
		wp_schedule_event( time() + 300, 'hourly', 'bfp_cleanup_event' );
	}
	if ( ! wp_next_scheduled( BFP_Capi::RETRY_HOOK ) ) {
		wp_schedule_event( time() + 120, 'bfp_five_minutes', BFP_Capi::RETRY_HOOK );
	}
}

function bfp_unschedule_cron() {
	foreach ( array( 'bfp_cleanup_event', BFP_Capi::RETRY_HOOK, BFP_License::CHECK_HOOK ) as $hook ) {
		$ts = wp_next_scheduled( $hook );
		if ( $ts ) {
			wp_unschedule_event( $ts, $hook );
		}
	}
}

add_action( 'bfp_cleanup_event', array( 'BFP_DB', 'cleanup' ) );
add_action( 'bfp_cleanup_event', array( 'BFP_Lists', 'auto_unblock' ) );

add_action( 'plugins_loaded', function () {
	BFP_DB::maybe_upgrade();
	BFP_Settings::maybe_migrate();
	// Existing installs never ran the activation hook for the retry queue.
	bfp_schedule_cron();
	BFP_Admin::init();
	BFP_Rest::init();
	BFP_Woo::init();
	BFP_Capi::init();
	BFP_License::init();
	BFP_Courier::init();
	BFP_Otp::init();
} );

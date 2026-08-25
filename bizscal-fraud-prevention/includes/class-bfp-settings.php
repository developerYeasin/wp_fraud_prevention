<?php
if ( ! defined( 'ABSPATH' ) ) { exit; }

class BFP_Settings {

	const OPTION = 'bfp_settings';

	protected static $cache = null;

	public static function defaults() {
		return array(
			// General
			'enabled'              => 0,
			'test_mode'            => 0,
			'trust_proxy'          => 1,
			'auto_unblock_days'    => 0,
			'retention_days'       => 90,

			// Check layers
			'check_honeypot'       => 1,
			'check_ip_limit'       => 0,
			'check_device'         => 0,
			'check_cooldown'       => 0,
			'check_phone_limit'    => 0,
			'check_courier'        => 0,
			'check_vpn'            => 0,

			// Layer configuration
			'ip_limit_count'       => 5,
			'ip_limit_window'      => 60,      // minutes
			'cooldown_seconds'     => 90,
			'phone_limit_count'    => 3,
			'phone_limit_window'   => 1440,    // minutes
			'courier_api_key'      => '',
			'courier_min_orders'   => 3,
			'courier_min_rate'     => 60,      // % delivery success
			'vpn_block_hosting'    => 1,

			// Risk weights
			'weight_ip_limit'      => 25,
			'weight_device'        => 25,
			'weight_cooldown'      => 15,
			'weight_phone_limit'   => 20,
			'weight_courier'       => 30,
			'weight_vpn'           => 20,
			'block_threshold'      => 50,

			// Smart OTP
			'otp_enabled'          => 0,
			'otp_threshold'        => 35,
			'otp_length'           => 6,
			'otp_ttl'              => 300,     // seconds
			'otp_max_attempts'     => 3,
			'otp_sms_url'          => '',
			'otp_sms_method'       => 'GET',
			'otp_sms_body'         => '',
			'otp_sms_headers'      => '',
			'otp_message'          => 'Your verification code is {code}',

			// Portal / licensing
			'portal_url'             => 'https://fraudpreventionapi.bizscal.com',
			// Where the merchant signs in. Only used for links shown to humans —
			// the API lives on portal_url, which is not a browsable site.
			'portal_site_url'        => '',
			'prefer_proxy'           => 1,       // Route API calls through the portal when licensed.

			// Meta Conversions API (Purchase on confirmation)
			'capi_enabled'           => 0,
			'capi_confirm_only'      => 1,       // Default ON — COD needs a confirmation call.
			'capi_pixel_id'          => '',
			'capi_access_token'      => '',
			'capi_test_event_code'   => '',
			'capi_confirm_statuses'  => 'processing',
			'capi_cancel_statuses'   => 'cancelled,refunded,failed',
			'capi_instant_gateways'  => '',      // Prepaid gateways that fire immediately.

			// Alerts & webhook
			'email_alerts'         => 0,
			'alert_email'          => '',
			'alert_threshold'      => 10,      // blocks per hour
			'steadfast_secret'     => '',

			// Block screen content
			'block_title_bn'       => 'অর্ডারটি সম্পন্ন করা যায়নি',
			'block_title_en'       => 'We could not place your order',
			'block_desc_bn'        => 'নিরাপত্তার কারণে আপনার অর্ডারটি আটকে দেওয়া হয়েছে। সহায়তার জন্য আমাদের সাথে যোগাযোগ করুন।',
			'block_desc_en'        => 'Your order was held for security reasons. Please contact us for assistance.',
		);
	}

	/** Hosts that shipped as defaults but were never real endpoints. */
	protected static function dead_portal_hosts() {
		return array( 'portal.bizscal.com', 'www.portal.bizscal.com' );
	}

	/**
	 * One-off repairs to stored settings. Safe to run on every load; it only
	 * writes when something actually needs changing.
	 */
	public static function maybe_migrate() {
		$stored = get_option( self::OPTION );
		if ( ! is_array( $stored ) || empty( $stored['portal_url'] ) ) {
			return;
		}

		$host = strtolower( (string) wp_parse_url( $stored['portal_url'], PHP_URL_HOST ) );
		if ( ! in_array( $host, self::dead_portal_hosts(), true ) ) {
			return;
		}

		$defaults               = self::defaults();
		$stored['portal_url']   = $defaults['portal_url'];
		update_option( self::OPTION, $stored );
		self::$cache = null;

		if ( class_exists( 'BFP_Log' ) ) {
			BFP_Log::add( 'settings_migrated', 'Portal URL moved off the retired placeholder host' );
		}
	}

	public static function install_defaults() {
		$existing = get_option( self::OPTION );
		if ( ! is_array( $existing ) ) {
			add_option( self::OPTION, self::defaults() );
		}
	}

	public static function all() {
		if ( null === self::$cache ) {
			$stored     = get_option( self::OPTION, array() );
			self::$cache = wp_parse_args( is_array( $stored ) ? $stored : array(), self::defaults() );
		}
		return self::$cache;
	}

	public static function get( $key, $fallback = null ) {
		$all = self::all();
		if ( array_key_exists( $key, $all ) ) {
			return $all[ $key ];
		}
		return $fallback;
	}

	public static function is_on( $key ) {
		return (int) self::get( $key, 0 ) === 1;
	}

	public static function save( array $input ) {
		$defaults = self::defaults();
		$clean    = array();

		$booleans = array(
			'enabled', 'test_mode', 'trust_proxy', 'check_honeypot', 'check_ip_limit',
			'check_device', 'check_cooldown', 'check_phone_limit', 'check_courier',
			'check_vpn', 'vpn_block_hosting', 'otp_enabled', 'email_alerts',
			'capi_enabled', 'capi_confirm_only', 'prefer_proxy',
		);
		$integers = array(
			'auto_unblock_days', 'retention_days', 'ip_limit_count', 'ip_limit_window',
			'cooldown_seconds', 'phone_limit_count', 'phone_limit_window',
			'courier_min_orders', 'courier_min_rate', 'weight_ip_limit', 'weight_device',
			'weight_cooldown', 'weight_phone_limit', 'weight_courier', 'weight_vpn',
			'block_threshold', 'otp_threshold', 'otp_length', 'otp_ttl',
			'otp_max_attempts', 'alert_threshold',
		);
		$texts    = array(
			'courier_api_key', 'steadfast_secret', 'otp_sms_method', 'otp_message',
			'block_title_bn', 'block_title_en', 'capi_pixel_id', 'capi_access_token',
			'capi_test_event_code', 'capi_confirm_statuses', 'capi_cancel_statuses',
			'capi_instant_gateways',
		);
		$areas    = array( 'otp_sms_body', 'otp_sms_headers', 'block_desc_bn', 'block_desc_en' );

		foreach ( $booleans as $key ) {
			$clean[ $key ] = empty( $input[ $key ] ) ? 0 : 1;
		}
		foreach ( $integers as $key ) {
			$clean[ $key ] = isset( $input[ $key ] ) ? max( 0, (int) $input[ $key ] ) : $defaults[ $key ];
		}
		foreach ( $texts as $key ) {
			$clean[ $key ] = isset( $input[ $key ] ) ? sanitize_text_field( wp_unslash( $input[ $key ] ) ) : $defaults[ $key ];
		}
		foreach ( $areas as $key ) {
			$clean[ $key ] = isset( $input[ $key ] ) ? sanitize_textarea_field( wp_unslash( $input[ $key ] ) ) : $defaults[ $key ];
		}

		$clean['alert_email']  = isset( $input['alert_email'] ) ? sanitize_email( wp_unslash( $input['alert_email'] ) ) : '';
		$clean['otp_sms_url']  = isset( $input['otp_sms_url'] ) ? esc_url_raw( wp_unslash( $input['otp_sms_url'] ) ) : '';
		$clean['portal_url']      = isset( $input['portal_url'] ) ? esc_url_raw( wp_unslash( $input['portal_url'] ) ) : $defaults['portal_url'];
		$clean['portal_site_url'] = isset( $input['portal_site_url'] ) ? esc_url_raw( wp_unslash( $input['portal_site_url'] ) ) : '';
		$clean['otp_sms_method'] = in_array( strtoupper( $clean['otp_sms_method'] ), array( 'GET', 'POST' ), true ) ? strtoupper( $clean['otp_sms_method'] ) : 'GET';

		// Weights and thresholds are percentages.
		foreach ( array( 'weight_ip_limit', 'weight_device', 'weight_cooldown', 'weight_phone_limit', 'weight_courier', 'weight_vpn', 'block_threshold', 'otp_threshold', 'courier_min_rate' ) as $key ) {
			$clean[ $key ] = min( 100, (int) $clean[ $key ] );
		}
		$clean['otp_length'] = min( 8, max( 4, (int) $clean['otp_length'] ) );

		$merged = wp_parse_args( $clean, self::all() );
		update_option( self::OPTION, $merged );
		self::$cache = $merged;

		return $merged;
	}
}

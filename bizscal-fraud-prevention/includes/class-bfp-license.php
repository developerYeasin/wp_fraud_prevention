<?php
if ( ! defined( 'ABSPATH' ) ) { exit; }

/**
 * Licensing + API proxy client for the Bizscal portal.
 *
 * When a license is active, courier lookups and Meta CAPI events are relayed
 * through the portal instead of hitting the third-party APIs directly. That
 * keeps the shared bdcourier key off client sites and lets the portal meter
 * usage per plan.
 */
class BFP_License {

	const OPTION     = 'bfp_license';
	const CHECK_HOOK = 'bfp_license_check_event';

	public static function init() {
		add_action( self::CHECK_HOOK, array( __CLASS__, 'heartbeat' ) );
		add_action( 'admin_notices', array( __CLASS__, 'notice' ) );
	}

	/* ------------------------------------------------------------------ state */

	public static function data() {
		$stored = get_option( self::OPTION, array() );
		return wp_parse_args( is_array( $stored ) ? $stored : array(), array(
			'key'          => '',
			'status'       => 'inactive',   // inactive | active | invalid | expired
			'message'      => '',
			'expires_at'   => '',
			'plan'         => '',
			'plan_slug'    => '',
			'max_domains'  => 0,
			'used'         => 0,
			'limit'        => 0,
			'last_check'   => 0,
		) );
	}

	protected static function save( array $patch ) {
		$data = wp_parse_args( $patch, self::data() );
		update_option( self::OPTION, $data );
		return $data;
	}

	public static function is_active() {
		$data = self::data();
		return 'active' === $data['status'] && '' !== $data['key'];
	}

	/** The proxy is only usable with both a portal URL and a live license. */
	public static function proxy_ready() {
		return self::is_active() && '' !== self::portal_url();
	}

	/** API base the plugin talks to. Not a page a human should open. */
	public static function portal_url() {
		$url = trim( (string) BFP_Settings::get( 'portal_url', '' ) );
		return '' === $url ? '' : untrailingslashit( $url );
	}

	/** Where the merchant signs in, for links shown in the admin. */
	public static function portal_site_url() {
		$url = trim( (string) BFP_Settings::get( 'portal_site_url', '' ) );
		return '' === $url ? '' : untrailingslashit( $url );
	}

	/* ------------------------------------------------------------------- http */

	/**
	 * POST to a portal endpoint.
	 *
	 * @return array|WP_Error Decoded body, or WP_Error on transport/HTTP failure.
	 */
	public static function request( $endpoint, array $body = array(), $timeout = 15 ) {
		$base = self::portal_url();
		if ( '' === $base ) {
			return new WP_Error( 'bfp_no_portal', __( 'No portal URL is configured.', 'bizscal-fraud' ) );
		}

		$response = wp_remote_post( $base . '/api/v1/plugin/' . ltrim( $endpoint, '/' ), array(
			'timeout' => (int) $timeout,
			'headers' => array(
				'Content-Type'   => 'application/json',
				'Accept'         => 'application/json',
				'X-License-Key'  => self::data()['key'],
				'X-Site-Domain'  => self::domain(),
			),
			'body'    => wp_json_encode( $body ),
		) );

		if ( is_wp_error( $response ) ) {
			return $response;
		}

		$code = (int) wp_remote_retrieve_response_code( $response );
		$raw  = wp_remote_retrieve_body( $response );
		$data = BFP_Utils::json_decode( $raw );

		if ( $code < 200 || $code >= 300 ) {
			if ( ! empty( $data['error'] ) ) {
				$message = $data['error'];
			} elseif ( in_array( $code, array( 404, 405 ), true ) || ! $data ) {
				// Not our API answering — almost always a wrong Portal URL.
				$message = sprintf(
					/* translators: 1: host, 2: HTTP status */
					__( 'No Bizscal API found at %1$s (HTTP %2$d). Check the Portal URL in Settings.', 'bizscal-fraud' ),
					wp_parse_url( $base, PHP_URL_HOST ),
					$code
				);
			} else {
				/* translators: %d: HTTP status */
				$message = sprintf( __( 'Portal returned HTTP %d.', 'bizscal-fraud' ), $code );
			}
			return new WP_Error( 'bfp_portal_http', $message, array( 'code' => $code, 'body' => $data ) );
		}

		if ( ! $data ) {
			return new WP_Error(
				'bfp_portal_bad_json',
				sprintf(
					/* translators: %s: host */
					__( '%s did not return a valid Bizscal API response. Check the Portal URL in Settings.', 'bizscal-fraud' ),
					wp_parse_url( $base, PHP_URL_HOST )
				)
			);
		}

		return $data;
	}

	/** Host only — must match how the portal normalises domains. */
	public static function domain() {
		$host = wp_parse_url( home_url(), PHP_URL_HOST );
		$host = strtolower( (string) $host );
		return preg_replace( '/^www\./', '', $host );
	}

	/* ------------------------------------------------------------- lifecycle */

	public static function activate( $key ) {
		$key = strtoupper( trim( (string) $key ) );
		if ( '' === $key ) {
			return new WP_Error( 'bfp_no_key', __( 'Enter your license key first.', 'bizscal-fraud' ) );
		}

		// Store the key before calling out — the request header needs it.
		self::save( array( 'key' => $key ) );

		$result = self::request( 'activate', array(
			'license_key'    => $key,
			'site_url'       => home_url(),
			'plugin_version' => BFP_VERSION,
			'wp_version'     => get_bloginfo( 'version' ),
		) );

		if ( is_wp_error( $result ) ) {
			self::save( array( 'status' => 'invalid', 'message' => $result->get_error_message(), 'last_check' => time() ) );
			return $result;
		}

		self::save( array(
			'status'      => 'active',
			'message'     => '',
			'expires_at'  => isset( $result['license']['expires_at'] ) ? $result['license']['expires_at'] : '',
			'plan'        => isset( $result['plan']['name'] ) ? $result['plan']['name'] : '',
			'plan_slug'   => isset( $result['plan']['slug'] ) ? $result['plan']['slug'] : '',
			'max_domains' => isset( $result['license']['max_domains'] ) ? (int) $result['license']['max_domains'] : 0,
			'limit'       => isset( $result['plan']['monthly_lookups'] ) ? (int) $result['plan']['monthly_lookups'] : 0,
			'last_check'  => time(),
		) );

		self::schedule();
		BFP_Log::add( 'license_activated', 'License activated against the portal' );

		return self::data();
	}

	public static function deactivate() {
		$result = self::request( 'deactivate', array( 'site_url' => home_url() ) );
		self::save( array( 'status' => 'inactive', 'message' => '', 'plan' => '', 'expires_at' => '' ) );
		self::unschedule();
		BFP_Log::add( 'license_deactivated', 'License released from this site' );
		return is_wp_error( $result ) ? $result : true;
	}

	/** Daily check — picks up expiry, suspension and quota changes. */
	public static function heartbeat() {
		if ( '' === self::data()['key'] ) {
			return;
		}

		$result = self::request( 'validate', array( 'plugin_version' => BFP_VERSION ) );

		if ( is_wp_error( $result ) ) {
			$code = $result->get_error_data();
			// A network blip must not switch a paying site off; only a definitive
			// rejection from the portal does.
			if ( is_array( $code ) && isset( $code['code'] ) && in_array( (int) $code['code'], array( 401, 403, 409 ), true ) ) {
				self::save( array( 'status' => 'invalid', 'message' => $result->get_error_message(), 'last_check' => time() ) );
			}
			return;
		}

		self::save( array(
			'status'     => 'active',
			'message'    => '',
			'expires_at' => isset( $result['license']['expires_at'] ) ? $result['license']['expires_at'] : '',
			'plan'       => isset( $result['plan']['name'] ) ? $result['plan']['name'] : '',
			'used'       => isset( $result['usage']['used'] ) ? (int) $result['usage']['used'] : 0,
			'limit'      => isset( $result['usage']['limit'] ) ? (int) $result['usage']['limit'] : 0,
			'last_check' => time(),
		) );
	}

	public static function schedule() {
		if ( ! wp_next_scheduled( self::CHECK_HOOK ) ) {
			wp_schedule_event( time() + HOUR_IN_SECONDS, 'daily', self::CHECK_HOOK );
		}
	}

	public static function unschedule() {
		$ts = wp_next_scheduled( self::CHECK_HOOK );
		if ( $ts ) {
			wp_unschedule_event( $ts, self::CHECK_HOOK );
		}
	}

	/* ------------------------------------------------------------------ proxy */

	/**
	 * Courier lookup through the portal.
	 *
	 * @return array|WP_Error Same shape BFP_Checks::courier_history() returns.
	 */
	public static function courier_check( $phone, $force = false ) {
		$result = self::request( 'courier-check', array(
			'phone' => BFP_Utils::normalize_phone( $phone ),
			'force' => (bool) $force,
		) );

		if ( is_wp_error( $result ) ) {
			return $result;
		}
		if ( empty( $result['ok'] ) || empty( $result['result'] ) ) {
			return new WP_Error( 'bfp_proxy_empty', __( 'The portal returned no courier data.', 'bizscal-fraud' ) );
		}

		if ( isset( $result['usage'] ) ) {
			self::save( array(
				'used'  => (int) $result['usage']['used'],
				'limit' => (int) $result['usage']['limit'],
			) );
		}

		$data = $result['result'];

		// Normalise the portal's courier map into the plugin's own shape.
		$couriers = array();
		if ( ! empty( $data['couriers'] ) && is_array( $data['couriers'] ) ) {
			foreach ( $data['couriers'] as $slug => $row ) {
				$couriers[ sanitize_key( $slug ) ] = array(
					'name'      => isset( $row['name'] ) ? sanitize_text_field( $row['name'] ) : $slug,
					'logo'      => isset( $row['logo'] ) ? esc_url_raw( $row['logo'] ) : '',
					'total'     => (int) $row['total'],
					'success'   => (int) $row['success'],
					'cancelled' => (int) $row['cancelled'],
					'rate'      => round( (float) $row['rate'], 2 ),
				);
			}
		}

		return array(
			'total'      => (int) $data['total'],
			'success'    => (int) $data['success'],
			'cancelled'  => isset( $data['cancelled'] ) ? (int) $data['cancelled'] : 0,
			'rate'       => round( (float) $data['rate'], 2 ),
			'couriers'   => $couriers,
			'checked_at' => BFP_Utils::now(),
			'cached'     => ! empty( $data['cached'] ),
		);
	}

	/** Relay a Meta CAPI Purchase event through the portal. */
	public static function capi_purchase( $pixel_id, $access_token, array $payload, $test_code = '' ) {
		$body = array(
			'pixel_id'     => $pixel_id,
			'access_token' => $access_token,
			'payload'      => $payload,
		);
		if ( '' !== $test_code ) {
			$body['test_event_code'] = $test_code;
		}
		return self::request( 'capi/purchase', $body, 25 );
	}

	/* ------------------------------------------------------------------ notice */

	public static function notice() {
		if ( ! current_user_can( BFP_Admin::CAP ) ) {
			return;
		}
		$data = self::data();
		if ( 'invalid' !== $data['status'] || '' === $data['key'] ) {
			return;
		}
		$screen = get_current_screen();
		if ( $screen && false === strpos( (string) $screen->id, BFP_Admin::PAGE ) ) {
			return;
		}
		printf(
			'<div class="notice notice-error"><p><strong>%s</strong> %s</p></div>',
			esc_html__( 'Bizscal license problem:', 'bizscal-fraud' ),
			esc_html( $data['message'] )
		);
	}
}

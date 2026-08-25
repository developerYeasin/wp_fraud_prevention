<?php
if ( ! defined( 'ABSPATH' ) ) { exit; }

class BFP_Otp {

	public static function init() {
		add_action( 'wp_ajax_bfp_send_otp', array( __CLASS__, 'ajax_send' ) );
		add_action( 'wp_ajax_nopriv_bfp_send_otp', array( __CLASS__, 'ajax_send' ) );
		add_action( 'wp_ajax_bfp_verify_otp', array( __CLASS__, 'ajax_verify' ) );
		add_action( 'wp_ajax_nopriv_bfp_verify_otp', array( __CLASS__, 'ajax_verify' ) );
	}

	protected static function key( $phone ) {
		return 'bfp_otp_' . md5( BFP_Utils::normalize_phone( $phone ) );
	}

	public static function is_verified( $phone ) {
		$phone = BFP_Utils::normalize_phone( $phone );
		if ( '' === $phone ) {
			return false;
		}
		return (bool) get_transient( 'bfp_otp_ok_' . md5( $phone ) );
	}

	public static function mark_verified( $phone ) {
		set_transient( 'bfp_otp_ok_' . md5( BFP_Utils::normalize_phone( $phone ) ), 1, HOUR_IN_SECONDS );
	}

	public static function send( $phone ) {
		$phone = BFP_Utils::normalize_phone( $phone );
		if ( '' === $phone ) {
			return new WP_Error( 'bfp_otp_phone', __( 'A valid phone number is required.', 'bizscal-fraud' ) );
		}

		$length = (int) BFP_Settings::get( 'otp_length', 6 );
		$code   = str_pad( (string) wp_rand( 0, (int) str_repeat( '9', $length ) ), $length, '0', STR_PAD_LEFT );
		$ttl    = (int) BFP_Settings::get( 'otp_ttl', 300 );

		set_transient( self::key( $phone ), array( 'code' => $code, 'attempts' => 0 ), $ttl );

		$message = str_replace( '{code}', $code, (string) BFP_Settings::get( 'otp_message', 'Your verification code is {code}' ) );
		$sent    = self::dispatch_sms( $phone, $message );

		if ( is_wp_error( $sent ) ) {
			BFP_Log::add( 'otp_send_failed', $sent->get_error_message(), array( 'phone' => $phone ), 'error' );
			return $sent;
		}

		BFP_Log::add( 'otp_sent', sprintf( 'OTP sent to %s', BFP_Utils::mask_phone( $phone ) ), array( 'phone' => $phone ) );
		return true;
	}

	/** Push the SMS through the configured HTTP gateway. */
	protected static function dispatch_sms( $phone, $message ) {
		$url = BFP_Settings::get( 'otp_sms_url', '' );
		if ( '' === $url ) {
			// No gateway configured — let integrations take over.
			if ( has_action( 'bfp_send_sms' ) ) {
				do_action( 'bfp_send_sms', $phone, $message );
				return true;
			}
			return new WP_Error( 'bfp_no_gateway', __( 'No SMS gateway is configured.', 'bizscal-fraud' ) );
		}

		$replace = array( '{phone}' => rawurlencode( $phone ), '{message}' => rawurlencode( $message ) );
		$url     = strtr( $url, $replace );

		$headers = array();
		foreach ( preg_split( '/\r\n|\r|\n/', (string) BFP_Settings::get( 'otp_sms_headers', '' ) ) as $line ) {
			if ( false !== strpos( $line, ':' ) ) {
				list( $name, $value ) = explode( ':', $line, 2 );
				$headers[ trim( $name ) ] = trim( $value );
			}
		}

		$method = BFP_Settings::get( 'otp_sms_method', 'GET' );
		$args   = array( 'timeout' => 10, 'headers' => $headers );

		if ( 'POST' === $method ) {
			$body = strtr( (string) BFP_Settings::get( 'otp_sms_body', '' ), array( '{phone}' => $phone, '{message}' => $message ) );
			$args['body'] = $body;
			$response     = wp_remote_post( $url, $args );
		} else {
			$response = wp_remote_get( $url, $args );
		}

		if ( is_wp_error( $response ) ) {
			return $response;
		}
		$code = (int) wp_remote_retrieve_response_code( $response );
		if ( $code < 200 || $code >= 300 ) {
			return new WP_Error( 'bfp_sms_http', sprintf( __( 'SMS gateway returned HTTP %d.', 'bizscal-fraud' ), $code ) );
		}
		return true;
	}

	public static function verify( $phone, $code ) {
		$phone = BFP_Utils::normalize_phone( $phone );
		$data  = get_transient( self::key( $phone ) );

		if ( ! is_array( $data ) ) {
			return new WP_Error( 'bfp_otp_expired', __( 'The code has expired. Please request a new one.', 'bizscal-fraud' ) );
		}

		$max = (int) BFP_Settings::get( 'otp_max_attempts', 3 );
		if ( (int) $data['attempts'] >= $max ) {
			delete_transient( self::key( $phone ) );
			BFP_Log::add( 'otp_locked', sprintf( 'Too many OTP attempts for %s', BFP_Utils::mask_phone( $phone ) ), array( 'phone' => $phone ), 'warning' );
			return new WP_Error( 'bfp_otp_attempts', __( 'Too many attempts. Please request a new code.', 'bizscal-fraud' ) );
		}

		if ( ! hash_equals( (string) $data['code'], preg_replace( '/\D+/', '', (string) $code ) ) ) {
			$data['attempts']++;
			set_transient( self::key( $phone ), $data, (int) BFP_Settings::get( 'otp_ttl', 300 ) );
			return new WP_Error( 'bfp_otp_wrong', __( 'The code is incorrect.', 'bizscal-fraud' ) );
		}

		delete_transient( self::key( $phone ) );
		self::mark_verified( $phone );
		BFP_Log::add( 'otp_verified', sprintf( 'OTP verified for %s', BFP_Utils::mask_phone( $phone ) ), array( 'phone' => $phone ) );
		return true;
	}

	public static function ajax_send() {
		check_ajax_referer( 'bfp_otp', 'nonce' );
		$phone = isset( $_POST['phone'] ) ? sanitize_text_field( wp_unslash( $_POST['phone'] ) ) : '';
		$sent  = self::send( $phone );
		if ( is_wp_error( $sent ) ) {
			wp_send_json_error( array( 'message' => $sent->get_error_message() ) );
		}
		wp_send_json_success( array( 'message' => __( 'A verification code has been sent.', 'bizscal-fraud' ) ) );
	}

	public static function ajax_verify() {
		check_ajax_referer( 'bfp_otp', 'nonce' );
		$phone = isset( $_POST['phone'] ) ? sanitize_text_field( wp_unslash( $_POST['phone'] ) ) : '';
		$code  = isset( $_POST['code'] ) ? sanitize_text_field( wp_unslash( $_POST['code'] ) ) : '';
		$ok    = self::verify( $phone, $code );
		if ( is_wp_error( $ok ) ) {
			wp_send_json_error( array( 'message' => $ok->get_error_message() ) );
		}
		wp_send_json_success( array( 'message' => __( 'Verified. Please place your order again.', 'bizscal-fraud' ) ) );
	}
}

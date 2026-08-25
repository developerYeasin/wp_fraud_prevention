<?php
if ( ! defined( 'ABSPATH' ) ) { exit; }

class BFP_Utils {

	/** Resolve the client IP, honouring proxy headers only when the setting allows it. */
	public static function get_ip() {
		$remote = isset( $_SERVER['REMOTE_ADDR'] ) ? sanitize_text_field( wp_unslash( $_SERVER['REMOTE_ADDR'] ) ) : '';

		if ( BFP_Settings::is_on( 'trust_proxy' ) ) {
			$headers = array( 'HTTP_CF_CONNECTING_IP', 'HTTP_TRUE_CLIENT_IP', 'HTTP_X_REAL_IP', 'HTTP_X_FORWARDED_FOR' );
			foreach ( $headers as $header ) {
				if ( empty( $_SERVER[ $header ] ) ) {
					continue;
				}
				$raw = sanitize_text_field( wp_unslash( $_SERVER[ $header ] ) );
				foreach ( explode( ',', $raw ) as $candidate ) {
					$candidate = trim( $candidate );
					if ( filter_var( $candidate, FILTER_VALIDATE_IP ) ) {
						return $candidate;
					}
				}
			}
		}

		return filter_var( $remote, FILTER_VALIDATE_IP ) ? $remote : '0.0.0.0';
	}

	public static function user_agent() {
		return isset( $_SERVER['HTTP_USER_AGENT'] ) ? substr( sanitize_text_field( wp_unslash( $_SERVER['HTTP_USER_AGENT'] ) ), 0, 255 ) : '';
	}

	/**
	 * Device fingerprint: the browser-side hash when present, otherwise a
	 * server-side approximation so the layer still has something to compare.
	 */
	public static function device_hash( $client_hash = '' ) {
		$client_hash = preg_replace( '/[^a-zA-Z0-9]/', '', (string) $client_hash );
		if ( strlen( $client_hash ) >= 16 ) {
			return substr( $client_hash, 0, 64 );
		}
		if ( ! empty( $_COOKIE['bfp_did'] ) ) {
			$cookie = preg_replace( '/[^a-zA-Z0-9]/', '', wp_unslash( $_COOKIE['bfp_did'] ) );
			if ( strlen( $cookie ) >= 16 ) {
				return substr( $cookie, 0, 64 );
			}
		}
		$lang = isset( $_SERVER['HTTP_ACCEPT_LANGUAGE'] ) ? sanitize_text_field( wp_unslash( $_SERVER['HTTP_ACCEPT_LANGUAGE'] ) ) : '';
		return substr( hash( 'sha256', self::user_agent() . '|' . $lang . '|' . self::get_ip() ), 0, 32 );
	}

	/** Normalise a Bangladeshi phone number to 01XXXXXXXXX where possible. */
	public static function normalize_phone( $phone ) {
		$digits = preg_replace( '/\D+/', '', (string) $phone );
		if ( '' === $digits ) {
			return '';
		}
		if ( 0 === strpos( $digits, '880' ) ) {
			$digits = substr( $digits, 3 );
		} elseif ( 0 === strpos( $digits, '00880' ) ) {
			$digits = substr( $digits, 5 );
		}
		if ( 10 === strlen( $digits ) && '1' === $digits[0] ) {
			$digits = '0' . $digits;
		}
		return substr( $digits, -15 );
	}

	public static function now() {
		return current_time( 'mysql', true );
	}

	public static function ago( $seconds ) {
		return gmdate( 'Y-m-d H:i:s', time() - (int) $seconds );
	}

	public static function is_bn() {
		$locale = determine_locale();
		return 0 === strpos( $locale, 'bn' );
	}

	public static function mask_phone( $phone ) {
		$phone = (string) $phone;
		if ( strlen( $phone ) < 6 ) {
			return $phone;
		}
		return substr( $phone, 0, 3 ) . str_repeat( '*', max( 0, strlen( $phone ) - 5 ) ) . substr( $phone, -2 );
	}

	public static function json_decode( $raw ) {
		if ( is_array( $raw ) ) {
			return $raw;
		}
		$decoded = json_decode( (string) $raw, true );
		return is_array( $decoded ) ? $decoded : array();
	}
}

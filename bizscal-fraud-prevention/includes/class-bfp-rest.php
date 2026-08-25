<?php
if ( ! defined( 'ABSPATH' ) ) { exit; }

class BFP_Rest {

	const NS = 'bizscal-fraud/v1';

	public static function init() {
		add_action( 'rest_api_init', array( __CLASS__, 'routes' ) );
	}

	public static function routes() {
		register_rest_route( self::NS, '/webhooks/fraud/steadfast', array(
			'methods'             => 'POST',
			'callback'            => array( __CLASS__, 'steadfast' ),
			'permission_callback' => '__return_true',
		) );

		register_rest_route( self::NS, '/check', array(
			'methods'             => 'POST',
			'callback'            => array( __CLASS__, 'check' ),
			'permission_callback' => function () {
				return current_user_can( 'manage_woocommerce' );
			},
		) );
	}

	/**
	 * Steadfast delivery-status webhook. A returned/cancelled parcel adds the
	 * phone to the block list so the next order from it is stopped.
	 */
	public static function steadfast( WP_REST_Request $request ) {
		$secret = (string) BFP_Settings::get( 'steadfast_secret', '' );
		$body   = $request->get_body();

		if ( '' !== $secret ) {
			$signature = $request->get_header( 'x-signature' );
			if ( ! $signature ) {
				$signature = $request->get_header( 'x-steadfast-signature' );
			}
			$expected = hash_hmac( 'sha256', $body, $secret );
			if ( ! $signature || ! hash_equals( $expected, trim( (string) $signature ) ) ) {
				BFP_Log::add( 'webhook_rejected', 'Steadfast webhook signature mismatch', array(), 'error' );
				return new WP_REST_Response( array( 'ok' => false, 'error' => 'invalid signature' ), 401 );
			}
		}

		$data   = BFP_Utils::json_decode( $body );
		$status = strtolower( (string) ( isset( $data['delivery_status'] ) ? $data['delivery_status'] : ( isset( $data['status'] ) ? $data['status'] : '' ) ) );
		$phone  = BFP_Utils::normalize_phone( isset( $data['recipient_phone'] ) ? $data['recipient_phone'] : ( isset( $data['phone'] ) ? $data['phone'] : '' ) );
		$invoice = isset( $data['invoice'] ) ? sanitize_text_field( $data['invoice'] ) : '';

		BFP_Log::add( 'webhook_steadfast', sprintf( 'Status "%s" for %s', $status, $phone ? BFP_Utils::mask_phone( $phone ) : $invoice ), $data );

		$bad = array( 'cancelled', 'canceled', 'return', 'returned', 'partial_delivered', 'unknown', 'hold' );
		if ( $phone && in_array( $status, $bad, true ) ) {
			BFP_Lists::add( 'block', 'phone', $phone, sprintf( 'Steadfast status: %s (invoice %s)', $status, $invoice ), 'steadfast' );

			// Courier history for this phone is now stale.
			delete_transient( 'bfp_courier_' . md5( $phone ) );
		}

		if ( $phone && in_array( $status, array( 'delivered' ), true ) ) {
			delete_transient( 'bfp_courier_' . md5( $phone ) );
		}

		return new WP_REST_Response( array( 'ok' => true ), 200 );
	}

	/** Manual risk lookup, used by the admin "Test a number" tool. */
	public static function check( WP_REST_Request $request ) {
		$ctx = array(
			'ip'    => sanitize_text_field( (string) $request->get_param( 'ip' ) ),
			'phone' => sanitize_text_field( (string) $request->get_param( 'phone' ) ),
			'email' => sanitize_email( (string) $request->get_param( 'email' ) ),
		);
		if ( '' === $ctx['ip'] ) {
			$ctx['ip'] = BFP_Utils::get_ip();
		}
		$result = BFP_Checks::evaluate( $ctx );
		unset( $result['ctx']['honeypot'] );
		return new WP_REST_Response( $result, 200 );
	}
}

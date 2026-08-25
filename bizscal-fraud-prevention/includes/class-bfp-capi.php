<?php
if ( ! defined( 'ABSPATH' ) ) { exit; }

/**
 * Meta Conversions API — Purchase on confirmation.
 *
 * Tracking data is captured at checkout and parked with status 'pending'.
 * The Purchase event is only built and sent when the order reaches a
 * confirmed status, so unconfirmed and cancelled COD orders never reach
 * the pixel.
 */
class BFP_Capi {

	const API_VERSION  = 'v21.0';
	const MAX_ATTEMPTS = 6;
	const RETRY_HOOK   = 'bfp_capi_retry_event';

	public static function init() {
		// Capture — runs regardless of the fraud engine's master switch.
		add_action( 'woocommerce_checkout_order_processed', array( __CLASS__, 'capture' ), 20, 3 );
		add_action( 'woocommerce_store_api_checkout_order_processed', array( __CLASS__, 'capture_store_api' ), 20 );

		// Trigger.
		add_action( 'woocommerce_order_status_changed', array( __CLASS__, 'on_status_changed' ), 20, 4 );

		// Retry queue. The schedule itself is registered from the bootstrap file,
		// early enough for wp_schedule_event() on activation.
		add_action( self::RETRY_HOOK, array( __CLASS__, 'process_retries' ) );

		// Order screen indicator + manual resend.
		add_action( 'woocommerce_admin_order_data_after_billing_address', array( __CLASS__, 'order_panel' ), 20 );
		add_action( 'admin_notices', array( __CLASS__, 'resend_notice' ) );
	}

	public static function cron_schedule( $schedules ) {
		if ( ! isset( $schedules['bfp_five_minutes'] ) ) {
			$schedules['bfp_five_minutes'] = array(
				'interval' => 300,
				'display'  => __( 'Every 5 minutes (Bizscal)', 'bizscal-fraud' ),
			);
		}
		return $schedules;
	}

	protected static function table() {
		return BFP_DB::table( 'capi' );
	}

	public static function enabled() {
		return BFP_Settings::is_on( 'capi_enabled' )
			&& '' !== trim( (string) BFP_Settings::get( 'capi_pixel_id' ) )
			&& '' !== trim( (string) BFP_Settings::get( 'capi_access_token' ) );
	}

	/* ------------------------------------------------------------- statuses */

	/** Statuses (without the wc- prefix) that count as a confirmed order. */
	public static function confirm_statuses() {
		$raw = (string) BFP_Settings::get( 'capi_confirm_statuses', 'processing' );
		return self::status_list( $raw, array( 'processing' ) );
	}

	/** Statuses that permanently kill the pending event. */
	public static function cancel_statuses() {
		$raw = (string) BFP_Settings::get( 'capi_cancel_statuses', 'cancelled,refunded,failed' );
		return self::status_list( $raw, array( 'cancelled', 'refunded', 'failed' ) );
	}

	protected static function status_list( $raw, $fallback ) {
		$out = array();
		foreach ( explode( ',', $raw ) as $status ) {
			$status = sanitize_key( str_replace( 'wc-', '', trim( $status ) ) );
			if ( '' !== $status ) {
				$out[] = $status;
			}
		}
		return $out ? $out : $fallback;
	}

	/** Gateways that skip the confirmation wait (prepaid / instant). */
	protected static function is_instant_gateway( $order ) {
		$raw = (string) BFP_Settings::get( 'capi_instant_gateways', '' );
		if ( '' === trim( $raw ) ) {
			return false;
		}
		$method = sanitize_key( (string) $order->get_payment_method() );
		if ( '' === $method ) {
			return false;
		}
		foreach ( explode( ',', $raw ) as $gateway ) {
			if ( sanitize_key( trim( $gateway ) ) === $method ) {
				return true;
			}
		}
		return false;
	}

	/** Should this order wait for a confirmation before the event goes out? */
	protected static function waits_for_confirmation( $order ) {
		if ( ! BFP_Settings::is_on( 'capi_confirm_only' ) ) {
			return false;
		}
		return ! self::is_instant_gateway( $order );
	}

	/* -------------------------------------------------------------- capture */

	public static function capture_store_api( $order ) {
		if ( ! is_a( $order, 'WC_Order' ) ) {
			return;
		}
		self::capture( $order->get_id(), array(), $order );
	}

	/**
	 * Store everything the Purchase event will need later. No event is sent here.
	 */
	public static function capture( $order_id, $posted_data = array(), $order = null ) {
		if ( ! self::enabled() ) {
			return;
		}
		$order_id = (int) $order_id;
		if ( ! $order_id ) {
			return;
		}
		if ( ! is_a( $order, 'WC_Order' ) ) {
			$order = wc_get_order( $order_id );
		}
		if ( ! $order ) {
			return;
		}
		if ( self::get_row( $order_id ) ) {
			return; // Already captured.
		}

		global $wpdb;
		$now = BFP_Utils::now();

		$wpdb->insert(
			self::table(),
			array(
				'order_id'     => $order_id,
				'created_at'   => $now,
				'updated_at'   => $now,
				'status'       => 'pending',
				'event_id'     => self::event_id( $order ),
				'fbp'          => self::cookie( '_fbp' ),
				'fbc'          => self::fbc(),
				'client_ip'    => BFP_Utils::get_ip(),
				'user_agent'   => BFP_Utils::user_agent(),
				'em_hash'      => self::hash_email( $order->get_billing_email() ),
				'ph_hash'      => self::hash_phone( $order->get_billing_phone() ),
				'fn_hash'      => self::hash_name( $order->get_billing_first_name() ),
				'ln_hash'      => self::hash_name( $order->get_billing_last_name() ),
				'country_hash' => self::hash_name( $order->get_billing_country() ),
				'value'        => (float) $order->get_total(),
				'currency'     => $order->get_currency(),
				'contents'     => wp_json_encode( self::contents( $order ) ),
				'attempts'     => 0,
				'last_error'   => '',
			),
			array( '%d', '%s', '%s', '%s', '%s', '%s', '%s', '%s', '%s', '%s', '%s', '%s', '%s', '%s', '%f', '%s', '%s', '%d', '%s' )
		);

		BFP_Log::add( 'capi_captured', 'Purchase tracking data stored, awaiting confirmation', array( 'order_id' => $order_id ) );

		// Prepaid / instant flows do not wait for a call centre confirmation, and
		// an order that is already confirmed when captured has no later status
		// change to hook onto.
		if ( ! self::waits_for_confirmation( $order )
			|| in_array( $order->get_status(), self::confirm_statuses(), true ) ) {
			self::send( $order_id );
		}
	}

	protected static function cookie( $name ) {
		if ( empty( $_COOKIE[ $name ] ) ) {
			return '';
		}
		return substr( sanitize_text_field( wp_unslash( $_COOKIE[ $name ] ) ), 0, 191 );
	}

	/**
	 * The _fbc cookie when the browser set one, otherwise rebuild it from a
	 * click id on the current request so paid traffic is not lost.
	 */
	protected static function fbc() {
		$cookie = self::cookie( '_fbc' );
		if ( '' !== $cookie ) {
			return $cookie;
		}
		$fbclid = '';
		if ( ! empty( $_REQUEST['fbclid'] ) ) {
			$fbclid = sanitize_text_field( wp_unslash( $_REQUEST['fbclid'] ) );
		} elseif ( ! empty( $_SERVER['HTTP_REFERER'] ) ) {
			$query = wp_parse_url( wp_unslash( $_SERVER['HTTP_REFERER'] ), PHP_URL_QUERY );
			$args  = array();
			parse_str( (string) $query, $args );
			$fbclid = isset( $args['fbclid'] ) ? sanitize_text_field( $args['fbclid'] ) : '';
		}
		if ( '' === $fbclid ) {
			return '';
		}
		return 'fb.1.' . ( time() * 1000 ) . '.' . substr( $fbclid, 0, 150 );
	}

	public static function event_id( $order ) {
		return 'wc_purchase_' . $order->get_id();
	}

	protected static function contents( $order ) {
		$contents = array();
		foreach ( $order->get_items() as $item ) {
			$product = $item->get_product();
			if ( ! $product ) {
				continue;
			}
			$sku        = $product->get_sku();
			$quantity   = max( 1, (int) $item->get_quantity() );
			$contents[] = array(
				'id'         => '' !== $sku ? $sku : (string) $product->get_id(),
				'quantity'   => $quantity,
				'item_price' => (float) wc_format_decimal( $item->get_total() / $quantity, 2 ),
			);
		}
		return $contents;
	}

	/* --------------------------------------------------------------- hashing */

	protected static function sha( $value ) {
		$value = trim( (string) $value );
		return '' === $value ? '' : hash( 'sha256', $value );
	}

	protected static function hash_email( $email ) {
		return self::sha( strtolower( trim( (string) $email ) ) );
	}

	/** Meta wants digits only, country code included. */
	protected static function hash_phone( $phone ) {
		$local = BFP_Utils::normalize_phone( $phone );
		if ( '' === $local ) {
			return '';
		}
		if ( 11 === strlen( $local ) && '01' === substr( $local, 0, 2 ) ) {
			$local = '880' . substr( $local, 1 );
		}
		return self::sha( $local );
	}

	protected static function hash_name( $value ) {
		return self::sha( strtolower( preg_replace( '/\s+/', '', (string) $value ) ) );
	}

	/* --------------------------------------------------------------- trigger */

	public static function on_status_changed( $order_id, $from, $to, $order ) {
		$row = self::get_row( $order_id );
		if ( ! $row ) {
			return;
		}
		$to = sanitize_key( str_replace( 'wc-', '', (string) $to ) );

		if ( in_array( $to, self::cancel_statuses(), true ) ) {
			if ( 'sent' !== $row->status ) {
				self::update( $order_id, array( 'status' => 'cancelled', 'last_error' => '' ) );
				BFP_Log::add( 'capi_cancelled', 'Purchase event dropped — order ' . $to, array( 'order_id' => (int) $order_id ) );
			}
			return;
		}

		if ( ! in_array( $to, self::confirm_statuses(), true ) ) {
			return;
		}
		if ( 'sent' === $row->status ) {
			return;
		}
		self::send( $order_id );
	}

	/* ------------------------------------------------------------------ send */

	/**
	 * Build and post the Purchase event. Failures stay queued for the retry cron.
	 *
	 * @return bool True when Meta accepted the event.
	 */
	public static function send( $order_id ) {
		if ( ! self::enabled() ) {
			return false;
		}
		$row = self::get_row( $order_id );
		if ( ! $row || 'sent' === $row->status ) {
			return false;
		}
		$order = wc_get_order( $order_id );
		if ( ! $order ) {
			return false;
		}

		$payload   = self::build_payload( $row, $order );
		$pixel_id  = trim( (string) BFP_Settings::get( 'capi_pixel_id' ) );
		$attempts  = (int) $row->attempts + 1;
		$test_code = trim( (string) BFP_Settings::get( 'capi_test_event_code' ) );

		// Route through the portal when licensed so events are logged centrally.
		if ( BFP_Settings::is_on( 'prefer_proxy' ) && BFP_License::proxy_ready() ) {
			$token = trim( (string) BFP_Settings::get( 'capi_access_token' ) );
			$relay = BFP_License::capi_purchase( $pixel_id, $token, $payload, $test_code );

			if ( ! is_wp_error( $relay ) ) {
				$code = isset( $relay['status'] ) ? (int) $relay['status'] : 502;
				$body = isset( $relay['response'] ) ? (string) $relay['response'] : '';
				return self::finish( $order_id, $order, $attempts, $code, $body );
			}
			BFP_Log::add( 'capi_proxy_error', $relay->get_error_message(), array( 'order_id' => (int) $order_id ), 'warning' );
			// Fall through to a direct call.
		}

		$url = sprintf( 'https://graph.facebook.com/%s/%s/events', self::API_VERSION, rawurlencode( $pixel_id ) );

		$response = wp_remote_post( $url, array(
			'timeout' => 20,
			'headers' => array( 'Content-Type' => 'application/json' ),
			'body'    => wp_json_encode( $payload ),
		) );

		if ( is_wp_error( $response ) ) {
			return self::fail( $order_id, $attempts, $response->get_error_message() );
		}

		$code = (int) wp_remote_retrieve_response_code( $response );
		$body = wp_remote_retrieve_body( $response );

		return self::finish( $order_id, $order, $attempts, $code, $body );
	}

	/** Record the outcome of one send attempt, whichever route it took. */
	protected static function finish( $order_id, $order, $attempts, $code, $body ) {

		if ( $code >= 200 && $code < 300 ) {
			self::update( $order_id, array(
				'status'          => 'sent',
				'attempts'        => $attempts,
				'sent_at'         => BFP_Utils::now(),
				'last_error'      => '',
				'next_attempt_at' => null,
			) );
			BFP_Log::add( 'capi_sent', 'Purchase event accepted by Meta', array( 'order_id' => (int) $order_id, 'response' => $body ) );
			$order->add_order_note( __( 'Meta Purchase event sent (Conversions API).', 'bizscal-fraud' ) );
			return true;
		}

		// 4xx other than rate limiting will not fix themselves — stop retrying.
		$permanent = ( $code >= 400 && $code < 500 && 429 !== $code );
		return self::fail( $order_id, $permanent ? self::MAX_ATTEMPTS : $attempts, 'HTTP ' . $code . ' — ' . substr( (string) $body, 0, 500 ) );
	}

	protected static function fail( $order_id, $attempts, $message ) {
		$exhausted = $attempts >= self::MAX_ATTEMPTS;
		self::update( $order_id, array(
			'status'          => $exhausted ? 'failed' : 'retry',
			'attempts'        => (int) $attempts,
			'last_error'      => (string) $message,
			'next_attempt_at' => $exhausted ? null : gmdate( 'Y-m-d H:i:s', time() + self::backoff( $attempts ) ),
		) );
		BFP_Log::add(
			'capi_failed',
			sprintf( 'Purchase event attempt %d failed: %s', (int) $attempts, $message ),
			array( 'order_id' => (int) $order_id ),
			$exhausted ? 'error' : 'warning'
		);
		return false;
	}

	/** 1, 5, 15, 60, 180 minutes. */
	protected static function backoff( $attempts ) {
		$steps = array( 60, 300, 900, 3600, 10800 );
		$index = min( max( 0, (int) $attempts - 1 ), count( $steps ) - 1 );
		return $steps[ $index ];
	}

	protected static function build_payload( $row, $order ) {
		$user_data = array_filter( array(
			'em'                => $row->em_hash,
			'ph'                => $row->ph_hash,
			'fn'                => $row->fn_hash,
			'ln'                => $row->ln_hash,
			'country'           => $row->country_hash,
			'fbp'               => $row->fbp,
			'fbc'               => $row->fbc,
			'client_ip_address' => $row->client_ip,
			'client_user_agent' => $row->user_agent,
		), static function ( $value ) {
			return null !== $value && '' !== (string) $value;
		} );

		$contents = BFP_Utils::json_decode( $row->contents );
		$custom   = array(
			'currency' => $row->currency,
			'value'    => (float) $row->value,
		);
		if ( $contents ) {
			$custom['contents']     = $contents;
			$custom['content_ids']  = wp_list_pluck( $contents, 'id' );
			$custom['content_type'] = 'product';
			$custom['num_items']    = array_sum( wp_list_pluck( $contents, 'quantity' ) );
		}

		$payload = array(
			'data'         => array(
				array(
					'event_name'       => 'Purchase',
					// Confirmation time, not order creation time.
					'event_time'       => time(),
					'event_id'         => $row->event_id,
					'event_source_url' => $order->get_checkout_order_received_url(),
					'action_source'    => 'website',
					'user_data'        => $user_data,
					'custom_data'      => $custom,
				),
			),
			'access_token' => trim( (string) BFP_Settings::get( 'capi_access_token' ) ),
		);

		$test_code = trim( (string) BFP_Settings::get( 'capi_test_event_code' ) );
		if ( '' !== $test_code ) {
			$payload['test_event_code'] = $test_code;
		}

		return $payload;
	}

	/* ----------------------------------------------------------- retry queue */

	public static function process_retries() {
		if ( ! self::enabled() ) {
			return;
		}
		global $wpdb;
		$table = self::table();
		$rows  = $wpdb->get_col( $wpdb->prepare(
			"SELECT order_id FROM $table WHERE status = 'retry' AND attempts < %d AND ( next_attempt_at IS NULL OR next_attempt_at <= %s ) ORDER BY id ASC LIMIT 25",
			self::MAX_ATTEMPTS,
			BFP_Utils::now()
		) );
		foreach ( (array) $rows as $order_id ) {
			self::send( (int) $order_id );
		}
	}

	/* ------------------------------------------------------------------- data */

	public static function get_row( $order_id ) {
		global $wpdb;
		$table = self::table();
		return $wpdb->get_row( $wpdb->prepare( "SELECT * FROM $table WHERE order_id = %d", (int) $order_id ) );
	}

	protected static function update( $order_id, array $fields ) {
		global $wpdb;
		$fields['updated_at'] = BFP_Utils::now();
		$wpdb->update( self::table(), $fields, array( 'order_id' => (int) $order_id ) );
	}

	public static function counts() {
		global $wpdb;
		$table = self::table();
		$rows  = $wpdb->get_results( "SELECT status, COUNT(*) AS total FROM $table GROUP BY status" );
		$out   = array( 'pending' => 0, 'sent' => 0, 'retry' => 0, 'failed' => 0, 'cancelled' => 0 );
		foreach ( (array) $rows as $row ) {
			$out[ $row->status ] = (int) $row->total;
		}
		return $out;
	}

	/* --------------------------------------------------------------- order UI */

	public static function label( $status ) {
		$map = array(
			'pending'   => array( '⏳', __( 'Pending confirmation', 'bizscal-fraud' ), 'bfp-capi-pending' ),
			'retry'     => array( '🔁', __( 'Queued for retry', 'bizscal-fraud' ), 'bfp-capi-pending' ),
			'sent'      => array( '✅', __( 'Sent', 'bizscal-fraud' ), 'bfp-capi-sent' ),
			'failed'    => array( '⚠️', __( 'Failed', 'bizscal-fraud' ), 'bfp-capi-failed' ),
			'cancelled' => array( '❌', __( 'Not sent (cancelled)', 'bizscal-fraud' ), 'bfp-capi-failed' ),
		);
		return isset( $map[ $status ] ) ? $map[ $status ] : array( '—', $status, 'bfp-capi-pending' );
	}

	/** Feedback after the "Send now" button on the order screen. */
	public static function resend_notice() {
		if ( empty( $_GET['bfp_capi_msg'] ) ) {
			return;
		}
		$msg = sanitize_key( wp_unslash( $_GET['bfp_capi_msg'] ) );
		if ( 'sent' === $msg ) {
			echo '<div class="notice notice-success is-dismissible"><p>' . esc_html__( 'Meta Purchase event sent.', 'bizscal-fraud' ) . '</p></div>';
		} elseif ( 'failed' === $msg ) {
			echo '<div class="notice notice-error is-dismissible"><p>' . esc_html__( 'Meta Purchase event could not be sent. See the panel below for the error.', 'bizscal-fraud' ) . '</p></div>';
		}
	}

	public static function order_panel( $order ) {
		if ( ! self::enabled() ) {
			return;
		}
		$row = self::get_row( $order->get_id() );
		if ( ! $row ) {
			return;
		}
		list( $icon, $text, $class ) = self::label( $row->status );
		echo '<div class="bfp-capi-panel ' . esc_attr( $class ) . '">';
		echo '<h4>' . esc_html__( 'Meta Purchase Event', 'bizscal-fraud' ) . '</h4>';
		echo '<p><strong>' . esc_html( $icon . ' ' . $text ) . '</strong></p>';
		if ( 'sent' === $row->status && $row->sent_at ) {
			/* translators: %s: UTC timestamp. */
			echo '<p>' . esc_html( sprintf( __( 'Sent at %s UTC', 'bizscal-fraud' ), $row->sent_at ) ) . '</p>';
		}
		if ( '' !== (string) $row->last_error ) {
			echo '<p class="bfp-capi-error">' . esc_html( $row->last_error ) . '</p>';
		}
		if ( 'sent' !== $row->status ) {
			$url = wp_nonce_url(
				add_query_arg(
					array(
						'page'       => BFP_Admin::PAGE,
						'tab'        => 'settings',
						'bfp_action' => 'capi_resend',
						'order_id'   => $order->get_id(),
					),
					admin_url( 'admin.php' )
				),
				'bfp_capi_resend',
				'_bfpnonce'
			);
			echo '<p><a class="button button-small" href="' . esc_url( $url ) . '">' . esc_html__( 'Send now', 'bizscal-fraud' ) . '</a></p>';
		}
		echo '</div>';
	}
}

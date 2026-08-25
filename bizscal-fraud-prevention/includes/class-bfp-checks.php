<?php
if ( ! defined( 'ABSPATH' ) ) { exit; }

/**
 * The risk engine. Every enabled layer contributes its configured weight to a
 * 0-100 score; the score then decides allow / OTP / block.
 */
class BFP_Checks {

	/**
	 * @param array $ctx ip, phone, device, email, name, honeypot, order_id
	 * @return array {score, reasons[], action, layers}
	 */
	public static function evaluate( array $ctx ) {
		$ctx = wp_parse_args( $ctx, array(
			'ip'       => BFP_Utils::get_ip(),
			'phone'    => '',
			'device'   => '',
			'email'    => '',
			'name'     => '',
			'honeypot' => '',
			'order_id' => 0,
		) );

		$ctx['phone']  = BFP_Utils::normalize_phone( $ctx['phone'] );
		$ctx['device'] = BFP_Utils::device_hash( $ctx['device'] );

		$result = array(
			'score'   => 0,
			'reasons' => array(),
			'action'  => 'allow',
			'layers'  => array(),
			'ctx'     => $ctx,
		);

		if ( ! BFP_Settings::is_on( 'enabled' ) ) {
			return $result;
		}

		// Allow list short-circuits everything.
		foreach ( array( 'phone' => $ctx['phone'], 'ip' => $ctx['ip'], 'device' => $ctx['device'], 'email' => $ctx['email'] ) as $type => $value ) {
			if ( $value && 'allow' === BFP_Lists::lookup( $type, $value ) ) {
				$result['reasons'][] = sprintf( __( 'Allow-listed %s', 'bizscal-fraud' ), $type );
				$result['action']    = 'allow';
				return $result;
			}
		}

		// Block list is an immediate, unconditional block.
		foreach ( array( 'phone' => $ctx['phone'], 'ip' => $ctx['ip'], 'device' => $ctx['device'], 'email' => $ctx['email'] ) as $type => $value ) {
			if ( $value && 'block' === BFP_Lists::lookup( $type, $value ) ) {
				$result['score']     = 100;
				$result['action']    = 'block';
				$result['reasons'][] = sprintf( __( 'Block-listed %s: %s', 'bizscal-fraud' ), $type, $value );
				$result['layers'][]  = 'blocklist';
				return $result;
			}
		}

		$score  = 0;
		$layers = array();

		// 1. Honeypot — a filled invisible field is a bot, so it blocks outright.
		if ( BFP_Settings::is_on( 'check_honeypot' ) && '' !== trim( (string) $ctx['honeypot'] ) ) {
			$result['score']     = 100;
			$result['action']    = 'block';
			$result['reasons'][] = __( 'Honeypot field was filled (bot).', 'bizscal-fraud' );
			$result['layers'][]  = 'honeypot';
			return $result;
		}

		// 2. IP rate limit.
		if ( BFP_Settings::is_on( 'check_ip_limit' ) && $ctx['ip'] ) {
			$window = (int) BFP_Settings::get( 'ip_limit_window', 60 ) * MINUTE_IN_SECONDS;
			$max    = (int) BFP_Settings::get( 'ip_limit_count', 5 );
			$count  = self::count_attempts( 'ip', $ctx['ip'], $window );
			if ( $count >= $max ) {
				$score              += (int) BFP_Settings::get( 'weight_ip_limit', 25 );
				$layers[]            = 'ip_limit';
				$result['reasons'][] = sprintf( __( 'IP %1$s made %2$d orders in the last %3$d minutes (limit %4$d).', 'bizscal-fraud' ), $ctx['ip'], $count, $window / MINUTE_IN_SECONDS, $max );
			}
		}

		// 3. Device fingerprint seen in a previous fraud/block.
		if ( BFP_Settings::is_on( 'check_device' ) && $ctx['device'] ) {
			if ( self::device_previously_blocked( $ctx['device'] ) ) {
				$score              += (int) BFP_Settings::get( 'weight_device', 25 );
				$layers[]            = 'device';
				$result['reasons'][] = __( 'This device was involved in a previous block.', 'bizscal-fraud' );
			}
		}

		// 4. Processing cooldown — repeat order from same phone/IP/device within N seconds.
		if ( BFP_Settings::is_on( 'check_cooldown' ) ) {
			$seconds = (int) BFP_Settings::get( 'cooldown_seconds', 90 );
			$hit     = false;
			foreach ( array( 'phone' => $ctx['phone'], 'ip' => $ctx['ip'], 'device' => $ctx['device'] ) as $type => $value ) {
				if ( $value && self::count_attempts( $type, $value, $seconds ) > 0 ) {
					$hit = $type;
					break;
				}
			}
			if ( $hit ) {
				$score              += (int) BFP_Settings::get( 'weight_cooldown', 15 );
				$layers[]            = 'cooldown';
				$result['reasons'][] = sprintf( __( 'Repeat order from the same %1$s within %2$d seconds.', 'bizscal-fraud' ), $hit, $seconds );
			}
		}

		// 5. Order limit per phone.
		if ( BFP_Settings::is_on( 'check_phone_limit' ) && $ctx['phone'] ) {
			$window = (int) BFP_Settings::get( 'phone_limit_window', 1440 ) * MINUTE_IN_SECONDS;
			$max    = (int) BFP_Settings::get( 'phone_limit_count', 3 );
			$count  = self::count_attempts( 'phone', $ctx['phone'], $window );
			if ( $count >= $max ) {
				$score              += (int) BFP_Settings::get( 'weight_phone_limit', 20 );
				$layers[]            = 'phone_limit';
				$result['reasons'][] = sprintf( __( 'Phone %1$s placed %2$d orders in %3$d minutes (limit %4$d).', 'bizscal-fraud' ), BFP_Utils::mask_phone( $ctx['phone'] ), $count, $window / MINUTE_IN_SECONDS, $max );
			}
		}

		// 6. Courier delivery history (bdcourier).
		if ( BFP_Settings::is_on( 'check_courier' ) && $ctx['phone'] ) {
			$courier = self::courier_history( $ctx['phone'] );
			if ( ! is_wp_error( $courier ) && $courier ) {
				$total = (int) $courier['total'];
				$rate  = (float) $courier['rate'];
				$min_o = (int) BFP_Settings::get( 'courier_min_orders', 3 );
				$min_r = (float) BFP_Settings::get( 'courier_min_rate', 60 );
				if ( $total >= $min_o && $rate < $min_r ) {
					$score              += (int) BFP_Settings::get( 'weight_courier', 30 );
					$layers[]            = 'courier';
					$result['reasons'][] = sprintf( __( 'Courier history: %1$d parcels, %2$.1f%% delivered (minimum %3$.0f%%).', 'bizscal-fraud' ), $total, $rate, $min_r );
				}
				$result['courier'] = $courier;
			}
		}

		// 7. VPN / proxy / datacenter IP.
		if ( BFP_Settings::is_on( 'check_vpn' ) && $ctx['ip'] ) {
			$vpn = self::vpn_lookup( $ctx['ip'] );
			if ( ! is_wp_error( $vpn ) && $vpn ) {
				$is_proxy   = ! empty( $vpn['proxy'] );
				$is_hosting = ! empty( $vpn['hosting'] ) && BFP_Settings::is_on( 'vpn_block_hosting' );
				if ( $is_proxy || $is_hosting ) {
					$score              += (int) BFP_Settings::get( 'weight_vpn', 20 );
					$layers[]            = 'vpn';
					$result['reasons'][] = $is_proxy
						? sprintf( __( 'VPN/proxy IP detected (%s).', 'bizscal-fraud' ), $vpn['isp'] )
						: sprintf( __( 'Datacenter/hosting IP detected (%s).', 'bizscal-fraud' ), $vpn['isp'] );
				}
			}
		}

		$score  = min( 100, $score );
		$block  = (int) BFP_Settings::get( 'block_threshold', 50 );
		$otp_at = (int) BFP_Settings::get( 'otp_threshold', 35 );

		$action = 'allow';
		if ( $score >= $block ) {
			$action = 'block';
			if ( BFP_Settings::is_on( 'otp_enabled' ) && $score < 100 ) {
				// Smart OTP replaces the block with a verification challenge.
				$action = 'otp';
			}
		} elseif ( BFP_Settings::is_on( 'otp_enabled' ) && $otp_at > 0 && $score >= $otp_at ) {
			$action = 'otp';
		}

		$result['score']  = $score;
		$result['layers'] = $layers;
		$result['action'] = $action;

		return apply_filters( 'bfp_evaluate_result', $result, $ctx );
	}

	/** Count recorded attempts for a key within the last N seconds. */
	public static function count_attempts( $field, $value, $seconds ) {
		global $wpdb;
		if ( ! in_array( $field, array( 'ip', 'phone', 'device', 'email' ), true ) || '' === $value || $seconds <= 0 ) {
			return 0;
		}
		$table = BFP_DB::table( 'attempts' );
		return (int) $wpdb->get_var(
			$wpdb->prepare( "SELECT COUNT(*) FROM $table WHERE $field = %s AND created_at >= %s", $value, BFP_Utils::ago( $seconds ) )
		);
	}

	public static function device_previously_blocked( $device ) {
		global $wpdb;
		$table = BFP_DB::table( 'blocked' );
		return (int) $wpdb->get_var( $wpdb->prepare( "SELECT COUNT(*) FROM $table WHERE device = %s", $device ) ) > 0;
	}

	/** Record an order attempt so the rate-limit layers have history. */
	public static function record_attempt( array $ctx, $outcome = 'allowed', $order_id = 0 ) {
		global $wpdb;
		$wpdb->insert(
			BFP_DB::table( 'attempts' ),
			array(
				'created_at' => BFP_Utils::now(),
				'ip'         => isset( $ctx['ip'] ) ? $ctx['ip'] : '',
				'phone'      => isset( $ctx['phone'] ) ? $ctx['phone'] : '',
				'device'     => isset( $ctx['device'] ) ? $ctx['device'] : '',
				'email'      => isset( $ctx['email'] ) ? $ctx['email'] : '',
				'order_id'   => (int) $order_id,
				'outcome'    => sanitize_key( $outcome ),
			),
			array( '%s', '%s', '%s', '%s', '%s', '%d', '%s' )
		);
	}

	/** Store a blocked (or would-have-been-blocked) attempt. */
	public static function record_block( array $result, $order_id = 0, $payload = array() ) {
		global $wpdb;
		$ctx = $result['ctx'];
		$wpdb->insert(
			BFP_DB::table( 'blocked' ),
			array(
				'created_at' => BFP_Utils::now(),
				'ip'         => $ctx['ip'],
				'phone'      => $ctx['phone'],
				'device'     => $ctx['device'],
				'email'      => $ctx['email'],
				'name'       => isset( $ctx['name'] ) ? $ctx['name'] : '',
				'order_id'   => (int) $order_id,
				'risk_score' => (int) $result['score'],
				'action'     => sanitize_key( $result['action'] ),
				'test_mode'  => BFP_Settings::is_on( 'test_mode' ) ? 1 : 0,
				'reasons'    => wp_json_encode( $result['reasons'] ),
				'payload'    => wp_json_encode( $payload ),
				'status'     => 'open',
			),
			array( '%s', '%s', '%s', '%s', '%s', '%s', '%d', '%d', '%s', '%d', '%s', '%s', '%s' )
		);
		return (int) $wpdb->insert_id;
	}

	/**
	 * bdcourier.com delivery-success lookup, cached for a day.
	 *
	 * @param string $phone Customer phone.
	 * @param bool   $force Skip the cache and re-query the API.
	 * @return array|WP_Error total, success, cancelled, rate, couriers, cached.
	 */
	public static function courier_history( $phone, $force = false ) {
		$phone = BFP_Utils::normalize_phone( $phone );
		if ( '' === $phone ) {
			return new WP_Error( 'bfp_courier_no_phone', __( 'No phone number to look up.', 'bizscal-fraud' ) );
		}
		$key = 'bfp_courier_' . md5( $phone );
		$hit = get_transient( $key );
		if ( ! $force && is_array( $hit ) ) {
			$hit['cached'] = true;
			return $hit;
		}

		// Preferred path: the portal proxies the call with the platform key and
		// meters it against the plan, so no key is needed on this site.
		if ( BFP_Settings::is_on( 'prefer_proxy' ) && BFP_License::proxy_ready() ) {
			$proxied = BFP_License::courier_check( $phone, $force );
			if ( ! is_wp_error( $proxied ) ) {
				set_transient( $key, $proxied, DAY_IN_SECONDS );
				return $proxied;
			}
			BFP_Log::add( 'courier_proxy_error', $proxied->get_error_message(), array( 'phone' => $phone ), 'warning' );
			// Fall through to the site's own key, if it has one.
		}

		$api_key = BFP_Settings::get( 'courier_api_key', '' );
		if ( '' === $api_key ) {
			return new WP_Error(
				'bfp_no_courier_key',
				__( 'No courier lookup is available — activate your license or add a bdcourier API key.', 'bizscal-fraud' )
			);
		}

		$response = wp_remote_post( 'https://bdcourier.com/api/courier-check', array(
			'timeout' => 8,
			'headers' => array(
				'Authorization' => 'Bearer ' . $api_key,
				'Accept'        => 'application/json',
			),
			'body'    => array( 'phone' => $phone ),
		) );

		if ( is_wp_error( $response ) ) {
			BFP_Log::add( 'courier_error', $response->get_error_message(), array( 'phone' => $phone ), 'warning' );
			return $response;
		}

		$body = BFP_Utils::json_decode( wp_remote_retrieve_body( $response ) );
		if ( empty( $body ) ) {
			return new WP_Error( 'bfp_courier_empty', __( 'Empty courier response.', 'bizscal-fraud' ) );
		}

		$courier_data = isset( $body['courierData'] ) && is_array( $body['courierData'] ) ? $body['courierData'] : $body;
		$summary      = isset( $courier_data['summary'] ) ? $courier_data['summary'] : ( isset( $body['summary'] ) ? $body['summary'] : array() );
		$total        = isset( $summary['total_parcel'] ) ? (int) $summary['total_parcel'] : 0;
		$success      = isset( $summary['success_parcel'] ) ? (int) $summary['success_parcel'] : 0;
		$cancelled    = isset( $summary['cancelled_parcel'] ) ? (int) $summary['cancelled_parcel'] : max( 0, $total - $success );
		$rate         = isset( $summary['success_ratio'] ) ? (float) $summary['success_ratio'] : ( $total > 0 ? ( $success / $total ) * 100 : 100 );

		// Per-courier breakdown, minus the summary pseudo-entry.
		$couriers = array();
		foreach ( $courier_data as $slug => $row ) {
			if ( 'summary' === $slug || ! is_array( $row ) || ! isset( $row['total_parcel'] ) ) {
				continue;
			}
			$c_total = (int) $row['total_parcel'];
			$c_ok    = isset( $row['success_parcel'] ) ? (int) $row['success_parcel'] : 0;
			$couriers[ sanitize_key( $slug ) ] = array(
				'name'      => isset( $row['name'] ) ? sanitize_text_field( $row['name'] ) : ucfirst( $slug ),
				'logo'      => isset( $row['logo'] ) ? esc_url_raw( $row['logo'] ) : '',
				'total'     => $c_total,
				'success'   => $c_ok,
				'cancelled' => isset( $row['cancelled_parcel'] ) ? (int) $row['cancelled_parcel'] : max( 0, $c_total - $c_ok ),
				'rate'      => isset( $row['success_ratio'] ) ? round( (float) $row['success_ratio'], 2 ) : ( $c_total > 0 ? round( ( $c_ok / $c_total ) * 100, 2 ) : 0 ),
			);
		}

		$data = array(
			'total'     => $total,
			'success'   => $success,
			'cancelled' => $cancelled,
			'rate'      => round( $rate, 2 ),
			'couriers'  => $couriers,
			'checked_at' => BFP_Utils::now(),
			'cached'    => false,
		);
		set_transient( $key, $data, DAY_IN_SECONDS );
		return $data;
	}

	/** ip-api.com proxy/hosting lookup, cached for a week. */
	public static function vpn_lookup( $ip ) {
		$key = 'bfp_vpn_' . md5( $ip );
		$hit = get_transient( $key );
		if ( is_array( $hit ) ) {
			return $hit;
		}

		$url      = add_query_arg( 'fields', 'status,message,proxy,hosting,isp,countryCode', 'http://ip-api.com/json/' . rawurlencode( $ip ) );
		$response = wp_remote_get( $url, array( 'timeout' => 6 ) );

		if ( is_wp_error( $response ) ) {
			BFP_Log::add( 'vpn_error', $response->get_error_message(), array( 'ip' => $ip ), 'warning' );
			return $response;
		}

		$body = BFP_Utils::json_decode( wp_remote_retrieve_body( $response ) );
		if ( empty( $body ) || 'success' !== ( isset( $body['status'] ) ? $body['status'] : '' ) ) {
			return new WP_Error( 'bfp_vpn_failed', __( 'IP lookup failed.', 'bizscal-fraud' ) );
		}

		$data = array(
			'proxy'   => ! empty( $body['proxy'] ),
			'hosting' => ! empty( $body['hosting'] ),
			'isp'     => isset( $body['isp'] ) ? $body['isp'] : '',
			'country' => isset( $body['countryCode'] ) ? $body['countryCode'] : '',
		);
		set_transient( $key, $data, WEEK_IN_SECONDS );
		return $data;
	}

	public static function weight_fields() {
		return array(
			'weight_ip_limit'    => __( 'Ip Limit', 'bizscal-fraud' ),
			'weight_device'      => __( 'Device', 'bizscal-fraud' ),
			'weight_cooldown'    => __( 'Cooldown', 'bizscal-fraud' ),
			'weight_phone_limit' => __( 'Phone Limit', 'bizscal-fraud' ),
			'weight_courier'     => __( 'Courier', 'bizscal-fraud' ),
			'weight_vpn'         => __( 'Vpn', 'bizscal-fraud' ),
		);
	}
}

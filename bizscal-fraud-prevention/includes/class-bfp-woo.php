<?php
if ( ! defined( 'ABSPATH' ) ) { exit; }

class BFP_Woo {

	const HONEYPOT = 'bfp_website_url';

	public static function init() {
		add_action( 'wp_enqueue_scripts', array( __CLASS__, 'assets' ) );

		// Classic checkout.
		add_action( 'woocommerce_after_order_notes', array( __CLASS__, 'render_hidden_fields' ) );
		add_action( 'woocommerce_review_order_before_submit', array( __CLASS__, 'render_otp_box' ) );
		add_action( 'woocommerce_after_checkout_validation', array( __CLASS__, 'validate_checkout' ), 10, 2 );
		add_action( 'woocommerce_checkout_order_processed', array( __CLASS__, 'on_order_created' ), 10, 3 );

		// Block (Store API) checkout.
		add_action( 'woocommerce_store_api_checkout_update_order_from_request', array( __CLASS__, 'validate_store_api' ), 10, 2 );

		// Order screen badge.
		add_action( 'woocommerce_admin_order_data_after_billing_address', array( __CLASS__, 'order_risk_panel' ) );
	}

	public static function assets() {
		if ( ! BFP_Settings::is_on( 'enabled' ) ) {
			return;
		}
		if ( ! function_exists( 'is_checkout' ) || ! ( is_checkout() || is_cart() ) ) {
			return;
		}
		wp_enqueue_script( 'bfp-front', BFP_URL . 'assets/front.js', array( 'jquery' ), BFP_VERSION, true );
		wp_localize_script( 'bfp-front', 'BFP_FRONT', array(
			'ajaxUrl'     => admin_url( 'admin-ajax.php' ),
			'nonce'       => wp_create_nonce( 'bfp_otp' ),
			'otpEnabled'  => BFP_Settings::is_on( 'otp_enabled' ) ? 1 : 0,
			'i18n'        => array(
				'sending'  => __( 'Sending…', 'bizscal-fraud' ),
				'sendCode' => __( 'Send code', 'bizscal-fraud' ),
				'verify'   => __( 'Verify', 'bizscal-fraud' ),
				'noPhone'  => __( 'Please enter your phone number first.', 'bizscal-fraud' ),
			),
		) );
		wp_enqueue_style( 'bfp-front', BFP_URL . 'assets/front.css', array(), BFP_VERSION );
	}

	/** Honeypot + device fingerprint carriers. */
	public static function render_hidden_fields() {
		if ( ! BFP_Settings::is_on( 'enabled' ) ) {
			return;
		}
		echo '<div class="bfp-hp-wrap" aria-hidden="true">';
		if ( BFP_Settings::is_on( 'check_honeypot' ) ) {
			printf(
				'<label class="bfp-hp">%1$s<input type="text" name="%2$s" id="%2$s" value="" tabindex="-1" autocomplete="off" /></label>',
				esc_html__( 'Leave this field empty', 'bizscal-fraud' ),
				esc_attr( self::HONEYPOT )
			);
		}
		echo '<input type="hidden" name="bfp_device" id="bfp_device" value="" />';
		echo '</div>';
	}

	public static function render_otp_box() {
		if ( ! BFP_Settings::is_on( 'enabled' ) || ! BFP_Settings::is_on( 'otp_enabled' ) ) {
			return;
		}
		?>
		<div class="bfp-otp-box" id="bfp-otp-box" style="display:none;">
			<p class="bfp-otp-title"><?php esc_html_e( 'Verify your phone number', 'bizscal-fraud' ); ?></p>
			<p class="bfp-otp-desc"><?php esc_html_e( 'We sent a code by SMS. Enter it below to confirm your order.', 'bizscal-fraud' ); ?></p>
			<div class="bfp-otp-row">
				<input type="text" id="bfp_otp_input" inputmode="numeric" autocomplete="one-time-code" placeholder="------" />
				<button type="button" class="button" id="bfp_otp_send"><?php esc_html_e( 'Send code', 'bizscal-fraud' ); ?></button>
				<button type="button" class="button" id="bfp_otp_verify"><?php esc_html_e( 'Verify', 'bizscal-fraud' ); ?></button>
			</div>
			<p class="bfp-otp-msg" id="bfp_otp_msg"></p>
		</div>
		<?php
	}

	/** Build the evaluation context from posted checkout data. */
	protected static function context_from_post( $data = array() ) {
		$phone = '';
		foreach ( array( 'billing_phone', 'phone' ) as $key ) {
			if ( ! empty( $data[ $key ] ) ) {
				$phone = $data[ $key ];
				break;
			}
		}
		if ( '' === $phone && ! empty( $_POST['billing_phone'] ) ) {
			$phone = sanitize_text_field( wp_unslash( $_POST['billing_phone'] ) );
		}

		$email = ! empty( $data['billing_email'] ) ? $data['billing_email'] : ( isset( $_POST['billing_email'] ) ? sanitize_email( wp_unslash( $_POST['billing_email'] ) ) : '' );
		$name  = trim( ( isset( $data['billing_first_name'] ) ? $data['billing_first_name'] : '' ) . ' ' . ( isset( $data['billing_last_name'] ) ? $data['billing_last_name'] : '' ) );

		return array(
			'ip'       => BFP_Utils::get_ip(),
			'phone'    => $phone,
			'email'    => $email,
			'name'     => $name,
			'device'   => isset( $_POST['bfp_device'] ) ? sanitize_text_field( wp_unslash( $_POST['bfp_device'] ) ) : '',
			'honeypot' => isset( $_POST[ self::HONEYPOT ] ) ? sanitize_text_field( wp_unslash( $_POST[ self::HONEYPOT ] ) ) : '',
		);
	}

	public static function validate_checkout( $data, $errors ) {
		if ( ! BFP_Settings::is_on( 'enabled' ) ) {
			return;
		}

		$ctx    = self::context_from_post( is_array( $data ) ? $data : array() );
		$result = BFP_Checks::evaluate( $ctx );

		if ( 'allow' === $result['action'] ) {
			return;
		}

		// A phone already verified this session passes an OTP challenge.
		if ( 'otp' === $result['action'] && BFP_Otp::is_verified( $ctx['phone'] ) ) {
			BFP_Log::add( 'otp_pass', 'Order allowed after OTP verification', array( 'phone' => $ctx['phone'], 'ip' => $ctx['ip'] ) );
			return;
		}

		$id = BFP_Checks::record_block( $result, 0, array( 'source' => 'checkout' ) );
		BFP_Log::add(
			BFP_Settings::is_on( 'test_mode' ) ? 'test_block' : 'blocked',
			sprintf( 'Risk %d — %s', $result['score'], implode( '; ', $result['reasons'] ) ),
			array( 'ip' => $ctx['ip'], 'phone' => $ctx['phone'], 'blocked_id' => $id ),
			'warning'
		);
		BFP_Alerts::maybe_notify();

		// Test mode records but never stops the order.
		if ( BFP_Settings::is_on( 'test_mode' ) ) {
			return;
		}

		if ( 'otp' === $result['action'] ) {
			$errors->add( 'bfp_otp_required', self::otp_message() );
			return;
		}

		$errors->add( 'bfp_blocked', self::block_message() );
	}

	/** Store API (block checkout) equivalent. */
	public static function validate_store_api( $order, $request ) {
		if ( ! BFP_Settings::is_on( 'enabled' ) || ! class_exists( '\Automattic\WooCommerce\StoreApi\Exceptions\RouteException' ) ) {
			return;
		}

		$ctx = array(
			'ip'       => BFP_Utils::get_ip(),
			'phone'    => $order->get_billing_phone(),
			'email'    => $order->get_billing_email(),
			'name'     => trim( $order->get_billing_first_name() . ' ' . $order->get_billing_last_name() ),
			'device'   => (string) $request->get_param( 'bfp_device' ),
			'honeypot' => (string) $request->get_param( self::HONEYPOT ),
		);

		$result = BFP_Checks::evaluate( $ctx );
		if ( 'allow' === $result['action'] ) {
			return;
		}
		if ( 'otp' === $result['action'] && BFP_Otp::is_verified( $ctx['phone'] ) ) {
			return;
		}

		BFP_Checks::record_block( $result, $order->get_id(), array( 'source' => 'store-api' ) );
		BFP_Alerts::maybe_notify();

		if ( BFP_Settings::is_on( 'test_mode' ) ) {
			return;
		}

		throw new \Automattic\WooCommerce\StoreApi\Exceptions\RouteException(
			'bfp_blocked',
			wp_strip_all_tags( 'otp' === $result['action'] ? self::otp_message() : self::block_message() ),
			403
		);
	}

	/** Record the attempt once an order actually exists, and stamp the risk data. */
	public static function on_order_created( $order_id, $posted_data, $order ) {
		if ( ! BFP_Settings::is_on( 'enabled' ) ) {
			return;
		}
		$ctx    = self::context_from_post( is_array( $posted_data ) ? $posted_data : array() );
		$result = BFP_Checks::evaluate( $ctx );

		BFP_Checks::record_attempt( $result['ctx'], $result['action'], $order_id );

		if ( is_a( $order, 'WC_Order' ) ) {
			$order->update_meta_data( '_bfp_risk_score', (int) $result['score'] );
			$order->update_meta_data( '_bfp_risk_reasons', $result['reasons'] );
			$order->update_meta_data( '_bfp_ip', $ctx['ip'] );
			$order->update_meta_data( '_bfp_device', $result['ctx']['device'] );
			$order->save();

			// The courier layer already paid for this lookup — keep it on the
			// order so the Success Ratio column does not re-query the API.
			if ( ! empty( $result['courier'] ) ) {
				BFP_Courier::store( $order, $result['courier'] );
			}

			if ( $result['score'] > 0 ) {
				$order->add_order_note( sprintf(
					/* translators: 1: score, 2: reasons */
					__( 'Fraud risk score: %1$d. %2$s', 'bizscal-fraud' ),
					(int) $result['score'],
					implode( ' ', $result['reasons'] )
				) );
			}
		}
	}

	public static function order_risk_panel( $order ) {
		$score = $order->get_meta( '_bfp_risk_score' );
		if ( '' === $score ) {
			return;
		}
		$reasons = (array) $order->get_meta( '_bfp_risk_reasons' );
		$class   = $score >= (int) BFP_Settings::get( 'block_threshold', 50 ) ? 'bfp-risk-high' : ( $score > 0 ? 'bfp-risk-mid' : 'bfp-risk-low' );
		echo '<div class="bfp-order-risk ' . esc_attr( $class ) . '">';
		echo '<h4>' . esc_html__( 'Fraud risk', 'bizscal-fraud' ) . ': ' . esc_html( $score ) . '</h4>';
		if ( $reasons ) {
			echo '<ul><li>' . implode( '</li><li>', array_map( 'esc_html', $reasons ) ) . '</li></ul>';
		}
		echo '<p>' . esc_html__( 'IP', 'bizscal-fraud' ) . ': ' . esc_html( $order->get_meta( '_bfp_ip' ) ) . '</p>';
		echo '</div>';
	}

	public static function block_message() {
		$bn    = BFP_Utils::is_bn();
		$title = BFP_Settings::get( $bn ? 'block_title_bn' : 'block_title_en' );
		$desc  = BFP_Settings::get( $bn ? 'block_desc_bn' : 'block_desc_en' );
		if ( '' === trim( (string) $title ) ) {
			$title = BFP_Settings::get( 'block_title_en' );
		}
		if ( '' === trim( (string) $desc ) ) {
			$desc = BFP_Settings::get( 'block_desc_en' );
		}
		return '<span class="bfp-block-title">' . esc_html( $title ) . '</span><br /><span class="bfp-block-desc">' . esc_html( $desc ) . '</span>';
	}

	public static function otp_message() {
		return esc_html__( 'For your security we need to verify your phone number. Please request a code and enter it below.', 'bizscal-fraud' );
	}
}

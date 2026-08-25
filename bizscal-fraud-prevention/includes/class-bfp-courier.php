<?php
if ( ! defined( 'ABSPATH' ) ) { exit; }

/**
 * Courier delivery history (bdcourier.com).
 *
 * Adds a Success Ratio column to the orders list, an on-demand lookup for
 * rows that have not been checked yet, and a phone search screen.
 */
class BFP_Courier {

	const COLUMN    = 'bfp_courier_ratio';
	const META      = '_bfp_courier';
	const AJAX      = 'bfp_courier_check';

	public static function init() {
		// Legacy post-table orders screen.
		add_filter( 'manage_edit-shop_order_columns', array( __CLASS__, 'add_column' ), 20 );
		add_action( 'manage_shop_order_posts_custom_column', array( __CLASS__, 'render_legacy_column' ), 20, 2 );

		// HPOS orders screen.
		add_filter( 'manage_woocommerce_page_wc-orders_columns', array( __CLASS__, 'add_column' ), 20 );
		add_action( 'manage_woocommerce_page_wc-orders_custom_column', array( __CLASS__, 'render_column' ), 20, 2 );

		add_action( 'admin_enqueue_scripts', array( __CLASS__, 'assets' ) );
		add_action( 'wp_ajax_' . self::AJAX, array( __CLASS__, 'ajax_check' ) );

		// Order detail panel.
		add_action( 'woocommerce_admin_order_data_after_billing_address', array( __CLASS__, 'order_panel' ), 30 );
	}

	/* --------------------------------------------------------------- column */

	/** Insert Success Ratio just before the order status column. */
	public static function add_column( $columns ) {
		if ( ! is_array( $columns ) || isset( $columns[ self::COLUMN ] ) ) {
			return $columns;
		}
		$out = array();
		foreach ( $columns as $key => $label ) {
			if ( 'order_status' === $key ) {
				$out[ self::COLUMN ] = __( 'Success Ratio', 'bizscal-fraud' );
			}
			$out[ $key ] = $label;
		}
		if ( ! isset( $out[ self::COLUMN ] ) ) {
			$out[ self::COLUMN ] = __( 'Success Ratio', 'bizscal-fraud' );
		}
		return $out;
	}

	public static function render_legacy_column( $column, $post_id ) {
		if ( self::COLUMN !== $column ) {
			return;
		}
		$order = wc_get_order( $post_id );
		if ( $order ) {
			self::render_column( $column, $order );
		}
	}

	public static function render_column( $column, $order ) {
		if ( self::COLUMN !== $column ) {
			return;
		}
		if ( ! is_a( $order, 'WC_Order' ) ) {
			$order = wc_get_order( $order );
		}
		if ( ! $order ) {
			return;
		}

		$phone = BFP_Utils::normalize_phone( $order->get_billing_phone() );
		if ( '' === $phone ) {
			echo '<span class="bfp-ratio bfp-ratio-none">&mdash;</span>';
			return;
		}

		$data = self::stored( $order );
		echo '<span class="bfp-ratio-cell" data-order="' . esc_attr( $order->get_id() ) . '">';
		if ( $data ) {
			echo self::badge( $data ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped -- built escaped below.
		} else {
			echo '<button type="button" class="button button-small bfp-ratio-check">' . esc_html__( 'Check', 'bizscal-fraud' ) . '</button>';
		}
		echo '</span>';
	}

	/**
	 * Badge markup. Everything interpolated here is numeric or escaped.
	 *
	 * @param array $data Result from BFP_Checks::courier_history().
	 */
	public static function badge( $data ) {
		$rate  = isset( $data['rate'] ) ? (float) $data['rate'] : 0;
		$total = isset( $data['total'] ) ? (int) $data['total'] : 0;

		if ( $total < 1 ) {
			return '<span class="bfp-ratio bfp-ratio-none" title="' . esc_attr__( 'No courier history found.', 'bizscal-fraud' ) . '">&mdash;</span>';
		}

		$class = 'bfp-ratio-bad';
		if ( $rate >= 80 ) {
			$class = 'bfp-ratio-good';
		} elseif ( $rate >= 50 ) {
			$class = 'bfp-ratio-mid';
		}

		$title = sprintf(
			/* translators: 1: delivered parcels, 2: total parcels, 3: cancelled parcels */
			__( '%1$d of %2$d parcels delivered, %3$d cancelled.', 'bizscal-fraud' ),
			isset( $data['success'] ) ? (int) $data['success'] : 0,
			$total,
			isset( $data['cancelled'] ) ? (int) $data['cancelled'] : 0
		);

		return sprintf(
			'<span class="bfp-ratio %1$s" title="%2$s">%3$s%%</span>',
			esc_attr( $class ),
			esc_attr( $title ),
			esc_html( self::format_rate( $rate ) )
		);
	}

	/** Whole numbers stay whole; 66.67 keeps its decimals. */
	public static function format_rate( $rate ) {
		$rate = (float) $rate;
		return ( floor( $rate ) === $rate ) ? (string) (int) $rate : number_format_i18n( $rate, 2 );
	}

	/* ----------------------------------------------------------------- data */

	/** Cached result stored on the order, if any. */
	public static function stored( $order ) {
		$raw = $order->get_meta( self::META );
		return is_array( $raw ) && isset( $raw['total'] ) ? $raw : null;
	}

	/** Persist a lookup on the order so the column stays instant. */
	public static function store( $order, $data ) {
		if ( ! is_a( $order, 'WC_Order' ) || ! is_array( $data ) || ! isset( $data['total'] ) ) {
			return;
		}
		$order->update_meta_data( self::META, array(
			'total'      => (int) $data['total'],
			'success'    => isset( $data['success'] ) ? (int) $data['success'] : 0,
			'cancelled'  => isset( $data['cancelled'] ) ? (int) $data['cancelled'] : 0,
			'rate'       => isset( $data['rate'] ) ? (float) $data['rate'] : 0,
			'couriers'   => isset( $data['couriers'] ) ? (array) $data['couriers'] : array(),
			'checked_at' => isset( $data['checked_at'] ) ? $data['checked_at'] : BFP_Utils::now(),
		) );
		$order->save();
	}

	/** Look the order's phone up and cache the answer on the order. */
	public static function for_order( $order, $force = false ) {
		if ( ! is_a( $order, 'WC_Order' ) ) {
			return new WP_Error( 'bfp_courier_no_order', __( 'Order not found.', 'bizscal-fraud' ) );
		}
		if ( ! $force ) {
			$stored = self::stored( $order );
			if ( $stored ) {
				return $stored;
			}
		}
		$data = BFP_Checks::courier_history( $order->get_billing_phone(), $force );
		if ( is_wp_error( $data ) ) {
			return $data;
		}
		self::store( $order, $data );
		return $data;
	}

	/* ----------------------------------------------------------------- ajax */

	public static function ajax_check() {
		if ( ! current_user_can( BFP_Admin::CAP ) ) {
			wp_send_json_error( array( 'message' => __( 'Not allowed.', 'bizscal-fraud' ) ), 403 );
		}
		check_ajax_referer( 'bfp_courier', 'nonce' );

		$order_id = isset( $_POST['order_id'] ) ? absint( wp_unslash( $_POST['order_id'] ) ) : 0;
		$order    = $order_id ? wc_get_order( $order_id ) : null;
		if ( ! $order ) {
			wp_send_json_error( array( 'message' => __( 'Order not found.', 'bizscal-fraud' ) ), 404 );
		}

		$data = self::for_order( $order, ! empty( $_POST['force'] ) );
		if ( is_wp_error( $data ) ) {
			wp_send_json_error( array( 'message' => $data->get_error_message() ), 200 );
		}
		wp_send_json_success( array( 'html' => self::badge( $data ) ) );
	}

	/* --------------------------------------------------------------- assets */

	public static function assets( $hook ) {
		$screen = function_exists( 'get_current_screen' ) ? get_current_screen() : null;
		$id     = $screen ? $screen->id : '';
		$is_orders = in_array( $id, array( 'edit-shop_order', 'woocommerce_page_wc-orders' ), true );
		$is_order  = in_array( $id, array( 'shop_order', 'woocommerce_page_wc-orders' ), true );

		if ( ! $is_orders && ! $is_order && false === strpos( (string) $hook, BFP_Admin::PAGE ) ) {
			return;
		}

		wp_enqueue_style( 'bfp-admin', BFP_URL . 'assets/admin.css', array(), BFP_VERSION );

		if ( ! $is_orders ) {
			return;
		}

		wp_enqueue_script( 'bfp-courier', BFP_URL . 'assets/courier.js', array( 'jquery' ), BFP_VERSION, true );
		wp_localize_script( 'bfp-courier', 'BFP_COURIER', array(
			'ajaxUrl' => admin_url( 'admin-ajax.php' ),
			'action'  => self::AJAX,
			'nonce'   => wp_create_nonce( 'bfp_courier' ),
			'i18n'    => array(
				'checking' => __( 'Checking…', 'bizscal-fraud' ),
				'failed'   => __( 'Failed', 'bizscal-fraud' ),
			),
		) );
	}

	/* ---------------------------------------------------------- order panel */

	public static function order_panel( $order ) {
		$phone = BFP_Utils::normalize_phone( $order->get_billing_phone() );
		if ( '' === $phone ) {
			return;
		}
		$data = self::stored( $order );
		echo '<div class="bfp-courier-panel">';
		echo '<h4>' . esc_html__( 'Courier history', 'bizscal-fraud' ) . '</h4>';
		if ( $data ) {
			echo '<p>' . self::badge( $data ) . ' '; // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
			printf(
				/* translators: 1: delivered, 2: total */
				esc_html__( '%1$d of %2$d parcels delivered', 'bizscal-fraud' ),
				(int) $data['success'],
				(int) $data['total']
			);
			echo '</p>';
			echo self::breakdown_table( isset( $data['couriers'] ) ? $data['couriers'] : array() ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped
		} else {
			echo '<p class="bfp-hint">' . esc_html__( 'Not checked yet.', 'bizscal-fraud' ) . '</p>';
		}
		$url = add_query_arg(
			array( 'page' => BFP_Admin::PAGE, 'tab' => 'courier', 'bfp_phone' => $phone ),
			admin_url( 'admin.php' )
		);
		echo '<p><a class="button button-small" href="' . esc_url( $url ) . '">' . esc_html__( 'Open courier check', 'bizscal-fraud' ) . '</a></p>';
		echo '</div>';
	}

	/** Per-courier table shared by the order panel and the search tab. */
	public static function breakdown_table( $couriers ) {
		$couriers = is_array( $couriers ) ? $couriers : array();
		if ( ! $couriers ) {
			return '';
		}

		$html  = '<table class="bfp-courier-table widefat striped"><thead><tr>';
		$html .= '<th>' . esc_html__( 'Courier', 'bizscal-fraud' ) . '</th>';
		$html .= '<th>' . esc_html__( 'Total', 'bizscal-fraud' ) . '</th>';
		$html .= '<th>' . esc_html__( 'Delivered', 'bizscal-fraud' ) . '</th>';
		$html .= '<th>' . esc_html__( 'Cancelled', 'bizscal-fraud' ) . '</th>';
		$html .= '<th>' . esc_html__( 'Ratio', 'bizscal-fraud' ) . '</th>';
		$html .= '</tr></thead><tbody>';

		foreach ( $couriers as $courier ) {
			$html .= '<tr>';
			$html .= '<td class="bfp-courier-name">';
			if ( ! empty( $courier['logo'] ) ) {
				$html .= '<img src="' . esc_url( $courier['logo'] ) . '" alt="" width="20" height="20" /> ';
			}
			$html .= esc_html( $courier['name'] ) . '</td>';
			$html .= '<td>' . (int) $courier['total'] . '</td>';
			$html .= '<td>' . (int) $courier['success'] . '</td>';
			$html .= '<td>' . (int) $courier['cancelled'] . '</td>';
			$html .= '<td>' . self::badge( $courier ) . '</td>';
			$html .= '</tr>';
		}

		return $html . '</tbody></table>';
	}
}

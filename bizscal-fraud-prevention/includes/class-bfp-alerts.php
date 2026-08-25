<?php
if ( ! defined( 'ABSPATH' ) ) { exit; }

class BFP_Alerts {

	/**
	 * Email the shop when the number of blocks in the current hour crosses the
	 * configured threshold. One mail per hour, not one per block.
	 */
	public static function maybe_notify() {
		if ( ! BFP_Settings::is_on( 'email_alerts' ) ) {
			return;
		}

		$threshold = (int) BFP_Settings::get( 'alert_threshold', 10 );
		if ( $threshold < 1 ) {
			return;
		}

		global $wpdb;
		$table = BFP_DB::table( 'blocked' );
		$count = (int) $wpdb->get_var( $wpdb->prepare( "SELECT COUNT(*) FROM $table WHERE created_at >= %s", BFP_Utils::ago( HOUR_IN_SECONDS ) ) );

		if ( $count < $threshold ) {
			return;
		}

		$sent_key = 'bfp_alert_sent';
		if ( get_transient( $sent_key ) ) {
			return;
		}

		$to = BFP_Settings::get( 'alert_email', '' );
		if ( ! is_email( $to ) ) {
			$to = get_option( 'admin_email' );
		}

		$subject = sprintf(
			/* translators: 1: site name, 2: block count */
			__( '[%1$s] Fraud alert: %2$d orders blocked in the last hour', 'bizscal-fraud' ),
			wp_specialchars_decode( get_bloginfo( 'name' ), ENT_QUOTES ),
			$count
		);

		$rows = $wpdb->get_results( $wpdb->prepare( "SELECT * FROM $table WHERE created_at >= %s ORDER BY id DESC LIMIT 10", BFP_Utils::ago( HOUR_IN_SECONDS ) ) );

		$lines = array(
			sprintf( __( '%d blocked attempts in the last hour (threshold: %d).', 'bizscal-fraud' ), $count, $threshold ),
			'',
			__( 'Most recent:', 'bizscal-fraud' ),
		);
		foreach ( (array) $rows as $row ) {
			$reasons = BFP_Utils::json_decode( $row->reasons );
			$lines[] = sprintf(
				'- %s | %s | %s | risk %d | %s',
				$row->created_at,
				$row->phone ? $row->phone : '-',
				$row->ip,
				(int) $row->risk_score,
				implode( '; ', $reasons )
			);
		}
		$lines[] = '';
		$lines[] = admin_url( 'admin.php?page=bizscal-fraud&tab=blocked' );

		wp_mail( $to, $subject, implode( "\n", $lines ) );
		set_transient( $sent_key, 1, HOUR_IN_SECONDS );

		BFP_Log::add( 'alert_sent', sprintf( 'Alert email sent to %s (%d blocks)', $to, $count ) );
	}
}

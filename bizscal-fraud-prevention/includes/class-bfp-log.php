<?php
if ( ! defined( 'ABSPATH' ) ) { exit; }

class BFP_Log {

	public static function add( $event, $message = '', $context = array(), $level = 'info' ) {
		global $wpdb;
		$wpdb->insert(
			BFP_DB::table( 'logs' ),
			array(
				'created_at' => BFP_Utils::now(),
				'level'      => sanitize_key( $level ),
				'event'      => sanitize_key( $event ),
				'message'    => wp_strip_all_tags( (string) $message ),
				'ip'         => isset( $context['ip'] ) ? $context['ip'] : BFP_Utils::get_ip(),
				'phone'      => isset( $context['phone'] ) ? $context['phone'] : '',
				'order_id'   => isset( $context['order_id'] ) ? (int) $context['order_id'] : 0,
				'user_id'    => get_current_user_id(),
				'context'    => wp_json_encode( $context ),
			),
			array( '%s', '%s', '%s', '%s', '%s', '%s', '%d', '%d', '%s' )
		);
	}

	public static function query( $args = array() ) {
		global $wpdb;
		$args  = wp_parse_args( $args, array( 'event' => '', 'level' => '', 'search' => '', 'per_page' => 30, 'page' => 1 ) );
		$table = BFP_DB::table( 'logs' );

		$where = array( '1=1' );
		$prep  = array();
		if ( $args['event'] ) {
			$where[] = 'event = %s';
			$prep[]  = $args['event'];
		}
		if ( $args['level'] ) {
			$where[] = 'level = %s';
			$prep[]  = $args['level'];
		}
		if ( $args['search'] ) {
			$where[] = '(message LIKE %s OR ip LIKE %s OR phone LIKE %s)';
			$like    = '%' . $wpdb->esc_like( $args['search'] ) . '%';
			$prep    = array_merge( $prep, array( $like, $like, $like ) );
		}
		$sql_where = implode( ' AND ', $where );

		$count_sql = "SELECT COUNT(*) FROM $table WHERE $sql_where";
		$total     = (int) ( $prep ? $wpdb->get_var( $wpdb->prepare( $count_sql, $prep ) ) : $wpdb->get_var( $count_sql ) );

		$per  = max( 1, (int) $args['per_page'] );
		$off  = ( max( 1, (int) $args['page'] ) - 1 ) * $per;
		$rows = $wpdb->get_results( $wpdb->prepare( "SELECT * FROM $table WHERE $sql_where ORDER BY id DESC LIMIT %d OFFSET %d", array_merge( $prep, array( $per, $off ) ) ) );

		return array( 'rows' => $rows ? $rows : array(), 'total' => $total );
	}

	public static function events() {
		global $wpdb;
		$table = BFP_DB::table( 'logs' );
		$rows  = $wpdb->get_col( "SELECT DISTINCT event FROM $table ORDER BY event ASC" );
		return $rows ? $rows : array();
	}

	public static function clear() {
		global $wpdb;
		$table = BFP_DB::table( 'logs' );
		$wpdb->query( "TRUNCATE TABLE $table" );
	}
}

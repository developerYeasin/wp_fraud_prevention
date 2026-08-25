<?php
if ( ! defined( 'ABSPATH' ) ) { exit; }

class BFP_Lists {

	public static function types() {
		return array(
			'phone'  => __( 'Phone', 'bizscal-fraud' ),
			'ip'     => __( 'IP address', 'bizscal-fraud' ),
			'device' => __( 'Device', 'bizscal-fraud' ),
			'email'  => __( 'Email', 'bizscal-fraud' ),
		);
	}

	public static function add( $list_type, $value_type, $value, $note = '', $source = 'manual', $expires_at = null ) {
		global $wpdb;

		$list_type  = 'allow' === $list_type ? 'allow' : 'block';
		$value_type = array_key_exists( $value_type, self::types() ) ? $value_type : 'phone';
		$value      = 'phone' === $value_type ? BFP_Utils::normalize_phone( $value ) : sanitize_text_field( $value );

		if ( '' === $value ) {
			return new WP_Error( 'bfp_empty_value', __( 'Value is required.', 'bizscal-fraud' ) );
		}

		if ( null === $expires_at ) {
			$days = (int) BFP_Settings::get( 'auto_unblock_days', 0 );
			if ( 'block' === $list_type && $days > 0 ) {
				$expires_at = gmdate( 'Y-m-d H:i:s', time() + ( $days * DAY_IN_SECONDS ) );
			}
		}

		$table = BFP_DB::table( 'lists' );
		$wpdb->query(
			$wpdb->prepare(
				"INSERT INTO $table (created_at, list_type, value_type, value, note, source, expires_at, created_by)
				 VALUES (%s, %s, %s, %s, %s, %s, %s, %d)
				 ON DUPLICATE KEY UPDATE note = VALUES(note), source = VALUES(source), expires_at = VALUES(expires_at)",
				BFP_Utils::now(), $list_type, $value_type, $value,
				sanitize_textarea_field( $note ), sanitize_key( $source ), $expires_at, get_current_user_id()
			)
		);

		BFP_Log::add( 'list_add', sprintf( '%s list: %s = %s', $list_type, $value_type, $value ), array( 'note' => $note, 'source' => $source ) );

		return true;
	}

	public static function remove( $id ) {
		global $wpdb;
		$table = BFP_DB::table( 'lists' );
		$row   = $wpdb->get_row( $wpdb->prepare( "SELECT * FROM $table WHERE id = %d", (int) $id ) );
		if ( ! $row ) {
			return false;
		}
		$wpdb->delete( $table, array( 'id' => (int) $id ), array( '%d' ) );
		BFP_Log::add( 'list_remove', sprintf( 'Removed %s from %s list', $row->value, $row->list_type ) );
		return true;
	}

	/** @return string|false 'allow', 'block' or false. */
	public static function lookup( $value_type, $value ) {
		global $wpdb;
		$value = 'phone' === $value_type ? BFP_Utils::normalize_phone( $value ) : $value;
		if ( '' === $value ) {
			return false;
		}
		$table = BFP_DB::table( 'lists' );
		$row   = $wpdb->get_row(
			$wpdb->prepare(
				"SELECT list_type FROM $table
				 WHERE value_type = %s AND value = %s
				 AND (expires_at IS NULL OR expires_at > %s)
				 ORDER BY FIELD(list_type, 'allow', 'block') LIMIT 1",
				$value_type, $value, BFP_Utils::now()
			)
		);
		return $row ? $row->list_type : false;
	}

	public static function query( $args = array() ) {
		global $wpdb;
		$args  = wp_parse_args( $args, array( 'list_type' => '', 'value_type' => '', 'search' => '', 'per_page' => 20, 'page' => 1 ) );
		$table = BFP_DB::table( 'lists' );

		$where = array( '1=1' );
		$prep  = array();
		if ( $args['list_type'] ) {
			$where[] = 'list_type = %s';
			$prep[]  = $args['list_type'];
		}
		if ( $args['value_type'] ) {
			$where[] = 'value_type = %s';
			$prep[]  = $args['value_type'];
		}
		if ( $args['search'] ) {
			$where[] = '(value LIKE %s OR note LIKE %s)';
			$like    = '%' . $wpdb->esc_like( $args['search'] ) . '%';
			$prep[]  = $like;
			$prep[]  = $like;
		}
		$sql_where = implode( ' AND ', $where );

		$count_sql = "SELECT COUNT(*) FROM $table WHERE $sql_where";
		$total     = (int) ( $prep ? $wpdb->get_var( $wpdb->prepare( $count_sql, $prep ) ) : $wpdb->get_var( $count_sql ) );

		$per  = max( 1, (int) $args['per_page'] );
		$off  = ( max( 1, (int) $args['page'] ) - 1 ) * $per;
		$rows = $wpdb->get_results( $wpdb->prepare( "SELECT * FROM $table WHERE $sql_where ORDER BY id DESC LIMIT %d OFFSET %d", array_merge( $prep, array( $per, $off ) ) ) );

		return array( 'rows' => $rows ? $rows : array(), 'total' => $total );
	}

	/** Drop expired manual block entries — the "auto-unblock after N days" setting. */
	public static function auto_unblock() {
		global $wpdb;
		$table   = BFP_DB::table( 'lists' );
		$deleted = $wpdb->query( $wpdb->prepare( "DELETE FROM $table WHERE list_type = 'block' AND expires_at IS NOT NULL AND expires_at <= %s", BFP_Utils::now() ) );
		if ( $deleted ) {
			BFP_Log::add( 'auto_unblock', sprintf( 'Auto-unblocked %d expired entries', $deleted ) );
		}
	}
}

<?php
if ( ! defined( 'ABSPATH' ) ) { exit; }

class BFP_DB {

	// 1.0.1 — shortened lists.value so the 3-column unique key fits the
	// 767-byte InnoDB index limit on older MySQL.
	// 1.0.2 — added the capi table for confirmation-gated Purchase events.
	const DB_VERSION = '1.0.2';

	public static function table( $name ) {
		global $wpdb;
		return $wpdb->prefix . 'bfp_' . $name;
	}

	public static function install() {
		global $wpdb;
		require_once ABSPATH . 'wp-admin/includes/upgrade.php';
		$charset = $wpdb->get_charset_collate();

		$attempts = self::table( 'attempts' );
		$blocked  = self::table( 'blocked' );
		$lists    = self::table( 'lists' );
		$logs     = self::table( 'logs' );

		dbDelta( "CREATE TABLE $attempts (
			id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
			created_at DATETIME NOT NULL,
			ip VARCHAR(45) NOT NULL DEFAULT '',
			phone VARCHAR(32) NOT NULL DEFAULT '',
			device VARCHAR(64) NOT NULL DEFAULT '',
			email VARCHAR(191) NOT NULL DEFAULT '',
			order_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
			outcome VARCHAR(20) NOT NULL DEFAULT 'allowed',
			PRIMARY KEY (id),
			KEY ip_time (ip, created_at),
			KEY phone_time (phone, created_at),
			KEY device_time (device, created_at)
		) $charset;" );

		dbDelta( "CREATE TABLE $blocked (
			id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
			created_at DATETIME NOT NULL,
			ip VARCHAR(45) NOT NULL DEFAULT '',
			phone VARCHAR(32) NOT NULL DEFAULT '',
			device VARCHAR(64) NOT NULL DEFAULT '',
			email VARCHAR(191) NOT NULL DEFAULT '',
			name VARCHAR(191) NOT NULL DEFAULT '',
			order_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
			risk_score INT NOT NULL DEFAULT 0,
			action VARCHAR(20) NOT NULL DEFAULT 'blocked',
			test_mode TINYINT(1) NOT NULL DEFAULT 0,
			reasons LONGTEXT NULL,
			payload LONGTEXT NULL,
			status VARCHAR(20) NOT NULL DEFAULT 'open',
			PRIMARY KEY (id),
			KEY created_at (created_at),
			KEY phone (phone),
			KEY ip (ip),
			KEY status (status)
		) $charset;" );

		dbDelta( "CREATE TABLE $lists (
			id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
			created_at DATETIME NOT NULL,
			list_type VARCHAR(10) NOT NULL DEFAULT 'block',
			value_type VARCHAR(20) NOT NULL DEFAULT 'phone',
			value VARCHAR(120) NOT NULL DEFAULT '',
			note TEXT NULL,
			source VARCHAR(20) NOT NULL DEFAULT 'manual',
			expires_at DATETIME NULL,
			created_by BIGINT UNSIGNED NOT NULL DEFAULT 0,
			PRIMARY KEY (id),
			UNIQUE KEY uniq_entry (list_type, value_type, value),
			KEY lookup (value_type, value)
		) $charset;" );

		dbDelta( "CREATE TABLE $logs (
			id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
			created_at DATETIME NOT NULL,
			level VARCHAR(20) NOT NULL DEFAULT 'info',
			event VARCHAR(50) NOT NULL DEFAULT '',
			message TEXT NULL,
			ip VARCHAR(45) NOT NULL DEFAULT '',
			phone VARCHAR(32) NOT NULL DEFAULT '',
			order_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
			user_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
			context LONGTEXT NULL,
			PRIMARY KEY (id),
			KEY created_at (created_at),
			KEY event (event)
		) $charset;" );

		$capi = self::table( 'capi' );

		// One row per order. Populated at checkout with status 'pending'; the
		// Purchase event is only sent once the order is confirmed.
		dbDelta( "CREATE TABLE $capi (
			id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT,
			order_id BIGINT UNSIGNED NOT NULL DEFAULT 0,
			created_at DATETIME NOT NULL,
			updated_at DATETIME NOT NULL,
			status VARCHAR(20) NOT NULL DEFAULT 'pending',
			event_id VARCHAR(100) NOT NULL DEFAULT '',
			fbp VARCHAR(191) NOT NULL DEFAULT '',
			fbc VARCHAR(191) NOT NULL DEFAULT '',
			client_ip VARCHAR(45) NOT NULL DEFAULT '',
			user_agent VARCHAR(255) NOT NULL DEFAULT '',
			em_hash CHAR(64) NOT NULL DEFAULT '',
			ph_hash CHAR(64) NOT NULL DEFAULT '',
			fn_hash CHAR(64) NOT NULL DEFAULT '',
			ln_hash CHAR(64) NOT NULL DEFAULT '',
			country_hash CHAR(64) NOT NULL DEFAULT '',
			value DECIMAL(18,4) NOT NULL DEFAULT 0,
			currency VARCHAR(10) NOT NULL DEFAULT '',
			contents LONGTEXT NULL,
			attempts INT NOT NULL DEFAULT 0,
			last_error TEXT NULL,
			next_attempt_at DATETIME NULL,
			sent_at DATETIME NULL,
			PRIMARY KEY (id),
			UNIQUE KEY order_id (order_id),
			KEY status (status),
			KEY retry_queue (status, next_attempt_at)
		) $charset;" );

		update_option( 'bfp_db_version', self::DB_VERSION );
	}

	public static function maybe_upgrade() {
		if ( get_option( 'bfp_db_version' ) !== self::DB_VERSION ) {
			self::install();
		}
	}

	/** Delete data older than the retention window. */
	public static function cleanup() {
		global $wpdb;
		$days = (int) BFP_Settings::get( 'retention_days', 90 );
		if ( $days < 1 ) {
			return;
		}
		$cut = gmdate( 'Y-m-d H:i:s', time() - ( $days * DAY_IN_SECONDS ) );
		foreach ( array( 'attempts', 'blocked', 'logs' ) as $t ) {
			$table = self::table( $t );
			$wpdb->query( $wpdb->prepare( "DELETE FROM $table WHERE created_at < %s", $cut ) );
		}
		// Only settled CAPI rows expire — a pending one is still waiting on a
		// confirmation call and must outlive the log retention window.
		$capi = self::table( 'capi' );
		$wpdb->query( $wpdb->prepare(
			"DELETE FROM $capi WHERE created_at < %s AND status IN ( 'sent', 'cancelled', 'failed' )",
			$cut
		) );

		// Attempts only matter for short windows; keep them tight.
		$attempts = self::table( 'attempts' );
		$wpdb->query( $wpdb->prepare( "DELETE FROM $attempts WHERE created_at < %s", gmdate( 'Y-m-d H:i:s', time() - ( 7 * DAY_IN_SECONDS ) ) ) );
	}
}

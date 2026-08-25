<?php
if ( ! defined( 'WP_UNINSTALL_PLUGIN' ) ) {
	exit;
}

global $wpdb;

delete_option( 'bfp_settings' );
delete_option( 'bfp_db_version' );

foreach ( array( 'attempts', 'blocked', 'lists', 'logs', 'capi' ) as $suffix ) {
	$table = $wpdb->prefix . 'bfp_' . $suffix;
	$wpdb->query( "DROP TABLE IF EXISTS $table" );
}

$wpdb->query( "DELETE FROM {$wpdb->options} WHERE option_name LIKE '_transient_bfp\_%' OR option_name LIKE '_transient_timeout_bfp\_%'" );

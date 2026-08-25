/* global jQuery, BFP_COURIER */
( function ( $ ) {
	'use strict';

	$( document ).on( 'click', '.bfp-ratio-check', function ( e ) {
		e.preventDefault();

		var $button = $( this );
		var $cell   = $button.closest( '.bfp-ratio-cell' );
		var orderId = $cell.data( 'order' );

		if ( $button.prop( 'disabled' ) ) {
			return;
		}
		$button.prop( 'disabled', true ).text( BFP_COURIER.i18n.checking );

		$.post( BFP_COURIER.ajaxUrl, {
			action: BFP_COURIER.action,
			nonce: BFP_COURIER.nonce,
			order_id: orderId
		} ).done( function ( response ) {
			if ( response && response.success && response.data.html ) {
				$cell.html( response.data.html );
				return;
			}
			var message = response && response.data && response.data.message
				? response.data.message
				: BFP_COURIER.i18n.failed;
			$cell.html( $( '<span class="bfp-ratio bfp-ratio-bad"></span>' ).attr( 'title', message ).text( BFP_COURIER.i18n.failed ) );
		} ).fail( function () {
			$button.prop( 'disabled', false ).text( BFP_COURIER.i18n.failed );
		} );
	} );
} )( jQuery );

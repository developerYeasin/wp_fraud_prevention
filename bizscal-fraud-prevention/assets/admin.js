( function ( $ ) {
	'use strict';

	$( function () {
		// Live value next to each weight slider.
		$( '.bfp-range' ).on( 'input change', function () {
			var out = document.getElementById( this.dataset.output );
			if ( out ) {
				out.textContent = this.value;
			}
		} );

		$( '.bfp-confirm' ).on( 'click', function ( e ) {
			if ( ! window.confirm( BFP_ADMIN.confirm ) ) {
				e.preventDefault();
			}
		} );

		// Dashboard "Test a number" tool.
		$( '#bfp_test_run' ).on( 'click', function () {
			var $btn = $( this ),
				$out = $( '#bfp_test_out' );

			$btn.prop( 'disabled', true );
			$out.show().text( '…' );

			$.ajax( {
				url: BFP_ADMIN.restUrl,
				method: 'POST',
				beforeSend: function ( xhr ) {
					xhr.setRequestHeader( 'X-WP-Nonce', BFP_ADMIN.restNonce );
				},
				data: {
					phone: $( '#bfp_test_phone' ).val(),
					ip: $( '#bfp_test_ip' ).val()
				}
			} ).done( function ( res ) {
				$out.text( JSON.stringify( res, null, 2 ) );
			} ).fail( function ( xhr ) {
				$out.text( 'Error: ' + ( xhr.responseText || xhr.statusText ) );
			} ).always( function () {
				$btn.prop( 'disabled', false );
			} );
		} );
	} );
} )( jQuery );

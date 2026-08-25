( function ( $ ) {
	'use strict';

	/* Stable-ish device fingerprint: canvas + environment traits, hashed. */
	function fingerprint() {
		var parts = [
			navigator.userAgent,
			navigator.language,
			( navigator.languages || [] ).join( ',' ),
			screen.width + 'x' + screen.height + 'x' + screen.colorDepth,
			new Date().getTimezoneOffset(),
			navigator.hardwareConcurrency || 0,
			navigator.maxTouchPoints || 0,
			navigator.platform || ''
		];

		try {
			var canvas = document.createElement( 'canvas' );
			var ctx = canvas.getContext( '2d' );
			ctx.textBaseline = 'top';
			ctx.font = '14px Arial';
			ctx.fillStyle = '#f60';
			ctx.fillRect( 0, 0, 100, 20 );
			ctx.fillStyle = '#069';
			ctx.fillText( 'bfp-fp', 2, 2 );
			parts.push( canvas.toDataURL() );
		} catch ( e ) {
			parts.push( 'nocanvas' );
		}

		return hash( parts.join( '|' ) );
	}

	/* FNV-1a style 128-bit-ish hex digest — enough to group devices. */
	function hash( str ) {
		var h1 = 0x811c9dc5, h2 = 0x01000193, h3 = 0x9e3779b9, h4 = 0x85ebca6b;
		for ( var i = 0; i < str.length; i++ ) {
			var c = str.charCodeAt( i );
			h1 = ( h1 ^ c ) >>> 0; h1 = ( h1 * 16777619 ) >>> 0;
			h2 = ( h2 + c * ( i + 1 ) ) >>> 0; h2 = ( h2 ^ ( h2 << 5 ) ) >>> 0;
			h3 = ( h3 ^ ( c + i ) ) >>> 0; h3 = ( h3 * 2246822519 ) >>> 0;
			h4 = ( h4 + ( c << ( i % 8 ) ) ) >>> 0;
		}
		function hex( n ) { return ( '00000000' + ( n >>> 0 ).toString( 16 ) ).slice( -8 ); }
		return hex( h1 ) + hex( h2 ) + hex( h3 ) + hex( h4 );
	}

	function currentPhone() {
		return $( '#billing_phone, input[name="billing-phone"], input[name="phone"]' ).first().val() || '';
	}

	function setMessage( text, ok ) {
		$( '#bfp_otp_msg' ).text( text ).css( 'color', ok ? '#14532d' : '#b32d2e' );
	}

	$( function () {
		var fp = fingerprint();
		$( '#bfp_device' ).val( fp );
		document.cookie = 'bfp_did=' + fp + ';path=/;max-age=31536000;SameSite=Lax';

		// Re-apply after WooCommerce refreshes the checkout fragment.
		$( document.body ).on( 'updated_checkout', function () {
			$( '#bfp_device' ).val( fp );
		} );

		// Reveal the OTP box whenever the checkout reports our challenge.
		$( document.body ).on( 'checkout_error', function () {
			if ( ! BFP_FRONT.otpEnabled ) {
				return;
			}
			if ( $( '.woocommerce-error' ).text().indexOf( 'verify your phone' ) !== -1 ) {
				$( '#bfp-otp-box' ).show();
				$( 'html, body' ).animate( { scrollTop: $( '#bfp-otp-box' ).offset().top - 80 }, 300 );
			}
		} );

		$( document ).on( 'click', '#bfp_otp_send', function () {
			var phone = currentPhone();
			if ( ! phone ) {
				setMessage( BFP_FRONT.i18n.noPhone, false );
				return;
			}
			var $btn = $( this ).prop( 'disabled', true ).text( BFP_FRONT.i18n.sending );

			$.post( BFP_FRONT.ajaxUrl, {
				action: 'bfp_send_otp',
				nonce: BFP_FRONT.nonce,
				phone: phone
			} ).done( function ( res ) {
				setMessage( res.data.message, !! res.success );
			} ).fail( function () {
				setMessage( 'Could not send the code.', false );
			} ).always( function () {
				$btn.prop( 'disabled', false ).text( BFP_FRONT.i18n.sendCode );
			} );
		} );

		$( document ).on( 'click', '#bfp_otp_verify', function () {
			var $btn = $( this ).prop( 'disabled', true );

			$.post( BFP_FRONT.ajaxUrl, {
				action: 'bfp_verify_otp',
				nonce: BFP_FRONT.nonce,
				phone: currentPhone(),
				code: $( '#bfp_otp_input' ).val()
			} ).done( function ( res ) {
				setMessage( res.data.message, !! res.success );
				if ( res.success ) {
					$( '#place_order' ).trigger( 'click' );
				}
			} ).fail( function () {
				setMessage( 'Verification failed.', false );
			} ).always( function () {
				$btn.prop( 'disabled', false );
			} );
		} );
	} );
} )( jQuery );

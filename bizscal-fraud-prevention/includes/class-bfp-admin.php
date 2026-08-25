<?php
if ( ! defined( 'ABSPATH' ) ) { exit; }

class BFP_Admin {

	const PAGE  = 'bizscal-fraud';
	const CAP   = 'manage_woocommerce';

	public static function init() {
		add_action( 'admin_menu', array( __CLASS__, 'menu' ) );
		add_action( 'admin_init', array( __CLASS__, 'handle_actions' ) );
		add_action( 'admin_enqueue_scripts', array( __CLASS__, 'assets' ) );
	}

	public static function menu() {
		add_menu_page(
			__( 'Fraud Prevention', 'bizscal-fraud' ),
			__( 'Fraud Prevention', 'bizscal-fraud' ),
			self::CAP,
			self::PAGE,
			array( __CLASS__, 'render' ),
			'dashicons-shield-alt',
			56
		);
	}

	public static function assets( $hook ) {
		if ( false === strpos( (string) $hook, self::PAGE ) ) {
			return;
		}
		wp_enqueue_style( 'bfp-admin', BFP_URL . 'assets/admin.css', array(), BFP_VERSION );
		wp_enqueue_script( 'bfp-admin', BFP_URL . 'assets/admin.js', array( 'jquery' ), BFP_VERSION, true );
		wp_localize_script( 'bfp-admin', 'BFP_ADMIN', array(
			'restUrl'  => esc_url_raw( rest_url( BFP_Rest::NS . '/check' ) ),
			'restNonce'=> wp_create_nonce( 'wp_rest' ),
			'confirm'  => __( 'Are you sure?', 'bizscal-fraud' ),
		) );
	}

	protected static function tabs() {
		return array(
			'settings'  => __( 'Settings', 'bizscal-fraud' ),
			'dashboard' => __( 'Dashboard', 'bizscal-fraud' ),
			'blocked'   => __( 'Blocked Orders', 'bizscal-fraud' ),
			'lists'     => __( 'Block / Allow Lists', 'bizscal-fraud' ),
			'courier'   => __( 'Courier Check', 'bizscal-fraud' ),
			'log'       => __( 'Activity Log', 'bizscal-fraud' ),
		);
	}

	protected static function current_tab() {
		$tab = isset( $_GET['tab'] ) ? sanitize_key( wp_unslash( $_GET['tab'] ) ) : 'settings';
		return array_key_exists( $tab, self::tabs() ) ? $tab : 'settings';
	}

	protected static function url( $tab, $extra = array() ) {
		return add_query_arg( array_merge( array( 'page' => self::PAGE, 'tab' => $tab ), $extra ), admin_url( 'admin.php' ) );
	}

	/* ---------------------------------------------------------------- actions */

	public static function handle_actions() {
		if ( ! isset( $_POST['bfp_action'] ) && ! isset( $_GET['bfp_action'] ) ) {
			return;
		}
		if ( ! current_user_can( self::CAP ) ) {
			return;
		}

		$action = isset( $_POST['bfp_action'] ) ? sanitize_key( wp_unslash( $_POST['bfp_action'] ) ) : sanitize_key( wp_unslash( $_GET['bfp_action'] ) );
		$nonce  = isset( $_REQUEST['_bfpnonce'] ) ? sanitize_text_field( wp_unslash( $_REQUEST['_bfpnonce'] ) ) : '';

		if ( ! wp_verify_nonce( $nonce, 'bfp_' . $action ) ) {
			wp_die( esc_html__( 'Security check failed.', 'bizscal-fraud' ) );
		}

		switch ( $action ) {
			case 'save_settings':
				$posted = isset( $_POST['bfp'] ) && is_array( $_POST['bfp'] ) ? wp_unslash( $_POST['bfp'] ) : array();
				BFP_Settings::save( $posted );
				BFP_Log::add( 'settings_saved', 'Settings updated' );
				self::redirect( 'settings', __( 'Settings saved.', 'bizscal-fraud' ) );
				break;

			case 'toggle_master':
				$all            = BFP_Settings::all();
				$all['enabled'] = empty( $all['enabled'] ) ? 1 : 0;
				BFP_Settings::save( $all );
				BFP_Log::add( 'master_toggle', $all['enabled'] ? 'Fraud prevention turned ON' : 'Fraud prevention turned OFF' );
				self::redirect( self::current_tab(), $all['enabled'] ? __( 'Fraud prevention is ON.', 'bizscal-fraud' ) : __( 'Fraud prevention is OFF.', 'bizscal-fraud' ) );
				break;

			case 'add_list':
				$res = BFP_Lists::add(
					isset( $_POST['list_type'] ) ? sanitize_key( wp_unslash( $_POST['list_type'] ) ) : 'block',
					isset( $_POST['value_type'] ) ? sanitize_key( wp_unslash( $_POST['value_type'] ) ) : 'phone',
					isset( $_POST['value'] ) ? sanitize_text_field( wp_unslash( $_POST['value'] ) ) : '',
					isset( $_POST['note'] ) ? sanitize_textarea_field( wp_unslash( $_POST['note'] ) ) : ''
				);
				self::redirect( 'lists', is_wp_error( $res ) ? $res->get_error_message() : __( 'Entry added.', 'bizscal-fraud' ) );
				break;

			case 'remove_list':
				BFP_Lists::remove( self::request_id() );
				self::redirect( 'lists', __( 'Entry removed.', 'bizscal-fraud' ) );
				break;

			case 'block_from_row':
				self::row_to_list( self::request_id(), 'block' );
				self::redirect( 'blocked', __( 'Added to the block list.', 'bizscal-fraud' ) );
				break;

			case 'allow_from_row':
				self::row_to_list( self::request_id(), 'allow' );
				self::redirect( 'blocked', __( 'Added to the allow list.', 'bizscal-fraud' ) );
				break;

			case 'resolve_row':
				global $wpdb;
				$wpdb->update( BFP_DB::table( 'blocked' ), array( 'status' => 'resolved' ), array( 'id' => self::request_id() ), array( '%s' ), array( '%d' ) );
				self::redirect( 'blocked', __( 'Marked as resolved.', 'bizscal-fraud' ) );
				break;

			case 'delete_row':
				global $wpdb;
				$wpdb->delete( BFP_DB::table( 'blocked' ), array( 'id' => self::request_id() ), array( '%d' ) );
				self::redirect( 'blocked', __( 'Record deleted.', 'bizscal-fraud' ) );
				break;

			case 'clear_log':
				BFP_Log::clear();
				self::redirect( 'log', __( 'Activity log cleared.', 'bizscal-fraud' ) );
				break;

			case 'license_activate':
				$key    = isset( $_POST['bfp_license_key'] ) ? sanitize_text_field( wp_unslash( $_POST['bfp_license_key'] ) ) : '';
				$result = BFP_License::activate( $key );
				self::redirect( 'settings', is_wp_error( $result )
					? $result->get_error_message()
					: __( 'License activated.', 'bizscal-fraud' ) );
				break;

			case 'license_deactivate':
				BFP_License::deactivate();
				self::redirect( 'settings', __( 'License released from this site.', 'bizscal-fraud' ) );
				break;

			case 'license_refresh':
				BFP_License::heartbeat();
				self::redirect( 'settings', __( 'License status refreshed.', 'bizscal-fraud' ) );
				break;

			case 'capi_resend':
				$order_id = isset( $_GET['order_id'] ) ? absint( wp_unslash( $_GET['order_id'] ) ) : 0;
				if ( $order_id ) {
					$ok  = BFP_Capi::send( $order_id );
					$url = add_query_arg(
						'bfp_capi_msg',
						$ok ? 'sent' : 'failed',
						get_edit_post_link( $order_id, 'raw' ) ? get_edit_post_link( $order_id, 'raw' ) : admin_url( 'admin.php?page=wc-orders&action=edit&id=' . $order_id )
					);
					wp_safe_redirect( $url );
					exit;
				}
				self::redirect( 'settings', __( 'No order specified.', 'bizscal-fraud' ) );
				break;

			case 'export_blocked':
				self::export_blocked();
				break;
		}
	}

	protected static function request_id() {
		return isset( $_GET['id'] ) ? absint( wp_unslash( $_GET['id'] ) ) : 0;
	}

	protected static function row_to_list( $id, $list_type ) {
		global $wpdb;
		$table = BFP_DB::table( 'blocked' );
		$row   = $wpdb->get_row( $wpdb->prepare( "SELECT * FROM $table WHERE id = %d", $id ) );
		if ( ! $row ) {
			return;
		}
		if ( $row->phone ) {
			BFP_Lists::add( $list_type, 'phone', $row->phone, __( 'From blocked orders', 'bizscal-fraud' ) );
		} elseif ( $row->ip ) {
			BFP_Lists::add( $list_type, 'ip', $row->ip, __( 'From blocked orders', 'bizscal-fraud' ) );
		}
	}

	protected static function redirect( $tab, $message = '' ) {
		wp_safe_redirect( self::url( $tab, array( 'bfp_msg' => rawurlencode( $message ) ) ) );
		exit;
	}

	protected static function export_blocked() {
		global $wpdb;
		$table = BFP_DB::table( 'blocked' );
		$rows  = $wpdb->get_results( "SELECT * FROM $table ORDER BY id DESC", ARRAY_A );

		nocache_headers();
		header( 'Content-Type: text/csv; charset=utf-8' );
		header( 'Content-Disposition: attachment; filename=blocked-orders-' . gmdate( 'Y-m-d' ) . '.csv' );

		$out = fopen( 'php://output', 'w' );
		fputcsv( $out, array( 'ID', 'Date', 'Name', 'Phone', 'Email', 'IP', 'Device', 'Risk', 'Action', 'Test mode', 'Reasons', 'Status' ) );
		foreach ( (array) $rows as $row ) {
			fputcsv( $out, array(
				$row['id'], $row['created_at'], $row['name'], $row['phone'], $row['email'],
				$row['ip'], $row['device'], $row['risk_score'], $row['action'],
				$row['test_mode'] ? 'yes' : 'no',
				implode( ' | ', BFP_Utils::json_decode( $row['reasons'] ) ),
				$row['status'],
			) );
		}
		fclose( $out );
		exit;
	}

	/* ---------------------------------------------------------------- render */

	public static function render() {
		if ( ! current_user_can( self::CAP ) ) {
			return;
		}
		$tab     = self::current_tab();
		$enabled = BFP_Settings::is_on( 'enabled' );
		$msg     = isset( $_GET['bfp_msg'] ) ? sanitize_text_field( rawurldecode( wp_unslash( $_GET['bfp_msg'] ) ) ) : '';
		?>
		<div class="wrap bfp-wrap">
			<?php $license = BFP_License::data(); ?>

			<div class="bfp-header">
				<div class="bfp-brand">
					<span class="bfp-logo" aria-hidden="true">B</span>
					<div class="bfp-brand-text">
						<h1><?php esc_html_e( 'Fraud Prevention', 'bizscal-fraud' ); ?></h1>
						<p>
							<?php
							if ( BFP_License::is_active() ) {
								printf(
									/* translators: %s: plan name */
									esc_html__( 'Bizscal · %s plan', 'bizscal-fraud' ),
									esc_html( $license['plan'] ? $license['plan'] : __( 'Licensed', 'bizscal-fraud' ) )
								);
							} else {
								esc_html_e( 'Bizscal · no license activated', 'bizscal-fraud' );
							}
							?>
						</p>
					</div>
				</div>

				<div class="bfp-header-actions">
					<?php if ( BFP_Settings::is_on( 'test_mode' ) ) : ?>
						<span class="bfp-pill test"><?php esc_html_e( 'Test mode', 'bizscal-fraud' ); ?></span>
					<?php endif; ?>

					<a class="bfp-master-toggle <?php echo $enabled ? 'is-on' : 'is-off'; ?>"
						href="<?php echo esc_url( wp_nonce_url( self::url( $tab, array( 'bfp_action' => 'toggle_master' ) ), 'bfp_toggle_master', '_bfpnonce' ) ); ?>">
						<span class="bfp-master-dot" aria-hidden="true"></span>
						<span class="bfp-master-label">
							<?php echo $enabled ? esc_html__( 'Protection on', 'bizscal-fraud' ) : esc_html__( 'Protection off', 'bizscal-fraud' ); ?>
						</span>
					</a>
				</div>
			</div>

			<?php if ( $msg ) : ?>
				<div class="notice notice-success is-dismissible"><p><?php echo esc_html( $msg ); ?></p></div>
			<?php endif; ?>

			<nav class="bfp-tabs">
				<?php foreach ( self::tabs() as $slug => $label ) : ?>
					<a class="bfp-tab <?php echo $slug === $tab ? 'is-active' : ''; ?>" href="<?php echo esc_url( self::url( $slug ) ); ?>"><?php echo esc_html( $label ); ?></a>
				<?php endforeach; ?>
			</nav>

			<div class="bfp-body">
				<?php
				switch ( $tab ) {
					case 'dashboard':
						self::tab_dashboard();
						break;
					case 'blocked':
						self::tab_blocked();
						break;
					case 'courier':
						self::tab_courier();
						break;
					case 'lists':
						self::tab_lists();
						break;
					case 'log':
						self::tab_log();
						break;
					default:
						self::tab_settings();
				}
				?>
			</div>
		</div>
		<?php
	}

	/* ------------------------------------------------------------ tab: settings */

	protected static function toggle_row( $key, $label, $desc ) {
		$on = BFP_Settings::is_on( $key );
		?>
		<div class="bfp-row">
			<div class="bfp-row-text">
				<strong><?php echo esc_html( $label ); ?></strong>
				<span><?php echo esc_html( $desc ); ?></span>
			</div>
			<label class="bfp-switch">
				<input type="hidden" name="bfp[<?php echo esc_attr( $key ); ?>]" value="0" />
				<input type="checkbox" name="bfp[<?php echo esc_attr( $key ); ?>]" value="1" <?php checked( $on ); ?> />
				<span class="bfp-slider"></span>
			</label>
		</div>
		<?php
	}

	protected static function number_row( $key, $label, $desc, $min = 0, $max = 100000 ) {
		?>
		<div class="bfp-row">
			<div class="bfp-row-text">
				<strong><?php echo esc_html( $label ); ?></strong>
				<span><?php echo esc_html( $desc ); ?></span>
			</div>
			<input class="bfp-num" type="number" min="<?php echo esc_attr( $min ); ?>" max="<?php echo esc_attr( $max ); ?>"
				name="bfp[<?php echo esc_attr( $key ); ?>]" value="<?php echo esc_attr( BFP_Settings::get( $key ) ); ?>" />
		</div>
		<?php
	}

	protected static function text_row( $key, $label, $desc = '', $type = 'text', $placeholder = '' ) {
		?>
		<div class="bfp-field">
			<label for="bfp_<?php echo esc_attr( $key ); ?>"><strong><?php echo esc_html( $label ); ?></strong></label>
			<?php if ( $desc ) : ?><span class="bfp-hint"><?php echo esc_html( $desc ); ?></span><?php endif; ?>
			<input id="bfp_<?php echo esc_attr( $key ); ?>" type="<?php echo esc_attr( $type ); ?>" class="regular-text bfp-input"
				name="bfp[<?php echo esc_attr( $key ); ?>]" value="<?php echo esc_attr( BFP_Settings::get( $key ) ); ?>"
				placeholder="<?php echo esc_attr( $placeholder ); ?>" />
		</div>
		<?php
	}

	protected static function textarea_row( $key, $label, $rows = 4 ) {
		?>
		<div class="bfp-field">
			<label for="bfp_<?php echo esc_attr( $key ); ?>"><strong><?php echo esc_html( $label ); ?></strong></label>
			<textarea id="bfp_<?php echo esc_attr( $key ); ?>" rows="<?php echo (int) $rows; ?>" class="bfp-input"
				name="bfp[<?php echo esc_attr( $key ); ?>]"><?php echo esc_textarea( BFP_Settings::get( $key ) ); ?></textarea>
		</div>
		<?php
	}

	/** License + portal connection, rendered above the settings form. */
	protected static function license_card() {
		$license = BFP_License::data();
		$active  = BFP_License::is_active();
		$tone    = $active ? 'good' : ( 'invalid' === $license['status'] ? 'bad' : 'mute' );
		?>
		<div class="bfp-card bfp-license-card bfp-license-<?php echo esc_attr( $tone ); ?>">
			<div class="bfp-license-head">
				<div>
					<h2><?php esc_html_e( 'License', 'bizscal-fraud' ); ?></h2>
					<p class="bfp-hint">
						<?php esc_html_e( 'Connects this site to your Bizscal account. Courier lookups and Meta events are then handled by the portal, so no API keys are needed here.', 'bizscal-fraud' ); ?>
					</p>
				</div>
				<span class="bfp-license-state bfp-state-<?php echo esc_attr( $tone ); ?>">
					<?php
					echo esc_html( $active
						? __( 'Active', 'bizscal-fraud' )
						: ( 'invalid' === $license['status'] ? __( 'Problem', 'bizscal-fraud' ) : __( 'Not activated', 'bizscal-fraud' ) ) );
					?>
				</span>
			</div>

			<?php if ( '' !== $license['message'] ) : ?>
				<p class="bfp-license-error"><?php echo esc_html( $license['message'] ); ?></p>
			<?php endif; ?>

			<?php if ( $active ) : ?>
				<div class="bfp-license-grid">
					<div>
						<span class="bfp-hint"><?php esc_html_e( 'Plan', 'bizscal-fraud' ); ?></span>
						<strong><?php echo esc_html( $license['plan'] ? $license['plan'] : '-' ); ?></strong>
					</div>
					<div>
						<span class="bfp-hint"><?php esc_html_e( 'Expires', 'bizscal-fraud' ); ?></span>
						<strong><?php echo esc_html( $license['expires_at'] ? gmdate( 'j M Y', strtotime( $license['expires_at'] ) ) : '-' ); ?></strong>
					</div>
					<div>
						<span class="bfp-hint"><?php esc_html_e( 'Lookups this month', 'bizscal-fraud' ); ?></span>
						<strong>
							<?php
							echo esc_html( $license['limit']
								? sprintf( '%d / %d', (int) $license['used'], (int) $license['limit'] )
								: sprintf( '%d (unlimited)', (int) $license['used'] ) );
							?>
						</strong>
					</div>
					<div>
						<span class="bfp-hint"><?php esc_html_e( 'This site', 'bizscal-fraud' ); ?></span>
						<strong><?php echo esc_html( BFP_License::domain() ); ?></strong>
					</div>
				</div>

				<p class="bfp-license-actions">
					<a class="button" href="<?php echo esc_url( wp_nonce_url( self::url( 'settings', array( 'bfp_action' => 'license_refresh' ) ), 'bfp_license_refresh', '_bfpnonce' ) ); ?>">
						<?php esc_html_e( 'Refresh status', 'bizscal-fraud' ); ?>
					</a>
					<a class="button" href="<?php echo esc_url( wp_nonce_url( self::url( 'settings', array( 'bfp_action' => 'license_deactivate' ) ), 'bfp_license_deactivate', '_bfpnonce' ) ); ?>">
						<?php esc_html_e( 'Release this site', 'bizscal-fraud' ); ?>
					</a>
					<?php if ( BFP_License::portal_site_url() ) : ?>
						<a class="button" target="_blank" rel="noopener" href="<?php echo esc_url( BFP_License::portal_site_url() ); ?>">
							<?php esc_html_e( 'Open portal', 'bizscal-fraud' ); ?>
						</a>
					<?php endif; ?>
				</p>
			<?php else : ?>
				<form method="post" action="" class="bfp-license-form">
					<input type="hidden" name="bfp_action" value="license_activate" />
					<?php wp_nonce_field( 'bfp_license_activate', '_bfpnonce' ); ?>
					<input type="text" name="bfp_license_key" class="regular-text"
						value="<?php echo esc_attr( $license['key'] ); ?>" placeholder="BIZS-XXXX-XXXX-XXXX-XXXX" />
					<button type="submit" class="button button-primary"><?php esc_html_e( 'Activate', 'bizscal-fraud' ); ?></button>
				</form>
				<p class="bfp-hint">
					<?php esc_html_e( 'Find your key in your Bizscal dashboard, under Licenses.', 'bizscal-fraud' ); ?>
					<?php if ( BFP_License::portal_site_url() ) : ?>
						<a target="_blank" rel="noopener" href="<?php echo esc_url( BFP_License::portal_site_url() ); ?>">
							<?php echo esc_html( BFP_License::portal_site_url() ); ?>
						</a>
					<?php endif; ?>
				</p>
			<?php endif; ?>
		</div>
		<?php
	}

	protected static function tab_settings() {
		?>
		<?php self::license_card(); ?>
		<form method="post" action="">
			<input type="hidden" name="bfp_action" value="save_settings" />
			<?php wp_nonce_field( 'bfp_save_settings', '_bfpnonce' ); ?>

			<div class="bfp-card">
				<h2><?php esc_html_e( 'General', 'bizscal-fraud' ); ?></h2>
				<?php
				self::toggle_row( 'enabled', __( 'Enable fraud prevention', 'bizscal-fraud' ), __( 'Master switch for all checks.', 'bizscal-fraud' ) );
				self::toggle_row( 'test_mode', __( 'Test mode', 'bizscal-fraud' ), __( 'Don\'t block — only record what would have been blocked. Use for the first few days.', 'bizscal-fraud' ) );
				self::toggle_row( 'trust_proxy', __( 'Trust proxy headers', 'bizscal-fraud' ), __( 'Enable when behind Cloudflare/Nginx so the real client IP is used.', 'bizscal-fraud' ) );
				self::number_row( 'auto_unblock_days', __( 'Auto-unblock after (days)', 'bizscal-fraud' ), __( '0 = never auto-unblock manual entries.', 'bizscal-fraud' ), 0, 3650 );
				self::number_row( 'retention_days', __( 'Keep records for (days)', 'bizscal-fraud' ), __( 'Blocked orders and logs older than this are deleted automatically.', 'bizscal-fraud' ), 1, 3650 );
				self::text_row( 'portal_url', __( 'Portal API URL', 'bizscal-fraud' ), __( 'The endpoint this plugin talks to. Leave the default unless you self-host.', 'bizscal-fraud' ), 'url', 'https://fraudpreventionapi.bizscal.com' );
				self::text_row( 'portal_site_url', __( 'Portal sign-in URL (optional)', 'bizscal-fraud' ), __( 'Where you log in to view licenses and billing. Used only for links on this screen.', 'bizscal-fraud' ), 'url', 'https://portal.example.com' );
				self::toggle_row( 'prefer_proxy', __( 'Use the portal for API calls', 'bizscal-fraud' ), __( 'Recommended. Courier lookups and Meta events go through your licensed account instead of keys stored on this site.', 'bizscal-fraud' ) );
				?>
			</div>

			<div class="bfp-card">
				<h2><?php esc_html_e( 'Check Layers', 'bizscal-fraud' ); ?></h2>
				<?php
				self::toggle_row( 'check_honeypot', __( 'Honeypot / bot trap', 'bizscal-fraud' ), __( 'Invisible field; bots that fill it are blocked.', 'bizscal-fraud' ) );
				self::toggle_row( 'check_ip_limit', __( 'IP rate limit', 'bizscal-fraud' ), __( 'Block too many orders from one IP in a window.', 'bizscal-fraud' ) );
				?>
				<div class="bfp-sub">
					<?php
					self::number_row( 'ip_limit_count', __( 'Max orders per IP', 'bizscal-fraud' ), __( 'Orders allowed inside the window.', 'bizscal-fraud' ), 1, 1000 );
					self::number_row( 'ip_limit_window', __( 'IP window (minutes)', 'bizscal-fraud' ), __( 'Length of the rate-limit window.', 'bizscal-fraud' ), 1, 10080 );
					?>
				</div>
				<?php self::toggle_row( 'check_device', __( 'Device fingerprint', 'bizscal-fraud' ), __( 'Block devices seen in a previous fraud/block.', 'bizscal-fraud' ) ); ?>
				<?php self::toggle_row( 'check_cooldown', __( 'Processing cooldown', 'bizscal-fraud' ), __( 'Block repeat orders from same phone/IP/device within N seconds.', 'bizscal-fraud' ) ); ?>
				<div class="bfp-sub">
					<?php self::number_row( 'cooldown_seconds', __( 'Cooldown (seconds)', 'bizscal-fraud' ), '', 1, 86400 ); ?>
				</div>
				<?php self::toggle_row( 'check_phone_limit', __( 'Order limit per phone', 'bizscal-fraud' ), __( 'X orders per time unit.', 'bizscal-fraud' ) ); ?>
				<div class="bfp-sub">
					<?php
					self::number_row( 'phone_limit_count', __( 'Max orders per phone', 'bizscal-fraud' ), '', 1, 1000 );
					self::number_row( 'phone_limit_window', __( 'Phone window (minutes)', 'bizscal-fraud' ), '', 1, 43200 );
					?>
				</div>
				<?php self::toggle_row( 'check_courier', __( 'Courier history check', 'bizscal-fraud' ), __( 'Block low-delivery-success-rate phones (bdcourier).', 'bizscal-fraud' ) ); ?>
				<div class="bfp-sub">
					<?php
					self::text_row( 'courier_api_key', __( 'bdcourier API key', 'bizscal-fraud' ), __( 'Required for the courier layer.', 'bizscal-fraud' ), 'password' );
					self::number_row( 'courier_min_orders', __( 'Minimum parcels before judging', 'bizscal-fraud' ), __( 'Ignore customers with fewer parcels than this.', 'bizscal-fraud' ), 1, 500 );
					self::number_row( 'courier_min_rate', __( 'Minimum success rate (%)', 'bizscal-fraud' ), __( 'Below this the customer scores risk.', 'bizscal-fraud' ), 0, 100 );
					?>
				</div>
				<?php self::toggle_row( 'check_vpn', __( 'VPN / Proxy detection', 'bizscal-fraud' ), __( 'Detect VPN/proxy/datacenter IPs (ip-api.com).', 'bizscal-fraud' ) ); ?>
				<div class="bfp-sub">
					<?php self::toggle_row( 'vpn_block_hosting', __( 'Also score datacenter/hosting IPs', 'bizscal-fraud' ), __( 'Turn off if many real customers use hosting IPs.', 'bizscal-fraud' ) ); ?>
				</div>
			</div>

			<div class="bfp-card">
				<h2><?php esc_html_e( 'Risk Score Weights', 'bizscal-fraud' ); ?></h2>
				<?php foreach ( BFP_Checks::weight_fields() as $key => $label ) : ?>
					<div class="bfp-slider-row">
						<div class="bfp-slider-head">
							<label for="bfp_<?php echo esc_attr( $key ); ?>"><?php echo esc_html( $label ); ?></label>
							<output id="out_<?php echo esc_attr( $key ); ?>"><?php echo esc_html( BFP_Settings::get( $key ) ); ?></output>
						</div>
						<input type="range" id="bfp_<?php echo esc_attr( $key ); ?>" class="bfp-range" min="0" max="100" step="5"
							name="bfp[<?php echo esc_attr( $key ); ?>]" value="<?php echo esc_attr( BFP_Settings::get( $key ) ); ?>"
							data-output="out_<?php echo esc_attr( $key ); ?>" />
					</div>
				<?php endforeach; ?>
				<?php
				self::number_row( 'block_threshold', __( 'Block threshold', 'bizscal-fraud' ), __( 'Total score at or above this is blocked.', 'bizscal-fraud' ), 1, 100 );
				?>
			</div>

			<div class="bfp-card">
				<h2><?php esc_html_e( 'Smart OTP', 'bizscal-fraud' ); ?></h2>
				<?php
				self::toggle_row( 'otp_enabled', __( 'Enable OTP', 'bizscal-fraud' ), __( 'When risk crosses the threshold, send an SMS OTP instead of blocking.', 'bizscal-fraud' ) );
				self::number_row( 'otp_threshold', __( 'OTP threshold', 'bizscal-fraud' ), __( 'Score at which the customer is challenged.', 'bizscal-fraud' ), 1, 100 );
				self::number_row( 'otp_length', __( 'Code length', 'bizscal-fraud' ), '', 4, 8 );
				self::number_row( 'otp_ttl', __( 'Code lifetime (seconds)', 'bizscal-fraud' ), '', 30, 3600 );
				self::number_row( 'otp_max_attempts', __( 'Max attempts', 'bizscal-fraud' ), '', 1, 10 );
				self::text_row( 'otp_sms_url', __( 'SMS gateway URL', 'bizscal-fraud' ), __( 'Use {phone} and {message} placeholders. Leave empty to use the bfp_send_sms action.', 'bizscal-fraud' ), 'text', 'https://api.sms.net.bd/sendsms?api_key=KEY&to={phone}&msg={message}' );
				?>
				<div class="bfp-field">
					<label for="bfp_otp_sms_method"><strong><?php esc_html_e( 'Gateway method', 'bizscal-fraud' ); ?></strong></label>
					<select id="bfp_otp_sms_method" name="bfp[otp_sms_method]" class="bfp-input">
						<?php foreach ( array( 'GET', 'POST' ) as $method ) : ?>
							<option value="<?php echo esc_attr( $method ); ?>" <?php selected( BFP_Settings::get( 'otp_sms_method' ), $method ); ?>><?php echo esc_html( $method ); ?></option>
						<?php endforeach; ?>
					</select>
				</div>
				<?php
				self::textarea_row( 'otp_sms_body', __( 'POST body (optional)', 'bizscal-fraud' ), 3 );
				self::textarea_row( 'otp_sms_headers', __( 'Extra headers, one per line (Name: value)', 'bizscal-fraud' ), 3 );
				self::text_row( 'otp_message', __( 'SMS text', 'bizscal-fraud' ), __( '{code} is replaced with the generated code.', 'bizscal-fraud' ) );
				?>
			</div>

			<div class="bfp-card">
				<h2><?php esc_html_e( 'Meta Purchase Event (Conversions API)', 'bizscal-fraud' ); ?></h2>
				<?php
				self::toggle_row( 'capi_enabled', __( 'Send Purchase events server-side', 'bizscal-fraud' ), __( 'Posts the Purchase event to Meta from the server instead of relying on the browser pixel.', 'bizscal-fraud' ) );
				self::toggle_row( 'capi_confirm_only', __( 'Send Purchase event only after order confirmation', 'bizscal-fraud' ), __( 'Recommended for COD. Fake and abandoned orders never reach your pixel.', 'bizscal-fraud' ) );
				self::text_row( 'capi_pixel_id', __( 'Pixel ID', 'bizscal-fraud' ), '', 'text', '1234567890' );
				self::text_row( 'capi_access_token', __( 'Conversions API access token', 'bizscal-fraud' ), __( 'Events Manager - Settings - Conversions API - Generate access token.', 'bizscal-fraud' ), 'password' );
				self::text_row( 'capi_confirm_statuses', __( 'Statuses that count as confirmed', 'bizscal-fraud' ), __( 'Comma separated order statuses, without the wc- prefix. Add your call-centre status here, e.g. processing,confirmed.', 'bizscal-fraud' ), 'text', 'processing' );
				self::text_row( 'capi_cancel_statuses', __( 'Statuses that cancel the event', 'bizscal-fraud' ), __( 'A pending event is dropped for good when the order lands on one of these.', 'bizscal-fraud' ), 'text', 'cancelled,refunded,failed' );
				self::text_row( 'capi_instant_gateways', __( 'Gateways that skip the wait', 'bizscal-fraud' ), __( 'Payment method ids that fire the event immediately, e.g. bkash,sslcommerz. Leave empty to make every order wait.', 'bizscal-fraud' ) );
				self::text_row( 'capi_test_event_code', __( 'Test event code (optional)', 'bizscal-fraud' ), __( 'Set while validating in Events Manager - Test Events. Clear it before going live.', 'bizscal-fraud' ) );

				$counts = BFP_Capi::counts();
				?>
				<p class="bfp-hint">
					<?php
					printf(
						/* translators: 1: sent, 2: pending, 3: retrying, 4: failed, 5: cancelled */
						esc_html__( 'Events: %1$d sent, %2$d pending confirmation, %3$d retrying, %4$d failed, %5$d cancelled.', 'bizscal-fraud' ),
						(int) $counts['sent'],
						(int) $counts['pending'],
						(int) $counts['retry'],
						(int) $counts['failed'],
						(int) $counts['cancelled']
					);
					?>
				</p>
				<p class="bfp-hint">
					<?php esc_html_e( 'Dedup key for a matching browser pixel event:', 'bizscal-fraud' ); ?>
					<code>wc_purchase_{order_id}</code>
				</p>
			</div>

			<div class="bfp-card">
				<h2><?php esc_html_e( 'Alerts & Webhook', 'bizscal-fraud' ); ?></h2>
				<?php
				self::toggle_row( 'email_alerts', __( 'Email alerts', 'bizscal-fraud' ), __( 'Email when too many orders are blocked in an hour.', 'bizscal-fraud' ) );
				self::number_row( 'alert_threshold', __( 'Blocks per hour before alerting', 'bizscal-fraud' ), '', 1, 1000 );
				self::text_row( 'alert_email', __( 'Alert email', 'bizscal-fraud' ), __( 'Defaults to the site admin email.', 'bizscal-fraud' ), 'email' );
				self::text_row( 'steadfast_secret', __( 'Steadfast webhook secret (HMAC)', 'bizscal-fraud' ), '', 'password', __( 'Shared secret for /webhooks/fraud/steadfast', 'bizscal-fraud' ) );
				?>
				<p class="bfp-hint">
					<?php esc_html_e( 'Webhook endpoint:', 'bizscal-fraud' ); ?>
					<code><?php echo esc_html( rest_url( BFP_Rest::NS . '/webhooks/fraud/steadfast' ) ); ?></code>
				</p>
			</div>

			<div class="bfp-card">
				<h2><?php esc_html_e( 'Block Screen Content', 'bizscal-fraud' ); ?></h2>
				<div class="bfp-grid-2">
					<?php
					self::text_row( 'block_title_bn', __( 'Title (Bangla)', 'bizscal-fraud' ) );
					self::text_row( 'block_title_en', __( 'Title (English)', 'bizscal-fraud' ) );
					self::textarea_row( 'block_desc_bn', __( 'Description (Bangla)', 'bizscal-fraud' ) );
					self::textarea_row( 'block_desc_en', __( 'Description (English)', 'bizscal-fraud' ) );
					?>
				</div>
			</div>

			<p><button type="submit" class="button button-primary bfp-save"><?php esc_html_e( 'Save Settings', 'bizscal-fraud' ); ?></button></p>
		</form>
		<?php
	}

	/* ----------------------------------------------------------- tab: dashboard */

	protected static function tab_dashboard() {
		global $wpdb;
		$blocked  = BFP_DB::table( 'blocked' );
		$attempts = BFP_DB::table( 'attempts' );

		$today = (int) $wpdb->get_var( $wpdb->prepare( "SELECT COUNT(*) FROM $blocked WHERE created_at >= %s", BFP_Utils::ago( DAY_IN_SECONDS ) ) );
		$week  = (int) $wpdb->get_var( $wpdb->prepare( "SELECT COUNT(*) FROM $blocked WHERE created_at >= %s", BFP_Utils::ago( 7 * DAY_IN_SECONDS ) ) );
		$total = (int) $wpdb->get_var( "SELECT COUNT(*) FROM $blocked" );
		$avg   = (float) $wpdb->get_var( $wpdb->prepare( "SELECT AVG(risk_score) FROM $blocked WHERE created_at >= %s", BFP_Utils::ago( 30 * DAY_IN_SECONDS ) ) );
		$orders = (int) $wpdb->get_var( $wpdb->prepare( "SELECT COUNT(*) FROM $attempts WHERE created_at >= %s", BFP_Utils::ago( 7 * DAY_IN_SECONDS ) ) );

		$series = $wpdb->get_results( $wpdb->prepare(
			"SELECT DATE(created_at) AS d, COUNT(*) AS c FROM $blocked WHERE created_at >= %s GROUP BY DATE(created_at) ORDER BY d ASC",
			BFP_Utils::ago( 14 * DAY_IN_SECONDS )
		) );

		$reason_rows = $wpdb->get_results( $wpdb->prepare( "SELECT reasons FROM $blocked WHERE created_at >= %s", BFP_Utils::ago( 30 * DAY_IN_SECONDS ) ) );
		$layer_count = array();
		foreach ( (array) $reason_rows as $row ) {
			foreach ( BFP_Utils::json_decode( $row->reasons ) as $reason ) {
				$key                 = wp_trim_words( $reason, 4, '' );
				$layer_count[ $key ] = isset( $layer_count[ $key ] ) ? $layer_count[ $key ] + 1 : 1;
			}
		}
		arsort( $layer_count );
		$layer_count = array_slice( $layer_count, 0, 8, true );

		$top_phones = $wpdb->get_results( $wpdb->prepare(
			"SELECT phone, COUNT(*) AS c, MAX(risk_score) AS r FROM $blocked WHERE phone <> '' AND created_at >= %s GROUP BY phone ORDER BY c DESC LIMIT 10",
			BFP_Utils::ago( 30 * DAY_IN_SECONDS )
		) );

		$max = 1;
		foreach ( (array) $series as $point ) {
			$max = max( $max, (int) $point->c );
		}
		?>
		<div class="bfp-stats">
			<div class="bfp-stat"><span><?php esc_html_e( 'Blocked today', 'bizscal-fraud' ); ?></span><strong><?php echo esc_html( $today ); ?></strong></div>
			<div class="bfp-stat"><span><?php esc_html_e( 'Blocked this week', 'bizscal-fraud' ); ?></span><strong><?php echo esc_html( $week ); ?></strong></div>
			<div class="bfp-stat"><span><?php esc_html_e( 'Blocked all time', 'bizscal-fraud' ); ?></span><strong><?php echo esc_html( $total ); ?></strong></div>
			<div class="bfp-stat"><span><?php esc_html_e( 'Orders checked (7d)', 'bizscal-fraud' ); ?></span><strong><?php echo esc_html( $orders ); ?></strong></div>
			<div class="bfp-stat"><span><?php esc_html_e( 'Average risk (30d)', 'bizscal-fraud' ); ?></span><strong><?php echo esc_html( round( $avg, 1 ) ); ?></strong></div>
		</div>

		<div class="bfp-card">
			<h2><?php esc_html_e( 'Blocks — last 14 days', 'bizscal-fraud' ); ?></h2>
			<?php if ( $series ) : ?>
				<div class="bfp-chart">
					<?php foreach ( $series as $point ) : ?>
						<div class="bfp-bar-wrap" title="<?php echo esc_attr( $point->d . ': ' . $point->c ); ?>">
							<div class="bfp-bar" style="height:<?php echo esc_attr( max( 4, round( ( $point->c / $max ) * 100 ) ) ); ?>%"></div>
							<span><?php echo esc_html( gmdate( 'd/m', strtotime( $point->d ) ) ); ?></span>
						</div>
					<?php endforeach; ?>
				</div>
			<?php else : ?>
				<p><?php esc_html_e( 'No blocks recorded yet.', 'bizscal-fraud' ); ?></p>
			<?php endif; ?>
		</div>

		<div class="bfp-grid-2">
			<div class="bfp-card">
				<h2><?php esc_html_e( 'Top trigger reasons (30d)', 'bizscal-fraud' ); ?></h2>
				<?php if ( $layer_count ) : ?>
					<table class="widefat striped">
						<tbody>
						<?php foreach ( $layer_count as $reason => $count ) : ?>
							<tr><td><?php echo esc_html( $reason ); ?></td><td class="bfp-right"><?php echo esc_html( $count ); ?></td></tr>
						<?php endforeach; ?>
						</tbody>
					</table>
				<?php else : ?>
					<p><?php esc_html_e( 'Nothing yet.', 'bizscal-fraud' ); ?></p>
				<?php endif; ?>
			</div>

			<div class="bfp-card">
				<h2><?php esc_html_e( 'Most blocked phones (30d)', 'bizscal-fraud' ); ?></h2>
				<?php if ( $top_phones ) : ?>
					<table class="widefat striped">
						<thead><tr><th><?php esc_html_e( 'Phone', 'bizscal-fraud' ); ?></th><th><?php esc_html_e( 'Blocks', 'bizscal-fraud' ); ?></th><th><?php esc_html_e( 'Max risk', 'bizscal-fraud' ); ?></th></tr></thead>
						<tbody>
						<?php foreach ( $top_phones as $row ) : ?>
							<tr>
								<td><?php echo esc_html( $row->phone ); ?></td>
								<td><?php echo esc_html( $row->c ); ?></td>
								<td><?php echo esc_html( $row->r ); ?></td>
							</tr>
						<?php endforeach; ?>
						</tbody>
					</table>
				<?php else : ?>
					<p><?php esc_html_e( 'Nothing yet.', 'bizscal-fraud' ); ?></p>
				<?php endif; ?>
			</div>
		</div>

		<div class="bfp-card">
			<h2><?php esc_html_e( 'Test a number', 'bizscal-fraud' ); ?></h2>
			<p class="bfp-hint"><?php esc_html_e( 'Runs the live risk engine against a phone or IP without placing an order.', 'bizscal-fraud' ); ?></p>
			<p>
				<input type="text" id="bfp_test_phone" placeholder="<?php esc_attr_e( 'Phone', 'bizscal-fraud' ); ?>" />
				<input type="text" id="bfp_test_ip" placeholder="<?php esc_attr_e( 'IP (optional)', 'bizscal-fraud' ); ?>" />
				<button type="button" class="button" id="bfp_test_run"><?php esc_html_e( 'Run check', 'bizscal-fraud' ); ?></button>
			</p>
			<pre id="bfp_test_out" class="bfp-pre" style="display:none;"></pre>
		</div>
		<?php
	}

	/* ------------------------------------------------------------- tab: blocked */

	protected static function tab_blocked() {
		global $wpdb;
		$table = BFP_DB::table( 'blocked' );

		$search = isset( $_GET['s'] ) ? sanitize_text_field( wp_unslash( $_GET['s'] ) ) : '';
		$status = isset( $_GET['status'] ) ? sanitize_key( wp_unslash( $_GET['status'] ) ) : '';
		$paged  = max( 1, (int) ( isset( $_GET['paged'] ) ? $_GET['paged'] : 1 ) );
		$per    = 20;

		$where = array( '1=1' );
		$prep  = array();
		if ( $search ) {
			$where[] = '(phone LIKE %s OR ip LIKE %s OR email LIKE %s OR name LIKE %s)';
			$like    = '%' . $wpdb->esc_like( $search ) . '%';
			$prep    = array( $like, $like, $like, $like );
		}
		if ( $status ) {
			$where[] = 'status = %s';
			$prep[]  = $status;
		}
		$sql_where = implode( ' AND ', $where );

		$count_sql = "SELECT COUNT(*) FROM $table WHERE $sql_where";
		$total     = (int) ( $prep ? $wpdb->get_var( $wpdb->prepare( $count_sql, $prep ) ) : $wpdb->get_var( $count_sql ) );
		$rows      = $wpdb->get_results( $wpdb->prepare(
			"SELECT * FROM $table WHERE $sql_where ORDER BY id DESC LIMIT %d OFFSET %d",
			array_merge( $prep, array( $per, ( $paged - 1 ) * $per ) )
		) );
		?>
		<form method="get" class="bfp-filters">
			<input type="hidden" name="page" value="<?php echo esc_attr( self::PAGE ); ?>" />
			<input type="hidden" name="tab" value="blocked" />
			<input type="search" name="s" value="<?php echo esc_attr( $search ); ?>" placeholder="<?php esc_attr_e( 'Phone, IP, email or name', 'bizscal-fraud' ); ?>" />
			<select name="status">
				<option value=""><?php esc_html_e( 'All statuses', 'bizscal-fraud' ); ?></option>
				<option value="open" <?php selected( $status, 'open' ); ?>><?php esc_html_e( 'Open', 'bizscal-fraud' ); ?></option>
				<option value="resolved" <?php selected( $status, 'resolved' ); ?>><?php esc_html_e( 'Resolved', 'bizscal-fraud' ); ?></option>
			</select>
			<button class="button"><?php esc_html_e( 'Filter', 'bizscal-fraud' ); ?></button>
			<a class="button" href="<?php echo esc_url( wp_nonce_url( self::url( 'blocked', array( 'bfp_action' => 'export_blocked' ) ), 'bfp_export_blocked', '_bfpnonce' ) ); ?>"><?php esc_html_e( 'Export CSV', 'bizscal-fraud' ); ?></a>
		</form>

		<table class="widefat striped bfp-table">
			<thead>
			<tr>
				<th><?php esc_html_e( 'Date', 'bizscal-fraud' ); ?></th>
				<th><?php esc_html_e( 'Customer', 'bizscal-fraud' ); ?></th>
				<th><?php esc_html_e( 'IP / Device', 'bizscal-fraud' ); ?></th>
				<th><?php esc_html_e( 'Risk', 'bizscal-fraud' ); ?></th>
				<th><?php esc_html_e( 'Reasons', 'bizscal-fraud' ); ?></th>
				<th><?php esc_html_e( 'Status', 'bizscal-fraud' ); ?></th>
				<th><?php esc_html_e( 'Actions', 'bizscal-fraud' ); ?></th>
			</tr>
			</thead>
			<tbody>
			<?php if ( ! $rows ) : ?>
				<tr><td colspan="7"><?php esc_html_e( 'No blocked orders recorded.', 'bizscal-fraud' ); ?></td></tr>
			<?php endif; ?>
			<?php foreach ( (array) $rows as $row ) : ?>
				<tr>
					<td><?php echo esc_html( $row->created_at ); ?></td>
					<td>
						<strong><?php echo esc_html( $row->name ? $row->name : '—' ); ?></strong><br />
						<?php echo esc_html( $row->phone ); ?><br />
						<span class="bfp-muted"><?php echo esc_html( $row->email ); ?></span>
					</td>
					<td><?php echo esc_html( $row->ip ); ?><br /><span class="bfp-muted"><?php echo esc_html( substr( $row->device, 0, 12 ) ); ?></span></td>
					<td><span class="bfp-score <?php echo (int) $row->risk_score >= 50 ? 'high' : 'mid'; ?>"><?php echo (int) $row->risk_score; ?></span>
						<?php if ( $row->test_mode ) : ?><br /><span class="bfp-muted"><?php esc_html_e( 'test', 'bizscal-fraud' ); ?></span><?php endif; ?>
					</td>
					<td><?php echo esc_html( implode( ' • ', BFP_Utils::json_decode( $row->reasons ) ) ); ?></td>
					<td><?php echo esc_html( $row->status ); ?></td>
					<td class="bfp-actions">
						<a href="<?php echo esc_url( wp_nonce_url( self::url( 'blocked', array( 'bfp_action' => 'block_from_row', 'id' => $row->id ) ), 'bfp_block_from_row', '_bfpnonce' ) ); ?>"><?php esc_html_e( 'Block', 'bizscal-fraud' ); ?></a>
						<a href="<?php echo esc_url( wp_nonce_url( self::url( 'blocked', array( 'bfp_action' => 'allow_from_row', 'id' => $row->id ) ), 'bfp_allow_from_row', '_bfpnonce' ) ); ?>"><?php esc_html_e( 'Allow', 'bizscal-fraud' ); ?></a>
						<a href="<?php echo esc_url( wp_nonce_url( self::url( 'blocked', array( 'bfp_action' => 'resolve_row', 'id' => $row->id ) ), 'bfp_resolve_row', '_bfpnonce' ) ); ?>"><?php esc_html_e( 'Resolve', 'bizscal-fraud' ); ?></a>
						<a class="bfp-danger bfp-confirm" href="<?php echo esc_url( wp_nonce_url( self::url( 'blocked', array( 'bfp_action' => 'delete_row', 'id' => $row->id ) ), 'bfp_delete_row', '_bfpnonce' ) ); ?>"><?php esc_html_e( 'Delete', 'bizscal-fraud' ); ?></a>
					</td>
				</tr>
			<?php endforeach; ?>
			</tbody>
		</table>
		<?php self::pagination( $total, $per, $paged, 'blocked', array( 's' => $search, 'status' => $status ) ); ?>
		<?php
	}

	/* --------------------------------------------------------------- tab: lists */

	/* ------------------------------------------------------------- tab: courier */

	protected static function tab_courier() {
		$phone = isset( $_GET['bfp_phone'] ) ? BFP_Utils::normalize_phone( wp_unslash( $_GET['bfp_phone'] ) ) : '';
		$force = ! empty( $_GET['bfp_refresh'] );
		$data  = null;
		$error = '';

		if ( '' !== $phone ) {
			$result = BFP_Checks::courier_history( $phone, $force );
			if ( is_wp_error( $result ) ) {
				$error = $result->get_error_message();
			} else {
				$data = $result;
			}
		}
		?>
		<div class="bfp-card">
			<h2><?php esc_html_e( 'Courier delivery history', 'bizscal-fraud' ); ?></h2>
			<p class="bfp-hint"><?php esc_html_e( 'Search a customer phone number to see how many parcels they have received and cancelled across the couriers.', 'bizscal-fraud' ); ?></p>
			<form method="get" action="" class="bfp-courier-search">
				<input type="hidden" name="page" value="<?php echo esc_attr( self::PAGE ); ?>" />
				<input type="hidden" name="tab" value="courier" />
				<input type="text" name="bfp_phone" class="regular-text" inputmode="tel"
					value="<?php echo esc_attr( $phone ); ?>" placeholder="01XXXXXXXXX" />
				<label class="bfp-courier-refresh">
					<input type="checkbox" name="bfp_refresh" value="1" <?php checked( $force ); ?> />
					<?php esc_html_e( 'Skip cache', 'bizscal-fraud' ); ?>
				</label>
				<button type="submit" class="button button-primary"><?php esc_html_e( 'Check', 'bizscal-fraud' ); ?></button>
			</form>

			<?php if ( '' === BFP_Settings::get( 'courier_api_key', '' ) ) : ?>
				<p class="bfp-hint bfp-courier-warn">
					<?php esc_html_e( 'Add your bdcourier.com API key under Settings → Check Layers before searching.', 'bizscal-fraud' ); ?>
				</p>
			<?php endif; ?>

			<?php if ( '' !== $error ) : ?>
				<div class="notice notice-error inline"><p><?php echo esc_html( $error ); ?></p></div>
			<?php endif; ?>

			<?php if ( $data ) : ?>
				<div class="bfp-courier-summary">
					<div class="bfp-courier-stat">
						<span class="bfp-courier-stat-label"><?php esc_html_e( 'Success ratio', 'bizscal-fraud' ); ?></span>
						<?php echo BFP_Courier::badge( $data ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>
					</div>
					<div class="bfp-courier-stat">
						<span class="bfp-courier-stat-label"><?php esc_html_e( 'Total parcels', 'bizscal-fraud' ); ?></span>
						<strong><?php echo (int) $data['total']; ?></strong>
					</div>
					<div class="bfp-courier-stat">
						<span class="bfp-courier-stat-label"><?php esc_html_e( 'Delivered', 'bizscal-fraud' ); ?></span>
						<strong><?php echo (int) $data['success']; ?></strong>
					</div>
					<div class="bfp-courier-stat">
						<span class="bfp-courier-stat-label"><?php esc_html_e( 'Cancelled', 'bizscal-fraud' ); ?></span>
						<strong><?php echo (int) $data['cancelled']; ?></strong>
					</div>
				</div>

				<?php echo BFP_Courier::breakdown_table( isset( $data['couriers'] ) ? $data['couriers'] : array() ); // phpcs:ignore WordPress.Security.EscapeOutput.OutputNotEscaped ?>

				<p class="bfp-hint">
					<?php
					echo esc_html( empty( $data['cached'] )
						? __( 'Fetched live from bdcourier.com. Results are cached for 24 hours.', 'bizscal-fraud' )
						: __( 'Served from the 24-hour cache. Tick "Skip cache" for a fresh lookup.', 'bizscal-fraud' ) );
					?>
				</p>

				<?php
				$orders = wc_get_orders( array(
					'limit'          => 10,
					'billing_phone'  => $phone,
					'orderby'        => 'date',
					'order'          => 'DESC',
				) );
				if ( $orders ) :
					?>
					<h3><?php esc_html_e( 'Orders from this number on your store', 'bizscal-fraud' ); ?></h3>
					<table class="widefat striped bfp-courier-orders">
						<thead><tr>
							<th><?php esc_html_e( 'Order', 'bizscal-fraud' ); ?></th>
							<th><?php esc_html_e( 'Date', 'bizscal-fraud' ); ?></th>
							<th><?php esc_html_e( 'Total', 'bizscal-fraud' ); ?></th>
							<th><?php esc_html_e( 'Status', 'bizscal-fraud' ); ?></th>
						</tr></thead>
						<tbody>
						<?php foreach ( $orders as $order ) : ?>
							<tr>
								<td><a href="<?php echo esc_url( $order->get_edit_order_url() ); ?>">#<?php echo esc_html( $order->get_order_number() ); ?></a></td>
								<td><?php echo esc_html( $order->get_date_created() ? $order->get_date_created()->date_i18n( get_option( 'date_format' ) ) : '' ); ?></td>
								<td><?php echo wp_kses_post( $order->get_formatted_order_total() ); ?></td>
								<td><?php echo esc_html( wc_get_order_status_name( $order->get_status() ) ); ?></td>
							</tr>
						<?php endforeach; ?>
						</tbody>
					</table>
				<?php endif; ?>
			<?php endif; ?>
		</div>
		<?php
	}

	protected static function tab_lists() {
		$list_type  = isset( $_GET['list_type'] ) ? sanitize_key( wp_unslash( $_GET['list_type'] ) ) : '';
		$value_type = isset( $_GET['value_type'] ) ? sanitize_key( wp_unslash( $_GET['value_type'] ) ) : '';
		$search     = isset( $_GET['s'] ) ? sanitize_text_field( wp_unslash( $_GET['s'] ) ) : '';
		$paged      = max( 1, (int) ( isset( $_GET['paged'] ) ? $_GET['paged'] : 1 ) );
		$per        = 20;

		$data = BFP_Lists::query( compact( 'list_type', 'value_type', 'search' ) + array( 'per_page' => $per, 'page' => $paged ) );
		?>
		<div class="bfp-card">
			<h2><?php esc_html_e( 'Add entry', 'bizscal-fraud' ); ?></h2>
			<form method="post" class="bfp-inline-form">
				<input type="hidden" name="bfp_action" value="add_list" />
				<?php wp_nonce_field( 'bfp_add_list', '_bfpnonce' ); ?>
				<select name="list_type">
					<option value="block"><?php esc_html_e( 'Block', 'bizscal-fraud' ); ?></option>
					<option value="allow"><?php esc_html_e( 'Allow', 'bizscal-fraud' ); ?></option>
				</select>
				<select name="value_type">
					<?php foreach ( BFP_Lists::types() as $key => $label ) : ?>
						<option value="<?php echo esc_attr( $key ); ?>"><?php echo esc_html( $label ); ?></option>
					<?php endforeach; ?>
				</select>
				<input type="text" name="value" required placeholder="<?php esc_attr_e( 'Value', 'bizscal-fraud' ); ?>" />
				<input type="text" name="note" placeholder="<?php esc_attr_e( 'Note (optional)', 'bizscal-fraud' ); ?>" />
				<button class="button button-primary"><?php esc_html_e( 'Add', 'bizscal-fraud' ); ?></button>
			</form>
		</div>

		<form method="get" class="bfp-filters">
			<input type="hidden" name="page" value="<?php echo esc_attr( self::PAGE ); ?>" />
			<input type="hidden" name="tab" value="lists" />
			<select name="list_type">
				<option value=""><?php esc_html_e( 'Both lists', 'bizscal-fraud' ); ?></option>
				<option value="block" <?php selected( $list_type, 'block' ); ?>><?php esc_html_e( 'Block', 'bizscal-fraud' ); ?></option>
				<option value="allow" <?php selected( $list_type, 'allow' ); ?>><?php esc_html_e( 'Allow', 'bizscal-fraud' ); ?></option>
			</select>
			<select name="value_type">
				<option value=""><?php esc_html_e( 'All types', 'bizscal-fraud' ); ?></option>
				<?php foreach ( BFP_Lists::types() as $key => $label ) : ?>
					<option value="<?php echo esc_attr( $key ); ?>" <?php selected( $value_type, $key ); ?>><?php echo esc_html( $label ); ?></option>
				<?php endforeach; ?>
			</select>
			<input type="search" name="s" value="<?php echo esc_attr( $search ); ?>" placeholder="<?php esc_attr_e( 'Search value or note', 'bizscal-fraud' ); ?>" />
			<button class="button"><?php esc_html_e( 'Filter', 'bizscal-fraud' ); ?></button>
		</form>

		<table class="widefat striped bfp-table">
			<thead>
			<tr>
				<th><?php esc_html_e( 'Added', 'bizscal-fraud' ); ?></th>
				<th><?php esc_html_e( 'List', 'bizscal-fraud' ); ?></th>
				<th><?php esc_html_e( 'Type', 'bizscal-fraud' ); ?></th>
				<th><?php esc_html_e( 'Value', 'bizscal-fraud' ); ?></th>
				<th><?php esc_html_e( 'Note', 'bizscal-fraud' ); ?></th>
				<th><?php esc_html_e( 'Source', 'bizscal-fraud' ); ?></th>
				<th><?php esc_html_e( 'Expires', 'bizscal-fraud' ); ?></th>
				<th></th>
			</tr>
			</thead>
			<tbody>
			<?php if ( ! $data['rows'] ) : ?>
				<tr><td colspan="8"><?php esc_html_e( 'No entries yet.', 'bizscal-fraud' ); ?></td></tr>
			<?php endif; ?>
			<?php foreach ( $data['rows'] as $row ) : ?>
				<tr>
					<td><?php echo esc_html( $row->created_at ); ?></td>
					<td><span class="bfp-tag <?php echo esc_attr( $row->list_type ); ?>"><?php echo esc_html( $row->list_type ); ?></span></td>
					<td><?php echo esc_html( $row->value_type ); ?></td>
					<td><strong><?php echo esc_html( $row->value ); ?></strong></td>
					<td><?php echo esc_html( $row->note ); ?></td>
					<td><?php echo esc_html( $row->source ); ?></td>
					<td><?php echo esc_html( $row->expires_at ? $row->expires_at : '—' ); ?></td>
					<td class="bfp-actions">
						<a class="bfp-danger bfp-confirm" href="<?php echo esc_url( wp_nonce_url( self::url( 'lists', array( 'bfp_action' => 'remove_list', 'id' => $row->id ) ), 'bfp_remove_list', '_bfpnonce' ) ); ?>"><?php esc_html_e( 'Remove', 'bizscal-fraud' ); ?></a>
					</td>
				</tr>
			<?php endforeach; ?>
			</tbody>
		</table>
		<?php self::pagination( $data['total'], $per, $paged, 'lists', array( 'list_type' => $list_type, 'value_type' => $value_type, 's' => $search ) ); ?>
		<?php
	}

	/* ----------------------------------------------------------------- tab: log */

	protected static function tab_log() {
		$event  = isset( $_GET['event'] ) ? sanitize_key( wp_unslash( $_GET['event'] ) ) : '';
		$level  = isset( $_GET['level'] ) ? sanitize_key( wp_unslash( $_GET['level'] ) ) : '';
		$search = isset( $_GET['s'] ) ? sanitize_text_field( wp_unslash( $_GET['s'] ) ) : '';
		$paged  = max( 1, (int) ( isset( $_GET['paged'] ) ? $_GET['paged'] : 1 ) );
		$per    = 30;

		$data = BFP_Log::query( compact( 'event', 'level', 'search' ) + array( 'per_page' => $per, 'page' => $paged ) );
		?>
		<form method="get" class="bfp-filters">
			<input type="hidden" name="page" value="<?php echo esc_attr( self::PAGE ); ?>" />
			<input type="hidden" name="tab" value="log" />
			<select name="event">
				<option value=""><?php esc_html_e( 'All events', 'bizscal-fraud' ); ?></option>
				<?php foreach ( BFP_Log::events() as $slug ) : ?>
					<option value="<?php echo esc_attr( $slug ); ?>" <?php selected( $event, $slug ); ?>><?php echo esc_html( $slug ); ?></option>
				<?php endforeach; ?>
			</select>
			<select name="level">
				<option value=""><?php esc_html_e( 'All levels', 'bizscal-fraud' ); ?></option>
				<?php foreach ( array( 'info', 'warning', 'error' ) as $slug ) : ?>
					<option value="<?php echo esc_attr( $slug ); ?>" <?php selected( $level, $slug ); ?>><?php echo esc_html( $slug ); ?></option>
				<?php endforeach; ?>
			</select>
			<input type="search" name="s" value="<?php echo esc_attr( $search ); ?>" placeholder="<?php esc_attr_e( 'Search', 'bizscal-fraud' ); ?>" />
			<button class="button"><?php esc_html_e( 'Filter', 'bizscal-fraud' ); ?></button>
			<a class="button bfp-confirm" href="<?php echo esc_url( wp_nonce_url( self::url( 'log', array( 'bfp_action' => 'clear_log' ) ), 'bfp_clear_log', '_bfpnonce' ) ); ?>"><?php esc_html_e( 'Clear log', 'bizscal-fraud' ); ?></a>
		</form>

		<table class="widefat striped bfp-table">
			<thead>
			<tr>
				<th><?php esc_html_e( 'Time', 'bizscal-fraud' ); ?></th>
				<th><?php esc_html_e( 'Level', 'bizscal-fraud' ); ?></th>
				<th><?php esc_html_e( 'Event', 'bizscal-fraud' ); ?></th>
				<th><?php esc_html_e( 'Message', 'bizscal-fraud' ); ?></th>
				<th><?php esc_html_e( 'IP', 'bizscal-fraud' ); ?></th>
				<th><?php esc_html_e( 'Phone', 'bizscal-fraud' ); ?></th>
			</tr>
			</thead>
			<tbody>
			<?php if ( ! $data['rows'] ) : ?>
				<tr><td colspan="6"><?php esc_html_e( 'The log is empty.', 'bizscal-fraud' ); ?></td></tr>
			<?php endif; ?>
			<?php foreach ( $data['rows'] as $row ) : ?>
				<tr>
					<td><?php echo esc_html( $row->created_at ); ?></td>
					<td><span class="bfp-level <?php echo esc_attr( $row->level ); ?>"><?php echo esc_html( $row->level ); ?></span></td>
					<td><?php echo esc_html( $row->event ); ?></td>
					<td><?php echo esc_html( $row->message ); ?></td>
					<td><?php echo esc_html( $row->ip ); ?></td>
					<td><?php echo esc_html( $row->phone ); ?></td>
				</tr>
			<?php endforeach; ?>
			</tbody>
		</table>
		<?php self::pagination( $data['total'], $per, $paged, 'log', array( 'event' => $event, 'level' => $level, 's' => $search ) ); ?>
		<?php
	}

	protected static function pagination( $total, $per, $paged, $tab, $args = array() ) {
		$pages = (int) ceil( $total / max( 1, $per ) );
		if ( $pages < 2 ) {
			return;
		}
		$base = self::url( $tab, array_filter( $args ) );
		echo '<div class="tablenav"><div class="tablenav-pages">';
		echo wp_kses_post( paginate_links( array(
			'base'      => add_query_arg( 'paged', '%#%', $base ),
			'format'    => '',
			'current'   => $paged,
			'total'     => $pages,
			'prev_text' => '&laquo;',
			'next_text' => '&raquo;',
		) ) );
		echo '</div></div>';
	}
}

=== Bizscal Fraud Prevention ===
Contributors: maxblesdigital
Requires at least: 6.0
Tested up to: 6.6
Requires PHP: 7.4
Stable tag: 1.2.1
License: GPLv2 or later

Multi-layer COD fraud prevention for WooCommerce.

== Description ==

Seven check layers feed a 0-100 risk score. When the score crosses the block
threshold the order is stopped — or, with Smart OTP on, the customer is asked to
verify their phone by SMS instead.

Layers:

1. Honeypot / bot trap — an invisible field; anything that fills it is a bot.
2. IP rate limit — N orders per IP inside a rolling window.
3. Device fingerprint — devices seen in a previous block score risk.
4. Processing cooldown — repeat orders from the same phone/IP/device within N seconds.
5. Order limit per phone — N orders per phone inside a rolling window.
6. Courier history — bdcourier.com delivery-success ratio (API key required).
7. VPN / proxy detection — ip-api.com proxy and datacenter flags.

Admin tabs: Settings, Dashboard, Blocked Orders, Block / Allow Lists, Activity Log.

== Installation ==

1. Copy the `bizscal-fraud-prevention` folder into `wp-content/plugins/`.
2. Activate it from Plugins.
3. Open **Fraud Prevention** in the admin menu.
4. Turn on **Test mode** first, leave it running a few days, review Blocked Orders,
   then turn Test mode off.

== Configuration notes ==

* **License & portal** — enter your key under *Fraud Prevention -> Settings ->
  License* and press Activate. The site binds to your account and, while
  **Use the portal for API calls** stays on, courier lookups and Meta Purchase
  events are relayed through the portal:
  * No bdcourier key is needed on this site.
  * Usage is metered against your plan, visible in the License card and in the
    portal dashboard.
  * A daily heartbeat picks up renewals, expiry and suspension. Network
    failures never switch the plugin off - only a definitive rejection from the
    portal does.
  * **Release this site** frees the seat so the license can move to another
    domain.
  Turn the toggle off (or leave the license unactivated) to fall back to the
  keys stored on this site.
* **Trust proxy headers** — turn on only behind Cloudflare/Nginx. If it is on
  without a real proxy, a client can spoof its IP through `X-Forwarded-For`.
* **Courier history** needs a bdcourier.com API key (Settings → Check Layers).
  The same key powers three things:
  * The **Courier Check** tab — search any phone number and see the parcel
    totals, delivered/cancelled counts and success ratio per courier
    (Pathao, SteadFast, RedX, PaperFly, ParcelDex, CourrierFast), plus the last
    ten orders that number placed on your store.
  * A **Success Ratio** column on the orders list. Orders checked at checkout
    show their badge straight away; the rest get a **Check** button that looks
    the number up on demand and stores the answer on the order.
  * A courier history panel on the order detail screen.
  Lookups are cached for 24 hours per phone number, so the column never costs
  an API call twice. Badge colours: green from 80%, amber from 50%, red below.
* **Smart OTP** needs an SMS gateway URL using the `{phone}` and `{message}`
  placeholders, or a custom integration hooked to the `bfp_send_sms` action:

      add_action( 'bfp_send_sms', function ( $phone, $message ) { ... }, 10, 2 );

* **Steadfast webhook** — point Steadfast at
  `https://example.com/wp-json/bizscal-fraud/v1/webhooks/fraud/steadfast`.
  If a secret is set, the request must carry an `X-Signature` header holding
  `hash_hmac('sha256', $rawBody, $secret)`. Returned/cancelled parcels add the
  recipient's phone to the block list automatically.
* **Auto-unblock after (days)** — 0 keeps manual block entries forever.
* **Meta Purchase event (Conversions API)** — tracking data (`_fbp`, `_fbc`,
  client IP, user agent, sha256 email/phone, value, currency) is captured at
  checkout and parked as *pending*. The Purchase event is only posted to Meta
  once the order reaches a status listed in **Statuses that count as
  confirmed** — so a moderator's confirmation call, not the order itself, is
  what fires it. Orders that stay pending, or land on a cancel status, never
  send an event.
  * Add your own call-centre status (e.g. `confirmed`) to the confirm list.
  * Prepaid gateways can skip the wait — list their payment method ids under
    **Gateways that skip the wait**, or turn the confirmation toggle off
    entirely.
  * `event_time` is the confirmation time; `event_id` is `wc_purchase_{order_id}`
    so a browser pixel Purchase with the same id deduplicates against it.
  * Failed sends are retried by a 5-minute cron with 1/5/15/60/180-minute
    backoff, up to 6 attempts. 4xx responses other than 429 stop immediately.
  * Each order screen shows the event status and a **Send now** button.

== Developer hooks ==

* `bfp_evaluate_result` — filter the final risk result (score, reasons, action).
* `bfp_send_sms` — action for a custom SMS gateway.

== Changelog ==

= 1.2.1 =
* Fixed: sites created before this release kept calling a portal host that was
  never live, so activation failed with HTTP 405. The stored URL is now
  migrated automatically.
* Fixed: the "Open portal" button and the key hint pointed at the API endpoint,
  which is not a browsable page. A separate optional sign-in URL is used for
  those links.
* Clearer errors when the Portal URL points somewhere that is not a Bizscal
  API, instead of a bare HTTP status.

= 1.2.0 =
* Licensing: activate the site against the Bizscal portal, with seat
  management, quota reporting and a daily heartbeat.
* Courier lookups and Meta CAPI events can now be proxied through the portal,
  so no third-party API keys need to live on client sites.

= 1.1.0 =
* Courier Check tab: look up any phone number's delivery history with a
  per-courier breakdown.
* Success Ratio column on the orders list, with on-demand lookup, plus a
  courier history panel on the order detail screen.
* Meta Conversions API: Purchase event now fires on order confirmation instead
  of at checkout. Adds the `bfp_capi` table, merchant settings, a per-order
  status indicator and a retry queue.

= 1.0.0 =
* Initial release.

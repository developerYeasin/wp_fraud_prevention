import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { api, isLifetimePlan, money } from '../lib/api.js';
import { useAuth } from '../lib/auth.jsx';
import '../styles/landing.css';

/* -------------------------------------------------------------------- copy */

const COPY = {
  en: {
    dir: 'en',
    nav: { features: 'Features', how: 'How it works', pricing: 'Pricing', faq: 'FAQ' },
    signIn: 'Sign in',
    start: 'Start free trial',
    startShort: 'Try free',
    dashboard: 'Go to dashboard',
    dashboardShort: 'Dashboard',

    heroKicker: 'For WooCommerce COD stores in Bangladesh',
    heroTitle: 'Stop losing money on fake COD orders',
    heroLead:
      'Bizscal blocks fraudulent cash-on-delivery orders before they reach your courier, and only sends the Meta Purchase event once an order is actually confirmed — so your pixel learns from real buyers, not fake ones.',
    heroNote: 'Free 7-day trial · No card required · Works with any WooCommerce theme',

    problemTitle: 'One fake order costs you three times',
    problems: [
      { t: 'Delivery charge burned', d: 'You pay the courier both ways on every parcel that comes back.' },
      { t: 'Stock sits in transit', d: 'Products locked in a returning parcel are products you cannot sell.' },
      { t: 'Your pixel learns wrong', d: 'A Purchase event on a fake order teaches Meta to find more people like that buyer.' },
    ],

    featuresTitle: 'Everything in one plugin',
    featuresLead: 'Seven fraud layers, courier history and confirmed-order tracking — all from your WordPress admin.',
    features: [
      {
        t: 'Courier success ratio',
        d: 'See a customer’s delivery history across Pathao, SteadFast, RedX, PaperFly, ParcelDex and CourrierFast before you ship. A colour-coded ratio sits right on your orders list.',
      },
      {
        t: 'Multi-layer risk scoring',
        d: 'Honeypot, IP rate limit, device fingerprint, order cooldown, phone order limits, courier history and VPN detection — each with its own weight in a single risk score.',
      },
      {
        t: 'Confirmed-order Meta tracking',
        d: 'The Purchase event fires through the Conversions API only when you confirm the order, never at checkout. Cancelled and unconfirmed orders never reach your pixel.',
      },
      {
        t: 'Smart OTP',
        d: 'Borderline orders get an SMS verification step instead of a hard block, so real customers still get through.',
      },
      {
        t: 'Block & allow lists',
        d: 'Ban a phone, IP or device permanently, or whitelist your regulars. Returned parcels can add the number automatically via courier webhooks.',
      },
      {
        t: 'Full audit trail',
        d: 'Every block, OTP, lookup and Meta event is logged with its reason, so you can tune the rules instead of guessing.',
      },
    ],

    howTitle: 'How it works',
    how: [
      { t: 'Install and activate', d: 'Add the plugin to WordPress, paste your license key, press Activate.' },
      { t: 'Turn on the layers', d: 'Start in test mode to watch what would be blocked, then switch it live.' },
      { t: 'Confirm your orders', d: 'Call the customer as usual. The moment you mark the order Confirmed, the Purchase event goes to Meta.' },
      { t: 'Watch the waste drop', d: 'Fake orders get stopped at checkout, and your ad spend chases buyers who actually receive parcels.' },
    ],

    pricingTitle: 'One price, paid once',
    pricingLead: 'Try it free for three days. Keep it forever for a single payment — no renewals, no subscription.',
    perYear: 'per year',
    perDays: (n) => `per ${n} days`,
    oneTime: 'one-time payment',
    free: 'Free',
    sites: (n) => `${n} ${n === 1 ? 'website' : 'websites'}`,
    lookups: (n) => (n ? `${n.toLocaleString()} courier lookups / month` : 'Unlimited courier lookups'),
    trialBadge: (n) => `${n}-day free trial`,
    choose: 'Get started',
    pricingFallback: 'Pricing is loading — or sign up to see current plans.',

    faqTitle: 'Questions',
    faq: [
      {
        q: 'Do I need my own bdcourier API key?',
        a: 'No. Courier lookups run through your Bizscal account, so nothing sensitive sits on your site. If you already have your own key you can still use it.',
      },
      {
        q: 'Will this block real customers?',
        a: 'Every layer is optional and separately weighted. Start in test mode — the plugin records what it would have blocked without stopping a single order, so you can tune the thresholds before going live.',
      },
      {
        q: 'What happens to the Meta Purchase event?',
        a: 'Tracking data is captured at checkout and held. The event only fires when the order reaches a status you mark as confirmed. Cancelled, returned and never-confirmed orders never send one.',
      },
      {
        q: 'Will it double-count with my existing pixel?',
        a: 'No. Each event carries a unique event ID, so Meta deduplicates it against a browser pixel event for the same order.',
      },
      {
        q: 'Can I use one license on several stores?',
        a: 'Each plan covers a set number of domains. You can release a site from your dashboard at any time and move that seat to another store.',
      },
      {
        q: 'How do I pay?',
        a: 'bKash, Nagad, bank transfer, or card through SSLCommerz. International customers can pay by card with Stripe.',
      },
    ],

    ctaTitle: 'Try it on your store this week',
    ctaLead: 'Seven days free, every feature unlocked. If it does not pay for itself, walk away.',
    backToTop: 'Back to top',
    footerTag: 'COD fraud prevention for WooCommerce',
    rights: 'All rights reserved.',
  },

  bn: {
    dir: 'bn',
    nav: { features: 'ফিচার', how: 'যেভাবে কাজ করে', pricing: 'প্রাইসিং', faq: 'প্রশ্ন' },
    signIn: 'সাইন ইন',
    start: 'ফ্রি ট্রায়াল শুরু করুন',
    startShort: 'ফ্রি ট্রায়াল',
    dashboard: 'ড্যাশবোর্ডে যান',
    dashboardShort: 'ড্যাশবোর্ড',

    heroKicker: 'বাংলাদেশের WooCommerce COD স্টোরের জন্য',
    heroTitle: 'ফেক অর্ডারে আর লস নয়',
    heroLead:
      'Bizscal ফেক ক্যাশ-অন-ডেলিভারি অর্ডার কুরিয়ারে যাওয়ার আগেই আটকায়, আর Meta-তে Purchase ইভেন্ট পাঠায় শুধু অর্ডার কনফার্ম হওয়ার পর — তাই আপনার পিক্সেল আসল ক্রেতা থেকে শেখে, ফেক অর্ডার থেকে নয়।',
    heroNote: '৭ দিনের ফ্রি ট্রায়াল · কার্ড লাগবে না · যেকোনো WooCommerce থিমে চলে',

    problemTitle: 'একটা ফেক অর্ডারে তিনবার লস',
    problems: [
      { t: 'ডেলিভারি খরচ নষ্ট', d: 'পার্সেল ফেরত এলে কুরিয়ারকে দুই দিকের চার্জই দিতে হয়।' },
      { t: 'স্টক আটকে থাকে', d: 'ফেরত আসা পার্সেলে আটকে থাকা পণ্য আপনি বিক্রি করতে পারছেন না।' },
      { t: 'পিক্সেল ভুল শেখে', d: 'ফেক অর্ডারের Purchase ইভেন্ট Meta-কে আরও এমন ক্রেতা খুঁজতে শেখায়।' },
    ],

    featuresTitle: 'সবকিছু এক প্লাগইনে',
    featuresLead: 'সাতটি ফ্রড লেয়ার, কুরিয়ার হিস্ট্রি আর কনফার্মড-অর্ডার ট্র্যাকিং — সবই আপনার WordPress অ্যাডমিন থেকে।',
    features: [
      {
        t: 'কুরিয়ার সাকসেস রেশিও',
        d: 'পণ্য পাঠানোর আগেই দেখুন কাস্টমারের ডেলিভারি হিস্ট্রি — Pathao, SteadFast, RedX, PaperFly, ParcelDex, CourrierFast জুড়ে। রঙসহ রেশিও অর্ডার লিস্টেই দেখাবে।',
      },
      {
        t: 'মাল্টি-লেয়ার রিস্ক স্কোরিং',
        d: 'হানিপট, IP রেট লিমিট, ডিভাইস ফিঙ্গারপ্রিন্ট, কুলডাউন, ফোন অর্ডার লিমিট, কুরিয়ার হিস্ট্রি ও VPN ডিটেকশন — প্রতিটির আলাদা ওয়েট নিয়ে একটাই রিস্ক স্কোর।',
      },
      {
        t: 'কনফার্মড-অর্ডার Meta ট্র্যাকিং',
        d: 'Conversion API দিয়ে Purchase ইভেন্ট যায় শুধু অর্ডার কনফার্ম করলে, চেকআউটে নয়। বাতিল বা অকনফার্মড অর্ডার কখনো পিক্সেলে পৌঁছায় না।',
      },
      {
        t: 'স্মার্ট OTP',
        d: 'সন্দেহজনক অর্ডার সরাসরি ব্লক না করে SMS ভেরিফিকেশন চায়, তাই আসল কাস্টমার আটকায় না।',
      },
      {
        t: 'ব্লক ও অ্যালাউ লিস্ট',
        d: 'ফোন, IP বা ডিভাইস স্থায়ীভাবে ব্লক করুন, কিংবা নিয়মিত ক্রেতাদের হোয়াইটলিস্ট করুন। ফেরত পার্সেল থেকে নম্বর আপনাআপনি ব্লক লিস্টে যেতে পারে।',
      },
      {
        t: 'পূর্ণ অ্যাক্টিভিটি লগ',
        d: 'প্রতিটি ব্লক, OTP, লুকআপ ও Meta ইভেন্ট কারণসহ লগ হয় — অনুমান না করে নিয়ম ঠিক করতে পারবেন।',
      },
    ],

    howTitle: 'যেভাবে কাজ করে',
    how: [
      { t: 'ইনস্টল ও অ্যাক্টিভেট', d: 'WordPress-এ প্লাগইন যোগ করুন, লাইসেন্স কী বসান, Activate চাপুন।' },
      { t: 'লেয়ার চালু করুন', d: 'প্রথমে টেস্ট মোডে দেখুন কী কী ব্লক হতো, তারপর লাইভ করুন।' },
      { t: 'অর্ডার কনফার্ম করুন', d: 'আগের মতোই কল করুন। Confirmed মার্ক করার সাথে সাথে Purchase ইভেন্ট Meta-তে যাবে।' },
      { t: 'লস কমতে দেখুন', d: 'ফেক অর্ডার চেকআউটেই আটকাবে, আর আপনার অ্যাড খরচ যাবে আসল ক্রেতাদের পেছনে।' },
    ],

    pricingTitle: 'একবার পেমেন্ট, আজীবন',
    pricingLead: 'তিন দিন ফ্রি ব্যবহার করে দেখুন। পছন্দ হলে একবার পেমেন্ট করেই আজীবন — কোনো রিনিউ নেই।',
    perYear: 'প্রতি বছর',
    perDays: (n) => `প্রতি ${n} দিন`,
    oneTime: 'একবারের পেমেন্ট',
    free: 'ফ্রি',
    sites: (n) => `${n}টি ওয়েবসাইট`,
    lookups: (n) => (n ? `মাসে ${n.toLocaleString()} কুরিয়ার লুকআপ` : 'আনলিমিটেড কুরিয়ার লুকআপ'),
    trialBadge: (n) => `${n} দিনের ফ্রি ট্রায়াল`,
    choose: 'শুরু করুন',
    pricingFallback: 'প্রাইসিং লোড হচ্ছে — অথবা সাইন আপ করে দেখুন।',

    faqTitle: 'সাধারণ প্রশ্ন',
    faq: [
      {
        q: 'নিজের bdcourier API key লাগবে?',
        a: 'না। কুরিয়ার লুকআপ আপনার Bizscal অ্যাকাউন্ট দিয়েই চলে, তাই সাইটে কোনো সিক্রেট কী রাখতে হয় না। নিজের কী থাকলে সেটাও ব্যবহার করতে পারেন।',
      },
      {
        q: 'আসল কাস্টমার ব্লক হয়ে যাবে না তো?',
        a: 'প্রতিটি লেয়ার আলাদাভাবে চালু/বন্ধ করা যায়। প্রথমে টেস্ট মোডে চালান — কোনো অর্ডার না আটকিয়েই প্লাগইন রেকর্ড করে রাখবে কী কী ব্লক হতো, দেখে থ্রেশহোল্ড ঠিক করে নিন।',
      },
      {
        q: 'Meta Purchase ইভেন্টের কী হয়?',
        a: 'চেকআউটে ট্র্যাকিং ডেটা জমা থাকে, ইভেন্ট যায় না। আপনি যে স্ট্যাটাসকে কনফার্মড ধরবেন সেখানে অর্ডার গেলেই ইভেন্ট যায়। বাতিল বা ফেরত অর্ডার কখনো ইভেন্ট পাঠায় না।',
      },
      {
        q: 'আমার পিক্সেলের সাথে ডাবল কাউন্ট হবে?',
        a: 'না। প্রতিটি ইভেন্টে আলাদা event ID থাকে, তাই একই অর্ডারের ব্রাউজার পিক্সেল ইভেন্টের সাথে Meta নিজেই ডিডুপ্লিকেট করে।',
      },
      {
        q: 'একটা লাইসেন্স কয়টা সাইটে চলবে?',
        a: 'প্ল্যান অনুযায়ী নির্দিষ্ট সংখ্যক ডোমেইন। ড্যাশবোর্ড থেকে যেকোনো সময় একটা সাইট রিলিজ করে অন্য স্টোরে সরাতে পারবেন।',
      },
      {
        q: 'পেমেন্ট কীভাবে করব?',
        a: 'বিকাশ, নগদ, ব্যাংক ট্রান্সফার, অথবা SSLCommerz দিয়ে কার্ডে। আন্তর্জাতিক গ্রাহকরা Stripe দিয়ে কার্ডে দিতে পারেন।',
      },
    ],

    ctaTitle: 'এই সপ্তাহেই আপনার স্টোরে দেখুন',
    ctaLead: 'সাত দিন ফ্রি, সব ফিচার খোলা। কাজে না লাগলে ছেড়ে দিন।',
    backToTop: 'উপরে ফিরে যান',
    footerTag: 'WooCommerce-এর জন্য COD ফ্রড প্রিভেনশন',
    rights: 'সর্বস্বত্ব সংরক্ষিত।',
  },
};

const LANG_KEY = 'bizscal.lang';

function useLang() {
  const [lang, setLang] = useState(() => {
    try {
      return localStorage.getItem(LANG_KEY) || 'en';
    } catch {
      return 'en';
    }
  });

  useEffect(() => {
    try {
      localStorage.setItem(LANG_KEY, lang);
    } catch {
      /* private mode — the choice just won't persist */
    }
  }, [lang]);

  return [lang, setLang];
}

/* ---------------------------------------------------------------- sections */

function scrollToId(id) {
  const el = document.getElementById(id);
  if (!el) return;
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.scrollIntoView({ behavior: reduced ? 'auto' : 'smooth', block: 'start' });
  // Keep the URL shareable without letting the browser do its own scrolling.
  window.history.replaceState(null, '', `#${id}`);
}

/** In-page link that works inside the landing page's own scroll container. */
function AnchorLink({ id, className, children }) {
  return (
    <a
      href={`#${id}`}
      className={className}
      onClick={(e) => {
        e.preventDefault();
        scrollToId(id);
      }}
    >
      {children}
    </a>
  );
}

function Logo() {
  return (
    <span className="lp-logo">
      <span className="brand-mark">B</span>
      <span>
        <span className="brand-name">Bizscal</span>
        <span className="brand-sub">Fraud Prevention</span>
      </span>
    </span>
  );
}

function PricingCards({ t, plans }) {
  if (!plans) return <p className="lp-muted lp-center">{t.pricingFallback}</p>;

  return (
    <div className="lp-plans">
      {plans.map((plan) => {
        const free = plan.priceBdt === 0;
        return (
          <div className={`lp-plan${isLifetimePlan(plan) ? ' lp-plan-featured' : ''}`} key={plan.id}>
            {isLifetimePlan(plan) ? <span className="lp-plan-tag">{t.oneTime}</span> : null}
            <h3>{plan.name}</h3>
            <div className="lp-plan-price">
              {free ? t.free : money(plan.priceBdt)}
              {!free ? (
                <span className="lp-plan-per">
                  {isLifetimePlan(plan)
                    ? t.oneTime
                    : plan.intervalDays === 365
                      ? t.perYear
                      : t.perDays(plan.intervalDays)}
                </span>
              ) : null}
            </div>
            <ul className="lp-plan-list">
              <li>{t.sites(plan.maxDomains)}</li>
              <li>{t.lookups(plan.monthlyLookups)}</li>
              {plan.features.slice(0, 4).map((f) => (
                <li key={f}>{f}</li>
              ))}
            </ul>
            {plan.trialDays > 0 ? <span className="lp-plan-trial">{t.trialBadge(plan.trialDays)}</span> : null}
            <Link className="btn lp-plan-btn" to="/register">
              {t.choose}
            </Link>
          </div>
        );
      })}
    </div>
  );
}

function Faq({ items }) {
  return (
    <div className="lp-faq">
      {items.map((item) => (
        <details key={item.q}>
          <summary>{item.q}</summary>
          <p>{item.a}</p>
        </details>
      ))}
    </div>
  );
}

function BackToTop({ scroller, label }) {
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = scroller.current;
    if (!el) return undefined;

    // The page scrolls inside .lp, not the window, so listen on the element.
    const onScroll = () => setVisible(el.scrollTop > 600);
    onScroll();
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
  }, [scroller]);

  const toTop = () => {
    const el = scroller.current;
    if (!el) return;
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    el.scrollTo({ top: 0, behavior: reduced ? 'auto' : 'smooth' });
  };

  return (
    <button
      type="button"
      className={`lp-top${visible ? ' is-visible' : ''}`}
      onClick={toTop}
      aria-label={label}
      title={label}
      // Hidden from tab order while off-screen, so keyboard users do not
      // land on a button they cannot see.
      tabIndex={visible ? 0 : -1}
      aria-hidden={!visible}
    >
      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
        strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M12 19V5" />
        <path d="m5 12 7-7 7 7" />
      </svg>
    </button>
  );
}

/* -------------------------------------------------------------------- page */

export default function Landing() {
  const [lang, setLang] = useLang();
  const { user } = useAuth();
  const [plans, setPlans] = useState(null);
  const scroller = useRef(null);
  const t = COPY[lang];

  useEffect(() => {
    let alive = true;
    // Public endpoint — the pricing shown here is the real, live plan table.
    api('/plans')
      .then((data) => alive && setPlans(data.plans))
      .catch(() => alive && setPlans(null));
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    const id = window.location.hash.slice(1);
    if (!id) return undefined;
    // Wait a frame so the section exists before scrolling to it.
    const timer = setTimeout(() => scrollToId(id), 80);
    return () => clearTimeout(timer);
  }, []);

  return (
    <div className={`lp lp-${t.dir}`} ref={scroller}>
      <header className="lp-nav">
        <div className="lp-nav-inner">
          <Link to="/" className="lp-nav-brand"><Logo /></Link>

          <nav className="lp-nav-links">
            <AnchorLink id="features">{t.nav.features}</AnchorLink>
            <AnchorLink id="how">{t.nav.how}</AnchorLink>
            <AnchorLink id="pricing">{t.nav.pricing}</AnchorLink>
            <AnchorLink id="faq">{t.nav.faq}</AnchorLink>
          </nav>

          <div className="lp-nav-actions">
            <div className="lp-lang" role="group" aria-label="Language">
              <button
                type="button"
                className={lang === 'en' ? 'active' : ''}
                onClick={() => setLang('en')}
                aria-pressed={lang === 'en'}
              >
                EN
              </button>
              <button
                type="button"
                className={lang === 'bn' ? 'active' : ''}
                onClick={() => setLang('bn')}
                aria-pressed={lang === 'bn'}
              >
                বাংলা
              </button>
            </div>

            {user ? (
              <Link className="btn btn-sm lp-nav-cta" to="/dashboard">
                <span className="lp-full">{t.dashboard}</span>
                <span className="lp-short">{t.dashboardShort}</span>
              </Link>
            ) : (
              <>
                <Link className="lp-signin" to="/login">{t.signIn}</Link>
                <Link className="btn btn-sm lp-nav-cta" to="/register">
                  <span className="lp-full">{t.start}</span>
                  <span className="lp-short">{t.startShort}</span>
                </Link>
              </>
            )}
          </div>
        </div>
      </header>

      <main>
        <section className="lp-hero">
          <div className="lp-wrap">
            <span className="lp-kicker">{t.heroKicker}</span>
            <h1>{t.heroTitle}</h1>
            <p className="lp-lead">{t.heroLead}</p>
            <div className="lp-hero-cta">
              <Link className="btn lp-btn-lg" to={user ? '/dashboard' : '/register'}>
                {user ? t.dashboard : t.start}
              </Link>
              <AnchorLink id="how" className="btn btn-ghost lp-btn-lg">{t.nav.how}</AnchorLink>
            </div>
            <p className="lp-note">{t.heroNote}</p>
          </div>

          <div className="lp-wrap">
            <div className="lp-shot" aria-hidden="true">
              <div className="lp-shot-bar">
                <span /><span /><span />
                <em>Orders — WooCommerce</em>
              </div>
              <table className="lp-shot-table">
                <thead>
                  <tr><th>Order</th><th>Total</th><th>Success ratio</th><th>Status</th></tr>
                </thead>
                <tbody>
                  <tr>
                    <td>#1042</td><td>৳919</td>
                    <td><span className="badge badge-good">100%</span></td>
                    <td><span className="badge badge-warn">pending</span></td>
                  </tr>
                  <tr>
                    <td>#1041</td><td>৳1,450</td>
                    <td><span className="badge badge-warn">67%</span></td>
                    <td><span className="badge badge-good">confirmed</span></td>
                  </tr>
                  <tr>
                    <td>#1040</td><td>৳780</td>
                    <td><span className="badge badge-bad">14%</span></td>
                    <td><span className="badge badge-bad">blocked</span></td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>
        </section>

        <section className="lp-section lp-problem">
          <div className="lp-wrap">
            <h2>{t.problemTitle}</h2>
            <div className="lp-grid lp-grid-3">
              {t.problems.map((p, i) => (
                <div className="lp-card lp-problem-card" key={p.t}>
                  <span className="lp-num">{i + 1}</span>
                  <h3>{p.t}</h3>
                  <p>{p.d}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="lp-section" id="features">
          <div className="lp-wrap">
            <h2>{t.featuresTitle}</h2>
            <p className="lp-sub">{t.featuresLead}</p>
            <div className="lp-grid lp-grid-3">
              {t.features.map((f) => (
                <div className="lp-card" key={f.t}>
                  <h3>{f.t}</h3>
                  <p>{f.d}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section className="lp-section lp-how" id="how">
          <div className="lp-wrap">
            <h2>{t.howTitle}</h2>
            <ol className="lp-steps">
              {t.how.map((s, i) => (
                <li key={s.t}>
                  <span className="lp-step-num">{i + 1}</span>
                  <div>
                    <h3>{s.t}</h3>
                    <p>{s.d}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="lp-section" id="pricing">
          <div className="lp-wrap">
            <h2>{t.pricingTitle}</h2>
            <p className="lp-sub">{t.pricingLead}</p>
            <PricingCards t={t} plans={plans} />
          </div>
        </section>

        <section className="lp-section" id="faq">
          <div className="lp-wrap lp-wrap-narrow">
            <h2>{t.faqTitle}</h2>
            <Faq items={t.faq} />
          </div>
        </section>

        <section className="lp-section lp-cta">
          <div className="lp-wrap lp-center">
            <h2>{t.ctaTitle}</h2>
            <p className="lp-sub">{t.ctaLead}</p>
            <Link className="btn lp-btn-lg" to={user ? '/dashboard' : '/register'}>
              {user ? t.dashboard : t.start}
            </Link>
          </div>
        </section>
      </main>

      <footer className="lp-footer">
        <div className="lp-wrap lp-footer-inner">
          <div>
            <Logo />
            <p className="lp-muted lp-small">{t.footerTag}</p>
          </div>
          <div className="lp-footer-links">
            <AnchorLink id="features">{t.nav.features}</AnchorLink>
            <AnchorLink id="pricing">{t.nav.pricing}</AnchorLink>
            <AnchorLink id="faq">{t.nav.faq}</AnchorLink>
            <Link to="/login">{t.signIn}</Link>
          </div>
        </div>
        <div className="lp-wrap lp-small lp-muted lp-copyright">
          © {new Date().getFullYear()} Bizscal · Maxbles Digital. {t.rights}
        </div>
      </footer>

      <BackToTop scroller={scroller} label={t.backToTop} />
    </div>
  );
}

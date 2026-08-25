import { Link } from 'react-router-dom';

/**
 * Shared frame for sign-in and sign-up: a real header and footer so the pages
 * feel part of the site, and a side panel that keeps the value proposition
 * visible while someone is filling the form.
 */
export default function AuthLayout({ title, subtitle, alt, aside, children }) {
  return (
    <div className="auth-shell">
      <header className="auth-nav">
        <Link to="/" className="auth-brand">
          <span className="brand-mark">B</span>
          <span>
            <span className="brand-name">Bizscal</span>
            <span className="brand-sub">Fraud Prevention</span>
          </span>
        </Link>

        <nav className="auth-nav-links">
          <Link to="/">← Back to site</Link>
          {alt ? (
            <Link className="btn btn-ghost btn-sm" to={alt.to}>
              {alt.label}
            </Link>
          ) : null}
        </nav>
      </header>

      <main className="auth-main">
        <div className="auth-split">
          <section className="auth-form-side">
            <h1>{title}</h1>
            {subtitle ? <p className="auth-sub">{subtitle}</p> : null}
            {children}

            {alt ? (
              <p className="auth-alt">
                {alt.prompt} <Link to={alt.to}>{alt.label}</Link>
              </p>
            ) : null}
          </section>

          {aside ? (
            <aside className="auth-aside">
              <h2>{aside.title}</h2>
              <ul>
                {aside.points.map((point) => (
                  <li key={point}>{point}</li>
                ))}
              </ul>
              {aside.note ? <p className="auth-aside-note">{aside.note}</p> : null}
            </aside>
          ) : null}
        </div>
      </main>

      <footer className="auth-footer">
        <span>© {new Date().getFullYear()} Bizscal · Maxbles Digital</span>
        <nav>
          <Link to="/">Home</Link>
          <Link to="/#pricing">Pricing</Link>
          <Link to="/#faq">FAQ</Link>
        </nav>
      </footer>
    </div>
  );
}

import { useEffect, useState } from 'react';

export const Spinner = ({ label = 'Loading…' }) => <div className="spinner">{label}</div>;

export const Empty = ({ children }) => <div className="empty">{children}</div>;

export function Alert({ kind = 'info', children }) {
  if (!children) return null;
  return <div className={`alert alert-${kind}`}>{children}</div>;
}

const BADGE_TONE = {
  ACTIVE: 'good',
  PAID: 'good',
  TRIALING: 'warn',
  PENDING: 'warn',
  PAST_DUE: 'warn',
  SUSPENDED: 'bad',
  REVOKED: 'bad',
  EXPIRED: 'bad',
  FAILED: 'bad',
  REJECTED: 'bad',
  CANCELLED: 'mute',
  DEACTIVATED: 'mute',
  REFUNDED: 'mute',
};

export function Badge({ value, tone }) {
  const resolved = tone || BADGE_TONE[value] || 'mute';
  const label = String(value || '—').replace(/_/g, ' ').toLowerCase();
  return <span className={`badge badge-${resolved}`}>{label}</span>;
}

/** Success-ratio pill — the same colour rules the WordPress plugin uses. */
export function RatioPill({ rate, total }) {
  if (!total) return <span className="muted">—</span>;
  const value = Number(rate);
  const tone = value >= 80 ? 'good' : value >= 50 ? 'warn' : 'bad';
  const text = Number.isInteger(value) ? value : value.toFixed(2);
  return <span className={`badge badge-${tone}`}>{text}%</span>;
}

export function CopyKey({ value }) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return undefined;
    const timer = setTimeout(() => setCopied(false), 1600);
    return () => clearTimeout(timer);
  }, [copied]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
    } catch {
      // Clipboard is blocked in some embedded contexts — selecting still works.
    }
  };

  return (
    <span className="key">
      {value}
      <button type="button" className="key-copy" onClick={copy}>
        {copied ? 'copied' : 'copy'}
      </button>
    </span>
  );
}

export function UsageBar({ used, limit }) {
  if (!limit) {
    return <div className="small muted">{used.toLocaleString()} lookups · unlimited</div>;
  }
  const pct = Math.min(100, Math.round((used / limit) * 100));
  return (
    <div>
      <div className="small muted">
        {used.toLocaleString()} / {limit.toLocaleString()} lookups this month
      </div>
      <div className={`bar${used >= limit ? ' over' : ''}`}>
        <span style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

const EyeIcon = ({ off }) => (
  <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"
    strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    {off ? (
      <>
        <path d="M9.9 4.24A9.1 9.1 0 0 1 12 4c7 0 10 8 10 8a18.5 18.5 0 0 1-2.16 3.19M6.61 6.61A18.6 18.6 0 0 0 2 12s3 8 10 8a9.1 9.1 0 0 0 5.39-1.61" />
        <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
        <line x1="2" y1="2" x2="22" y2="22" />
      </>
    ) : (
      <>
        <path d="M2 12s3-8 10-8 10 8 10 8-3 8-10 8-10-8-10-8Z" />
        <circle cx="12" cy="12" r="3" />
      </>
    )}
  </svg>
);

/**
 * Password field with a reveal toggle. Drop-in for <input type="password" /> —
 * every other prop is forwarded, so validation and autoComplete keep working.
 */
export function PasswordInput({ ...props }) {
  const [visible, setVisible] = useState(false);

  return (
    <span className="pw">
      <input {...props} type={visible ? 'text' : 'password'} />
      <button
        type="button"
        className="pw-toggle"
        onClick={() => setVisible((v) => !v)}
        aria-label={visible ? 'Hide password' : 'Show password'}
        aria-pressed={visible}
        title={visible ? 'Hide' : 'Show'}
        // Keep focus in the field so typing continues uninterrupted.
        onMouseDown={(e) => e.preventDefault()}
      >
        <EyeIcon off={visible} />
      </button>
    </span>
  );
}

export function Field({ label, hint, children }) {
  return (
    <label className="field">
      <span className="field-label">{label}</span>
      {children}
      {hint ? <span className="small muted" style={{ display: 'block', marginTop: 4 }}>{hint}</span> : null}
    </label>
  );
}

export function Modal({ title, subtitle, onClose, children }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="modal-back" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <div className="card-head" style={{ marginBottom: 16 }}>
          <div>
            <h2>{title}</h2>
            {subtitle ? <p className="page-sub">{subtitle}</p> : null}
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
            Close
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/** Small helper for the many "load once, show error" screens. */
export function useAsync(loader, deps = []) {
  const [state, setState] = useState({ loading: true, data: null, error: '' });

  const run = async () => {
    setState((s) => ({ ...s, loading: true, error: '' }));
    try {
      setState({ loading: false, data: await loader(), error: '' });
    } catch (err) {
      setState({ loading: false, data: null, error: err.message });
    }
  };

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const data = await loader();
        if (alive) setState({ loading: false, data, error: '' });
      } catch (err) {
        if (alive) setState({ loading: false, data: null, error: err.message });
      }
    })();
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { ...state, reload: run };
}

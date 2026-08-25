import { Navigate, NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { useAuth } from './lib/auth.jsx';
import { Spinner } from './components/ui.jsx';

import Landing from './pages/Landing.jsx';
import Login from './pages/Login.jsx';
import Register from './pages/Register.jsx';
import Dashboard from './pages/Dashboard.jsx';
import Licenses from './pages/Licenses.jsx';
import Plans from './pages/Plans.jsx';
import Billing from './pages/Billing.jsx';
import CourierLookup from './pages/CourierLookup.jsx';
import Profile from './pages/Profile.jsx';
import AdminOverview from './pages/admin/Overview.jsx';
import AdminUsers from './pages/admin/Users.jsx';
import AdminPlans from './pages/admin/Plans.jsx';
import AdminLicenses from './pages/admin/Licenses.jsx';
import AdminPayments from './pages/admin/Payments.jsx';
import AdminApiKeys from './pages/admin/ApiKeys.jsx';
import AdminUsage from './pages/admin/Usage.jsx';

function Sidebar() {
  const { user, logout, isAdmin } = useAuth();

  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-mark">B</div>
        <div>
          <div className="brand-name">Bizscal</div>
          <div className="brand-sub">Fraud Prevention</div>
        </div>
      </div>

      <nav className="nav">
        <span className="nav-label">My account</span>
        <NavLink to="/dashboard" end>Dashboard</NavLink>
        <NavLink to="/licenses">Licenses &amp; sites</NavLink>
        <NavLink to="/courier">Courier lookup</NavLink>
        <NavLink to="/plans">Plans</NavLink>
        <NavLink to="/billing">Billing</NavLink>
        <NavLink to="/profile">Profile</NavLink>

        {isAdmin ? (
          <>
            <span className="nav-label">Administration</span>
            <NavLink to="/admin"><span className="dot" />Overview</NavLink>
            <NavLink to="/admin/users">Clients</NavLink>
            <NavLink to="/admin/licenses">Licenses</NavLink>
            <NavLink to="/admin/payments">Payments</NavLink>
            <NavLink to="/admin/plans">Plans</NavLink>
            <NavLink to="/admin/api-keys">API keys</NavLink>
            <NavLink to="/admin/usage">Usage log</NavLink>
          </>
        ) : null}
      </nav>

      <div className="sidebar-foot">
        <div className="sidebar-user">{user?.name}</div>
        <div className="sidebar-mail">{user?.email}</div>
        <button type="button" className="btn btn-ghost btn-sm" onClick={logout}>
          Sign out
        </button>
      </div>
    </aside>
  );
}

function RequireAuth({ children, adminOnly = false }) {
  const { user, loading, isAdmin } = useAuth();
  const location = useLocation();

  if (loading) return <Spinner label="Checking your session…" />;
  if (!user) return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  if (adminOnly && !isAdmin) return <Navigate to="/dashboard" replace />;

  return (
    <div className="shell">
      <Sidebar />
      <main className="main">{children}</main>
    </div>
  );
}

const client = (element) => <RequireAuth>{element}</RequireAuth>;
const admin = (element) => <RequireAuth adminOnly>{element}</RequireAuth>;

export default function App() {
  return (
    <Routes>
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />

      <Route path="/" element={<Landing />} />

      <Route path="/dashboard" element={client(<Dashboard />)} />
      <Route path="/licenses" element={client(<Licenses />)} />
      <Route path="/courier" element={client(<CourierLookup />)} />
      <Route path="/plans" element={client(<Plans />)} />
      <Route path="/billing" element={client(<Billing />)} />
      <Route path="/profile" element={client(<Profile />)} />

      <Route path="/admin" element={admin(<AdminOverview />)} />
      <Route path="/admin/users" element={admin(<AdminUsers />)} />
      <Route path="/admin/licenses" element={admin(<AdminLicenses />)} />
      <Route path="/admin/payments" element={admin(<AdminPayments />)} />
      <Route path="/admin/plans" element={admin(<AdminPlans />)} />
      <Route path="/admin/api-keys" element={admin(<AdminApiKeys />)} />
      <Route path="/admin/usage" element={admin(<AdminUsage />)} />

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

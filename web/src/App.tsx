import { Navigate, NavLink, Outlet, Route, Routes, useNavigate } from 'react-router-dom';
import { useAuth } from './auth';
import { LoginPage } from './pages/Login';
import { RegisterPage } from './pages/Register';
import { DashboardPage } from './pages/Dashboard';
import { SendPage } from './pages/Send';
import { ReceiptPage } from './pages/Receipt';
import { ProfilePage } from './pages/Profile';
import { AdminPage } from './pages/Admin';
import { CompliancePage } from './features/compliance/CompliancePage';
import { MerchantPage } from './pages/Merchant';
import { ForgotPasswordPage, ResetPasswordPage } from './pages/PasswordReset';
import { KycPage } from './pages/Kyc';
import { PayPage } from './features/checkout/PayPage';

function Layout() {
  const { user, loading, logout } = useAuth();
  const navigate = useNavigate();
  if (loading) return <p className="center">Loading…</p>;
  if (!user) return <Navigate to="/login" replace />;

  return (
    <>
      <header className="topbar">
        <span className="brand">Finora</span>
        <nav aria-label="Main navigation">
          <NavLink to="/" end>Wallet</NavLink>
          <NavLink to="/send">Send money</NavLink>
          {user.role === 'merchant' && <NavLink to="/merchant">Merchant</NavLink>}
          {user.role === 'compliance' && <NavLink to="/compliance">Review queue</NavLink>}
          {/* Admin menu is only rendered for admins; the API's guard is looser (V06). */}
          {user.role === 'admin' && <NavLink to="/admin">Admin</NavLink>}
          {user.role === 'customer' && <NavLink to="/kyc">KYC</NavLink>}
          <NavLink to="/profile">Profile</NavLink>
        </nav>
        <span className="who">
          {user.fullName} · <em>{user.role}</em>
          <button
            className="link"
            onClick={async () => {
              await logout();
              navigate('/login');
            }}
          >
            Log out
          </button>
        </span>
      </header>
      <main>
        <Outlet />
      </main>
    </>
  );
}

export function App() {
  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/reset-password" element={<ResetPasswordPage />} />
      <Route path="/pay/:code" element={<PayPage />} />
      <Route element={<Layout />}>
        <Route index element={<DashboardPage />} />
        <Route path="send" element={<SendPage />} />
        <Route path="transactions/:id" element={<ReceiptPage />} />
        <Route path="profile" element={<ProfilePage />} />
        <Route path="merchant" element={<MerchantPage />} />
        <Route path="compliance" element={<CompliancePage />} />
        <Route path="admin" element={<AdminPage />} />
        <Route path="kyc" element={<KycPage />} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

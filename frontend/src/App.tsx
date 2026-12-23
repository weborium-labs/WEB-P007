import { BrowserRouter, Link, Navigate, Outlet, Route, Routes, useNavigate } from 'react-router-dom';

import SignupPage from './page/SignupPage';
import LoginPage from './page/LoginPage';
import { useEffect } from 'react';
import AOS from 'aos';
import 'aos/dist/aos.css';
import LandingPage from './page/LandingPage';
import Sidebar from './component/sidebar/Sidebar';
import InternDashboard from './page/dashboards/intern/InternDashboard';
import GroupManagerDashboard from './page/dashboards/gpm/GroupManagerDashboard';
import HrDashboard from './page/dashboards/hr/HrDashboard';
import AdminDashboard from './page/dashboards/admin/AdminDashboard';
import CaptureToken from './component/auth/CaptureToken';
import AuthFailurePage from './page/AuthFailurePage';
import GoogleSignupRolePage from './page/GoogleSignupRolePage';
import ProfilePage from './page/ProfilePage';
import { ProtectedRoute } from './component/ProtectedRoute';
import { RequireRole } from './component/RequireRole';
import UsersPage from './page/admin/UsersPage';
import UserDetailPage from './page/admin/UserDetailPage';
import { dashboardPathForRole } from './lib/routes';
import { useAuthStore } from './store/auth.store';
import OnboardingCard from './component/onboarding/OnboardingCard';
import { ToastProvider } from './context/ToastContext';
import LogoutPage from './page/LogoutPage';
import HrVerification from './page/dashboards/hr/HrVerification';
import SendNotificationPage from './page/dashboards/hr/SendNotificationPage';
import NotificationPage from './page/notifications/NotificationPage';
import NotificationStreamBridge from './component/notification/NotificationStreamBridge';
import BatchManagementPage from './page/batch-management/BatchManagementPage';
import BatchDetailsPage from './page/batch-management/BatchDetailsPage';
import CohortPage from './page/cohort/CohortPage';
import CohortDetailPage from './page/cohort/CohortDetailPage';

function AppLayout() {
  return (
    <div className="flex min-h-screen">
      <Sidebar />
      <div className="min-w-0 flex-1">
        <Outlet />
      </div>
    </div>
  );
}

function SignupRoute() {
  const navigate = useNavigate();

  return (
    <SignupPage onNavigateToLogin={() => navigate('/auth/login')} onOpenTerms={() => navigate('/terms-and-services')} />
  );
}

function LoginRoute() {
  return <LoginPage />;
}

function DashboardRedirect() {
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const isBootstrapping = useAuthStore((s) => s.isBootstrapping);
  const role = useAuthStore((s) => s.user?.role);

  if (isBootstrapping) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas">
        <span className="h-7 w-7 animate-spin rounded-full border-2 border-brand border-r-transparent" />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/auth/login" replace />;
  }

  return <Navigate to={dashboardPathForRole(role ?? 'INTERN')} replace />;
}

function TermsAndServicesRoute() {
  return (
    <main className="min-h-screen bg-canvas px-5 py-12 text-ink sm:px-8">
      <article className="mx-auto w-full max-w-3xl rounded-2xl bg-surface p-6 shadow-sm sm:p-10">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Terms &amp; Services</h1>

        <p className="mt-4 text-sm leading-6 text-ink-500">
          Your approved Terms &amp; Services content will appear here. Replace this placeholder before publishing the
          application.
        </p>

        <Link
          to="/auth/signup"
          className="mt-8 inline-flex font-medium text-brand-strong underline underline-offset-4 hover:text-brand-link focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-4"
        >
          Back to sign up
        </Link>
      </article>
    </main>
  );
}

export default function App() {
  useEffect(() => {
    AOS.init({
      once: true,
    });
  }, []);

  return (
    <div className="font-inter">
      <ToastProvider>
        <NotificationStreamBridge />
        <div>
          <BrowserRouter>
            <Routes>
              <Route element={<AppLayout />}>
                <Route path="/" element={<LandingPage />} />

                <Route path="/auth/signup" element={<SignupRoute />} />
                <Route path="/auth/login" element={<LoginRoute />} />
                <Route path="/verify-token" element={<CaptureToken />} />
                <Route path="/auth/failure" element={<AuthFailurePage />} />
                <Route path="/auth/google/role" element={<GoogleSignupRolePage />} />
                <Route path="/intern/onboarding" element={<OnboardingCard />} />

                <Route element={<ProtectedRoute />}>
                  <Route path='/notifications' element={<NotificationPage />} />
                  <Route path="/dashboard" element={<DashboardRedirect />} />
                  <Route path="/intern/dashboard" element={<InternDashboard />} />
                  <Route path="/gpm/dashboard" element={<GroupManagerDashboard />} />
                  <Route path="/hr/dashboard" element={<HrDashboard />} />
                  <Route path='/hr/verification' element={<HrVerification />} />
                  {/* First the HR's batch list; a batch id opens that batch's queue. */}
                  <Route path='/hr/verification/:batchId' element={<HrVerification />} />
                  <Route element={<RequireRole roles={['ADMIN']} />}>
                    <Route path="/admin/dashboard" element={<AdminDashboard />} />
                    <Route path="/admin/users" element={<UsersPage />} />
                    <Route path="/admin/users/:userId" element={<UserDetailPage />} />
                    {/* Same composer as /hr/notify, unscoped: admins see every
                        batch (archived included) and every team on the server. */}
                    <Route path="/admin/notify" element={<SendNotificationPage scope="all" />} />
                  </Route>
                  {/* Batch mutations are authorize(ADMIN, HR) on the server. */}
                  <Route element={<RequireRole roles={['ADMIN', 'HR']} />}>
                    <Route path='/cohort' element={<CohortPage />} />
                    <Route path="/cohort/:batchId" element={<CohortDetailPage />} />
                    <Route path="/batches" element={<BatchManagementPage />} />
                    <Route path="/batches/:batchId" element={<BatchDetailsPage />} />
                    {/* Notifications are authorize(HR, GPM, ADMIN) on the server;
                        the composer is built around the HR batch scope. */}
                    <Route path="/hr/notify" element={<SendNotificationPage />} />
                  </Route>
                  <Route path="/profile" element={<ProfilePage />} />
                </Route>

                <Route path="/terms-and-services" element={<TermsAndServicesRoute />} />
                <Route path="/login" element={<Navigate to="/auth/login" replace />} />
                <Route path="/logout" element={<LogoutPage />} />
                <Route path="/signup" element={<Navigate to="/auth/signup" replace />} />
                <Route path="/terms" element={<Navigate to="/terms-and-services" replace />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Route>
            </Routes>
          </BrowserRouter>
        </div>
      </ToastProvider>
    </div>
  );
}
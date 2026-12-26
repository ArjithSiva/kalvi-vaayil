import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { QueryClientProvider } from '@tanstack/react-query';
import { AuthModal } from './components/AuthModal.js';
import { Layout } from './components/Layout.js';
import { RequireAuth } from './components/RequireAuth.js';
import { DoorLoader } from './components/DoorLoader.js';
import { AuthProvider, useAuth } from './lib/authContext.js';
import { AuthModalProvider } from './lib/authModalContext.js';
import { PwaInstallProvider } from './lib/pwaInstallContext.js';
import { queryClient } from './lib/queryClient.js';

const PullToRefresh = lazy(() =>
  import('./components/PullToRefresh.js').then((m) => ({ default: m.PullToRefresh })),
);
const QuickTour = lazy(() =>
  import('./components/QuickTour.js').then((m) => ({ default: m.QuickTour })),
);

const HomePage = lazy(() => import('./pages/HomePage.js').then((m) => ({ default: m.HomePage })));
const DashboardPage = lazy(() =>
  import('./pages/DashboardPage.js').then((m) => ({ default: m.DashboardPage })),
);
const DiscoverPage = lazy(() =>
  import('./pages/DiscoverPage.js').then((m) => ({ default: m.DiscoverPage })),
);
const WorkshopDetailPage = lazy(() =>
  import('./pages/WorkshopDetailPage.js').then((m) => ({ default: m.WorkshopDetailPage })),
);
const LiveClassroomPage = lazy(() =>
  import('./pages/LiveClassroomPage.js').then((m) => ({ default: m.LiveClassroomPage })),
);
const TutorPage = lazy(() =>
  import('./pages/TutorPage.js').then((m) => ({ default: m.TutorPage })),
);
const CommunityPage = lazy(() =>
  import('./pages/CommunityPage.js').then((m) => ({ default: m.CommunityPage })),
);
const CertificatesPage = lazy(() =>
  import('./pages/CertificatesPage.js').then((m) => ({ default: m.CertificatesPage })),
);
const VerifyCertificatePage = lazy(() =>
  import('./pages/VerifyCertificatePage.js').then((m) => ({ default: m.VerifyCertificatePage })),
);
const SettingsPage = lazy(() =>
  import('./pages/SettingsPage.js').then((m) => ({ default: m.SettingsPage })),
);
const LoginPage = lazy(() =>
  import('./pages/LoginPage.js').then((m) => ({ default: m.LoginPage })),
);
const RegisterPage = lazy(() =>
  import('./pages/RegisterPage.js').then((m) => ({ default: m.RegisterPage })),
);
const OrganizerPage = lazy(() =>
  import('./pages/OrganizerPage.js').then((m) => ({ default: m.OrganizerPage })),
);
const AdminPage = lazy(() =>
  import('./pages/AdminPage.js').then((m) => ({ default: m.AdminPage })),
);
const NotificationsPage = lazy(() =>
  import('./pages/NotificationsPage.js').then((m) => ({ default: m.NotificationsPage })),
);
const PortfolioPage = lazy(() =>
  import('./pages/PortfolioPage.js').then((m) => ({ default: m.PortfolioPage })),
);
const GatePassPage = lazy(() =>
  import('./pages/GatePassPage.js').then((m) => ({ default: m.GatePassPage })),
);
const ForgotPasswordPage = lazy(() =>
  import('./pages/AuthUtilityPages.js').then((m) => ({ default: m.ForgotPasswordPage })),
);
const ResetPasswordPage = lazy(() =>
  import('./pages/AuthUtilityPages.js').then((m) => ({ default: m.ResetPasswordPage })),
);
const VerifyEmailPage = lazy(() =>
  import('./pages/AuthUtilityPages.js').then((m) => ({ default: m.VerifyEmailPage })),
);

const ChangePasswordPage = lazy(() =>
  import('./pages/ChangePasswordPage.js').then((m) => ({ default: m.ChangePasswordPage })),
);
const PathsPage = lazy(() =>
  import('./pages/PathsPage.js').then((m) => ({ default: m.PathsPage })),
);
const NotFoundPage = lazy(() =>
  import('./pages/NotFoundPage.js').then((m) => ({ default: m.NotFoundPage })),
);

function RootRoute() {
  const { user, loading } = useAuth();
  if (loading) {
    return <DoorLoader />;
  }
  if (user?.mustChangePassword) {
    return <Navigate to="/change-password" replace />;
  }
  return user ? <DashboardPage /> : <HomePage />;
}

export function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <AuthModalProvider>
          <PwaInstallProvider>
            <BrowserRouter>
              <Suspense fallback={<DoorLoader />}>
                <Routes>
                  <Route element={<Layout />}>
                    {/* Public routes */}
                    <Route index element={<RootRoute />} />
                    <Route path="discover" element={<DiscoverPage />} />
                    <Route path="paths" element={<PathsPage />} />
                    <Route path="workshops/:id" element={<WorkshopDetailPage />} />
                    <Route
                      path="workshops/:id/live"
                      element={
                        <RequireAuth>
                          <LiveClassroomPage />
                        </RequireAuth>
                      }
                    />
                    <Route path="verify/:verificationId" element={<VerifyCertificatePage />} />
                    <Route path="login" element={<LoginPage />} />
                    <Route path="register" element={<RegisterPage />} />
                    <Route path="forgot-password" element={<ForgotPasswordPage />} />
                    <Route path="reset-password" element={<ResetPasswordPage />} />
                    <Route path="verify-email" element={<VerifyEmailPage />} />
                    <Route path="p/:username" element={<PortfolioPage />} />

                    {/* Authenticated-only routes */}
                    <Route
                      path="tutor"
                      element={
                        <RequireAuth>
                          <TutorPage />
                        </RequireAuth>
                      }
                    />
                    <Route
                      path="community"
                      element={
                        <RequireAuth>
                          <CommunityPage />
                        </RequireAuth>
                      }
                    />
                    <Route
                      path="certificates"
                      element={
                        <RequireAuth>
                          <CertificatesPage />
                        </RequireAuth>
                      }
                    />
                    <Route
                      path="settings"
                      element={
                        <RequireAuth>
                          <SettingsPage />
                        </RequireAuth>
                      }
                    />
                    <Route
                      path="change-password"
                      element={
                        <RequireAuth>
                          <ChangePasswordPage />
                        </RequireAuth>
                      }
                    />
                    <Route
                      path="notifications"
                      element={
                        <RequireAuth>
                          <NotificationsPage />
                        </RequireAuth>
                      }
                    />
                    <Route
                      path="gatepass/:workshopId"
                      element={
                        <RequireAuth>
                          <GatePassPage />
                        </RequireAuth>
                      }
                    />
                    <Route
                      path="organizer"
                      element={
                        <RequireAuth>
                          <OrganizerPage />
                        </RequireAuth>
                      }
                    />
                    <Route
                      path="admin"
                      element={
                        <RequireAuth>
                          <AdminPage />
                        </RequireAuth>
                      }
                    />
                    <Route path="*" element={<NotFoundPage />} />
                  </Route>
                </Routes>
              </Suspense>
              <AuthModal />
              <Suspense fallback={null}>
                <QuickTour />
                <PullToRefresh />
              </Suspense>
            </BrowserRouter>
          </PwaInstallProvider>
        </AuthModalProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}

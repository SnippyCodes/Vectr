import { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LLMProvider } from './context/LLMProviderContext';
import { ToastProvider } from './components/Toast';
import ErrorBoundary from './components/ErrorBoundary';
import AppLayout from './components/AppLayout';
import { ROUTES } from './constants';
import { safeNextPath, withNext } from './lib/navigation';
import { captureUrlContext, initAnalytics, peekPendingRepoRedirect, trackPageView } from './lib/analytics';

import LandingPage from './pages/LandingPage';
import LoginPage from './pages/LoginPage';
import PATPage from './pages/PATPage';
import DashboardPage from './pages/DashboardPage';
import ContributePage from './pages/ContributePage';
import IssueDashboardPage from './pages/IssueDashboardPage';
import DraftPRPage from './pages/DraftPRPage';
import SettingsPage from './pages/SettingsPage';
import GrowthPage from './pages/GrowthPage';
import PricingPage from './pages/PricingPage';
import ProgramsPage from './pages/ProgramsPage';
import LegalPage from './pages/LegalPage';
import CookieBanner from './components/CookieBanner';

function RouteTracker() {
  const location = useLocation();

  useEffect(() => {
    captureUrlContext(location.search);
    trackPageView(location.pathname);
  }, [location.pathname, location.search]);

  return null;
}

function HomeGate() {
  const { isAuthenticated } = useAuth();
  const location = useLocation();
  const forcePreview = new URLSearchParams(location.search).get('preview') === '1';

  if (isAuthenticated && !forcePreview) {
    return <Navigate to={ROUTES.DASHBOARD} replace />;
  }
  return <LandingPage />;
}

function LoginGate() {
  const { user } = useAuth();
  const location = useLocation();
  if (!user) return <LoginPage />;
  const safeNext = safeNextPath(location.search);
  if (safeNext === ROUTES.PRICING) return <Navigate to={ROUTES.PRICING} replace />;
  if (!user.hasPat) return <Navigate to={safeNext ? withNext(ROUTES.PAT, safeNext) : ROUTES.PAT} replace />;
  if (safeNext) return <Navigate to={safeNext} replace />;
  const repo = peekPendingRepoRedirect();
  return <Navigate to={repo ? `${ROUTES.CONTRIBUTE}?repo=${encodeURIComponent(repo)}` : ROUTES.DASHBOARD} replace />;
}

function ProtectedRoute({ children }) {
  const { isAuthenticated } = useAuth();
  const { pathname, search } = useLocation();
  return isAuthenticated ? children : <Navigate to={withNext(ROUTES.LOGIN, pathname + search)} replace />;
}

function AppRoutes() {
  const { isAuthenticated } = useAuth();

  return (
    <Routes>
      {/* Public */}
      <Route path={ROUTES.HOME} element={<HomeGate />} />
      <Route path={ROUTES.EXPLORE} element={<LandingPage initialSection="explorer" />} />
      <Route path={ROUTES.LOGIN} element={<LoginGate />} />
      <Route path={ROUTES.PRICING} element={<PricingPage />} />
      <Route element={isAuthenticated ? <AppLayout /> : undefined}>
        <Route path={ROUTES.PROGRAMS} element={<ProgramsPage />} />
      </Route>
      <Route path={ROUTES.TERMS} element={<LegalPage />} />
      <Route path={ROUTES.PRIVACY} element={<LegalPage />} />
      <Route path={ROUTES.COOKIES} element={<LegalPage />} />
      <Route path={ROUTES.REFUNDS} element={<LegalPage />} />

      {/* Auth required — standalone layout */}
      <Route path={ROUTES.PAT} element={<ProtectedRoute><PATPage /></ProtectedRoute>} />

      {/* Auth required — with sidebar */}
      <Route element={<ProtectedRoute><AppLayout /></ProtectedRoute>}>
        <Route path={ROUTES.DASHBOARD} element={<DashboardPage />} />
        <Route path={ROUTES.CONTRIBUTE} element={<ContributePage />} />
        <Route path={ROUTES.ISSUE} element={<IssueDashboardPage />} />
        <Route path={ROUTES.DRAFT_PR} element={<DraftPRPage />} />
        <Route path={ROUTES.SETTINGS} element={<SettingsPage />} />
        <Route path={ROUTES.GROWTH} element={<GrowthPage />} />
      </Route>

      {/* Fallback */}
      <Route path="*" element={<Navigate to={isAuthenticated ? ROUTES.DASHBOARD : ROUTES.HOME} replace />} />
    </Routes>
  );
}

export default function App() {
  useEffect(() => {
    initAnalytics();
  }, []);

  return (
    <ErrorBoundary>
      <BrowserRouter>
        <RouteTracker />
        <AuthProvider>
          <ToastProvider>
            <LLMProvider>
              <AppRoutes />
              <CookieBanner />
            </LLMProvider>
          </ToastProvider>
        </AuthProvider>
      </BrowserRouter>
    </ErrorBoundary>
  );
}

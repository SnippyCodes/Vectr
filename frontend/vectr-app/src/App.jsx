import { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate, useLocation } from 'react-router-dom';
import { Analytics } from '@vercel/analytics/react';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LLMProvider } from './context/LLMProviderContext';
import { ToastProvider } from './components/Toast';
import ErrorBoundary from './components/ErrorBoundary';
import ProtectedRoute from './components/ProtectedRoute';
import AppLayout from './components/AppLayout';
import { ROUTES } from './constants';
import { captureUrlContext, initAnalytics, trackPageView } from './lib/analytics';

import LandingPage from './pages/LandingPage';
import LoginPage from './pages/LoginPage';
import PATPage from './pages/PATPage';
import DashboardPage from './pages/DashboardPage';
import ContributePage from './pages/ContributePage';
import IssueDashboardPage from './pages/IssueDashboardPage';
import DraftPRPage from './pages/DraftPRPage';
import SettingsPage from './pages/SettingsPage';
import GrowthPage from './pages/GrowthPage';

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

function AppRoutes() {
  const { isAuthenticated } = useAuth();

  return (
    <Routes>
      {/* Public */}
      <Route path={ROUTES.HOME} element={<HomeGate />} />
      <Route path={ROUTES.EXPLORE} element={<LandingPage initialSection="explorer" />} />
      <Route path={ROUTES.LOGIN} element={isAuthenticated ? <Navigate to={ROUTES.DASHBOARD} replace /> : <LoginPage />} />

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
          <LLMProvider>
            <ToastProvider>
              <AppRoutes />
            </ToastProvider>
          </LLMProvider>
        </AuthProvider>
        <Analytics />
      </BrowserRouter>
    </ErrorBoundary>
  );
}

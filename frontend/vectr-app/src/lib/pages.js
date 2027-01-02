import { lazy } from 'react';

const loaders = {
    PATPage: () => import('../pages/PATPage'),
    DashboardPage: () => import('../pages/DashboardPage'),
    ContributePage: () => import('../pages/ContributePage'),
    IssueDashboardPage: () => import('../pages/IssueDashboardPage'),
    DraftPRPage: () => import('../pages/DraftPRPage'),
    SettingsPage: () => import('../pages/SettingsPage'),
};

export const PATPage = lazy(loaders.PATPage);
export const DashboardPage = lazy(loaders.DashboardPage);
export const ContributePage = lazy(loaders.ContributePage);
export const IssueDashboardPage = lazy(loaders.IssueDashboardPage);
export const DraftPRPage = lazy(loaders.DraftPRPage);
export const SettingsPage = lazy(loaders.SettingsPage);
export const GrowthPage = lazy(() => import('../pages/GrowthPage'));
export const PricingPage = lazy(() => import('../pages/PricingPage'));
export const ProgramsPage = lazy(() => import('../pages/ProgramsPage'));
export const LegalPage = lazy(() => import('../pages/LegalPage'));

/**
 * Fetch the signed-in pages while the visitor is still on the login form.
 * It also means a new deployment cannot break navigation for someone already signed in.
 */
export const preloadAppPages = () => Promise.allSettled(Object.values(loaders).map((load) => load()));

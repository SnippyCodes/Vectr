import { ROUTES } from '../constants';

/** Read ?next=, accepting only paths inside this app. */
export function safeNextPath(search) {
    const next = new URLSearchParams(search).get('next');
    if (!next) return null;
    try {
        const url = new URL(next, window.location.origin);
        const isOwnPath = next.startsWith('/') && url.origin === window.location.origin;
        return isOwnPath ? url.pathname + url.search : null;
    } catch {
        return null;
    }
}

export const withNext = (route, path) => `${route}?next=${encodeURIComponent(path)}`;

export const issuesForOrg = (org) => `${ROUTES.CONTRIBUTE}?org=${encodeURIComponent(org)}`;
export const issuesForRepo = (repo) => `${ROUTES.CONTRIBUTE}?repo=${encodeURIComponent(repo)}`;

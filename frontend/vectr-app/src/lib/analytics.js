const UTM_STORAGE_KEY = 'vectr_utm';
const PENDING_REPO_KEY = 'vectr_pending_repo';
export const COOKIE_CONSENT_KEY = 'vectr_cookie_consent';
const REPO_SLUG_RE = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/;

let analyticsInitialized = false;
let posthog = null; // Downloaded only after consent
let pendingEvents = [];

export function getCookieConsent() {
    try {
        return localStorage.getItem(COOKIE_CONSENT_KEY);
    } catch {
        return null;
    }
}

export function setCookieConsent(value) {
    try {
        localStorage.setItem(COOKIE_CONSENT_KEY, value);
    } catch {
        // Ignore storage errors.
    }
    if (value === 'accepted') {
        initAnalytics();
        trackPageView(window.location.pathname);
    } else if (analyticsInitialized) {
        pendingEvents = [];
        try {
            posthog?.opt_out_capturing();
        } catch {
            // Ignore blocked SDK errors.
        }
    }
}

export function isValidRepoSlug(value) {
    return typeof value === 'string' && REPO_SLUG_RE.test(value.trim());
}

export function initAnalytics() {
    if (analyticsInitialized) return;
    if (getCookieConsent() !== 'accepted') return;
    const key = import.meta.env.VITE_POSTHOG_KEY;
    if (!key) return;
    analyticsInitialized = true;
    import('posthog-js')
        .then(({ default: client }) => {
            if (getCookieConsent() !== 'accepted') return;
            client.init(key, {
                api_host: import.meta.env.VITE_POSTHOG_HOST || 'https://us.i.posthog.com',
                autocapture: false,
                capture_pageview: false,
                disable_session_recording: true,
                person_profiles: 'identified_only',
            });
            posthog = client;
            pendingEvents.splice(0).forEach(([name, properties]) => client.capture(name, properties));
        })
        .catch(() => { /* blocked by a privacy extension */ });
}

export function captureUrlContext(searchString = window.location.search) {
    if (!searchString) return;
    const params = new URLSearchParams(searchString);

    const utm = {};
    for (const field of ['utm_source', 'utm_medium', 'utm_campaign', 'utm_content', 'ref']) {
        const val = params.get(field);
        if (val) utm[field] = val.slice(0, 120);
    }
    if (Object.keys(utm).length > 0) {
        try {
            sessionStorage.setItem(UTM_STORAGE_KEY, JSON.stringify(utm));
        } catch {
            // Ignore storage quota errors.
        }
    }

    const repoParam = params.get('repo');
    if (repoParam && isValidRepoSlug(repoParam)) {
        try {
            sessionStorage.setItem(PENDING_REPO_KEY, repoParam.trim());
        } catch {
            // Ignore storage quota errors.
        }
    }
}

export function getStoredUtm() {
    try {
        const raw = sessionStorage.getItem(UTM_STORAGE_KEY);
        return raw ? JSON.parse(raw) : {};
    } catch {
        return {};
    }
}

export function setPendingRepoRedirect(repoSlug) {
    if (!isValidRepoSlug(repoSlug)) return;
    try {
        sessionStorage.setItem(PENDING_REPO_KEY, repoSlug.trim());
    } catch {
        // Ignore storage quota errors.
    }
}

export function peekPendingRepoRedirect() {
    try {
        const val = sessionStorage.getItem(PENDING_REPO_KEY);
        return isValidRepoSlug(val) ? val : null;
    } catch {
        return null;
    }
}

export function consumePendingRepoRedirect() {
    const val = peekPendingRepoRedirect();
    try {
        sessionStorage.removeItem(PENDING_REPO_KEY);
    } catch {
        // Ignore storage errors.
    }
    return val;
}

export function trackEvent(eventName, properties = {}) {
    if (!analyticsInitialized) return;
    const payload = { ...getStoredUtm(), ...properties };
    if (!posthog) {
        if (pendingEvents.length < 20) pendingEvents.push([eventName, payload]);
        return;
    }
    try {
        posthog.capture(eventName, payload);
    } catch {
        // Ad-blocker safe no-op.
    }
}

export function trackPageView(pathname) {
    trackEvent('$pageview', { path: pathname });
}

export function resetAnalytics() {
    if (!posthog) return;
    try {
        posthog.reset();
    } catch {
        // Ignore blocked SDK errors.
    }
}

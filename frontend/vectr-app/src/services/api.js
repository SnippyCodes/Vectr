import { sessionToken, activeProvider } from './session';

const isLocalBrowser =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

const BASE_URL =
    import.meta.env.VITE_API_URL || (isLocalBrowser ? 'http://localhost:8000' : 'https://vectr-api.onrender.com');

let lastWake = 0;

/** Start the sleeping API before the visitor needs it. Safe to call often. */
export function wakeServer() {
    if (Date.now() - lastWake < 60000) return;
    lastWake = Date.now();
    fetch(`${BASE_URL}/ready`).catch(() => { /* the real request reports errors */ });
}

const AI_MESSAGES = {
    disabled: 'The administrator disabled Nova on this server.',
    timeout: 'The AI provider timed out. Try a shorter question or retry.',
    busy: 'Nova is handling several requests. Retry shortly.',
    bad_response: 'Nova could not validate the response. No change was applied. Retry your question.',
    missing_key: 'Add an API key in Settings to use Nova.',
    invalid_key: 'The provider rejected the API key. Replace it in Settings.',
    invalid_model: 'Select an available model in Settings. Enter keys only in the API key field.',
    invalid_request: 'The provider rejected this request. Check the model or shorten your question.',
    access_denied: 'Your key does not have access to this model. Choose another model.',
    no_credit: 'Your provider account has insufficient credits.',
    too_large: 'This request is too large. Clear the conversation and try a shorter question.',
    rate_limited: 'Provider rate limit reached. Wait a minute and retry.',
    plan_required: 'Add a free API key in Settings or upgrade to Vectr Pro for managed AI.',
    quota_exhausted: 'Monthly Pro credits used (250/250). Add a BYOK key or wait for reset.',
    provider_error: 'Could not get a response from the AI provider. Retry shortly.',
};

const HTTP_MESSAGES = {
    400: 'Please check the submitted details.',
    401: 'Invalid credentials or expired session.',
    403: 'You do not have permission for this action.',
    404: 'Resource not found.',
    409: 'This request conflicts with the current account state.',
    422: 'Please check the submitted details.',
    429: 'Too many requests. Please try again later.',
};

async function request(method, path, { body, headers: extraHeaders = {}, timeout = 60000 } = {}) {
    const headers = { 'Content-Type': 'application/json', ...extraHeaders };
    if (sessionToken && !headers.Authorization) {
        headers.Authorization = `Bearer ${sessionToken}`;
    }
    if (sessionToken && path.startsWith('/nova/') && activeProvider) {
        headers['X-AI-Provider'] = activeProvider.id;
        if (activeProvider.apiKey) headers['X-AI-Key'] = activeProvider.apiKey;
        if (activeProvider.currentModel) headers['X-AI-Model'] = activeProvider.currentModel;
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    let response;
    try {
        response = await fetch(`${BASE_URL}${path}`, {
            method,
            headers,
            body: body !== undefined ? JSON.stringify(body) : undefined,
            signal: controller.signal,
        });
    } catch {
        throw { status: 0, message: 'Unable to reach the service.' };
    } finally {
        clearTimeout(timer);
    }

    const payload = await response.json().catch(() => null);
    if (response.ok) return payload;

    const status = response.status;
    const detail = payload?.detail ?? payload?.message;
    if (detail?.ai_error) {
        throw { status, message: AI_MESSAGES[detail.ai_error] || AI_MESSAGES.provider_error };
    }
    if (typeof detail?.user_message === 'string') {
        throw { status, message: detail.user_message };
    }
    const isPatError = typeof detail === 'string' && /\bpat\b|personal access token/i.test(detail);
    const message = isPatError
        ? 'PAT is missing, invalid, or lacks required permissions.'
        : HTTP_MESSAGES[status] || 'The request failed. Please try again.';

    if (status === 401 && !isPatError && sessionToken && headers.Authorization === `Bearer ${sessionToken}`) {
        window.dispatchEvent(new Event('vectr-session-expired'));
    }
    throw { status, message };
}

// ═══════════════════════════════════════════════════════════════════
//  AUTH
// ═══════════════════════════════════════════════════════════════════
export const authAPI = {
    googleLogin: (firebaseToken) =>
        request('POST', '/user/google-login', { body: {}, headers: { Authorization: `Bearer ${firebaseToken}` } }),
    emailLogin: (email, password) =>
        request('POST', '/user/login', { body: { email, password } }),
    emailSignup: (email, password, level) =>
        request('POST', '/user/signup', { body: { email, password, level } }),
    updateExperience: (level) =>
        request('PUT', '/user/experience', { body: { experience_lvl: level } }),
};

// ═══════════════════════════════════════════════════════════════════
//  PAT & DASHBOARD
// ═══════════════════════════════════════════════════════════════════
export const patAPI = {
    validate: (pat) => request('POST', '/user/validate-pat', { body: { pat } }),
};

export const dashboardAPI = {
    get: () => request('GET', '/user/dashboard'),
};

// ═══════════════════════════════════════════════════════════════════
//  CONTRIBUTION FLOW & REPOS
// ═══════════════════════════════════════════════════════════════════
export const contributionAPI = {
    start: (language = null, searchQuery = null) => {
        const params = new URLSearchParams();
        if (language) params.append('language', language);
        if (searchQuery) params.append('search_query', searchQuery);
        const qs = params.toString();
        return request('GET', `/contribution/start${qs ? `?${qs}` : ''}`);
    },
    findIssues: ({ language, experience, issueType, org }) => {
        const params = new URLSearchParams();
        if (language) params.append('language', language);
        if (experience) params.append('experience', experience);
        if (issueType) params.append('issue_type', issueType);
        if (org) params.append('org', org);
        return request('GET', `/contribution/issues?${params}`);
    },
    submitPR: (repoName, issueNumber, title, body) =>
        request('POST', '/contribution/submit-pr', {
            body: { repo_name: repoName, issue_number: parseInt(issueNumber, 10), title, body },
        }),
    getDiff: (repoName, issueNumber) =>
        request('GET', `/contribution/draft-pr-diff?${new URLSearchParams({ repo_name: repoName, issue_number: issueNumber })}`),
};

export const repoAPI = {
    getSponsored: () => request('GET', '/repos/sponsored'),
    getOrgRepos: (orgName, language = null) => {
        const qs = language ? `?${new URLSearchParams({ language })}` : '';
        return request('GET', `/repos/${encodeURIComponent(orgName)}${qs}`);
    },
    getRepoIssues: (orgName, repoName) =>
        request('GET', `/repos/${encodeURIComponent(orgName)}/${encodeURIComponent(repoName)}/issues`),
    getIssue: (orgName, repoName, number) =>
        request('GET', `/repos/${encodeURIComponent(orgName)}/${encodeURIComponent(repoName)}/issues/${encodeURIComponent(number)}`),
    getGuidelines: (orgName, repoName) =>
        request('GET', `/repos/${encodeURIComponent(orgName)}/${encodeURIComponent(repoName)}/guidelines`),
};

// ═══════════════════════════════════════════════════════════════════
//  ASK NOVA
// ═══════════════════════════════════════════════════════════════════
export const novaAPI = {
    listModels: (provider, apiKey) =>
        request('GET', '/nova/models', {
            timeout: 10000,
            headers: {
                'X-AI-Provider': provider,
                ...(apiKey ? { 'X-AI-Key': apiKey } : {}),
            },
        }),
    ask: async (repoName, issuesContext, messages, activeIssueNumber = null, prContext = null) => {
        if (!repoName) throw new Error('Select a repository first.');
        const stale = 'This API is running an older Nova version. Restart or redeploy the Vectr backend.';
        const health = await request('GET', '/health', { timeout: 5000, headers: { 'Cache-Control': 'no-cache' } });
        if (health?.nova_protocol !== 2) throw new Error(stale);
        const data = await request('POST', '/nova/ask', {
            body: {
                repo_name: repoName,
                issues_context: issuesContext.slice(0, 30),
                messages: messages.slice(-8).map(({ role, content }) => ({ role, content })),
                active_issue_number: activeIssueNumber ? Number(activeIssueNumber) : null,
                pr_context: prContext && {
                    ...prContext,
                    code_diff: (prContext.code_diff || '').slice(0, 120000),
                    commits: (prContext.commits || '').slice(0, 32000),
                },
            },
        });
        if (!data?.run_id || !data.reply?.trim() || !Array.isArray(data.sources)) throw new Error(stale);
        return data;
    },
    summarize: (repoName, issueNumber, issueTitle, issueBody, comments = []) =>
        request('POST', '/nova/summarize', {
            body: { repo_name: repoName, issue_number: issueNumber, issue_title: issueTitle, issue_body: issueBody || '', comments },
        }),
    fetchTestingSteps: (repoName, issueNumber, issueTitle, issueBody, comments = []) =>
        request('POST', '/nova/testing-steps', {
            body: { repo_name: repoName, issue_number: issueNumber, issue_title: issueTitle, issue_body: issueBody || '', comments },
        }),
    fetchCommits: (repoName, activeIssueNumber) =>
        request('POST', '/nova/commits', {
            body: { repo_name: repoName, active_issue_number: parseInt(activeIssueNumber, 10) },
        }),
};

// ═══════════════════════════════════════════════════════════════════
//  PROGRESS, PUBLIC EXPLORER & FOUNDER GROWTH
// ═══════════════════════════════════════════════════════════════════
export const progressAPI = {
    get: (repoName, issueNumber) => {
        const encodedRepo = repoName.split('/').map(encodeURIComponent).join('/');
        return request('GET', `/progress/${encodedRepo}/${issueNumber}`);
    },
    save: (payload) => request('POST', '/progress/', { body: payload }),
};

export const publicAPI = {
    featured: () => request('GET', '/public/featured'),
    preview: (org, repo) => request('GET', `/public/preview/${encodeURIComponent(org)}/${encodeURIComponent(repo)}`),
};

export const programsAPI = {
    list: () => request('GET', '/programs'),
    gsocOrgs: () => request('GET', '/programs/gsoc/orgs'),
};

export const growthAPI = {
    metrics: () => request('GET', '/admin/growth-metrics'),
};

export const billingAPI = {
    plans: () => request('GET', '/billing/plans'),
    me: () => request('GET', '/billing/me'),
    createOrder: (planKey) => request('POST', '/billing/order', { body: { plan_key: planKey } }),
    createSponsoredOrder: (repoName, tagline = '') =>
        request('POST', '/billing/sponsored-order', { body: { repo_name: repoName, tagline } }),
    verify: (payload) => request('POST', '/billing/verify', { body: payload }),
};

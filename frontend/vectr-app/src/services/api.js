import axios from 'axios';
import { STORAGE_KEYS } from '../constants';

const isLocalBrowser =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1');

const api = axios.create({
    baseURL: import.meta.env.VITE_API_URL || (isLocalBrowser ? 'http://localhost:8000' : 'https://vectr-api.onrender.com'),
    timeout: 60000,
    headers: { 'Content-Type': 'application/json' },
});

// ─── Request Interceptor: Attach session JWT and (for AI routes only) active LLM config ──
api.interceptors.request.use((config) => {
    const stored = localStorage.getItem(STORAGE_KEYS.USER);
    if (stored) {
        try {
            const user = JSON.parse(stored);
            if (user.token && !config.headers.Authorization) {
                config.headers.Authorization = `Bearer ${user.token}`;
            }
        } catch {
            // ignore
        }
    }

    if (config.url?.startsWith('/nova')) {
        try {
            const llmConfig =
                localStorage.getItem('vectr_llm_provider_config_v2') ||
                localStorage.getItem('vectr_llm_provider_config_v1');
            if (llmConfig) {
                const parsed = JSON.parse(llmConfig);
                const activeId = parsed.activeProviderId || 'groq';
                const activeP = parsed.providers?.[activeId];
                if (activeP) {
                    config.headers['X-AI-Provider'] = activeId;
                    if (activeP.apiKey) config.headers['X-AI-Key'] = activeP.apiKey;
                    if (activeP.currentModel) config.headers['X-AI-Model'] = activeP.currentModel;
                    if (activeP.awsAccessKey) config.headers['X-AWS-Access-Key'] = activeP.awsAccessKey;
                    if (activeP.awsSecretKey) config.headers['X-AWS-Secret-Key'] = activeP.awsSecretKey;
                    if (activeP.awsRegion) config.headers['X-AWS-Region'] = activeP.awsRegion;
                }
            }
        } catch {
            // ignore
        }
    }

    return config;
});

// ─── Response Interceptor: Normalize errors ─────────────────────────
api.interceptors.response.use(
    (res) => res,
    (error) => {
        const normalized = {
            status: error.response?.status || 0,
            message:
                error.response?.data?.detail ||
                error.response?.data?.message ||
                error.message ||
                'An unexpected error occurred',
            raw: error,
        };

        const isPatError = typeof normalized.message === 'string' && normalized.message.toLowerCase().includes('pat');
        if (normalized.status === 401 && !isPatError) {
            localStorage.removeItem(STORAGE_KEYS.USER);
            if (window.location.pathname !== '/login') {
                window.location.href = '/login';
            }
        }

        return Promise.reject(normalized);
    }
);

// ═══════════════════════════════════════════════════════════════════
//  AUTH
// ═══════════════════════════════════════════════════════════════════
export const authAPI = {
    googleLogin: (firebaseToken) =>
        api
            .post('/user/google-login', {}, { headers: { Authorization: `Bearer ${firebaseToken}` } })
            .then((r) => r.data),

    emailLogin: (email, password) =>
        api.post('/user/login', { email, password }).then((r) => r.data),

    emailSignup: (email, password, level) =>
        api.post('/user/signup', { email, password, level }).then((r) => r.data),

    updateExperience: (level) =>
        api.put('/user/experience', { experience_lvl: level }).then((r) => r.data),
};

// ═══════════════════════════════════════════════════════════════════
//  PAT
// ═══════════════════════════════════════════════════════════════════
export const patAPI = {
    validate: (pat) => api.post('/user/validate-pat', { pat }).then((r) => r.data),
};

// ═══════════════════════════════════════════════════════════════════
//  DASHBOARD
// ═══════════════════════════════════════════════════════════════════
export const dashboardAPI = {
    get: () => api.get('/user/dashboard').then((r) => r.data),
};

// ═══════════════════════════════════════════════════════════════════
//  CONTRIBUTION FLOW
// ═══════════════════════════════════════════════════════════════════
export const contributionAPI = {
    start: (language = null, searchQuery = null) => {
        const params = new URLSearchParams();
        if (language) params.append('language', language);
        if (searchQuery) params.append('search_query', searchQuery);
        const qs = params.toString();
        return api.get(`/contribution/start${qs ? `?${qs}` : ''}`).then((r) => r.data);
    },

    submitPR: (repoName, issueNumber, title, body) =>
        api
            .post('/contribution/submit-pr', {
                repo_name: repoName,
                issue_number: parseInt(issueNumber, 10),
                title,
                body,
            })
            .then((r) => r.data),

    getDiff: (repoName, issueNumber) => {
        const params = new URLSearchParams({
            repo_name: repoName,
            issue_number: issueNumber,
        });
        return api.get(`/contribution/draft-pr-diff?${params}`).then((r) => r.data);
    },
};

// ═══════════════════════════════════════════════════════════════════
//  REPOS & ISSUES
// ═══════════════════════════════════════════════════════════════════
export const repoAPI = {
    getOrgRepos: (orgName, language = null) => {
        const params = new URLSearchParams();
        if (language) params.append('language', language);
        const qs = params.toString();
        return api.get(`/repos/${encodeURIComponent(orgName)}${qs ? `?${qs}` : ''}`).then((r) => r.data);
    },

    getRepoIssues: (orgName, repoName) =>
        api.get(`/repos/${encodeURIComponent(orgName)}/${encodeURIComponent(repoName)}/issues`).then((r) => r.data),
};

// ═══════════════════════════════════════════════════════════════════
//  ASK NOVA
// ═══════════════════════════════════════════════════════════════════
export const novaAPI = {
    ask: (repoName, issuesContext, messages, activeIssueNumber = null, prContext = null) =>
        api
            .post('/nova/ask', {
                repo_name: repoName,
                issues_context: issuesContext,
                messages,
                active_issue_number: activeIssueNumber ? parseInt(activeIssueNumber, 10) : null,
                pr_context: prContext,
            })
            .then((r) => r.data),

    summarize: (repoName, issueNumber, issueTitle, issueBody, comments = []) =>
        api
            .post('/nova/summarize', {
                repo_name: repoName,
                issue_number: issueNumber,
                issue_title: issueTitle,
                issue_body: issueBody || '',
                comments,
            })
            .then((r) => r.data),

    fetchTestingSteps: (repoName, issueNumber, issueTitle, issueBody, comments = []) =>
        api
            .post('/nova/testing-steps', {
                repo_name: repoName,
                issue_number: issueNumber,
                issue_title: issueTitle,
                issue_body: issueBody || '',
                comments,
            })
            .then((r) => r.data),

    fetchCommits: (repoName, activeIssueNumber) =>
        api
            .post('/nova/commits', {
                repo_name: repoName,
                active_issue_number: parseInt(activeIssueNumber, 10),
            })
            .then((r) => r.data),
};

// ═══════════════════════════════════════════════════════════════════
//  PROGRESS
// ═══════════════════════════════════════════════════════════════════
export const progressAPI = {
    get: (repoName, issueNumber) => {
        const encodedRepo = repoName.split('/').map(encodeURIComponent).join('/');
        return api.get(`/progress/${encodedRepo}/${issueNumber}`).then((r) => r.data);
    },

    save: (payload) => api.post('/progress/', payload).then((r) => r.data),
};

// ═══════════════════════════════════════════════════════════════════
//  PUBLIC EXPLORER & FOUNDER GROWTH
// ═══════════════════════════════════════════════════════════════════
export const publicAPI = {
    featured: () => api.get('/public/featured').then((r) => r.data),
    preview: (org, repo) =>
        api.get(`/public/preview/${encodeURIComponent(org)}/${encodeURIComponent(repo)}`).then((r) => r.data),
};

export const growthAPI = {
    metrics: () => api.get('/admin/growth-metrics').then((r) => r.data),
};

export default api;

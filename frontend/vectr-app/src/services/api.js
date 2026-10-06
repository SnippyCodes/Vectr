import axios from 'axios';
import { STORAGE_KEYS } from '../constants';

/**
 * Centralized API client with interceptors, error normalization,
 * and retry logic. All backend endpoints are abstracted behind
 * named exports so swapping routes later requires zero page-level changes.
 */

const api = axios.create({
    baseURL: import.meta.env.VITE_API_URL || 'http://localhost:8000',
    timeout: 60000,
    headers: { 'Content-Type': 'application/json' },
});

// ─── Request Interceptor: Attach auth token and active LLM credentials ──
api.interceptors.request.use((config) => {
    const stored = localStorage.getItem(STORAGE_KEYS.USER);
    if (stored) {
        try {
            const user = JSON.parse(stored);
            if (user.token) {
                config.headers.Authorization = `Bearer ${user.token}`;
            }
        } catch {
            // ignore
        }
    }

    // Attach active LLM provider credentials so backend uses user's Vault configuration
    try {
        const llmConfig = localStorage.getItem('vectr_llm_provider_config_v2') || localStorage.getItem('vectr_llm_provider_config_v1');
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

    return config;
});

// ─── Response Interceptor: Normalize errors ─────────────────────────
api.interceptors.response.use(
    (res) => res,
    (error) => {
        const normalized = {
            status: error.response?.status || 0,
            message: error.response?.data?.detail
                || error.response?.data?.message
                || error.message
                || 'An unexpected error occurred',
            raw: error,
        };

        // Auto-logout on 401 only if it's an authentic Vectr session expiry (not a GitHub PAT validation error)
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
    googleLogin: (token) =>
        api.post('/user/google-login', {}, {
            headers: { Authorization: `Bearer ${token}` },
        }).then(r => r.data),

    emailLogin: (email, password) =>
        api.post(`/user/login?email=${encodeURIComponent(email)}&password=${encodeURIComponent(password)}`)
            .then(r => r.data),

    emailSignup: (email, password, level) =>
        api.post(`/user/signup?email=${encodeURIComponent(email)}&pat=&password=${encodeURIComponent(password)}&level=${encodeURIComponent(level)}`)
            .then(r => r.data),

    updateExperience: (email, level) =>
        api.put(`/user/${encodeURIComponent(email)}/experience`, { experience_lvl: level })
            .then(r => r.data),
};

// ═══════════════════════════════════════════════════════════════════
//  PAT
// ═══════════════════════════════════════════════════════════════════

export const patAPI = {
    validate: (email, pat) =>
        api.post('/user/validate-pat', { email, pat }).then(r => r.data),
};

// ═══════════════════════════════════════════════════════════════════
//  DASHBOARD
// ═══════════════════════════════════════════════════════════════════

export const dashboardAPI = {
    get: (email) =>
        api.get(`/user/dashboard?email=${encodeURIComponent(email)}`).then(r => r.data),
};

// ═══════════════════════════════════════════════════════════════════
//  CONTRIBUTION FLOW
// ═══════════════════════════════════════════════════════════════════

export const contributionAPI = {
    start: (email, language = null, searchQuery = null) => {
        const params = new URLSearchParams({ email });
        if (language) params.append('language', language);
        if (searchQuery) params.append('search_query', searchQuery);
        return api.get(`/contribution/start?${params}`).then(r => r.data);
    },

    submitPR: (email, repoName, issueNumber, title, body) =>
        api.post('/contribution/submit-pr', {
            user_email: email,
            repo_name: repoName,
            issue_number: parseInt(issueNumber),
            title,
            body
        }).then(r => r.data),

    getDiff: (email, repoName, issueNumber) => {
        const params = new URLSearchParams({ 
            user_email: email, 
            repo_name: repoName, 
            issue_number: issueNumber 
        });
        return api.get(`/contribution/draft-pr-diff?${params}`).then(r => r.data);
    },
};

// ═══════════════════════════════════════════════════════════════════
//  REPOS & ISSUES
// ═══════════════════════════════════════════════════════════════════

export const repoAPI = {
    getOrgRepos: (orgName, email, language = null) => {
        const params = new URLSearchParams({ email });
        if (language) params.append('language', language);
        return api.get(`/repos/${orgName}?${params}`).then(r => r.data);
    },

    getRepoIssues: (orgName, repoName, email) =>
        api.get(`/repos/${orgName}/${repoName}/issues?email=${encodeURIComponent(email)}`)
            .then(r => r.data),
};

// ═══════════════════════════════════════════════════════════════════
//  ASK NOVA (Amazon Bedrock)
// ═══════════════════════════════════════════════════════════════════

export const novaAPI = {
    ask: (repoName, issuesContext, messages, activeIssueNumber = null, userEmail = null, prContext = null) =>
        api.post('/nova/ask', {
            repo_name: repoName,
            issues_context: issuesContext,
            messages,
            active_issue_number: activeIssueNumber ? parseInt(activeIssueNumber) : null,
            user_email: userEmail,
            pr_context: prContext
        }).then(r => r.data),

    summarize: (repoName, issueNumber, issueTitle, issueBody, comments = [], userEmail = null) =>
        api.post('/nova/summarize', {
            repo_name: repoName,
            issue_number: issueNumber,
            issue_title: issueTitle,
            issue_body: issueBody || '',
            comments,
            user_email: userEmail
        }).then(r => r.data),
        
    fetchTestingSteps: (repoName, issueNumber, issueTitle, issueBody, comments = [], userEmail = null) =>
        api.post('/nova/testing-steps', {
            repo_name: repoName,
            issue_number: issueNumber,
            issue_title: issueTitle,
            issue_body: issueBody || '',
            comments,
            user_email: userEmail
        }).then(r => r.data),
        
    fetchCommits: (repoName, activeIssueNumber, userEmail = null) =>
        api.post('/nova/commits', {
            repo_name: repoName,
            active_issue_number: parseInt(activeIssueNumber),
            user_email: userEmail
        }).then(r => r.data),
};

// ═══════════════════════════════════════════════════════════════════
//  PROGRESS
// ═══════════════════════════════════════════════════════════════════

export const progressAPI = {
    get: (userEmail, repoName, issueNumber) =>
        api.get(`/progress/${encodeURIComponent(userEmail)}/${encodeURIComponent(repoName)}/${issueNumber}`).then(r => r.data),
    
    save: (payload) =>
        api.post('/progress/', payload).then(r => r.data),
};

export default api;

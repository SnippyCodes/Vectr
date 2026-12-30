/**
 * Application-wide constants. Single source of truth for all
 * magic strings, enums, and configuration values used across the app.
 */

// ─── Route Paths ────────────────────────────────────────────────────
export const ROUTES = {
    HOME: '/',
    EXPLORE: '/explore',
    LOGIN: '/login',
    PRICING: '/pricing',
    TERMS: '/terms',
    PRIVACY: '/privacy',
    COOKIES: '/cookies',
    REFUNDS: '/refunds',
    PAT: '/pat',
    DASHBOARD: '/dashboard',
    CONTRIBUTE: '/contribute',
    ISSUE: '/issue/:org/:repo/:issueNumber',
    DRAFT_PR: '/draft-pr/:org/:repo/:issueNumber',
    SETTINGS: '/settings',
    GROWTH: '/growth',
};

export const buildIssuePath = (org, repo, num) => `/issue/${org}/${repo}/${num}`;
export const buildDraftPRPath = (org, repo, num) => `/draft-pr/${org}/${repo}/${num}`;

// ─── Experience Levels ──────────────────────────────────────────────
export const EXPERIENCE_LEVELS = [
    { value: 'Beginner', label: 'Beginner', description: 'New to open source' },
    { value: 'Intermediate', label: 'Intermediate', description: 'A few contributions' },
    { value: 'Expert', label: 'Expert', description: 'Experienced contributor' },
];

// ─── Supported Languages ────────────────────────────────────────────
export const SUPPORTED_LANGUAGES = [
    'Python', 'JavaScript', 'TypeScript', 'Java', 'C++', 'C', 'C#', 'Go', 'Rust', 'HTML/CSS',
    'Ruby', 'Swift', 'Kotlin', 'PHP', 'Dart', 'Scala', 'Shell', 'Objective-C', 'R', 'Lua',
    'Perl', 'Haskell', 'Elixir', 'Clojure', 'Groovy', 'MATLAB', 'Assembly', 'Vue', 'React',
    'Svelte', 'Angular', 'SQL', 'NoSQL', 'Solidity', 'WebAssembly',
];

// ─── GitHub PAT Setup Reference ─────────────────────────────────────
export const PAT_SCOPES = [
    { name: 'repo', desc: 'Full control of private & public repositories' },
    { name: 'read:org', desc: 'Read organization membership & team data' },
    { name: 'user', desc: 'Access user email and profile information' },
    { name: 'workflow', desc: 'Update GitHub Actions workflows' },
];

export const PAT_TUTORIAL_STEPS = [
    {
        num: '01',
        title: 'Open GitHub Developer Settings',
        desc: 'Click below to launch GitHub token settings pre-configured with requested scopes.',
        image: '/pat-step1.png',
        badge: 'Developer Settings',
        actionLabel: 'Create Token on GitHub ↗',
        actionUrl: 'https://github.com/settings/tokens/new?description=Vectr%20AI%20Access&scopes=repo,read:org,user,workflow',
    },
    {
        num: '02',
        title: 'Set Token Name & Expiration',
        desc: 'Fill the Note field with "Vectr AI Access" and pick your desired expiration timeframe.',
        image: '/pat-step2.png',
        badge: 'Note: Vectr AI Access',
    },
    {
        num: '03',
        title: 'Select Required Scopes',
        desc: 'Verify that repo, read:org, user, and workflow permissions are enabled.',
        image: '/pat-step3.png',
        badge: 'Permissions & Scopes',
    },
    {
        num: '04',
        title: 'Generate & Copy Token',
        desc: 'Click Generate token, then copy the generated secret string starting with ghp_ or github_pat_.',
        image: '/pat-step4.png',
        badge: 'Format: ghp_...',
    },
];

// ─── Local Storage Keys ─────────────────────────────────────────────
export const STORAGE_KEYS = {
    USER: 'vectr_user',
};

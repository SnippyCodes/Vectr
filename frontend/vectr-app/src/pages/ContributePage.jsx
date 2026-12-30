import { useState, useEffect, useCallback } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { contributionAPI, repoAPI } from '../services/api';
import { ROUTES, SUPPORTED_LANGUAGES, EXPERIENCE_LEVELS, buildIssuePath } from '../constants';
import { useToast } from '../components/Toast';
import NovaChat from '../components/NovaChat';
import { ListSkeleton } from '../components/Skeleton';
import { consumePendingRepoRedirect, isValidRepoSlug, peekPendingRepoRedirect, trackEvent } from '../lib/analytics';

const FALLBACK_ORGS = [
    { name: 'facebook', description: 'Meta Open Source projects and libraries', avatar_url: 'https://avatars.githubusercontent.com/u/69631' },
    { name: 'microsoft', description: 'Open source projects and developer platforms', avatar_url: 'https://avatars.githubusercontent.com/u/6154722' },
    { name: 'google', description: 'Google Open Source projects', avatar_url: 'https://avatars.githubusercontent.com/u/1342004' },
    { name: 'vercel', description: 'Develop. Preview. Ship. Creator of Next.js', avatar_url: 'https://avatars.githubusercontent.com/u/14985020' },
    { name: 'freeCodeCamp', description: 'freeCodeCamp.org open source curriculum and apps', avatar_url: 'https://avatars.githubusercontent.com/u/9892522' },
];

const CURATED_REPOS_BY_LANG = {
    Python: ['pallets/flask', 'tiangolo/fastapi', 'psf/requests', 'pytest-dev/pytest'],
    TypeScript: ['vitejs/vite', 'vercel/next.js', 'microsoft/vscode'],
    JavaScript: ['facebook/react', 'expressjs/express', 'eslint/eslint'],
    Rust: ['rust-lang/rust', 'tokio-rs/tokio', 'astral-sh/ruff'],
    Go: ['gin-gonic/gin', 'spf13/cobra', 'cli/cli'],
    All: ['pallets/flask', 'tiangolo/fastapi', 'vitejs/vite', 'facebook/react'],
};

const ISSUE_TYPES = ['All types', 'Bug', 'Documentation', 'Tests', 'Enhancement', 'Good first issue'];

function classifyIssue(issue) {
    const labels = (issue.labels || []).map((l) => (typeof l === 'string' ? l : l?.name || '').toLowerCase());
    if (labels.some((l) => l.includes('doc'))) return 'Documentation';
    if (labels.some((l) => l.includes('test'))) return 'Tests';
    if (labels.some((l) => l.includes('bug') || l.includes('fix'))) return 'Bug';
    if (labels.some((l) => l.includes('good first') || l.includes('beginner'))) return 'Good first issue';
    if (labels.some((l) => l.includes('enhanc') || l.includes('feat'))) return 'Enhancement';
    return labels[0] ? labels[0].replace(/^\w/, (c) => c.toUpperCase()) : 'Issue';
}

export default function ContributePage() {
    const { user } = useAuth();
    const location = useLocation();
    const navigate = useNavigate();
    const { showToast } = useToast();

    const [viewMode, setViewMode] = useState('matches'); // 'matches' | 'browser'
    const [selectedLang, setSelectedLang] = useState('Python');
    const [experience, setExperience] = useState(user?.experienceLevel || 'Intermediate');
    const [issueType, setIssueType] = useState('All types');

    // Curated matches mode
    const [matches, setMatches] = useState([]);
    const [loadingMatches, setLoadingMatches] = useState(false);
    const [sponsoredRepos, setSponsoredRepos] = useState([]);

    useEffect(() => {
        let mounted = true;
        repoAPI.getSponsored()
            .then((rows) => { if (mounted && Array.isArray(rows)) setSponsoredRepos(rows.slice(0, 2)); })
            .catch(() => { /* silently omit when none/unavailable */ });
        return () => { mounted = false; };
    }, []);

    // Org/repo browser mode (preserved for ?repo= deep-links and org exploration)
    const [orgs, setOrgs] = useState([]);
    const [selectedOrg, setSelectedOrg] = useState(null);
    const [repos, setRepos] = useState([]);
    const [selectedRepo, setSelectedRepo] = useState(null);
    const [issues, setIssues] = useState([]);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState('');
    const [showOrgModal, setShowOrgModal] = useState(false);
    const [orgSearch, setOrgSearch] = useState('');

    const fetchMatches = useCallback(async (lang = selectedLang, type = issueType) => {
        setLoadingMatches(true);
        setError('');
        const seeds = CURATED_REPOS_BY_LANG[lang] || CURATED_REPOS_BY_LANG.All;
        try {
            const results = await Promise.allSettled(
                seeds.map((slug) => {
                    const [o, r] = slug.split('/');
                    return repoAPI.getRepoIssues(o, r).then((data) =>
                        (data.issues || []).slice(0, 6).map((issue) => ({
                            ...issue,
                            repoName: slug,
                            org: o,
                            repo: r,
                            typeLabel: classifyIssue(issue),
                        }))
                    );
                })
            );

            const patFailed = results.some(
                (res) => res.status === 'rejected' && /pat|token/i.test(res.reason?.message || '')
            );
            if (patFailed) {
                showToast('Please set your GitHub Personal Access Token to browse live issues.', 'error');
                navigate(ROUTES.PAT);
                return;
            }

            const combined = results
                .filter((res) => res.status === 'fulfilled')
                .flatMap((res) => res.value);

            const filtered = type === 'All types'
                ? combined
                : combined.filter((i) => i.typeLabel.toLowerCase().includes(type.toLowerCase()));

            setMatches(filtered.slice(0, 20));
            if (combined.length === 0) {
                setError('Could not load live issues right now. Check your GitHub token or try again.');
            }
        } catch (err) {
            setError(err.message || 'Failed to load matching issues.');
        } finally {
            setLoadingMatches(false);
        }
    }, [selectedLang, issueType, navigate, showToast]);

    const openOrgBrowser = useCallback(async () => {
        setViewMode('browser');
        setError('');
        setLoading(true);
        try {
            const data = await contributionAPI.start(selectedLang === 'All' ? null : selectedLang);
            const orgList = data?.organizations?.length ? data.organizations : FALLBACK_ORGS;
            setOrgs(orgList);
            setShowOrgModal(true);
        } catch (err) {
            if (/pat|token/i.test(err?.message || '')) {
                showToast('Please set your GitHub Personal Access Token to continue.', 'error');
                navigate(ROUTES.PAT);
                return;
            }
            setOrgs(FALLBACK_ORGS);
            setShowOrgModal(true);
        } finally {
            setLoading(false);
        }
    }, [selectedLang, navigate, showToast]);

    useEffect(() => {
        if (!user?.email) return;
        const queryRepo = new URLSearchParams(location.search).get('repo');
        const targetRepoSlug = isValidRepoSlug(queryRepo) ? queryRepo.trim() : peekPendingRepoRedirect();

        if (isValidRepoSlug(targetRepoSlug)) {
            const [orgName, repoName] = targetRepoSlug.split('/');
            setViewMode('browser');
            setLoading(true);
            repoAPI.getRepoIssues(orgName, repoName)
                .then((data) => {
                    consumePendingRepoRedirect();
                    const orgObj = { name: orgName, description: '', avatar_url: '' };
                    const repoObj = { name: repoName, full_name: targetRepoSlug, description: '' };
                    setOrgs([orgObj]);
                    setSelectedOrg(orgObj);
                    setRepos([repoObj]);
                    setSelectedRepo(repoObj);
                    setIssues(data.issues || []);
                })
                .catch((err) => {
                    if (/pat|token/i.test(err?.message || '')) {
                        showToast('Please set your GitHub Personal Access Token to open that repository.', 'error');
                        navigate(ROUTES.PAT);
                        return;
                    }
                    setError(err.message || 'Unable to load repository issues.');
                })
                .finally(() => setLoading(false));
            return;
        }

        fetchMatches(selectedLang, issueType);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [user?.email, location.search]);

    const handleOrgSelect = async (org) => {
        setSelectedOrg(org);
        setShowOrgModal(false);
        setLoading(true);
        setError('');
        try {
            const data = await repoAPI.getOrgRepos(org.name, selectedLang === 'All' ? null : selectedLang);
            setRepos(data?.repos || []);
            setSelectedRepo(null);
            setIssues([]);
        } catch (err) {
            setError(err.message || 'Failed to fetch repositories');
        } finally {
            setLoading(false);
        }
    };

    const handleRepoClick = async (repoItem) => {
        setSelectedRepo(repoItem);
        setIssues([]);
        setLoading(true);
        try {
            const data = await repoAPI.getRepoIssues(selectedOrg.name, repoItem.name);
            setIssues(data.issues || []);
        } catch (err) {
            setError(err.message || 'Failed to fetch issues');
        } finally {
            setLoading(false);
        }
    };

    const handleIssueSelect = (issue, repoFull = null, list = issues) => {
        const slug = repoFull || `${selectedOrg.name}/${selectedRepo.name}`;
        const [o, r] = slug.split('/');
        trackEvent('issue_explored', { repo: slug, issue_number: issue.number });
        navigate(buildIssuePath(o, r, issue.number), {
            state: { issue, repoName: slug, issues: list },
        });
    };

    const filteredOrgs = orgs.filter((o) =>
        o.name.toLowerCase().includes(orgSearch.toLowerCase().trim())
    );

    return (
        <div className="max-w-[1440px] mx-auto px-5 md:px-[clamp(20px,4.5vw,72px)] py-10 pb-16 text-text-primary">
            {/* ── Header ── */}
            <section className="flex flex-col md:flex-row md:items-center justify-between gap-6 pb-8 border-b border-[#1f2734]">
                <div>
                    <p className="v-eyebrow">~/ DISCOVER</p>
                    <h1 className="mt-3 text-[clamp(34px,3.8vw,48px)] font-bold tracking-[-0.03em] leading-[1.08] text-text-primary">
                        Find issues
                    </h1>
                    <p className="mt-3 text-[15px] text-text-secondary max-w-xl">
                        Choose your stack and experience level. Nova will match you with open GitHub issues.
                    </p>
                </div>
                <img
                    src="/figma/illus-discover.svg"
                    alt=""
                    width="320"
                    height="200"
                    className="w-full max-w-[260px] h-auto shrink-0"
                />
            </section>

            {error && (
                <div className="mt-5 p-3.5 rounded-lg text-sm bg-red-500/10 border border-red-500/30 text-red-300" role="alert">
                    {error}
                </div>
            )}

            {/* ── Filter Bar ── */}
            <form
                className="mt-7 grid grid-cols-1 md:grid-cols-[1fr_1fr_1fr_auto] gap-4 items-end"
                onSubmit={(e) => {
                    e.preventDefault();
                    setViewMode('matches');
                    fetchMatches(selectedLang, issueType);
                }}
            >
                <label className="block">
                    <span className="block text-[13px] font-medium text-text-secondary mb-2">Language</span>
                    <select
                        className="v-select"
                        value={selectedLang}
                        onChange={(e) => setSelectedLang(e.target.value)}
                    >
                        <option value="All">All languages</option>
                        {SUPPORTED_LANGUAGES.map((lang) => (
                            <option key={lang} value={lang}>{lang}</option>
                        ))}
                    </select>
                </label>

                <label className="block">
                    <span className="block text-[13px] font-medium text-text-secondary mb-2">Experience</span>
                    <select
                        className="v-select"
                        value={experience}
                        onChange={(e) => setExperience(e.target.value)}
                    >
                        {EXPERIENCE_LEVELS.map((lvl) => (
                            <option key={lvl.value} value={lvl.value}>{lvl.label}</option>
                        ))}
                    </select>
                </label>

                <label className="block">
                    <span className="block text-[13px] font-medium text-text-secondary mb-2">Issue type</span>
                    <select
                        className="v-select"
                        value={issueType}
                        onChange={(e) => setIssueType(e.target.value)}
                    >
                        {ISSUE_TYPES.map((t) => (
                            <option key={t} value={t}>{t}</option>
                        ))}
                    </select>
                </label>

                <button type="submit" className="v-btn-primary" disabled={loadingMatches}>
                    <span>{loadingMatches ? 'Searching...' : 'Find matches'}</span>
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <line x1="5" y1="12" x2="19" y2="12" />
                        <polyline points="12 5 19 12 12 19" />
                    </svg>
                </button>
            </form>

            {/* ── Sponsored Repository Slots (B2B, clearly labeled) ── */}
            {viewMode === 'matches' && sponsoredRepos.length > 0 && (
                <section className="mt-7 grid grid-cols-1 md:grid-cols-2 gap-4" aria-label="Sponsored repositories">
                    {sponsoredRepos.map((slot) => (
                        <div key={slot.id} className="v-card p-5 flex items-center justify-between gap-4 border-[#354c70]">
                            <div className="min-w-0">
                                <span className="inline-block font-mono text-[10px] uppercase tracking-[0.08em] px-2 py-0.5 rounded bg-accent-blue/10 border border-accent-blue/30 text-accent-blue">
                                    Sponsored
                                </span>
                                <h3 className="mt-2 font-mono text-sm font-semibold text-text-primary truncate">{slot.repo_name}</h3>
                                {slot.tagline && <p className="text-xs text-text-secondary mt-1 line-clamp-1">{slot.tagline}</p>}
                            </div>
                            <button
                                type="button"
                                className="v-btn-secondary v-btn-sm shrink-0"
                                onClick={() => navigate(`${ROUTES.CONTRIBUTE}?repo=${encodeURIComponent(slot.repo_name)}`)}
                            >
                                View issues ↗
                            </button>
                        </div>
                    ))}
                </section>
            )}

            {/* ── View switcher ── */}
            <div className="mt-8 flex flex-wrap items-center justify-between gap-4 pb-4">
                <h2 className="text-[22px] font-bold tracking-[-0.02em] text-text-primary">
                    {viewMode === 'matches' ? 'Recommended issues' : (selectedRepo ? `${selectedOrg?.name}/${selectedRepo.name}` : selectedOrg?.name || 'Browse repositories')}
                </h2>
                <div className="flex items-center gap-4">
                    {viewMode === 'matches' && (
                        <span className="font-mono text-xs tracking-[0.08em] text-text-muted">
                            {String(matches.length).padStart(2, '0')} MATCHES
                        </span>
                    )}
                    <button
                        type="button"
                        className="v-btn-secondary v-btn-sm"
                        onClick={() => (viewMode === 'matches' ? openOrgBrowser() : setViewMode('matches'))}
                    >
                        {viewMode === 'matches' ? 'Browse by org' : 'Back to matches'}
                    </button>
                </div>
            </div>

            {viewMode === 'matches' ? (
                loadingMatches ? (
                    <div className="v-card p-6"><ListSkeleton rows={5} /></div>
                ) : matches.length === 0 ? (
                    <div className="v-card p-8 text-center">
                        <p className="text-sm font-medium text-text-primary">No matching issues found for this filter.</p>
                        <p className="text-xs text-text-muted mt-1">Try switching to "All types" or pick another language, or browse any GitHub org directly.</p>
                        <button type="button" className="v-btn-secondary v-btn-sm mt-4" onClick={openOrgBrowser}>
                            Browse by org
                        </button>
                    </div>
                ) : (
                    <div className="divide-y divide-[#1e2633] border-t border-b border-[#1e2633]">
                        {matches.map((issue) => (
                            <article
                                key={`${issue.repoName}#${issue.number}`}
                                className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 py-6"
                            >
                                <div className="min-w-0">
                                    <div className="font-mono text-xs text-accent-blue flex items-center gap-3">
                                        <span>{issue.repoName}</span>
                                        <span className="text-text-muted">#{issue.number}</span>
                                    </div>
                                    <h3 className="mt-1.5 text-[18px] font-semibold text-text-primary leading-snug">
                                        {issue.title}
                                    </h3>
                                </div>
                                <div className="flex items-center gap-6 shrink-0">
                                    <span className="text-[13px] font-medium text-text-secondary whitespace-nowrap">
                                        {issue.typeLabel}
                                    </span>
                                    <button
                                        type="button"
                                        className="v-btn-secondary v-btn-sm"
                                        onClick={() => handleIssueSelect(issue, issue.repoName, matches)}
                                    >
                                        <span>View issue</span>
                                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                            <line x1="7" y1="17" x2="17" y2="7" />
                                            <polyline points="7 7 17 7 17 17" />
                                        </svg>
                                    </button>
                                </div>
                            </article>
                        ))}
                    </div>
                )
            ) : (
                /* ── 3-Column Org/Repo Browser + NovaChat ── */
                <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 min-h-[560px]">
                    <div className="lg:col-span-3 v-card p-4 flex flex-col max-h-[680px]">
                        <div className="flex items-center justify-between pb-3 mb-3 border-b border-border-default">
                            <h3 className="text-sm font-semibold text-text-primary">Repositories ({repos.length})</h3>
                            <button type="button" className="text-xs text-accent-blue hover:underline cursor-pointer" onClick={openOrgBrowser}>
                                Change org
                            </button>
                        </div>
                        {loading && repos.length === 0 ? (
                            <ListSkeleton rows={4} />
                        ) : (
                            <div className="space-y-2 overflow-y-auto flex-1 pr-1">
                                {repos.length === 0 && (
                                    <p className="text-xs text-text-muted text-center py-8">Select an organization to browse repositories.</p>
                                )}
                                {repos.map((r) => (
                                    <button
                                        key={r.name}
                                        type="button"
                                        onClick={() => handleRepoClick(r)}
                                        className={`w-full text-left p-3 rounded-lg border transition-colors cursor-pointer ${
                                            selectedRepo?.name === r.name
                                                ? 'border-[#579dff] bg-bg-well'
                                                : 'border-border-default bg-bg-shell hover:border-[#364459]'
                                        }`}
                                    >
                                        <div className="flex items-center gap-2">
                                            <span className="w-2 h-2 rounded-full bg-accent-blue shrink-0" aria-hidden="true" />
                                            <span className="text-xs font-semibold text-text-primary truncate">{r.name}</span>
                                        </div>
                                        <p className="text-[11px] text-text-muted mt-1 line-clamp-1">{r.description || 'No description provided'}</p>
                                        <div className="flex items-center gap-3 mt-2 text-[11px] font-mono text-text-muted">
                                            <span className="inline-flex items-center gap-1">
                                                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" /></svg>
                                                {r.stars ?? 0}
                                            </span>
                                            <span className="inline-flex items-center gap-1">
                                                <svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="10" /><line x1="12" y1="8" x2="12" y2="12" /><line x1="12" y1="16" x2="12.01" y2="16" /></svg>
                                                {r.open_issues_count ?? 0}
                                            </span>
                                        </div>
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>

                    <div className="lg:col-span-5 v-card p-4 flex flex-col max-h-[680px]">
                        <div className="flex items-center justify-between pb-3 mb-3 border-b border-border-default">
                            <h3 className="text-sm font-semibold text-text-primary">Issues ({issues.length})</h3>
                        </div>
                        {loading && selectedRepo && issues.length === 0 ? (
                            <ListSkeleton rows={5} />
                        ) : (
                            <div className="space-y-2.5 overflow-y-auto flex-1 pr-1">
                                {issues.length === 0 && !loading && (
                                    <p className="text-xs text-text-muted text-center py-10">
                                        {selectedRepo ? 'No open issues found in this repository.' : 'Select a repository to view open issues.'}
                                    </p>
                                )}
                                {issues.map((issue) => (
                                    <button
                                        key={issue.number}
                                        type="button"
                                        onClick={() => handleIssueSelect(issue)}
                                        className="w-full text-left p-3.5 rounded-lg border border-border-default bg-bg-shell hover:border-[#579dff]/60 transition-colors cursor-pointer"
                                    >
                                        <div className="font-mono text-[11px] text-accent-blue">#{issue.number}</div>
                                        <div className="text-sm font-medium text-text-primary mt-0.5 line-clamp-2">{issue.title}</div>
                                        <div className="flex gap-1.5 flex-wrap mt-2">
                                            {(issue.labels || []).slice(0, 3).map((l, j) => (
                                                <span key={j} className="text-[10px] font-mono px-2 py-0.5 rounded bg-bg-well text-text-secondary border border-border-default">
                                                    {typeof l === 'string' ? l : l.name}
                                                </span>
                                            ))}
                                        </div>
                                    </button>
                                ))}
                            </div>
                        )}
                    </div>

                    <div className="lg:col-span-4 max-h-[680px] min-h-[420px]">
                        <NovaChat
                            repoName={selectedRepo ? `${selectedOrg?.name}/${selectedRepo.name}` : ''}
                            issuesContext={issues.map((i) => ({ number: i.number, title: i.title, state: i.state, labels: i.labels }))}
                        />
                    </div>
                </div>
            )}

            {/* ── Org Modal ── */}
            {showOrgModal && (
                <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/75 backdrop-blur-sm">
                    <div className="v-card w-full max-w-2xl p-6 max-h-[85vh] flex flex-col" role="dialog" aria-label="Select Organization">
                        <div className="flex items-center justify-between pb-4 border-b border-border-default">
                            <div>
                                <p className="v-eyebrow">Organizations</p>
                                <h3 className="text-xl font-bold text-text-primary mt-1">Select an organization</h3>
                            </div>
                            <button
                                type="button"
                                onClick={() => setShowOrgModal(false)}
                                className="vectr-icon-btn"
                                aria-label="Close"
                            >
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                    <line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" />
                                </svg>
                            </button>
                        </div>

                        <input
                            type="text"
                            placeholder="Filter organizations..."
                            value={orgSearch}
                            onChange={(e) => setOrgSearch(e.target.value)}
                            className="v-input my-4"
                            autoFocus
                        />

                        <div className="space-y-2 overflow-y-auto flex-1 pr-1">
                            {filteredOrgs.map((org) => (
                                <button
                                    key={org.name}
                                    type="button"
                                    onClick={() => handleOrgSelect(org)}
                                    className="w-full flex items-center gap-3 p-3 rounded-lg border border-border-default bg-bg-shell hover:border-[#579dff] transition-colors text-left cursor-pointer"
                                >
                                    <img
                                        src={org.avatar_url || `https://github.com/${org.name}.png?size=64`}
                                        alt=""
                                        className="w-9 h-9 rounded-lg border border-border-default bg-bg-well object-cover shrink-0"
                                    />
                                    <div className="min-w-0 flex-1">
                                        <div className="text-sm font-semibold text-text-primary">{org.name}</div>
                                        <div className="text-xs text-text-muted truncate">{org.description || 'Open source organization'}</div>
                                    </div>
                                </button>
                            ))}
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

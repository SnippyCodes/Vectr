import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { dashboardAPI } from '../services/api';
import { ROUTES, buildIssuePath } from '../constants';
import { isValidRepoSlug, setPendingRepoRedirect } from '../lib/analytics';
import CommitMap from '../components/CommitMap';
import { useToast } from '../components/Toast';
import './dashboard.css';

const projects = [
    ['fastapi/fastapi', 'FastAPI', 'Python', 'Build APIs with Python type hints.', 'fastapi/fastapi-original'],
    ['vitejs/vite', 'Vite', 'TypeScript', 'Speed up frontend builds.', 'vitejs/vitejs-original'],
    ['facebook/react', 'React', 'JavaScript', 'Build interfaces with components.', 'react/react-original'],
    ['vercel/next.js', 'Next.js', 'TypeScript', 'Ship full-stack React apps.', 'nextjs/nextjs-original'],
];

function ContributionIcon({ status }) {
    const normalized = (status || '').toLowerCase();
    if (normalized.includes('submit') || normalized.includes('accept') || normalized.includes('merged')) {
        return (
            <span className="contrib-icon is-done" aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                    <polyline points="20 6 9 17 4 12" />
                </svg>
            </span>
        );
    }
    if (normalized.includes('draft') || normalized.includes('review')) {
        return (
            <span className="contrib-icon" aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                    <line x1="4" y1="9" x2="20" y2="9" />
                    <line x1="4" y1="15" x2="20" y2="15" />
                    <line x1="10" y1="3" x2="8" y2="21" />
                    <line x1="16" y1="3" x2="14" y2="21" />
                </svg>
            </span>
        );
    }
    return (
        <span className="contrib-icon" aria-hidden="true">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="6 17 11 12 6 7" />
                <line x1="13" y1="17" x2="18" y2="17" />
            </svg>
        </span>
    );
}

function statusMeta(status) {
    const s = (status || '').toLowerCase();
    if (s.includes('submit') || s.includes('accept') || s.includes('merged')) {
        return { label: status || 'Submitted', className: 'is-emerald' };
    }
    if (s.includes('draft') || s.includes('review')) {
        return { label: status || 'Draft ready', className: 'is-muted' };
    }
    return { label: status || 'In progress', className: 'is-blue' };
}

export default function DashboardPage() {
    const navigate = useNavigate();
    const { showToast } = useToast();
    const [dashboard, setDashboard] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [filter, setFilter] = useState('All');
    const [repo, setRepo] = useState('');
    const [queryError, setQueryError] = useState('');

    async function refresh() {
        setLoading(true);
        try {
            setDashboard(await dashboardAPI.get());
            setError('');
        } catch (err) {
            setError(err.message || 'Unable to load your dashboard.');
        } finally {
            setLoading(false);
        }
    }

    useEffect(() => { refresh(); }, []);

    const handleIssueClick = (repoName, issueNum) => {
        if (!issueNum) return;
        const [org, repoSlug = ''] = repoName.split('/');
        navigate(buildIssuePath(org, repoSlug, issueNum), { state: { repoName } });
    };

    const connected = dashboard?.has_pat && !dashboard.pat_invalid;
    const active = dashboard?.working_issues || [];
    const contributions = dashboard?.my_contributions || [];
    const pulls = dashboard?.pull_requests || [];
    const rows = filter === 'In progress' ? active : filter === 'Pull requests' ? pulls : (contributions.length ? contributions : active);
    const totalCount = String(rows.length).padStart(2, '0');

    async function copyForProposal() {
        const lines = pulls.map((pr) => {
            const title = pr.html_url ? `[${pr.issue_title}](${pr.html_url})` : pr.issue_title;
            const date = pr.date_of_submission ? `, opened ${pr.date_of_submission}` : '';
            return `- ${pr.repo_name}: ${title} (${pr.status}${date})`;
        });
        try {
            await navigator.clipboard.writeText(`## Open source contributions\n\n${lines.join('\n')}\n`);
            showToast('Contribution list copied as Markdown.', 'success');
        } catch {
            showToast('Clipboard unavailable', 'warning');
        }
    }

    function openRepo(slug) {
        if (!isValidRepoSlug(slug)) {
            setQueryError('Enter an owner and repository, for example vitejs/vite.');
            return;
        }
        if (connected) navigate(ROUTES.CONTRIBUTE + '?repo=' + encodeURIComponent(slug));
        else {
            setPendingRepoRedirect(slug);
            navigate(ROUTES.PAT);
        }
    }

    return (
        <div className="dash-shell">
            {error && (
                <div className="dash-alert" role="alert">
                    <span>{error}</span>
                    <button type="button" onClick={refresh} disabled={loading}>Try again</button>
                </div>
            )}
            {dashboard?.pat_invalid && (
                <div className="dash-alert" role="alert">
                    <span>Your GitHub connection expired.</span>
                    <Link to={ROUTES.PAT}>Reconnect GitHub</Link>
                </div>
            )}

            {/* ── Hero ── */}
            <section className="dash-hero">
                <div className="dash-hero-copy">
                    <h1 className="dash-hero-title">
                        Find your next
                        <span>open source issue.</span>
                    </h1>
                    <p className="dash-hero-sub">
                        Vectr matches you with GitHub issues and guides you from your first edit to a pull request with Nova, your AI mentor.
                    </p>
                    <div className="dash-hero-actions">
                        <Link className="v-btn-primary" to={connected ? ROUTES.CONTRIBUTE : ROUTES.PAT}>
                            <span>{connected ? 'Find issues' : 'Connect GitHub'}</span>
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <line x1="5" y1="12" x2="19" y2="12" />
                                <polyline points="12 5 19 12 12 19" />
                            </svg>
                        </Link>
                    </div>
                </div>
                <div className="dash-hero-art" aria-hidden="true">
                    <img src="/figma/illus-dashboard.svg" alt="" width="520" height="380" className="dash-hero-illus" />
                </div>
            </section>

            {/* ── Your Contributions ── */}
            <section className="dash-section">
                <div className="dash-section-head">
                    <h2>Your contributions</h2>
                    <div className="dash-section-meta">
                        {pulls.length > 0 && (
                            <button type="button" className="v-btn-secondary v-btn-sm" onClick={copyForProposal}>
                                Copy for proposal
                            </button>
                        )}
                        <div className="dash-tabs" role="group" aria-label="Filter contributions">
                            {['All', 'In progress', 'Pull requests'].map((label) => (
                                <button
                                    key={label}
                                    type="button"
                                    aria-pressed={filter === label}
                                    onClick={() => setFilter(label)}
                                >
                                    {label}
                                </button>
                            ))}
                        </div>
                        <span className="dash-count">{totalCount} / TOTAL</span>
                    </div>
                </div>

                {rows.length > 0 ? (
                    <div className="contrib-list">
                        {rows.map((item, idx) => {
                            const issueNum = item.issue_number || item.issue_title?.match(/#(\d+)/)?.[1];
                            const meta = statusMeta(item.status || (idx === 0 ? 'In progress' : 'Draft ready'));
                            const isPrimaryRow = idx === 0;
                            const key = `${item.repo_name}-${issueNum || item.issue_title || idx}`;

                            return (
                                <article
                                    key={key}
                                    className={`contrib-row${isPrimaryRow ? ' is-featured' : ''}`}
                                >
                                    <ContributionIcon status={item.status} />
                                    <div className="contrib-main">
                                        <div className="contrib-repo">
                                            <span>{item.repo_name}</span>
                                            {issueNum && <span className="contrib-num">#{issueNum}</span>}
                                        </div>
                                        <h3 className="contrib-title">{item.issue_title || item.title}</h3>
                                    </div>
                                    <div className="contrib-side">
                                        <span className={`contrib-status ${meta.className}`}>{meta.label}</span>
                                        {isPrimaryRow ? (
                                            <button
                                                type="button"
                                                className="v-btn-secondary v-btn-sm"
                                                disabled={!issueNum}
                                                onClick={() => handleIssueClick(item.repo_name, issueNum)}
                                            >
                                                <span>Open in Studio</span>
                                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                                    <line x1="7" y1="17" x2="17" y2="7" />
                                                    <polyline points="7 7 17 7 17 17" />
                                                </svg>
                                            </button>
                                        ) : (
                                            <button
                                                type="button"
                                                className="contrib-arrow"
                                                disabled={!issueNum}
                                                aria-label={`Open ${item.repo_name}${issueNum ? ' #' + issueNum : ''}`}
                                                onClick={() => handleIssueClick(item.repo_name, issueNum)}
                                            >
                                                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
                                                    <line x1="7" y1="17" x2="17" y2="7" />
                                                    <polyline points="7 7 17 7 17 17" />
                                                </svg>
                                            </button>
                                        )}
                                    </div>
                                </article>
                            );
                        })}
                    </div>
                ) : (
                    <div className="dash-empty" role="status">
                        <div>
                            <p className="dash-empty-title">
                                {loading
                                    ? 'Loading your contributions...'
                                    : error
                                        ? 'Contributions unavailable'
                                        : !connected
                                            ? 'Connect GitHub to track your contributions.'
                                            : filter === 'Pull requests'
                                                ? 'No pull requests submitted yet.'
                                                : 'No active contributions yet.'}
                            </p>
                            <p className="dash-empty-sub">
                                {connected
                                    ? 'Pick an issue and Nova will guide you from plan to pull request.'
                                    : 'Link a GitHub token to sync issues, branches, and PR drafts.'}
                            </p>
                        </div>
                        <Link className="v-btn-secondary v-btn-sm" to={connected ? ROUTES.CONTRIBUTE : ROUTES.PAT}>
                            {connected ? 'Find issues' : 'Connect GitHub'}
                        </Link>
                    </div>
                )}
            </section>

            {/* ── Explore Repositories ── */}
            <section className="dash-section">
                <div className="dash-section-head">
                    <h2>Explore repositories</h2>
                    <form
                        className="dash-repo-form"
                        onSubmit={(event) => {
                            event.preventDefault();
                            openRepo(repo.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\/$/, ''));
                        }}
                    >
                        <input
                            aria-label="Repository name or GitHub URL"
                            placeholder="owner/repo or GitHub URL"
                            required
                            value={repo}
                            onChange={(event) => { setRepo(event.target.value); setQueryError(''); }}
                        />
                        <button type="submit" className="v-btn-secondary v-btn-sm" disabled={loading}>Open</button>
                    </form>
                </div>
                {queryError && <p className="dash-query-error" role="alert">{queryError}</p>}
                <div className="dash-project-grid">
                    {projects.map(([slug, title, language, description, icon]) => (
                        <article key={slug} className="dash-project-card">
                            <div className="dash-project-head">
                                <img src={`https://cdn.jsdelivr.net/gh/devicons/devicon/icons/${icon}.svg`} width="30" height="30" alt="" />
                                <h3>{title}</h3>
                            </div>
                            <p>{description}</p>
                            <div className="dash-project-foot">
                                <span>{language}</span>
                                {connected ? (
                                    <button type="button" onClick={() => openRepo(slug)} aria-label={`Find issues in ${title}`}>
                                        Find issues →
                                    </button>
                                ) : (
                                    <a href={`https://github.com/${slug}/issues`} target="_blank" rel="noopener noreferrer" aria-label={`View ${title} issues on GitHub`}>
                                        View issues ↗
                                    </a>
                                )}
                            </div>
                        </article>
                    ))}
                </div>
            </section>

            {/* ── GitHub Activity ── */}
            {connected && (
                <section className="dash-section">
                    <div className="dash-section-head">
                        <h2>GitHub activity</h2>
                        <div className="dash-section-meta">
                            <span className="dash-count">
                                {dashboard.commit_map.reduce((sum, day) => sum + day.count, 0)} CONTRIBUTIONS · {dashboard.stats?.streak_days || 0} DAY STREAK
                            </span>
                            <button type="button" className="v-btn-secondary v-btn-sm" onClick={refresh} disabled={loading}>
                                {loading ? 'Syncing...' : 'Refresh'}
                            </button>
                        </div>
                    </div>
                    <div className="v-card p-5">
                        <CommitMap data={dashboard.commit_map} />
                    </div>
                </section>
            )}
        </div>
    );
}

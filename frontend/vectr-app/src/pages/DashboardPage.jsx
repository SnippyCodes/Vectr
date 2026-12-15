import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useLLM } from '../context/LLMProviderContext';
import { dashboardAPI, repoAPI } from '../services/api';
import { ROUTES, buildIssuePath } from '../constants';
import { isValidRepoSlug, setPendingRepoRedirect } from '../lib/analytics';
import StatusBadge from '../components/StatusBadge';
import CommitMap from '../components/CommitMap';
import WorldMap from '../components/ui/world-map';
import ProviderIcon from '../components/ProviderIcon';
import './dashboard.css';

const projects = [
    ['fastapi/fastapi', 'FastAPI', 'Python', 'Build APIs with Python type hints.', 'fastapi/fastapi-original'],
    ['vitejs/vite', 'Vite', 'TypeScript', 'Speed up frontend builds.', 'vitejs/vitejs-original'],
    ['facebook/react', 'React', 'JavaScript', 'Build interfaces with components.', 'react/react-original'],
    ['vercel/next.js', 'Next.js', 'TypeScript', 'Ship full-stack React apps.', 'nextjs/nextjs-original'],
];
const routes = [
    { start: { lat: 37, lng: -122 }, end: { lat: 51, lng: 0 } },
    { start: { lat: 51, lng: 0 }, end: { lat: 19, lng: 73 } },
    { start: { lat: 19, lng: 73 }, end: { lat: 36, lng: 139 } },
    { start: { lat: 37, lng: -122 }, end: { lat: -23, lng: -46 } },
];
const map = <div className="project-map" aria-hidden="true"><WorldMap dots={routes} lineColor="#ffb947" /></div>;

export default function DashboardPage() {
    const { user } = useAuth();
    const { providers, activeProvider, setActiveProviderId, setModelForProvider } = useLLM();
    const navigate = useNavigate();
    const [dashboard, setDashboard] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [filter, setFilter] = useState('All');
    const [repo, setRepo] = useState('');
    const [queryError, setQueryError] = useState('');
    const [copyLabel, setCopyLabel] = useState('Copy branch command');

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

    const handleIssueClick = async (repoName, issueNum) => {
        if (!issueNum) return;
        const [org, repo = ''] = repoName.split('/');

        try {
            const data = await repoAPI.getRepoIssues(org, repo);
            const targetIssue = data.issues?.find((i) => i.number.toString() === issueNum.toString());
            navigate(buildIssuePath(org, repo, issueNum), {
                state: { issue: targetIssue || { title: `Issue #${issueNum}` }, repoName, issues: data.issues || [] },
            });
        } catch {
            navigate(buildIssuePath(org, repo, issueNum), { state: { repoName } });
        }
    };

    const connected = dashboard?.has_pat && !dashboard.pat_invalid;
    const active = dashboard?.working_issues || [];
    const contributions = dashboard?.my_contributions || [];
    const pulls = dashboard?.pull_requests || [];
    const current = active.find(issue => issue.issue_number);
    const rows = filter === 'In progress' ? active : filter === 'Pull requests' ? pulls : contributions;
    const name = dashboard?.user_name || user.githubUsername || user.email.split('@')[0];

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

    async function copyBranch() {
        try {
            await navigator.clipboard.writeText('git checkout -b fix/' + current.repo_name.replace('/', '-') + '-' + current.issue_number);
            setCopyLabel('Copied');
        } catch {
            setCopyLabel('Clipboard unavailable');
        }
    }

    return (
        <div className="workspace">
            <header className="workspace-bar">
                <h1>Dashboard</h1>
                <div className="workspace-tools">
                    <button onClick={refresh} disabled={loading}>{loading ? 'Syncing…' : 'Refresh'}</button>
                    <label>
                        <ProviderIcon providerId={activeProvider.id} className="size-4" />
                        <select aria-label="AI model" value={JSON.stringify([activeProvider.id, activeProvider.currentModel])}
                            onChange={event => {
                                const [id, model] = JSON.parse(event.target.value);
                                setModelForProvider(id, model);
                                setActiveProviderId(id);
                            }}>
                            {Object.values(providers).map(provider => (
                                <optgroup key={provider.id} label={provider.name}>
                                    {provider.models.map(model => <option key={model.id} value={JSON.stringify([provider.id, model.id])}>{model.name}</option>)}
                                    {provider.customModel && <option value={JSON.stringify([provider.id, provider.customModel])}>{provider.customModel}</option>}
                                </optgroup>
                            ))}
                        </select>
                    </label>
                </div>
            </header>
            {error && <p role="alert">{error} <button onClick={refresh} disabled={loading}>Try again</button></p>}
            {dashboard?.pat_invalid && <p role="alert">Your GitHub connection expired. <Link to={ROUTES.PAT}>Reconnect GitHub</Link></p>}
            <section className="workspace-hero">
                {map}
                <div>
                    <p className="eyebrow">{current ? 'Continue working' : 'Welcome, ' + name}</p>
                    <h2>{current ? current.issue_title : 'Find your next issue'}</h2>
                    {current ? <>
                        <p>{current.repo_name} · {current.language}</p>
                        <div className="task-actions">
                            <button className="primary" onClick={() => handleIssueClick(current.repo_name, current.issue_number)}>Resume issue</button>
                            <button onClick={copyBranch}>{copyLabel}</button>
                        </div>
                    </> : <>
                        <p>{connected ? 'Open a GitHub repository to explore its issues.' : 'Connect GitHub to track issues and prepare pull requests.'}</p>
                        <Link className="primary" to={connected ? ROUTES.CONTRIBUTE : ROUTES.PAT}>{connected ? 'Browse issues' : 'Connect GitHub'}</Link>
                    </>}
                </div>
            </section>
            <section className="workspace-discover">
                <div className="section-row">
                    <h2>Explore repositories</h2>
                    <form onSubmit={event => { event.preventDefault(); openRepo(repo.trim().replace(/^https?:\/\/github\.com\//i, '').replace(/\/$/, '')); }}>
                        <input aria-label="Repository name or GitHub URL" placeholder="owner/repo or GitHub URL" required value={repo}
                            onChange={event => { setRepo(event.target.value); setQueryError(''); }} />
                        <button disabled={loading}>Open</button>
                    </form>
                </div>
                {queryError && <p role="alert">{queryError}</p>}
                <div className="project-list">
                    {projects.map(([slug, title, language, description, icon]) => (
                        <article key={slug}>
                            <div className="project-title">
                                <img src={'https://cdn.jsdelivr.net/gh/devicons/devicon/icons/' + icon + '.svg'} width="34" height="34" alt="" />
                                <h3>{title}</h3>
                            </div>
                            <p>{description}</p>
                            <div className="project-actions">
                                <span>{language}</span>
                                {connected ? <button onClick={() => openRepo(slug)} aria-label={'Find issues in ' + title}>Find issues</button>
                                    : <a href={'https://github.com/' + slug + '/issues'} target="_blank" rel="noopener noreferrer" aria-label={'View ' + title + ' issues on GitHub'}>View issues</a>}
                            </div>
                        </article>
                    ))}
                </div>
            </section>
            <section className="workspace-work">
                <div className="section-row">
                    <h2>My work</h2>
                    <div className="work-tabs" role="group" aria-label="Filter contributions">
                        {['All', 'In progress', 'Pull requests'].map(label => <button key={label} aria-pressed={filter === label}
                            onClick={() => setFilter(label)}>{label}</button>)}
                    </div>
                </div>
                {rows.length ? rows.map(item => {
                    const number = item.issue_number || item.issue_title?.match(/#(\d+)/)?.[1];
                    return <button className="work-row" key={item.repo_name + '-' + (number || item.issue_title)}
                        disabled={!number} onClick={() => handleIssueClick(item.repo_name, number)}>
                        <span>{item.issue_title || item.title}<small>{item.repo_name}</small></span>
                        <StatusBadge status={item.status || 'In Progress'} />
                    </button>;
                }) : <div className="work-empty" role="status">
                    <span>{loading ? 'Loading your work…' : error ? 'Work unavailable' : !connected ? 'Connect GitHub to see your work here.' :
                        filter === 'Pull requests' ? 'No pull requests yet.' : 'No issues in progress.'}</span>
                    <Link to={connected ? ROUTES.CONTRIBUTE : ROUTES.PAT}>{connected ? 'Find issues' : 'Connect GitHub'}</Link>
                </div>}
            </section>
            {connected && <section className="workspace-activity">
                <div className="section-row">
                    <h2>GitHub activity</h2>
                    <span>{dashboard.commit_map.reduce((sum, day) => sum + day.count, 0)} contributions · {dashboard.stats?.streak_days || 0} day streak</span>
                </div>
                <CommitMap data={dashboard.commit_map} />
            </section>}
        </div>
    );
}

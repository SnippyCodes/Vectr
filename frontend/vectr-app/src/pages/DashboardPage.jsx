import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useLLM } from '../context/LLMProviderContext';
import { dashboardAPI, repoAPI } from '../services/api';
import { ROUTES, buildIssuePath } from '../constants';
import StatusBadge from '../components/StatusBadge';
import CommitMap from '../components/CommitMap';
import { CardSkeleton } from '../components/Skeleton';
import VectrBrand from '../components/VectrBrand';
import ProviderIcon from '../components/ProviderIcon';
import { motion } from 'motion/react';

export default function DashboardPage() {
    const { user } = useAuth();
    const { providers, activeProviderId, setActiveProviderId, activeProvider, setModelForProvider } = useLLM();
    const navigate = useNavigate();

    const [dashboard, setDashboard] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [activeFilter, setActiveFilter] = useState('all');
    const [copiedBranch, setCopiedBranch] = useState(false);
    const [showModelModal, setShowModelModal] = useState(false);

    const loadDashboard = useCallback(async (showRefresh = false) => {
        if (!user?.email) return;
        if (showRefresh) setIsRefreshing(true);

        try {
            const data = await dashboardAPI.get();
            setDashboard(data);
            setError('');
        } catch (err) {
            setDashboard({
                user_name: user?.githubUsername || user?.email?.split('@')[0] || 'Contributor',
                experience_level: user?.experienceLevel || 'Intermediate',
                has_pat: Boolean(user?.hasPat),
                my_contributions: [],
                working_issues: [],
                commit_map: [],
                pull_requests: [],
                stats: { pr_readiness_avg: 0, total_contributions: 0, streak_days: 0, active_issues_count: 0 },
            });
            if (err?.message && !err.message.toLowerCase().includes('not found')) {
                setError(err.message);
            }
        } finally {
            if (showRefresh) setIsRefreshing(false);
            else setLoading(false);
        }
    }, [user?.email, user?.experienceLevel, user?.githubUsername, user?.hasPat]);

    useEffect(() => {
        loadDashboard();
    }, [loadDashboard]);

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

    const copyBranchToClipboard = (branch) => {
        navigator.clipboard.writeText(`git checkout -b ${branch}`);
        setCopiedBranch(true);
        setTimeout(() => setCopiedBranch(false), 2000);
    };

    const displayName = dashboard?.user_name || user?.githubUsername || user?.email?.split('@')[0] || 'Contributor';
    const experienceLevel = user?.experienceLevel || dashboard?.experience_level || 'Intermediate';
    const contributions = dashboard?.my_contributions || [];
    const workingIssues = dashboard?.working_issues || [];
    const commitData = dashboard?.commit_map || [];
    const hasPat = !dashboard?.pat_invalid && dashboard?.has_pat !== false && (user?.hasPat || dashboard?.has_pat);

    const activeIssue = workingIssues[0] || (contributions[0]
        ? {
              repo_name: contributions[0].repo_name,
              issue_number: contributions[0].issue_number,
              title: contributions[0].issue_title,
              difficulty: contributions[0].difficulty || 'Beginner',
              branch_name: `fix/${contributions[0].repo_name.replace('/', '-')}-${contributions[0].issue_number || 'issue'}`,
              language: 'Universal',
          }
        : null);

    const filteredContributions = contributions.filter((c) => {
        if (activeFilter === 'all') return true;
        if (activeFilter === 'progress') return c.status?.toLowerCase().includes('progress') || c.status?.toLowerCase().includes('work');
        if (activeFilter === 'ready') return c.status?.toLowerCase().includes('ready') || c.status?.toLowerCase().includes('draft');
        return true;
    });

    const targetRepos = [
        { name: 'tiangolo/fastapi', stars: '74.2k', lang: 'Python', issues: '12 beginner issues', tag: 'High Match' },
        { name: 'pallets/flask', stars: '68.1k', lang: 'Python', issues: '5 good first issues', tag: 'Fast Review' },
        { name: 'django/django', stars: '81.3k', lang: 'Python', issues: '8 open issues', tag: 'Recommended' },
        { name: 'encode/starlette', stars: '11.5k', lang: 'Python', issues: '4 beginner issues', tag: 'Active' },
    ];

    const providerList = Object.values(providers || {});
    const totalCommits = dashboard?.stats?.total_contributions || commitData.reduce((acc, c) => acc + (c.count || 0), 0);
    const prReadiness = dashboard?.stats?.pr_readiness_avg || 0;
    const streakDays = dashboard?.stats?.streak_days || 0;

    return (
        <div className="min-h-screen bg-[#0c0c0c] text-[#fafafa] p-4 sm:p-6 md:p-8 space-y-6 fade-in font-sans select-none">
            {/* ── Top Header: Clean, Decluttered Cockpit Strip ── */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-zinc-800/80 pb-5">
                <div className="space-y-1">
                    <div className="flex items-center gap-3 flex-wrap">
                        <VectrBrand logoSize={34} showTag={false} />
                        <span className="text-zinc-700">/</span>
                        <h1 className="text-base sm:text-lg font-bold tracking-tight text-white uppercase">
                            Contributor Cockpit
                        </h1>
                        <span className="text-[11px] font-mono font-medium px-2.5 py-0.5 rounded-full bg-zinc-800 text-zinc-300 border border-zinc-700/60">
                            {experienceLevel}
                        </span>
                        <span
                            className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border ${
                                hasPat
                                    ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20'
                                    : 'bg-amber-500/10 text-amber-400 border-amber-500/20'
                            }`}
                        >
                            <span className={`w-1.5 h-1.5 rounded-full ${hasPat ? 'bg-emerald-400' : 'bg-amber-400'}`} />
                            {hasPat ? 'GitHub Synced' : 'PAT Setup Required'}
                        </span>
                    </div>
                    <p className="text-xs text-zinc-400">
                        Workspace for <span className="text-zinc-200 font-medium">{displayName}</span>
                    </p>
                </div>

                <div className="flex items-center gap-2.5 flex-wrap">
                    <button
                        type="button"
                        onClick={() => setShowModelModal(true)}
                        className="group flex items-center gap-2 px-3.5 py-2 rounded-full bg-zinc-900 hover:bg-zinc-800 text-zinc-200 hover:text-white border border-zinc-700/80 transition-colors cursor-pointer text-xs font-medium whitespace-nowrap"
                        title="Change active LLM intelligence & model presets"
                    >
                        <span className="text-amber-400 shrink-0">
                            <ProviderIcon providerId={activeProvider?.id} className="w-3.5 h-3.5" />
                        </span>
                        <span className="font-semibold text-zinc-100">{activeProvider?.name?.split(' ')[0]}</span>
                        {activeProvider?.isFreeTier && (
                            <span className="text-[9px] font-mono text-emerald-400 px-1.5 py-0.2 rounded bg-emerald-500/10 border border-emerald-500/30 font-bold">
                                FREE
                            </span>
                        )}
                        <span className="text-zinc-500 font-mono text-[10px] hidden sm:inline truncate max-w-[130px]">
                            {activeProvider?.currentModel?.split('/')[1] || activeProvider?.currentModel}
                        </span>
                        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="text-zinc-500 group-hover:text-zinc-300">
                            <path d="m6 9 6 6 6-6" />
                        </svg>
                    </button>

                    <button
                        type="button"
                        onClick={() => loadDashboard(true)}
                        disabled={isRefreshing}
                        className="cockpit-btn-secondary px-4 py-2 text-xs font-medium flex items-center gap-2 cursor-pointer whitespace-nowrap disabled:opacity-60"
                    >
                        <svg className={isRefreshing ? 'animate-spin text-amber-400' : 'text-zinc-400'} width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <polyline points="23 4 23 10 17 10" />
                            <polyline points="1 20 1 14 7 14" />
                            <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
                        </svg>
                        <span>{isRefreshing ? 'Syncing...' : 'Sync'}</span>
                    </button>

                    <button
                        type="button"
                        onClick={() => navigate(ROUTES.CONTRIBUTE)}
                        className="cockpit-btn-orange px-4 py-2 text-xs font-semibold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
                    >
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                            <line x1="12" y1="5" x2="12" y2="19" />
                            <line x1="5" y1="12" x2="19" y2="12" />
                        </svg>
                        <span>Find Issues</span>
                    </button>
                </div>
            </div>

            {/* ── Expired / Invalid PAT Warning Banner ── */}
            {dashboard?.pat_invalid && (
                <div className="cockpit-panel p-5 bg-[#170e0e] border-red-500/40 flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="space-y-1">
                        <h3 className="text-sm font-semibold text-red-200">GitHub Personal Access Token Expired or Invalid</h3>
                        <p className="text-xs text-zinc-400 max-w-2xl leading-relaxed">
                            {dashboard.pat_error ||
                                "GitHub rejected your Personal Access Token (401 Bad Credentials). Generate a new token with 'repo' & 'read:user' scopes to restore live repository sync."}
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={() => navigate(ROUTES.PAT)}
                        className="cockpit-btn-orange px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                    >
                        Update GitHub Token →
                    </button>
                </div>
            )}

            {/* ── Onboarding Banner ── */}
            {!hasPat && !dashboard?.pat_invalid && (
                <div className="cockpit-panel p-5 border-amber-500/25 flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="space-y-1">
                        <h3 className="text-sm font-semibold text-zinc-100">
                            Connect GitHub to activate live repo sync & code generation
                        </h3>
                        <p className="text-xs text-zinc-400 max-w-2xl leading-relaxed">
                            Link your Personal Access Token to search repositories, run PR readiness audits, and commit branches directly.
                        </p>
                    </div>
                    <button
                        type="button"
                        onClick={() => navigate(ROUTES.PAT)}
                        className="cockpit-btn-orange px-4 py-2 text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
                    >
                        Connect GitHub PAT →
                    </button>
                </div>
            )}

            {/* ── Error Banner ── */}
            {error && hasPat && (
                <div className="p-3.5 rounded-xl bg-red-950/40 border border-red-500/30 text-red-300 text-xs flex items-center justify-between">
                    <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-red-400" />
                        <span>{error}</span>
                    </div>
                    <button onClick={() => loadDashboard(true)} className="underline hover:text-white font-medium cursor-pointer">
                        Retry
                    </button>
                </div>
            )}

            {/* ── Metrics Strip ── */}
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                <div className="cockpit-panel cockpit-panel-hover p-4 flex flex-col justify-between">
                    <div className="flex items-center justify-between text-xs text-zinc-400 mb-2">
                        <span className="font-medium">Active Focus</span>
                        <span className="text-[10px] px-2 py-0.5 rounded bg-zinc-800 text-zinc-300 border border-zinc-700/60 font-mono">
                            Sprint
                        </span>
                    </div>
                    <div className="space-y-0.5">
                        <p className="text-sm font-bold text-white truncate">{activeIssue?.repo_name || 'None Selected'}</p>
                        <p className="text-[11px] text-zinc-500 truncate">
                            {activeIssue ? `#${activeIssue.issue_number || ''} in progress` : 'Pick an issue to begin'}
                        </p>
                    </div>
                </div>

                <div className="cockpit-panel cockpit-panel-hover p-4 flex flex-col justify-between">
                    <div className="flex items-center justify-between text-xs text-zinc-400 mb-2">
                        <span className="font-medium">Sprint Streak</span>
                        <span className="w-2 h-2 rounded-full bg-amber-400" />
                    </div>
                    <div className="space-y-0.5">
                        <p className="text-2xl font-bold font-mono tracking-tight text-white flex items-center gap-1.5">
                            <span>{streakDays}</span>
                            <span className="text-xs text-zinc-400 font-normal">Days</span>
                        </p>
                        <p className="text-[11px] text-zinc-500">Consecutive coding days</p>
                    </div>
                </div>

                <div className="cockpit-panel cockpit-panel-hover p-4 flex flex-col justify-between">
                    <div className="flex items-center justify-between text-xs text-zinc-400 mb-2">
                        <span className="font-medium">PR Readiness</span>
                        <span className="w-2 h-2 rounded-full bg-cyan-400" />
                    </div>
                    <div className="space-y-0.5">
                        <p className="text-2xl font-bold font-mono tracking-tight text-white">{prReadiness}%</p>
                        <p className="text-[11px] text-zinc-500">Automated test score</p>
                    </div>
                </div>

                <div className="cockpit-panel cockpit-panel-hover p-4 flex flex-col justify-between">
                    <div className="flex items-center justify-between text-xs text-zinc-400 mb-2">
                        <span className="font-medium">Total Tracked</span>
                        <span className="w-2 h-2 rounded-full bg-emerald-400" />
                    </div>
                    <div className="space-y-0.5">
                        <p className="text-2xl font-bold font-mono tracking-tight text-white">{totalCommits}</p>
                        <p className="text-[11px] text-zinc-500">Commits & PRs merged</p>
                    </div>
                </div>
            </div>

            {/* ── Main Bento Grid: Active Sprint Focus & PR Readiness Audit ── */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="cockpit-panel p-6 flex flex-col justify-between min-h-[250px] lg:col-span-2">
                    <div>
                        <div className="flex items-center justify-between mb-3 border-b border-zinc-800/80 pb-3">
                            <div className="flex items-center gap-2.5 flex-wrap">
                                <span className="w-2 h-2 rounded-full bg-amber-400" />
                                <span className="text-xs uppercase tracking-wider text-zinc-200 font-semibold">
                                    Current Focus Sprint
                                </span>
                                <span className="px-2 py-0.5 rounded bg-zinc-800 text-zinc-300 border border-zinc-700/60 text-[11px] font-mono whitespace-nowrap">
                                    Stage 3 / 4
                                </span>
                            </div>
                            <span className="text-xs font-mono text-zinc-400">{activeIssue ? activeIssue.language : 'Universal'}</span>
                        </div>

                        {activeIssue ? (
                            <div className="space-y-3.5 my-2">
                                <div>
                                    <div className="flex items-center gap-2">
                                        <span className="text-xs font-bold text-amber-400 font-mono">
                                            {activeIssue.repo_name} {activeIssue.issue_number ? `#${activeIssue.issue_number}` : ''}
                                        </span>
                                    </div>
                                    <h2 className="text-base font-semibold text-white mt-1 leading-snug">{activeIssue.title}</h2>
                                </div>

                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                                    {[
                                        { num: '01', name: 'Summary', done: true },
                                        { num: '02', name: 'Roadmap', done: true },
                                        { num: '03', name: 'Code', current: true },
                                        { num: '04', name: 'PR Review', done: false },
                                    ].map((step, idx) => (
                                        <div
                                            key={idx}
                                            className={`px-2.5 py-2 rounded-lg border text-center transition-colors ${
                                                step.current
                                                    ? 'bg-amber-500/10 border-amber-500/40 text-amber-300'
                                                    : step.done
                                                      ? 'bg-zinc-800/40 border-zinc-700/60 text-zinc-300'
                                                      : 'bg-zinc-900/40 border-zinc-800/60 text-zinc-600'
                                            }`}
                                        >
                                            <div className="text-[10px] font-mono font-bold">{step.num}</div>
                                            <div className="text-xs font-medium whitespace-nowrap truncate">{step.name}</div>
                                        </div>
                                    ))}
                                </div>

                                {activeIssue.branch_name && (
                                    <div className="flex items-center justify-between p-2.5 rounded-xl bg-zinc-950/80 border border-zinc-800 gap-2">
                                        <div className="flex items-center gap-2 min-w-0 font-mono text-xs text-zinc-300">
                                            <span className="text-zinc-500 select-none">$</span>
                                            <span className="text-amber-400 shrink-0">git checkout -b</span>
                                            <span className="text-zinc-300 truncate">{activeIssue.branch_name}</span>
                                        </div>
                                        <button
                                            type="button"
                                            onClick={() => copyBranchToClipboard(activeIssue.branch_name)}
                                            className="cockpit-btn-secondary px-3 py-1 text-xs font-medium shrink-0 cursor-pointer whitespace-nowrap"
                                        >
                                            {copiedBranch ? 'Copied' : 'Copy'}
                                        </button>
                                    </div>
                                )}
                            </div>
                        ) : (
                            <div className="py-8 text-center space-y-2">
                                <p className="text-sm font-medium text-zinc-300">No active sprint issue in progress</p>
                                <p className="text-xs text-zinc-500 max-w-sm mx-auto">
                                    Select an issue from top open source organizations to get guided architecture, tests, and automated PR generation.
                                </p>
                            </div>
                        )}
                    </div>

                    <div className="pt-3 border-t border-zinc-800/80 flex items-center justify-between gap-2">
                        <span className="text-xs text-zinc-500">
                            {activeIssue ? 'Guided by Nova Intelligence' : 'Ready for matching'}
                        </span>
                        <button
                            type="button"
                            onClick={() =>
                                activeIssue
                                    ? handleIssueClick(activeIssue.repo_name, activeIssue.issue_number)
                                    : navigate(ROUTES.CONTRIBUTE)
                            }
                            className="cockpit-btn-orange px-4 py-1.5 text-xs font-semibold cursor-pointer whitespace-nowrap"
                        >
                            {activeIssue ? 'Open in Studio →' : 'Explore Issues →'}
                        </button>
                    </div>
                </div>

                {/* PR Readiness Gauge */}
                <div className="cockpit-panel p-6 flex flex-col justify-between min-h-[250px]">
                    <div className="flex items-center justify-between mb-3 border-b border-zinc-800/80 pb-3">
                        <h3 className="text-xs uppercase tracking-wider text-zinc-200 font-semibold">PR Readiness Audit</h3>
                        <span className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 text-[11px] font-medium border border-emerald-500/20 font-mono">
                            {prReadiness}%
                        </span>
                    </div>

                    <div className="flex items-center justify-around py-2">
                        <div className="relative flex items-center justify-center">
                            <svg className="w-24 h-24 transform -rotate-90">
                                <circle cx="48" cy="48" r="38" stroke="#27272a" strokeWidth="7" fill="transparent" />
                                <circle
                                    cx="48"
                                    cy="48"
                                    r="38"
                                    stroke="#f59e0b"
                                    strokeWidth="7"
                                    strokeDasharray={2 * Math.PI * 38}
                                    strokeDashoffset={2 * Math.PI * 38 * (1 - prReadiness / 100)}
                                    strokeLinecap="round"
                                    fill="transparent"
                                />
                            </svg>
                            <div className="absolute text-center">
                                <span className="text-lg font-bold text-white font-mono">{prReadiness}%</span>
                            </div>
                        </div>

                        <div className="space-y-2 text-xs">
                            <div className="flex items-center gap-2 text-emerald-400 font-medium">
                                <span className="w-4 h-4 rounded bg-emerald-500/10 flex items-center justify-center text-[10px]">✓</span>
                                <span className="text-zinc-300">Automated Tests</span>
                            </div>
                            <div className="flex items-center gap-2 text-emerald-400 font-medium">
                                <span className="w-4 h-4 rounded bg-emerald-500/10 flex items-center justify-center text-[10px]">✓</span>
                                <span className="text-zinc-300">Linter Clean</span>
                            </div>
                            <div className="flex items-center gap-2 text-amber-300 font-medium">
                                <span className="w-4 h-4 rounded bg-amber-500/15 flex items-center justify-center text-[10px]">●</span>
                                <span className="text-zinc-300">Documentation</span>
                            </div>
                        </div>
                    </div>

                    <div className="pt-3 border-t border-zinc-800/80 flex items-center justify-between text-xs text-zinc-500">
                        <span>{dashboard?.pull_requests?.length || 0} PRs tracked</span>
                        <span className="text-emerald-400 font-semibold">{totalCommits} Contributions</span>
                    </div>
                </div>
            </div>

            {/* ── Active Contributor Roadmaps & Recommended Repositories ── */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                <div className="lg:col-span-2 cockpit-panel p-6 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-800/80 pb-3">
                        <div>
                            <h3 className="text-xs uppercase tracking-wider text-zinc-200 font-semibold">Active Contributor Roadmaps</h3>
                            <p className="text-xs text-zinc-400 mt-0.5">Issues currently in your guided workflow</p>
                        </div>

                        <div className="flex items-center gap-1 bg-zinc-950 p-1 rounded-xl border border-zinc-800 relative self-start sm:self-auto">
                            {[
                                { id: 'all', label: `All (${contributions.length})` },
                                { id: 'progress', label: 'In Progress' },
                                { id: 'ready', label: 'Draft Ready' },
                            ].map((tab) => {
                                const isActive = activeFilter === tab.id;
                                return (
                                    <button
                                        key={tab.id}
                                        type="button"
                                        onClick={() => setActiveFilter(tab.id)}
                                        className={`relative px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors duration-150 cursor-pointer whitespace-nowrap ${
                                            isActive ? 'text-zinc-950 font-bold' : 'text-zinc-400 hover:text-white'
                                        }`}
                                    >
                                        {isActive && (
                                            <motion.div
                                                layoutId="activeRoadmapFilterTab"
                                                transition={{ type: 'spring', bounce: 0.22, duration: 0.45 }}
                                                className="absolute inset-0 bg-amber-400 rounded-lg"
                                            />
                                        )}
                                        <span className="relative z-10">{tab.label}</span>
                                    </button>
                                );
                            })}
                        </div>
                    </div>

                    {loading ? (
                        <CardSkeleton rows={3} />
                    ) : filteredContributions.length === 0 ? (
                        <div className="py-12 text-center space-y-3">
                            <p className="text-xs text-zinc-400">No issues found matching "{activeFilter}".</p>
                            <button
                                type="button"
                                onClick={() => navigate(ROUTES.CONTRIBUTE)}
                                className="cockpit-btn-secondary px-4 py-1.5 text-xs font-medium cursor-pointer"
                            >
                                Browse Recommended Issues
                            </button>
                        </div>
                    ) : (
                        <div className="space-y-2.5">
                            {filteredContributions.map((c, i) => {
                                const issueNum = c.issue_number || c.issue_title.match(/#(\d+)/)?.[1] || '';
                                return (
                                    <div
                                        key={i}
                                        onClick={() => handleIssueClick(c.repo_name, issueNum)}
                                        className="p-3.5 rounded-xl bg-zinc-900/60 border border-zinc-800/80 hover:border-zinc-700 hover:bg-zinc-900 transition-all duration-150 cursor-pointer flex items-center justify-between gap-3 group select-none"
                                    >
                                        <div className="flex items-center gap-3.5 min-w-0">
                                            <div className="w-9 h-9 rounded-xl bg-zinc-800 text-amber-400 flex items-center justify-center border border-zinc-700/60 font-bold text-xs shrink-0">
                                                {c.repo_name.charAt(0).toUpperCase()}
                                            </div>
                                            <div className="space-y-0.5 truncate">
                                                <div className="flex items-center gap-2">
                                                    <span className="text-xs font-semibold text-white truncate">{c.repo_name}</span>
                                                    {issueNum && <span className="text-xs font-mono text-amber-400 font-bold">#{issueNum}</span>}
                                                    {c.difficulty && (
                                                        <span className="text-[10px] px-2 py-0.2 rounded bg-zinc-800 text-zinc-400 border border-zinc-700/60 hidden sm:inline-block">
                                                            {c.difficulty}
                                                        </span>
                                                    )}
                                                </div>
                                                <p className="text-xs text-zinc-400 truncate group-hover:text-zinc-200 transition-colors">
                                                    {c.issue_title}
                                                </p>
                                            </div>
                                        </div>

                                        <div className="flex items-center gap-3 shrink-0">
                                            <StatusBadge status={c.status} />
                                            <span className="w-7 h-7 rounded-lg bg-zinc-800 group-hover:bg-amber-400 group-hover:text-zinc-950 flex items-center justify-center text-xs font-bold transition-all text-zinc-400">
                                                →
                                            </span>
                                        </div>
                                    </div>
                                );
                            })}
                        </div>
                    )}
                </div>

                {/* Recommended Repos */}
                <div className="cockpit-panel p-6 flex flex-col justify-between">
                    <div>
                        <div className="flex items-center justify-between mb-3 border-b border-zinc-800/80 pb-3">
                            <div>
                                <h3 className="text-xs uppercase tracking-wider text-zinc-200 font-semibold">Recommended Repos</h3>
                                <p className="text-xs text-zinc-400 mt-0.5">High-impact open source targets</p>
                            </div>
                            <span className="text-[10px] font-mono text-zinc-500">Tier 1</span>
                        </div>

                        <div className="space-y-2.5">
                            {targetRepos.map((repo, i) => (
                                <div
                                    key={i}
                                    onClick={() => navigate(ROUTES.CONTRIBUTE)}
                                    className="p-3 rounded-xl bg-zinc-900/60 border border-zinc-800/80 hover:border-zinc-700 hover:bg-zinc-900 transition-all cursor-pointer flex items-center justify-between group"
                                >
                                    <div className="space-y-0.5 min-w-0">
                                        <div className="flex items-center gap-2">
                                            <span className="text-xs font-semibold text-white truncate">{repo.name}</span>
                                            <span className="text-[10px] text-zinc-500 font-mono">★ {repo.stars}</span>
                                        </div>
                                        <div className="flex items-center gap-2 text-[11px] text-zinc-400">
                                            <span>{repo.lang}</span>
                                            <span>•</span>
                                            <span className="text-amber-400">{repo.issues}</span>
                                        </div>
                                    </div>
                                    <span className="text-xs px-2 py-0.5 rounded bg-zinc-800 text-zinc-300 border border-zinc-700/60 font-medium group-hover:border-amber-400/40 group-hover:text-amber-300 transition-colors shrink-0 whitespace-nowrap">
                                        {repo.tag}
                                    </span>
                                </div>
                            ))}
                        </div>
                    </div>

                    <div className="pt-4 border-t border-zinc-800/80 mt-4">
                        <button
                            type="button"
                            onClick={() => navigate(ROUTES.CONTRIBUTE)}
                            className="cockpit-btn-secondary w-full py-2 text-xs font-medium cursor-pointer"
                        >
                            Browse All Repositories →
                        </button>
                    </div>
                </div>
            </div>

            {/* ── Bottom Section: Commit Heatmap Activity ── */}
            <div className="cockpit-panel p-6 space-y-4">
                <div className="flex items-center justify-between border-b border-zinc-800/80 pb-3">
                    <div className="flex items-center gap-2">
                        <h3 className="text-xs uppercase tracking-wider text-zinc-200 font-semibold">Continuous Contribution Matrix</h3>
                        <span className="text-[10px] font-mono text-zinc-500">Live Graph</span>
                    </div>
                    <span className="text-xs font-mono text-zinc-400">{streakDays} Day Sprint Run</span>
                </div>

                <div className="overflow-x-auto py-2">
                    <CommitMap data={commitData} />
                </div>
            </div>

            {/* ── Multi-LLM Model Switcher Modal ── */}
            {showModelModal && (
                <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
                    <div className="bg-[#121215] border border-zinc-800 rounded-2xl max-w-xl w-full p-6 space-y-4 max-h-[90vh] flex flex-col">
                        <div className="flex items-center justify-between border-b border-zinc-800/80 pb-3 shrink-0">
                            <div>
                                <h3 className="text-sm font-bold text-white uppercase tracking-wider">Multi-LLM Inference Router</h3>
                                <p className="text-xs text-zinc-400 mt-0.5">
                                    Active: <span className="text-amber-400 font-semibold">{activeProvider?.name}</span> ({activeProvider?.currentModel})
                                </p>
                            </div>
                            <button
                                onClick={() => setShowModelModal(false)}
                                className="text-zinc-400 hover:text-white p-1 rounded-lg hover:bg-zinc-800 transition-colors cursor-pointer"
                            >
                                ✕
                            </button>
                        </div>

                        <div className="overflow-y-auto space-y-5 pr-1 flex-1">
                            {[
                                { title: 'Free Tier & Multi-Model Gateways', filter: (p) => p.category === 'free_gateway', dot: 'bg-emerald-400', labelClass: 'text-emerald-400', note: '0 Cost / Free Keys' },
                                { title: 'Frontier Direct APIs', filter: (p) => p.category !== 'free_gateway', dot: 'bg-amber-400', labelClass: 'text-amber-400', note: 'BYOK / Platform Credits' },
                            ].map((group) => (
                                <div key={group.title} className="space-y-2">
                                    <div className="flex items-center justify-between">
                                        <div className="flex items-center gap-1.5">
                                            <span className={`w-1.5 h-1.5 rounded-full ${group.dot}`} />
                                            <span className={`text-[11px] font-bold font-mono uppercase tracking-wider ${group.labelClass}`}>
                                                {group.title}
                                            </span>
                                        </div>
                                        <span className="text-[10px] font-mono text-zinc-500">{group.note}</span>
                                    </div>

                                    <div className="grid grid-cols-1 gap-2">
                                        {providerList.filter(group.filter).map((p) => {
                                            const isCurrent = p.id === activeProviderId;
                                            return (
                                                <div
                                                    key={p.id}
                                                    onClick={() => setActiveProviderId(p.id)}
                                                    className={`p-3.5 rounded-xl border text-left transition-colors cursor-pointer ${
                                                        isCurrent
                                                            ? 'bg-amber-400/[0.07] border-amber-400/50'
                                                            : 'bg-zinc-900/60 border-zinc-800 hover:border-zinc-700 hover:bg-zinc-900'
                                                    }`}
                                                >
                                                    <div className="flex items-center justify-between">
                                                        <div className="flex items-center gap-2.5">
                                                            <div className="w-7 h-7 rounded-lg bg-zinc-800 flex items-center justify-center text-amber-400 border border-zinc-700/80 shrink-0">
                                                                <ProviderIcon providerId={p.id} className="w-3.5 h-3.5" />
                                                            </div>
                                                            <div>
                                                                <div className="flex items-center gap-2">
                                                                    <span className="text-xs font-semibold text-white">{p.name}</span>
                                                                    {p.isFreeTier && (
                                                                        <span className="text-[9px] font-mono px-1.5 py-0.2 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 font-bold">
                                                                            FREE TIER
                                                                        </span>
                                                                    )}
                                                                    {isCurrent && (
                                                                        <span className="text-[9px] px-1.5 py-0.2 rounded bg-amber-400 text-zinc-950 font-bold">
                                                                            Active
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                <span className="text-[11px] text-zinc-400 font-mono block mt-0.5">{p.currentModel}</span>
                                                            </div>
                                                        </div>
                                                        <div className="text-right shrink-0">
                                                            <span className="text-xs font-mono text-emerald-400 block">{p.latency}</span>
                                                            <span className="text-[10px] text-zinc-500 font-mono">{p.throughput}</span>
                                                        </div>
                                                    </div>

                                                    <div className="flex items-center gap-1.5 flex-wrap mt-2.5 pt-2 border-t border-zinc-800/60">
                                                        <span className="text-[10px] font-mono text-zinc-500 mr-1">Presets:</span>
                                                        {p.models?.map((m) => {
                                                            const mId = typeof m === 'string' ? m : m.id;
                                                            const mName = typeof m === 'string' ? m : m.name;
                                                            const isModelSelected = isCurrent && p.currentModel === mId;
                                                            return (
                                                                <button
                                                                    key={mId}
                                                                    type="button"
                                                                    onClick={(e) => {
                                                                        e.stopPropagation();
                                                                        setActiveProviderId(p.id);
                                                                        setModelForProvider(p.id, mId);
                                                                    }}
                                                                    className={`text-[10px] font-mono px-2 py-0.5 rounded border transition-colors cursor-pointer whitespace-nowrap ${
                                                                        isModelSelected
                                                                            ? 'bg-amber-400 text-zinc-950 font-bold border-amber-400'
                                                                            : 'bg-zinc-800/80 hover:bg-zinc-700/80 text-zinc-300 hover:text-white border-zinc-700/60'
                                                                    }`}
                                                                >
                                                                    {mName}
                                                                </button>
                                                            );
                                                        })}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>
                            ))}
                        </div>

                        <div className="pt-3 border-t border-zinc-800/80 flex items-center justify-between shrink-0">
                            <button
                                onClick={() => {
                                    setShowModelModal(false);
                                    navigate(ROUTES.SETTINGS);
                                }}
                                className="text-xs font-mono text-amber-400 hover:text-amber-300 hover:underline cursor-pointer flex items-center gap-1"
                            >
                                <span>Configure API Keys in Vault</span>
                                <span>↗</span>
                            </button>
                            <button
                                type="button"
                                onClick={() => setShowModelModal(false)}
                                className="cockpit-btn-secondary px-4 py-1.5 text-xs font-medium cursor-pointer"
                            >
                                Done
                            </button>
                        </div>
                    </div>
                </div>
            )}
        </div>
    );
}

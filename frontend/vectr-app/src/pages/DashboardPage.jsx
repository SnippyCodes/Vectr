import { useState, useEffect } from 'react';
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

// React Bits & Aceternity UI components (solid, tactile, non-gradient)
import SpotlightCard from '../components/ui/SpotlightCard';
import Button from '../components/ui/Button';
import ActionButton from '../components/ui/ActionButton';
import CountUp from '../components/ui/CountUp';
import ClickSpark from '../components/ClickSpark';
import { AnimatedTooltip } from '../components/ui/animated-tooltip';
import { motion } from 'motion/react';

export default function DashboardPage() {
    const { user } = useAuth();
    const { 
        providers, 
        activeProviderId, 
        setActiveProviderId, 
        activeProvider, 
        setModelForProvider, 
        getModelDisplayName 
    } = useLLM();
    const navigate = useNavigate();

    const [dashboard, setDashboard] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [isRefreshing, setIsRefreshing] = useState(false);
    const [activeFilter, setActiveFilter] = useState('all');
    const [copiedBranch, setCopiedBranch] = useState(false);
    const [showModelModal, setShowModelModal] = useState(false);

    const loadDashboard = async (showRefresh = false) => {
        if (!user?.email) return;
        if (showRefresh) setIsRefreshing(true);
        
        try {
            const data = await dashboardAPI.get(user.email);
            setDashboard(data);
            setError('');
        } catch (err) {
            // Graceful fallback for new accounts
            setDashboard({
                user_name: user?.githubUsername || user?.email?.split('@')[0] || 'Contributor',
                experience_level: user?.experienceLevel || 'Intermediate',
                has_pat: Boolean(user?.hasPat),
                my_contributions: [],
                working_issues: [],
                commit_map: [],
                pull_requests: [],
                stats: {
                    pr_readiness_avg: 0,
                    total_contributions: 0,
                    streak_days: 0,
                    active_issues_count: 0
                },
                is_sandbox: false
            });
            if (err?.message && !err.message.toLowerCase().includes('not found')) {
                setError(err.message);
            }
        } finally {
            if (showRefresh) setIsRefreshing(false);
            else setLoading(false);
        }
    };

    useEffect(() => {
        loadDashboard();
    }, [user?.email]);

    const handleIssueClick = async (repoName, issueNum) => {
        if (!issueNum) return;

        try {
            const org = repoName.split('/')[0];
            const repo = repoName.split('/')[1] || '';
            
            const data = await repoAPI.getRepoIssues(org, repo, user.email);
            const targetIssue = data.issues?.find(i => i.number.toString() === issueNum.toString());
            
            navigate(buildIssuePath(org, repo, issueNum), { 
                state: { 
                    issue: targetIssue || { title: `Issue #${issueNum}` }, 
                    repoName, 
                    issues: data.issues || [] 
                } 
            });
        } catch {
            const org = repoName.split('/')[0];
            const repo = repoName.split('/')[1] || '';
            navigate(buildIssuePath(org, repo, issueNum), { state: { repoName }});
        }
    };

    const copyBranchToClipboard = (branch) => {
        navigator.clipboard.writeText(`git checkout -b ${branch}`);
        setCopiedBranch(true);
        setTimeout(() => setCopiedBranch(false), 2000);
    };

    const displayName = dashboard?.user_name
        || user?.githubUsername
        || user?.email?.split('@')[0]
        || 'Contributor';

    const experienceLevel = user?.experienceLevel || dashboard?.experience_level || 'Intermediate';
    const contributions = dashboard?.my_contributions || [];
    const workingIssues = dashboard?.working_issues || [];
    const commitData = dashboard?.commit_map || [];
    const hasPat = !dashboard?.pat_invalid && dashboard?.has_pat !== false && (user?.hasPat || dashboard?.has_pat);

    const activeIssue = workingIssues[0] || (contributions[0] ? {
        repo_name: contributions[0].repo_name,
        issue_number: contributions[0].issue_number,
        title: contributions[0].issue_title,
        difficulty: contributions[0].difficulty || 'Beginner',
        branch_name: `fix/${contributions[0].repo_name.replace('/', '-')}-${contributions[0].issue_number}`,
        current_step: 3,
        step_label: 'Code Guidance',
        stars: '74.2k',
        language: 'Python'
    } : null);

    const filteredContributions = contributions.filter(c => {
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

    const aiReviewers = [
        { id: 1, name: 'Amazon Nova', designation: 'Primary Architect', image: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=100&auto=format&fit=crop&q=80' },
        { id: 2, name: 'Groq LPU', designation: 'Turbo (820 t/s)', image: 'https://images.unsplash.com/photo-1620641788421-7a1c342ea42e?w=100&auto=format&fit=crop&q=80' },
        { id: 3, name: 'Claude 3.5', designation: 'PR Reviewer', image: 'https://images.unsplash.com/photo-1614680376593-902f749f7ffc?w=100&auto=format&fit=crop&q=80' },
    ];

    const providerList = Object.values(providers || {});

    return (
        <ClickSpark sparkColor="#f59e0b" sparkSize={6} sparkRadius={18} sparkCount={6} duration={300}>
            <div className="min-h-screen bg-[#09090b] text-[#fafafa] p-4 sm:p-6 md:p-8 space-y-6 fade-in font-sans select-none">
                
                {/* ── Top Header: Clean, Decluttered Cockpit Strip ── */}
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 border-b border-zinc-800/80 pb-5">
                    <div className="space-y-1">
                        <div className="flex items-center gap-3">
                            <VectrBrand logoSize={34} showTag={false} />
                            <span className="text-zinc-700">/</span>
                            <h1 className="text-base sm:text-lg font-bold tracking-tight text-white uppercase">
                                Contributor Cockpit
                            </h1>
                            <span className="text-[11px] font-mono font-medium px-2 py-0.5 rounded-full bg-zinc-800 text-zinc-300 border border-zinc-700/60">
                                {experienceLevel}
                            </span>
                            <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-medium border ${
                                hasPat 
                                    ? 'bg-emerald-500/10 text-emerald-400 border-emerald-500/20' 
                                    : 'bg-amber-500/10 text-amber-400 border-amber-500/20'
                            }`}>
                                <span className={`w-1.5 h-1.5 rounded-full ${hasPat ? 'bg-emerald-400' : 'bg-amber-400'}`} />
                                {hasPat ? 'GitHub Synced' : 'PAT Setup Required'}
                            </span>
                        </div>
                        <p className="text-xs text-zinc-400">
                            Workspace for <span className="text-zinc-200 font-medium">{displayName}</span>
                        </p>
                    </div>

                    {/* Satisfying Tactile Actions (No Gradients) */}
                    <div className="flex items-center gap-2.5 flex-wrap">
                        {/* Compact Model Selector */}
                        <button
                            type="button"
                            onClick={() => setShowModelModal(true)}
                            className="group flex items-center gap-2 px-3.5 py-2 rounded-xl bg-zinc-900 hover:bg-zinc-800 text-zinc-200 hover:text-white border border-zinc-700/80 shadow-[0_1px_2px_rgba(0,0,0,0.5),inset_0_1px_0_rgba(255,255,255,0.06)] active:translate-y-[1px] transition-all cursor-pointer text-xs font-medium"
                            title="Change active LLM intelligence & model presets"
                        >
                            <span className="text-amber-400 shrink-0">
                                <ProviderIcon providerId={activeProvider?.id} className="w-3.5 h-3.5" />
                            </span>
                            <span className="font-semibold text-zinc-100">
                                {activeProvider?.name?.split(' ')[0]}
                            </span>
                            {activeProvider?.isFreeTier && (
                                <span className="text-[9px] font-mono text-emerald-400 px-1.5 py-0.2 rounded bg-emerald-500/10 border border-emerald-500/30 font-bold">
                                    FREE
                                </span>
                            )}
                            <span className="text-zinc-500 font-mono text-[10px] hidden sm:inline truncate max-w-[130px]">
                                {activeProvider?.currentModel?.split('/')[1] || activeProvider?.currentModel}
                            </span>
                            <span className="text-[10px] font-mono text-emerald-400 px-1.5 py-0.2 rounded bg-emerald-500/10 border border-emerald-500/20">
                                {activeProvider?.latency}
                            </span>
                            <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" className="text-zinc-500 group-hover:text-zinc-300">
                                <path d="m6 9 6 6 6-6"/>
                            </svg>
                        </button>

                        {/* Sync Action Button */}
                        <ActionButton
                            label="Sync"
                            pendingLabel="Syncing"
                            successLabel="Synced"
                            variant="secondary"
                            size="md"
                            onAction={() => loadDashboard(true)}
                            icon={
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                    <polyline points="23 4 23 10 17 10" />
                                    <polyline points="1 20 1 14 7 14" />
                                    <path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15" />
                                </svg>
                            }
                        />

                        {/* Primary Find Issues Button */}
                        <Button
                            onClick={() => navigate(ROUTES.CONTRIBUTE)}
                            variant="primary"
                            size="md"
                        >
                            <span className="flex items-center gap-1.5">
                                <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
                                    <line x1="12" y1="5" x2="12" y2="19" />
                                    <line x1="5" y1="12" x2="19" y2="12" />
                                </svg>
                                Find Issues
                            </span>
                        </Button>

                        {/* Aceternity UI AnimatedTooltip: AI Reviewers Cluster */}
                        <div className="hidden xl:flex items-center gap-2 pl-2 border-l border-zinc-800">
                            <span className="text-[11px] font-medium text-zinc-500">AI Squad:</span>
                            <div className="flex items-center">
                                <AnimatedTooltip items={aiReviewers} />
                            </div>
                        </div>
                    </div>
                </div>

                {/* ── Expired / Invalid PAT Warning Banner ── */}
                {dashboard?.pat_invalid && (
                    <SpotlightCard
                        spotlightColor="rgba(239, 68, 68, 0.15)"
                        className="p-5 bg-[#170e0e] border border-red-500/40 flex flex-col md:flex-row md:items-center justify-between gap-4"
                    >
                        <div className="space-y-1">
                            <div className="flex items-center gap-2">
                                <span className="text-red-400 font-bold text-sm">⚠</span>
                                <h3 className="text-sm font-semibold text-red-200">
                                    GitHub Personal Access Token Expired or Invalid
                                </h3>
                            </div>
                            <p className="text-xs text-zinc-400 max-w-2xl leading-relaxed">
                                {dashboard.pat_error || "GitHub rejected your Personal Access Token (401 Bad Credentials). Generate a new token with 'repo' & 'read:user' scopes to restore live repository sync."}
                            </p>
                        </div>
                        <Button
                            onClick={() => navigate(ROUTES.PAT)}
                            variant="primary"
                            size="md"
                        >
                            Update GitHub Token →
                        </Button>
                    </SpotlightCard>
                )}

                {/* ── Clean Onboarding Banner (When PAT is not yet configured) ── */}
                {!hasPat && !dashboard?.pat_invalid && (
                    <SpotlightCard
                        spotlightColor="rgba(245, 158, 11, 0.12)"
                        className="p-5 bg-[#121215] border border-amber-500/25 flex flex-col md:flex-row md:items-center justify-between gap-4"
                    >
                        <div className="space-y-1">
                            <div className="flex items-center gap-2">
                                <span className="text-amber-400 font-bold text-sm">✦</span>
                                <h3 className="text-sm font-semibold text-zinc-100">
                                    Connect GitHub to activate live repo sync & code generation
                                </h3>
                            </div>
                            <p className="text-xs text-zinc-400 max-w-2xl leading-relaxed">
                                Link your Personal Access Token to search repositories, run PR readiness audits, and commit branches directly.
                            </p>
                        </div>
                        <Button
                            onClick={() => navigate(ROUTES.PAT)}
                            variant="primary"
                            size="md"
                        >
                            Connect GitHub PAT →
                        </Button>
                    </SpotlightCard>
                )}

                {/* ── Error Banner (Only on true network error) ── */}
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

                {/* ── Clean, De-cluttered Metrics Strip ── */}
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
                    <SpotlightCard
                        spotlightColor="rgba(255, 255, 255, 0.06)"
                        className="p-4 bg-[#121215] border border-zinc-800/80 hover:border-zinc-700 flex flex-col justify-between"
                    >
                        <div className="flex items-center justify-between text-xs text-zinc-400 mb-2">
                            <span className="font-medium">Active Focus</span>
                            <span className="text-[10px] px-2 py-0.5 rounded bg-zinc-800 text-zinc-300 border border-zinc-700/60 font-mono">
                                Sprint
                            </span>
                        </div>
                        <div className="space-y-0.5">
                            <p className="text-sm font-bold text-white truncate">
                                {activeIssue?.repo_name || 'None Selected'}
                            </p>
                            <p className="text-[11px] text-zinc-500 truncate">
                                {activeIssue ? `#${activeIssue.issue_number} in progress` : 'Pick an issue to begin'}
                            </p>
                        </div>
                    </SpotlightCard>

                    <SpotlightCard
                        spotlightColor="rgba(245, 158, 11, 0.08)"
                        className="p-4 bg-[#121215] border border-zinc-800/80 hover:border-zinc-700 flex flex-col justify-between"
                    >
                        <div className="flex items-center justify-between text-xs text-zinc-400 mb-2">
                            <span className="font-medium">Sprint Streak</span>
                            <span className="text-amber-400 text-xs">🔥</span>
                        </div>
                        <div className="space-y-0.5">
                            <p className="text-2xl font-bold font-mono tracking-tight text-white flex items-center gap-1.5">
                                <CountUp to={dashboard?.stats?.streak_days || 0} />
                                <span className="text-xs text-zinc-400 font-normal">Days</span>
                            </p>
                            <p className="text-[11px] text-zinc-500">Consecutive coding days</p>
                        </div>
                    </SpotlightCard>

                    <SpotlightCard
                        spotlightColor="rgba(34, 211, 238, 0.08)"
                        className="p-4 bg-[#121215] border border-zinc-800/80 hover:border-zinc-700 flex flex-col justify-between"
                    >
                        <div className="flex items-center justify-between text-xs text-zinc-400 mb-2">
                            <span className="font-medium">PR Readiness</span>
                            <span className="text-cyan-400 text-xs">⚡</span>
                        </div>
                        <div className="space-y-0.5">
                            <p className="text-2xl font-bold font-mono tracking-tight text-white flex items-center gap-1">
                                <CountUp to={dashboard?.stats?.pr_readiness_avg || 0} suffix="%" />
                            </p>
                            <p className="text-[11px] text-zinc-500">Automated test score</p>
                        </div>
                    </SpotlightCard>

                    <SpotlightCard
                        spotlightColor="rgba(52, 211, 153, 0.08)"
                        className="p-4 bg-[#121215] border border-zinc-800/80 hover:border-zinc-700 flex flex-col justify-between"
                    >
                        <div className="flex items-center justify-between text-xs text-zinc-400 mb-2">
                            <span className="font-medium">Total Tracked</span>
                            <span className="text-emerald-400 text-xs">✓</span>
                        </div>
                        <div className="space-y-0.5">
                            <p className="text-2xl font-bold font-mono tracking-tight text-white flex items-center gap-1">
                                <CountUp to={dashboard?.stats?.total_contributions || commitData.reduce((acc, c) => acc + (c.count || 0), 0) || 0} />
                            </p>
                            <p className="text-[11px] text-zinc-500">Commits & PRs merged</p>
                        </div>
                    </SpotlightCard>
                </div>

                {/* ── Main Bento Grid: Active Sprint Focus & PR Readiness Audit ── */}
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                    {/* Active In-Progress Focus Sprint Card */}
                    <SpotlightCard
                        spotlightColor="rgba(255, 255, 255, 0.05)"
                        className="p-6 bg-[#121215] border border-zinc-800/80 flex flex-col justify-between min-h-[250px] lg:col-span-2"
                    >
                        <div>
                            <div className="flex items-center justify-between mb-3 border-b border-zinc-800/80 pb-3">
                                <div className="flex items-center gap-2.5">
                                    <span className="w-2 h-2 rounded-full bg-amber-400" />
                                    <span className="text-xs uppercase tracking-wider text-zinc-200 font-semibold">
                                        Current Focus Sprint
                                    </span>
                                    <span className="px-2 py-0.5 rounded bg-zinc-800 text-zinc-300 border border-zinc-700/60 text-[11px] font-mono">
                                        Stage 3 // CodeStudio
                                    </span>
                                </div>
                                <span className="text-xs font-mono text-zinc-400">
                                    {activeIssue ? activeIssue.language : 'Universal'}
                                </span>
                            </div>

                            {activeIssue ? (
                                <div className="space-y-3.5 my-2">
                                    <div>
                                        <div className="flex items-center gap-2">
                                            <span className="text-xs font-bold text-amber-400 font-mono">
                                                {activeIssue.repo_name} #{activeIssue.issue_number}
                                            </span>
                                            <span className="text-[11px] text-zinc-500">•</span>
                                            <span className="text-[11px] text-zinc-400">★ {activeIssue.stars || '74.2k'}</span>
                                        </div>
                                        <h2 className="text-base font-semibold text-white mt-1 leading-snug">
                                            {activeIssue.title}
                                        </h2>
                                    </div>

                                    {/* 4-Step Progress Indicator */}
                                    <div className="grid grid-cols-4 gap-2 pt-1">
                                        {[
                                            { num: '01', name: 'Analyze', done: true },
                                            { num: '02', name: 'Roadmap', done: true },
                                            { num: '03', name: 'CodeStudio', current: true },
                                            { num: '04', name: 'PR Review', done: false },
                                        ].map((step, idx) => (
                                            <div
                                                key={idx}
                                                className={`p-2 rounded-lg border text-center transition-all ${
                                                    step.current 
                                                        ? 'bg-amber-500/10 border-amber-500/40 text-amber-300' 
                                                        : step.done 
                                                            ? 'bg-zinc-800/40 border-zinc-700/60 text-zinc-300' 
                                                            : 'bg-zinc-900/40 border-zinc-800/60 text-zinc-600'
                                                }`}
                                            >
                                                <div className="text-[10px] font-mono font-bold">{step.num}</div>
                                                <div className="text-xs font-medium truncate">{step.name}</div>
                                            </div>
                                        ))}
                                    </div>

                                    {/* Git Branch snippet with Tactile Copy Button */}
                                    {activeIssue.branch_name && (
                                        <div className="flex items-center justify-between p-2.5 rounded-xl bg-zinc-950/80 border border-zinc-800">
                                            <div className="flex items-center gap-2 min-w-0 font-mono text-xs text-zinc-300">
                                                <span className="text-zinc-500 select-none">$</span>
                                                <span className="text-amber-400 shrink-0">git checkout -b</span>
                                                <span className="text-zinc-300 truncate">{activeIssue.branch_name}</span>
                                            </div>
                                            <Button
                                                onClick={() => copyBranchToClipboard(activeIssue.branch_name)}
                                                variant="secondary"
                                                size="sm"
                                                className="shrink-0 ml-2"
                                            >
                                                {copiedBranch ? 'Copied ✓' : 'Copy'}
                                            </Button>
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

                        <div className="pt-3 border-t border-zinc-800/80 flex items-center justify-between">
                            <span className="text-xs text-zinc-500">
                                {activeIssue ? 'Guided by Nova Intelligence' : 'Ready for matching'}
                            </span>
                            {activeIssue ? (
                                <Button
                                    onClick={() => handleIssueClick(activeIssue.repo_name, activeIssue.issue_number)}
                                    variant="primary"
                                    size="md"
                                >
                                    Open in CodeStudio →
                                </Button>
                            ) : (
                                <Button
                                    onClick={() => navigate(ROUTES.CONTRIBUTE)}
                                    variant="primary"
                                    size="md"
                                >
                                    Explore Issues →
                                </Button>
                            )}
                        </div>
                    </SpotlightCard>

                    {/* PR Readiness Gauge & Quality Checklist */}
                    <SpotlightCard
                        spotlightColor="rgba(255, 255, 255, 0.05)"
                        className="p-6 bg-[#121215] border border-zinc-800/80 flex flex-col justify-between min-h-[250px]"
                    >
                        <div className="flex items-center justify-between mb-3 border-b border-zinc-800/80 pb-3">
                            <h3 className="text-xs uppercase tracking-wider text-zinc-200 font-semibold">PR Readiness Audit</h3>
                            <span className="px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-400 text-[11px] font-medium border border-emerald-500/20 font-mono">
                                <CountUp to={dashboard?.stats?.pr_readiness_avg || 0} suffix="%" />
                            </span>
                        </div>

                        <div className="flex items-center justify-around py-2">
                            {/* Circular Gauge */}
                            <div className="relative flex items-center justify-center">
                                <svg className="w-24 h-24 transform -rotate-90">
                                    <circle
                                        cx="48"
                                        cy="48"
                                        r="38"
                                        stroke="#27272a"
                                        strokeWidth="7"
                                        fill="transparent"
                                    />
                                    <circle
                                        cx="48"
                                        cy="48"
                                        r="38"
                                        stroke="#f59e0b"
                                        strokeWidth="7"
                                        strokeDasharray={2 * Math.PI * 38}
                                        strokeDashoffset={2 * Math.PI * 38 * (1 - (dashboard?.stats?.pr_readiness_avg || 0) / 100)}
                                        strokeLinecap="round"
                                        fill="transparent"
                                    />
                                </svg>
                                <div className="absolute text-center">
                                    <span className="text-lg font-bold text-white font-mono">
                                        <CountUp to={dashboard?.stats?.pr_readiness_avg || 0} suffix="%" />
                                    </span>
                                </div>
                            </div>

                            {/* Quality Checklist */}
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
                            <span className="text-emerald-400 font-semibold">{dashboard?.stats?.total_contributions || 0} Contributions</span>
                        </div>
                    </SpotlightCard>
                </div>

                {/* ── Active Contributor Roadmaps & Recommended Repositories ── */}
                <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                    {/* Left: Active Roadmaps */}
                    <SpotlightCard
                        spotlightColor="rgba(255, 255, 255, 0.05)"
                        className="lg:col-span-2 p-6 bg-[#121215] border border-zinc-800/80 space-y-4"
                    >
                        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-zinc-800/80 pb-3">
                            <div>
                                <h3 className="text-xs uppercase tracking-wider text-zinc-200 font-semibold">Active Contributor Roadmaps</h3>
                                <p className="text-xs text-zinc-400 mt-0.5">Issues currently in your guided workflow</p>
                            </div>

                            {/* Aceternity UI Animated Tabs (Spring LayoutId Glider) */}
                            <div className="flex items-center gap-1 bg-zinc-950 p-1 rounded-xl border border-zinc-800 relative">
                                {[
                                    { id: 'all', label: `All (${contributions.length})` },
                                    { id: 'progress', label: 'In Progress' },
                                    { id: 'ready', label: 'Draft Ready' }
                                ].map((tab) => {
                                    const isActive = activeFilter === tab.id;
                                    return (
                                        <button
                                            key={tab.id}
                                            type="button"
                                            onClick={() => setActiveFilter(tab.id)}
                                            className={`relative px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-colors duration-150 cursor-pointer ${
                                                isActive ? 'text-zinc-950 font-bold' : 'text-zinc-400 hover:text-white'
                                            }`}
                                        >
                                            {isActive && (
                                                <motion.div
                                                    layoutId="activeRoadmapFilterTab"
                                                    transition={{ type: "spring", bounce: 0.22, duration: 0.45 }}
                                                    className="absolute inset-0 bg-amber-400 rounded-lg shadow-sm"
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
                                <div className="w-10 h-10 rounded-xl bg-zinc-900 border border-zinc-800 flex items-center justify-center mx-auto text-zinc-500 font-bold">
                                    ⌘
                                </div>
                                <p className="text-xs text-zinc-400">No issues found matching "{activeFilter}".</p>
                                <Button
                                    onClick={() => navigate(ROUTES.CONTRIBUTE)}
                                    variant="secondary"
                                    size="sm"
                                >
                                    Browse Recommended Issues
                                </Button>
                            </div>
                        ) : (
                            <div className="space-y-2.5">
                                {filteredContributions.map((c, i) => {
                                    const issueNum = c.issue_number || (c.issue_title.match(/#(\d+)/)?.[1]) || '';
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
                                                        {issueNum && (
                                                            <span className="text-xs font-mono text-amber-400 font-bold">#{issueNum}</span>
                                                        )}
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
                    </SpotlightCard>

                    {/* Right: Curated Repositories */}
                    <SpotlightCard
                        spotlightColor="rgba(255, 255, 255, 0.05)"
                        className="p-6 bg-[#121215] border border-zinc-800/80 flex flex-col justify-between"
                    >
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
                                        <span className="text-xs px-2 py-0.5 rounded bg-zinc-800 text-zinc-300 border border-zinc-700/60 font-medium group-hover:border-amber-400/40 group-hover:text-amber-300 transition-colors">
                                            {repo.tag}
                                        </span>
                                    </div>
                                ))}
                            </div>
                        </div>

                        <div className="pt-4 border-t border-zinc-800/80 mt-4">
                            <Button
                                onClick={() => navigate(ROUTES.CONTRIBUTE)}
                                variant="secondary"
                                size="md"
                                className="w-full"
                            >
                                Browse All Repositories →
                            </Button>
                        </div>
                    </SpotlightCard>
                </div>

                {/* ── Bottom Section: Commit Heatmap Activity ── */}
                <SpotlightCard
                    spotlightColor="rgba(255, 255, 255, 0.05)"
                    className="p-6 bg-[#121215] border border-zinc-800/80 space-y-4"
                >
                    <div className="flex items-center justify-between border-b border-zinc-800/80 pb-3">
                        <div className="flex items-center gap-2">
                            <h3 className="text-xs uppercase tracking-wider text-zinc-200 font-semibold">
                                Continuous Contribution Matrix
                            </h3>
                            <span className="text-[10px] font-mono text-zinc-500">Live Graph</span>
                        </div>
                        <span className="text-xs font-mono text-zinc-400">
                            {dashboard?.stats?.streak_days || 0} Day Sprint Run
                        </span>
                    </div>

                    <div className="overflow-x-auto py-2">
                        <CommitMap commits={commitData} />
                    </div>
                </SpotlightCard>

                {/* ── Categorized Multi-LLM Model Switcher Dialog Modal ── */}
                {showModelModal && (
                    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
                        <div className="bg-[#121215] border border-zinc-800 rounded-2xl max-w-xl w-full p-6 space-y-4 shadow-2xl max-h-[90vh] flex flex-col">
                            {/* Modal Header */}
                            <div className="flex items-center justify-between border-b border-zinc-800/80 pb-3 shrink-0">
                                <div>
                                    <h3 className="text-sm font-bold text-white uppercase tracking-wider flex items-center gap-2">
                                        Multi-LLM Inference Router
                                    </h3>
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

                            {/* Scrollable Provider List */}
                            <div className="overflow-y-auto space-y-5 pr-1 flex-1">
                                {/* Section 1: Free Tier Gateways */}
                                <div className="space-y-2">
                                    <div className="flex items-center justify-between">
                                        <div className="flex items-center gap-1.5">
                                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" />
                                            <span className="text-[11px] font-bold font-mono uppercase tracking-wider text-emerald-400">
                                                Free Tier & Multi-Model Gateways
                                            </span>
                                        </div>
                                        <span className="text-[10px] font-mono text-zinc-500">0 Cost / Free Keys</span>
                                    </div>

                                    <div className="grid grid-cols-1 gap-2">
                                        {providerList.filter(p => p.category === 'free_gateway').map((p) => {
                                            const isCurrent = p.id === activeProviderId;
                                            return (
                                                <div
                                                    key={p.id}
                                                    onClick={() => setActiveProviderId(p.id)}
                                                    className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                                                        isCurrent 
                                                            ? 'bg-amber-400/[0.07] border-amber-400/50 shadow-[inset_0_1px_0_rgba(245,158,11,0.2)]' 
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
                                                                    <span className="text-[9px] font-mono px-1.5 py-0.2 rounded bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 font-bold">
                                                                        FREE TIER
                                                                    </span>
                                                                    {isCurrent && (
                                                                        <span className="text-[9px] px-1.5 py-0.2 rounded bg-amber-400 text-zinc-950 font-bold">
                                                                            Active
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                <span className="text-[11px] text-zinc-400 font-mono block mt-0.5">
                                                                    {p.currentModel}
                                                                </span>
                                                            </div>
                                                        </div>

                                                        <div className="text-right shrink-0">
                                                            <span className="text-xs font-mono text-emerald-400 block">{p.latency}</span>
                                                            <span className="text-[10px] text-zinc-500 font-mono">{p.throughput}</span>
                                                        </div>
                                                    </div>

                                                    {/* Model Chips for 1-click model switching */}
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
                                                                    className={`text-[10px] font-mono px-2 py-0.5 rounded border transition-all cursor-pointer ${
                                                                        isModelSelected
                                                                            ? 'bg-amber-400 text-zinc-950 font-bold border-amber-400'
                                                                            : 'bg-zinc-800/80 hover:bg-zinc-700/80 text-zinc-300 hover:text-white border-zinc-700/60'
                                                                    }`}
                                                                >
                                                                    {mName.split(' ')[0]} {m.tag ? `(${m.tag})` : ''}
                                                                </button>
                                                            );
                                                        })}
                                                    </div>
                                                </div>
                                            );
                                        })}
                                    </div>
                                </div>

                                {/* Section 2: Frontier Direct APIs */}
                                <div className="space-y-2">
                                    <div className="flex items-center justify-between">
                                        <div className="flex items-center gap-1.5">
                                            <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                                            <span className="text-[11px] font-bold font-mono uppercase tracking-wider text-amber-400">
                                                Frontier Direct APIs
                                            </span>
                                        </div>
                                        <span className="text-[10px] font-mono text-zinc-500">BYOK / Platform Credits</span>
                                    </div>

                                    <div className="grid grid-cols-1 gap-2">
                                        {providerList.filter(p => p.category !== 'free_gateway').map((p) => {
                                            const isCurrent = p.id === activeProviderId;
                                            return (
                                                <div
                                                    key={p.id}
                                                    onClick={() => setActiveProviderId(p.id)}
                                                    className={`p-3.5 rounded-xl border text-left transition-all cursor-pointer ${
                                                        isCurrent 
                                                            ? 'bg-amber-400/[0.07] border-amber-400/50 shadow-[inset_0_1px_0_rgba(245,158,11,0.2)]' 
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
                                                                    {isCurrent && (
                                                                        <span className="text-[9px] px-1.5 py-0.2 rounded bg-amber-400 text-zinc-950 font-bold">
                                                                            Active
                                                                        </span>
                                                                    )}
                                                                </div>
                                                                <span className="text-[11px] text-zinc-400 font-mono block mt-0.5">
                                                                    {p.currentModel}
                                                                </span>
                                                            </div>
                                                        </div>

                                                        <div className="text-right shrink-0">
                                                            <span className="text-xs font-mono text-emerald-400 block">{p.latency}</span>
                                                            <span className="text-[10px] text-zinc-500 font-mono">{p.throughput}</span>
                                                        </div>
                                                    </div>

                                                    {/* Model Chips for Frontier Models */}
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
                                                                    className={`text-[10px] font-mono px-2 py-0.5 rounded border transition-all cursor-pointer ${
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
                            </div>

                            {/* Modal Footer */}
                            <div className="pt-3 border-t border-zinc-800/80 flex items-center justify-between shrink-0">
                                <button
                                    onClick={() => {
                                        setShowModelModal(false);
                                        navigate(ROUTES.SETTINGS);
                                    }}
                                    className="text-xs font-mono text-amber-400 hover:text-amber-300 hover:underline cursor-pointer flex items-center gap-1"
                                >
                                    <span>⚙️ Configure API Keys in Vault</span>
                                    <span>↗</span>
                                </button>
                                <Button
                                    onClick={() => setShowModelModal(false)}
                                    variant="secondary"
                                    size="sm"
                                >
                                    Done
                                </Button>
                            </div>
                        </div>
                    </div>
                )}
            </div>
        </ClickSpark>
    );
}

import { restoreConversation } from '../services/aiInputs';
import { useState, useEffect } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { useParams, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { novaAPI, progressAPI, repoAPI } from '../services/api';
import { buildDraftPRPath } from '../constants';
import { useIssue } from '../lib/useIssue';
import { useToast } from '../components/Toast';
import NovaChat from '../components/NovaChat';

const STEPS = [
    { id: 'understand', num: '01', label: 'Understand' },
    { id: 'code', num: '02', label: 'Code' },
    { id: 'test', num: '03', label: 'Test' },
    { id: 'pr', num: '04', label: 'Draft PR' },
];

export default function IssueDashboardPage() {
    const { org, repo, issueNumber } = useParams();
    const location = useLocation();
    const navigate = useNavigate();
    const { user } = useAuth();
    const { showToast } = useToast();

    const { issue, ready: issueReady } = useIssue(location.state?.issue, org, repo, issueNumber);
    const repoName = location.state?.repoName || `${org}/${repo}`;
    const allIssues = location.state?.issues || [];

    const [activeStep, setActiveStep] = useState('code');
    const [issueSummary, setIssueSummary] = useState('');
    const [finalApproach, setFinalApproach] = useState('');
    const [commits, setCommits] = useState([]);
    const [guidelines, setGuidelines] = useState(null);
    const [forkDetected, setForkDetected] = useState(false);
    const [forkVscodeUrl, setForkVscodeUrl] = useState(null);
    const [testResults, setTestResults] = useState('');
    const [summarizing, setSummarizing] = useState(true);
    const [summaryError, setSummaryError] = useState('');
    const [refreshingCommits, setRefreshingCommits] = useState(false);
    const [chatMessages, setChatMessages] = useState([]);
    const [isSaving, setIsSaving] = useState(false);
    const [isRefreshingTestingSteps, setIsRefreshingTestingSteps] = useState(false);

    const gitCommands = (
        `git checkout -b fix/issue-${issueNumber}\n` +
        `# make your changes in the repository\n` +
        `git add .\n` +
        `git commit -m "Fix #${issueNumber}: <brief description>"\n` +
        `git push origin fix/issue-${issueNumber}`
    );

    useEffect(() => {
        let active = true;
        repoAPI.getGuidelines(org, repo)
            .then((data) => { if (active) setGuidelines(data); })
            .catch(() => { if (active) setGuidelines(null); });
        return () => { active = false; };
    }, [org, repo]);

    useEffect(() => {
        if (!issueReady) return undefined;
        let cancelled = false;
        const fetchSummary = async () => {
            setSummarizing(true);
            setSummaryError('');

            try {
                const saved = await progressAPI.get(repoName, issueNumber);
                if (!cancelled && saved && (saved.issue_summary || saved.chat_history !== '[]')) {
                    setIssueSummary(saved.issue_summary || '');
                    setFinalApproach(saved.final_approach || '');
                    setTestResults(saved.test_results || '');
                    if (saved.fork_status === 'available') {
                        setForkDetected(true);
                        setForkVscodeUrl(saved.fork_vscode_url || null);
                    }
                    try {
                        setChatMessages(restoreConversation(saved.chat_history));
                    } catch { /* ignore */ }
                    if (saved.issue_summary) {
                        setSummarizing(false);
                        return;
                    }
                }
            } catch (err) {
                console.error('Failed to load progress:', err);
            }

            if (import.meta.env.VITE_USE_NOVA === 'false') {
                if (!cancelled) {
                    setIssueSummary(issue.body || 'No issue description provided.');
                    setFinalApproach('Nova AI features are currently disabled. Set VITE_USE_NOVA=true to enable.');
                    setSummarizing(false);
                }
                return;
            }

            try {
                const data = await novaAPI.summarize(
                    repoName,
                    parseInt(issueNumber, 10),
                    issue.title || `Issue #${issueNumber}`,
                    issue.body || '',
                    []
                );
                if (!cancelled) {
                    setIssueSummary(data.summary || '');
                    setFinalApproach(data.approach || '');
                    setTestResults(data.testing_steps || '');
                }
            } catch (err) {
                if (!cancelled) {
                    setSummaryError(err.message || 'Nova could not summarize this issue');
                    setIssueSummary(issue.body || `Issue #${issueNumber}: ${issue.title || 'No title'}`);
                }
            } finally {
                if (!cancelled) setSummarizing(false);
            }
        };
        fetchSummary();
        return () => { cancelled = true; };
    }, [repoName, issueNumber, issue.title, issue.body, repo, user?.email, issueReady]);

    useEffect(() => {
        if (!user?.email || !repoName || !issueNumber) return;
        let isMounted = true;
        setRefreshingCommits(true);
        novaAPI.fetchCommits(repoName, issueNumber)
            .then((data) => {
                if (isMounted) {
                    setCommits(data.commits || []);
                    setForkDetected(data.fork_detected ?? false);
                    setForkVscodeUrl(data.fork_vscode_url ?? null);
                }
            })
            .catch((err) => console.error('Auto-fetch commits failed:', err))
            .finally(() => { if (isMounted) setRefreshingCommits(false); });
        return () => { isMounted = false; };
    }, [user?.email, repoName, issueNumber]);

    useEffect(() => {
        if (!user?.email || !repoName || !issueNumber || !issueReady) return;
        const timeout = setTimeout(() => {
            progressAPI.save({
                repo_name: repoName,
                issue_number: parseInt(issueNumber, 10),
                issue_title: issue.title || `Issue #${issueNumber}`,
                issue_summary: summaryError ? '' : issueSummary,
                final_approach: finalApproach,
                git_commands: gitCommands,
                test_results: testResults,
                chat_history: JSON.stringify(chatMessages),
            }).catch((e) => console.error('Auto-save failed', e));
        }, 5000);
        return () => clearTimeout(timeout);
    }, [issueSummary, summaryError, finalApproach, gitCommands, testResults, chatMessages, user?.email, repoName, issueNumber, issue.title, issueReady]);

    const saveProgress = async () => {
        if (!user?.email) return;
        setIsSaving(true);
        try {
            await progressAPI.save({
                repo_name: repoName,
                issue_number: parseInt(issueNumber, 10),
                issue_title: issue.title || `Issue #${issueNumber}`,
                issue_summary: summaryError ? '' : issueSummary,
                final_approach: finalApproach,
                git_commands: gitCommands,
                test_results: testResults,
                chat_history: JSON.stringify(chatMessages),
            });
            showToast('Progress saved', 'success');
        } catch {
            showToast('Failed to save progress', 'error');
        } finally {
            setIsSaving(false);
        }
    };

    const retrySummarize = () => {
        setSummarizing(true);
        setSummaryError('');
        novaAPI.summarize(repoName, parseInt(issueNumber, 10), issue.title || '', issue.body || '', [])
            .then((data) => {
                setIssueSummary(data.summary || '');
                setFinalApproach(data.approach || '');
                setTestResults(data.testing_steps || 'No testing steps provided.');
            })
            .catch((err) => setSummaryError(err.message || 'Retry failed'))
            .finally(() => setSummarizing(false));
    };

    const handleRefreshCommits = async () => {
        setRefreshingCommits(true);
        try {
            const data = await novaAPI.fetchCommits(repoName, issueNumber);
            setCommits(data.commits || []);
            setForkDetected(data.fork_detected ?? false);
            setForkVscodeUrl(data.fork_vscode_url ?? null);
            showToast(data.fork_detected ? 'Fork detected and commits refreshed.' : 'Fork not found yet — fork the repository first.', data.fork_detected ? 'success' : 'info');
        } catch (err) {
            showToast(err.message || 'Failed to fetch commits', 'error');
        } finally {
            setRefreshingCommits(false);
        }
    };

    const handleRefreshTestingSteps = async () => {
        setIsRefreshingTestingSteps(true);
        const prev = testResults;
        try {
            const data = await novaAPI.fetchTestingSteps(repoName, parseInt(issueNumber, 10), issue.title || '', issue.body || '', []);
            setTestResults(data.testing_steps || 'No testing steps provided.');
        } catch (err) {
            showToast(err.message || 'Failed to fetch testing steps', 'error');
            setTestResults(prev);
        } finally {
            setIsRefreshingTestingSteps(false);
        }
    };

    const handleCopy = async (text, label = 'Copied to clipboard') => {
        try {
            await navigator.clipboard.writeText(text);
            showToast(label, 'success');
        } catch {
            showToast('Clipboard unavailable', 'warning');
        }
    };

    const goToDraftPR = () => {
        navigate(buildDraftPRPath(org, repo, issueNumber), {
            state: { issue, repoName, issues: allIssues, issueSummary, finalApproach, testResults },
        });
    };

    const condensedIssues = [{
        number: Number(issueNumber),
        title: issue.title || `Issue #${issueNumber}`,
        state: issue.state || 'open',
        labels: [],
        issue_body: issue.body || '',
    }];

    const stepIndex = STEPS.findIndex((s) => s.id === activeStep);

    return (
        <div className="max-w-[1440px] mx-auto px-5 md:px-[clamp(20px,4.5vw,72px)] py-9 pb-16 text-text-primary">
            {/* ── Header ── */}
            <section className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 pb-8 border-b border-[#1f2734]">
                <div className="min-w-0 flex-1">
                    <h1 className="text-[clamp(30px,3.4vw,44px)] font-bold tracking-[-0.03em] leading-[1.1] text-text-primary">
                        Contribution studio
                    </h1>
                    <p className="mt-2.5 text-[15px] text-text-secondary line-clamp-2 max-w-2xl">
                        {issue.title || `Issue #${issueNumber}`}
                    </p>
                </div>

                <div className="flex flex-wrap items-center gap-4 shrink-0">
                    <a
                        href={`https://github.com/${repoName}/issues/${issueNumber}`}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="v-btn-secondary v-btn-sm"
                    >
                        <span>View issue</span>
                        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <line x1="7" y1="17" x2="17" y2="7" />
                            <polyline points="7 7 17 7 17 17" />
                        </svg>
                    </a>
                    <button type="button" onClick={saveProgress} disabled={summarizing || isSaving} className="v-btn-secondary v-btn-sm">
                        {isSaving ? 'Saving...' : 'Save'}
                    </button>
                    <img
                        src="/figma/illus-studio.svg"
                        alt=""
                        width="320"
                        height="200"
                        className="hidden sm:block w-full max-w-[230px] h-auto shrink-0"
                    />
                </div>
            </section>

            {/* ── Project rules ── */}
            <section className="mt-6 v-card p-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm" aria-label="Project rules">
                <span className="font-semibold text-text-primary">Before you start</span>
                {[
                    ['Contributing guide', guidelines?.contributing_url],
                    ['PR template', guidelines?.pr_template_url],
                    ['Code of conduct', guidelines?.code_of_conduct_url],
                ].filter(([, url]) => url).map(([label, url]) => (
                    <a key={label} href={url} target="_blank" rel="noopener noreferrer" className="text-accent-blue hover:underline">{label} ↗</a>
                ))}
                <span className="text-xs text-text-muted">
                    Check whether the issue is taken, and whether the project limits AI-assisted contributions.
                </span>
            </section>

            {/* ── Main 2-Column Studio Grid ── */}
            <div className="mt-7 grid grid-cols-1 lg:grid-cols-[minmax(0,1.45fr)_minmax(340px,0.95fr)] gap-6 items-start">
                {/* Left Column: Pipeline + Active Step Card */}
                <div className="space-y-4 min-w-0">
                    {/* 4-Step Pipeline */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-3" role="tablist" aria-label="Contribution steps">
                        {STEPS.map((step, i) => {
                            const isCurrent = activeStep === step.id;
                            const isDone = i < stepIndex || (step.id === 'understand' && !summarizing && Boolean(issueSummary));
                            return (
                                <button
                                    key={step.id}
                                    type="button"
                                    role="tab"
                                    aria-selected={isCurrent}
                                    onClick={() => (step.id === 'pr' ? goToDraftPR() : setActiveStep(step.id))}
                                    className={`flex items-center gap-2.5 px-4 py-3 rounded-lg border text-left font-mono text-[13px] transition-colors cursor-pointer ${
                                        isCurrent
                                            ? 'bg-bg-well border-[#374a68] text-accent-blue font-medium'
                                            : isDone
                                                ? 'bg-bg-card border-[#232b38] text-accent-emerald hover:border-[#33445e]'
                                                : 'bg-bg-card border-[#232b38] text-text-secondary hover:border-[#33445e]'
                                    }`}
                                >
                                    {isDone && !isCurrent ? (
                                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                            <polyline points="20 6 9 17 4 12" />
                                        </svg>
                                    ) : (
                                        <span className="text-text-muted">{step.num}</span>
                                    )}
                                    <span className="truncate">{step.label}</span>
                                </button>
                            );
                        })}
                    </div>

                    {/* Step Content Card */}
                    <div className="v-card p-6 md:p-7">
                        {activeStep === 'understand' && (
                            <div className="space-y-5">
                                <div className="flex items-start justify-between gap-3">
                                    <div>
                                        <h2 className="text-[22px] font-bold tracking-[-0.02em] text-text-primary">Understand the issue</h2>
                                        <p className="mt-1.5 text-sm text-text-secondary">
                                            Review Nova's summary and recommended plan before editing files.
                                        </p>
                                    </div>
                                    {summarizing && <span className="spinner text-accent-blue shrink-0 mt-1" />}
                                </div>

                                {summarizing ? (
                                    <div className="space-y-3 py-2">
                                        <div className="skeleton-shimmer h-4 w-full" />
                                        <div className="skeleton-shimmer h-4 w-11/12" />
                                        <div className="skeleton-shimmer h-4 w-4/5" />
                                    </div>
                                ) : (
                                    <>
                                        <div className="rounded-xl bg-bg-canvas border border-[#222b38] p-5 markdown-body max-h-[300px] overflow-y-auto">
                                            <ReactMarkdown remarkPlugins={[remarkGfm]}>{issueSummary}</ReactMarkdown>
                                        </div>

                                        {summaryError && (
                                            <div className="flex items-center justify-between gap-3 p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-xs text-amber-200">
                                                <span>Nova: {summaryError}</span>
                                                <button type="button" onClick={retrySummarize} className="underline font-semibold cursor-pointer">Retry</button>
                                            </div>
                                        )}

                                        <div>
                                            <h3 className="text-sm font-semibold text-text-primary mb-2">Recommended approach</h3>
                                            {finalApproach ? (
                                                <div className="rounded-xl bg-bg-canvas border border-[#222b38] p-5 markdown-body max-h-[260px] overflow-y-auto">
                                                    <ReactMarkdown remarkPlugins={[remarkGfm]}>{finalApproach}</ReactMarkdown>
                                                </div>
                                            ) : (
                                                <p className="text-sm text-text-muted rounded-xl bg-bg-canvas border border-[#222b38] p-4">
                                                    Ask Nova in the panel on the right for a step-by-step plan.
                                                </p>
                                            )}
                                        </div>
                                    </>
                                )}

                                <div className="flex flex-wrap items-center gap-3 pt-2">
                                    <button type="button" className="v-btn-secondary" onClick={() => handleCopy(finalApproach || issueSummary, 'Summary copied')}>
                                        Copy summary
                                    </button>
                                    <button type="button" className="v-btn-primary" onClick={() => setActiveStep('code')}>
                                        <span>Continue to code</span>
                                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                            <line x1="5" y1="12" x2="19" y2="12" />
                                            <polyline points="12 5 19 12 12 19" />
                                        </svg>
                                    </button>
                                </div>
                            </div>
                        )}

                        {activeStep === 'code' && (
                            <div className="space-y-5">
                                <div>
                                    <h2 className="text-[22px] font-bold tracking-[-0.02em] text-text-primary">
                                        {issue.title ? issue.title.slice(0, 60) : 'Implement your changes'}
                                    </h2>
                                    <p className="mt-1.5 text-sm text-text-secondary leading-relaxed">
                                        {finalApproach
                                            ? 'Follow the implementation plan and push commits to your fork branch.'
                                            : 'Fork the repository, apply your fix on a feature branch, and refresh commits when ready.'}
                                    </p>
                                </div>

                                {/* Quick open in browser / desktop editor */}
                                <div className="flex flex-wrap items-center gap-2.5">
                                    <a
                                        href={(forkDetected && forkVscodeUrl) || `https://github.dev/${repoName}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="v-btn-secondary v-btn-sm"
                                    >
                                        Open in VS Code Web ↗
                                    </a>
                                    <a
                                        href={`https://github.com/codespaces/new?hide_repo_select=true&repo=${encodeURIComponent(repoName)}`}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="v-btn-secondary v-btn-sm"
                                    >
                                        GitHub Codespaces ↗
                                    </a>
                                    <a
                                        href={`vscode://vscode.git/clone?url=https://github.com/${repoName}.git`}
                                        className="v-btn-secondary v-btn-sm"
                                    >
                                        Clone in VS Code
                                    </a>
                                </div>

                                {/* Dark Code / Commands Well */}
                                <div className="rounded-xl bg-bg-canvas border border-[#222b38] overflow-hidden">
                                    <div className="flex items-center justify-between px-4 py-3 border-b border-[#1d2531]">
                                        <span className="font-mono text-xs text-text-muted">{repoName} · fix/issue-{issueNumber}</span>
                                        <div className="flex items-center gap-3">
                                            <a
                                                href={`https://github.com/${repoName}/fork`}
                                                target="_blank"
                                                rel="noopener noreferrer"
                                                className="font-mono text-xs text-accent-blue hover:underline"
                                            >
                                                Fork repo
                                            </a>
                                        </div>
                                    </div>
                                    <pre className="p-4 text-[13px] font-mono leading-7 text-accent-emerald overflow-x-auto select-all">
                                        <code>{gitCommands}</code>
                                    </pre>
                                </div>

                                {/* Commits from fork */}
                                <div className="rounded-xl bg-bg-canvas border border-[#222b38] p-4">
                                    <div className="flex items-center justify-between mb-2">
                                        <span className="font-mono text-xs text-text-secondary">Commits on fork ({commits.length})</span>
                                        <button
                                            type="button"
                                            onClick={handleRefreshCommits}
                                            disabled={refreshingCommits}
                                            className="font-mono text-xs text-accent-blue hover:underline cursor-pointer disabled:opacity-50"
                                        >
                                            {refreshingCommits ? 'Refreshing...' : 'Refresh'}
                                        </button>
                                    </div>
                                    {commits.length === 0 ? (
                                        <p className="text-xs text-text-muted">No commits detected yet. Push to your fork and refresh.</p>
                                    ) : (
                                        <div className="space-y-1.5 max-h-40 overflow-y-auto">
                                            {commits.map((c, i) => (
                                                <div key={i} className="font-mono text-xs text-text-secondary bg-bg-shell px-3 py-2 rounded-md border border-[#1f2734]">
                                                    {typeof c === 'string' ? c : c.message}
                                                </div>
                                            ))}
                                        </div>
                                    )}
                                </div>

                                <div className="flex flex-wrap items-center gap-3 pt-1">
                                    <button type="button" className="v-btn-secondary" onClick={() => handleCopy(gitCommands, 'Git commands copied')}>
                                        Copy changes
                                    </button>
                                    <button type="button" className="v-btn-primary" onClick={() => setActiveStep('test')}>
                                        <span>Continue to tests</span>
                                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                            <line x1="5" y1="12" x2="19" y2="12" />
                                            <polyline points="12 5 19 12 12 19" />
                                        </svg>
                                    </button>
                                </div>
                            </div>
                        )}

                        {activeStep === 'test' && (
                            <div className="space-y-5">
                                <div className="flex items-start justify-between gap-3">
                                    <div>
                                        <h2 className="text-[22px] font-bold tracking-[-0.02em] text-text-primary">Verify your fix</h2>
                                        <p className="mt-1.5 text-sm text-text-secondary">
                                            Run these checks locally before drafting your pull request.
                                        </p>
                                    </div>
                                    <button
                                        type="button"
                                        onClick={handleRefreshTestingSteps}
                                        disabled={isRefreshingTestingSteps}
                                        className="v-btn-secondary v-btn-sm"
                                    >
                                        {isRefreshingTestingSteps ? 'Generating...' : 'Refresh steps'}
                                    </button>
                                </div>

                                <div className="rounded-xl bg-bg-canvas border border-[#222b38] p-5 markdown-body max-h-[380px] overflow-y-auto">
                                    {testResults ? (
                                        <ReactMarkdown remarkPlugins={[remarkGfm]}>{testResults}</ReactMarkdown>
                                    ) : (summarizing || isRefreshingTestingSteps) ? (
                                        <p className="text-sm text-text-muted">Generating testing steps...</p>
                                    ) : (
                                        <p className="text-sm text-text-muted">Click "Refresh steps" to generate verification commands.</p>
                                    )}
                                </div>

                                <div className="flex flex-wrap items-center gap-3 pt-1">
                                    <button type="button" className="v-btn-secondary" onClick={() => handleCopy(testResults, 'Testing steps copied')} disabled={!testResults}>
                                        Copy steps
                                    </button>
                                    <button
                                        type="button"
                                        id="draft-pr-btn"
                                        className="v-btn-primary"
                                        onClick={goToDraftPR}
                                        disabled={commits.length === 0}
                                        title={commits.length === 0 ? 'Push at least one commit to your fork first' : 'Draft pull request'}
                                    >
                                        <span>Draft pull request</span>
                                        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                            <line x1="5" y1="12" x2="19" y2="12" />
                                            <polyline points="12 5 19 12 12 19" />
                                        </svg>
                                    </button>
                                    {commits.length === 0 && (
                                        <span className="text-xs text-text-muted">Push at least one commit to enable Draft PR.</span>
                                    )}
                                </div>
                            </div>
                        )}
                    </div>
                </div>

                {/* Right Column: Nova AI Mentor */}
                <div className="h-[580px] lg:h-[620px] min-h-0">
                    <NovaChat
                        key={`${repoName}#${issueNumber}`}
                        repoName={repoName}
                        issuesContext={condensedIssues}
                        activeIssueNumber={issueNumber}
                        externalMessages={chatMessages}
                        setExternalMessages={setChatMessages}
                        onApproachUpdate={(newApproach) => setFinalApproach(newApproach)}
                    />
                </div>
            </div>
        </div>
    );
}

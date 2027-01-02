import { restoreConversation } from '../services/aiInputs';
import { useState, useEffect } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { Link, useParams, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ROUTES } from '../constants';
import { useToast } from '../components/Toast';
import NovaChat from '../components/NovaChat';
import PRReadinessGrader from '../components/PRReadinessGrader';
import { contributionAPI, novaAPI, progressAPI, repoAPI } from '../services/api';
import { useIssue } from '../lib/useIssue';
import { trackEvent } from '../lib/analytics';

export default function DraftPRPage() {
    const { org, repo, issueNumber } = useParams();
    const location = useLocation();
    const { user } = useAuth();
    const { showToast } = useToast();

    const { issue } = useIssue(location.state?.issue, org, repo, issueNumber);
    const repoName = location.state?.repoName || `${org}/${repo}`;

    const [testResults, setTestResults] = useState(location.state?.testResults || '');
    const [codeChanges, setCodeChanges] = useState('');
    const [codeDiff, setCodeDiff] = useState('');
    const [editedTitle, setPrTitle] = useState(null);
    const prTitle = editedTitle ?? (issue.title ? `fix: ${issue.title}` : '');
    const defaultBody = `## Summary\n\n\n\n## Verification\n\n- [ ] Unit tests pass\n- [ ] Manual testing done\n\nFixes #${issueNumber}`;
    const [prBody, setPrBody] = useState(defaultBody);
    const [tab, setTab] = useState('markdown'); // 'markdown' | 'preview'
    const [sending, setSending] = useState(false);
    const [sent, setSent] = useState(false);
    const [isLoadingDiff, setIsLoadingDiff] = useState(false);
    const [isRefreshingTestingSteps, setIsRefreshingTestingSteps] = useState(false);
    const [isSavingPR, setIsSavingPR] = useState(false);
    const [chatMessages, setChatMessages] = useState([]);
    const [hasExistingPR, setHasExistingPR] = useState(null);
    const [commits, setCommits] = useState([]);
    const [baseBranch, setBaseBranch] = useState('');
    const [forkError, setForkError] = useState('');
    const [submitted, setSubmitted] = useState(null);

    useEffect(() => {
        if (!user?.email || !repoName || !issueNumber) return;
        let isMounted = true;

        progressAPI.get(repoName, issueNumber)
            .then((saved) => {
                if (!isMounted) return;
                if (saved && (saved.pr_title || saved.pr_body)) {
                    setHasExistingPR(true);
                    if (saved.pr_title) setPrTitle(saved.pr_title);
                    if (saved.pr_body) setPrBody(saved.pr_body);
                } else {
                    setHasExistingPR(false);
                    // Start from the project's own template when it has one.
                    repoAPI.getGuidelines(org, repo)
                        .then(({ pr_template: template }) => {
                            if (!isMounted || !template?.trim()) return;
                            setPrBody((current) => (current === defaultBody ? `Fixes #${issueNumber}\n\n${template.trim()}` : current));
                        })
                        .catch(() => { /* keep the default body */ });
                }
                if (saved?.test_results) setTestResults(saved.test_results);
                try {
                    const parsed = restoreConversation(saved.chat_history);
                    if (parsed.length > 0) setChatMessages(parsed);
                } catch { /* ignore */ }
            })
            .catch(() => { if (isMounted) setHasExistingPR(false); });

        setIsLoadingDiff(true);
        contributionAPI.getDiff(repoName, issueNumber)
            .then((res) => {
                if (!isMounted) return;
                setCodeChanges(res.diff_stat || '');
                setCodeDiff(res.diff_patch || '');
                setCommits(res.commits || []);
                setBaseBranch(res.base || '');
                setForkError(res.fork_detected ? '' : 'No fork of this repository was found on your GitHub account.');
            })
            .catch((err) => { if (isMounted) setForkError(err.message || 'Could not load your branch from GitHub.'); })
            .finally(() => { if (isMounted) setIsLoadingDiff(false); });

        return () => { isMounted = false; };
    }, [user?.email, repoName, issueNumber, org, repo, defaultBody]);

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

    const handleSavePR = async () => {
        setIsSavingPR(true);
        try {
            await progressAPI.save({
                repo_name: repoName,
                issue_number: parseInt(issueNumber, 10),
                issue_title: issue.title || `Issue #${issueNumber}`,
                pr_title: prTitle,
                pr_body: prBody,
            });
            showToast('PR draft saved', 'success');
        } catch (err) {
            showToast(err.message || 'Failed to save PR draft', 'error');
        } finally {
            setIsSavingPR(false);
        }
    };

    const handlePRUpdate = (draft) => {
        setPrTitle(draft.pr_title);
        setPrBody(draft.pr_body);
        showToast('Draft updated. Review and save your changes.', 'success');
    };

    const handleCopyMarkdown = async () => {
        try {
            await navigator.clipboard.writeText(prBody);
            showToast('Markdown copied to clipboard', 'success');
        } catch {
            showToast('Clipboard unavailable', 'warning');
        }
    };

    const handleSendPR = async () => {
        if (!prTitle.trim()) {
            showToast('PR title is required', 'warning');
            return;
        }
        setSending(true);
        try {
            const result = await contributionAPI.submitPR(repoName, issueNumber, prTitle, prBody);
            setSent(true);
            trackEvent('pr_submitted', { repo: repoName, issue_number: parseInt(issueNumber, 10) });
            setSubmitted(result);
            showToast(result.already_open ? 'This branch already has an open pull request.' : 'Pull request opened on GitHub.', 'success');
        } catch (err) {
            showToast(err.message || 'Failed to submit PR', 'error');
        } finally {
            setSending(false);
        }
    };

    const handleSharePR = async () => {
        const snippet = `Drafted a fix for ${repoName} #${issueNumber} (${prTitle}) using Vectr -> https://vectropensource.me/?repo=${encodeURIComponent(repoName)}&utm_source=pr_share`;
        try {
            await navigator.clipboard.writeText(snippet);
            trackEvent('pr_share_copied', { repo: repoName, issue_number: parseInt(issueNumber, 10) });
            showToast('Share snippet copied!', 'success');
        } catch {
            showToast('Copy failed — copy the PR URL manually.', 'warning');
        }
    };

    const isLocked = sending || sent;
    const condensedIssues = [{
        number: Number(issueNumber),
        title: issue.title || `Issue #${issueNumber}`,
        state: issue.state || 'open',
        labels: [],
        issue_body: issue.body || '',
    }];

    return (
        <div className="max-w-[1440px] mx-auto px-5 md:px-[clamp(20px,4.5vw,72px)] py-9 pb-16 text-text-primary">
            {/* ── Header ── */}
            <section className="flex flex-col lg:flex-row lg:items-center justify-between gap-6 pb-8 border-b border-[#1f2734]">
                <div className="min-w-0 flex-1">
                    <h1 className="text-[clamp(30px,3.4vw,44px)] font-bold tracking-[-0.03em] leading-[1.1] text-text-primary">
                        Draft pull request
                    </h1>
                    <p className="mt-2.5 text-[15px] text-text-secondary max-w-xl">
                        Review the title and description before opening your pull request on GitHub.
                    </p>
                </div>

                <div className="flex items-center gap-4 shrink-0">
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
                    <img
                        src="/figma/illus-pr.svg"
                        alt=""
                        width="320"
                        height="200"
                        className="hidden sm:block w-full max-w-[230px] h-auto shrink-0"
                    />
                </div>
            </section>

            {/* ── Success Banner ── */}
            {sent && (
                <div className="mt-6 p-4 rounded-xl bg-accent-emerald/10 border border-accent-emerald/35 flex items-center gap-3">
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#4bce97" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <polyline points="20 6 9 17 4 12" />
                    </svg>
                    <div>
                        <p className="text-accent-emerald font-semibold text-sm">
                            {submitted?.already_open ? 'A pull request was already open for this branch' : 'Pull request opened'}
                        </p>
                        <p className="text-text-secondary text-xs mt-0.5 flex flex-wrap gap-3">
                            {submitted?.html_url && (
                                <a href={submitted.html_url} target="_blank" rel="noopener noreferrer" className="text-accent-blue hover:underline">View on GitHub ↗</a>
                            )}
                            <Link to={ROUTES.DASHBOARD} className="text-accent-blue hover:underline">Back to dashboard</Link>
                        </p>
                    </div>
                </div>
            )}

            {/* ── Main 2-Column Layout ── */}
            <div className="mt-7 grid grid-cols-1 lg:grid-cols-[minmax(0,1.6fr)_minmax(300px,0.9fr)] gap-6 items-start">
                {/* Left Card: PR Title + Markdown/Preview Editor */}
                <div className="v-card p-6 space-y-5 min-w-0">
                    {hasExistingPR === null ? (
                        <div className="py-16 text-center text-text-muted text-sm">Loading your draft...</div>
                    ) : (
                        <>
                            <div>
                                <label htmlFor="pr-title" className="block text-[13px] font-medium text-text-secondary mb-2">
                                    Pull request title
                                </label>
                                <input
                                    id="pr-title"
                                    type="text"
                                    value={prTitle}
                                    onChange={(e) => setPrTitle(e.target.value)}
                                    className="v-input"
                                    placeholder="PR title"
                                    disabled={isLocked}
                                />
                            </div>

                            <div className="rounded-xl bg-bg-canvas border border-[#242e3e] overflow-hidden">
                                <div className="flex items-center gap-3 px-4 py-3 border-b border-[#1f2734] font-mono text-xs" role="tablist" aria-label="PR description view">
                                    <button
                                        type="button"
                                        role="tab"
                                        aria-selected={tab === 'markdown'}
                                        onClick={() => setTab('markdown')}
                                        className={`cursor-pointer transition-colors ${tab === 'markdown' ? 'text-text-primary font-semibold' : 'text-text-muted hover:text-text-secondary'}`}
                                    >
                                        Markdown
                                    </button>
                                    <span className="text-[#3e4a5d]">/</span>
                                    <button
                                        type="button"
                                        role="tab"
                                        aria-selected={tab === 'preview'}
                                        onClick={() => setTab('preview')}
                                        className={`cursor-pointer transition-colors ${tab === 'preview' ? 'text-text-primary font-semibold' : 'text-text-muted hover:text-text-secondary'}`}
                                    >
                                        Preview
                                    </button>
                                </div>

                                {tab === 'markdown' ? (
                                    <textarea
                                        id="pr-body"
                                        aria-label="Pull request body markdown"
                                        value={prBody}
                                        onChange={(e) => setPrBody(e.target.value)}
                                        rows={14}
                                        disabled={isLocked}
                                        className="w-full bg-transparent text-text-primary font-mono text-[13px] leading-relaxed p-4 outline-none resize-y min-h-[280px] disabled:opacity-60"
                                    />
                                ) : (
                                    <div className="p-5 min-h-[280px] max-h-[460px] overflow-y-auto markdown-body">
                                        <ReactMarkdown remarkPlugins={[remarkGfm]}>{prBody}</ReactMarkdown>
                                    </div>
                                )}
                            </div>

                            <div className="flex flex-wrap items-center gap-3">
                                <button type="button" className="v-btn-secondary" onClick={handleCopyMarkdown}>
                                    Copy markdown
                                </button>
                                <button
                                    type="button"
                                    id="send-pr-btn"
                                    disabled={isLocked}
                                    onClick={handleSendPR}
                                    className="v-btn-primary"
                                >
                                    <span>{sending ? 'Submitting...' : sent ? 'PR Sent' : 'Open on GitHub'}</span>
                                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                        <line x1="7" y1="17" x2="17" y2="7" />
                                        <polyline points="7 7 17 7 17 17" />
                                    </svg>
                                </button>
                                <button type="button" className="v-btn-secondary v-btn-sm" disabled={isLocked || isSavingPR} onClick={handleSavePR}>
                                    {isSavingPR ? 'Saving...' : 'Save draft'}
                                </button>
                                <button type="button" className="v-btn-secondary v-btn-sm" onClick={handleSharePR}>
                                    Share PR
                                </button>
                            </div>

                            <PRReadinessGrader
                                prTitle={prTitle}
                                prBody={prBody}
                                codeDiff={codeDiff || codeChanges}
                                issueNumber={issueNumber}
                                disabled={isLocked}
                                onApplyPolish={(newTitle, newBody) => {
                                    setPrTitle(newTitle);
                                    setPrBody(newBody);
                                    showToast('Structure fixed. Review it before submitting.', 'success');
                                    if (user?.email && repoName && issueNumber) {
                                        progressAPI.save({
                                            repo_name: repoName,
                                            issue_number: parseInt(issueNumber, 10),
                                            pr_title: newTitle,
                                            pr_body: newBody,
                                        }).catch((err) => console.warn('Autosave notice:', err));
                                    }
                                }}
                            />
                        </>
                    )}
                </div>

                {/* Right Column: Branch details + Nova */}
                <div className="space-y-5 min-w-0">
                    <div className="v-card p-6 space-y-5">
                        <h2 className="text-[20px] font-bold tracking-[-0.02em] text-text-primary">Branch details</h2>

                        <dl className="space-y-4 text-sm">
                            <div>
                                <dt className="text-xs text-text-muted mb-1">Repository</dt>
                                <dd className="font-mono text-[13px] text-text-primary break-all">{repoName}</dd>
                            </div>
                            <div>
                                <dt className="text-xs text-text-muted mb-1">Base</dt>
                                <dd className="font-mono text-[13px] text-text-primary">{baseBranch || 'Repository default'}</dd>
                            </div>
                            <div>
                                <dt className="text-xs text-text-muted mb-1">Compare</dt>
                                <dd className="font-mono text-[13px] text-text-primary break-all">fix/issue-{issueNumber}</dd>
                            </div>
                        </dl>

                        <div className="pt-4 border-t border-[#222a38] space-y-2.5">
                            <p className={`font-mono text-xs ${commits.length ? 'text-accent-emerald' : 'text-text-muted'}`}>
                                {isLoadingDiff ? 'Checking your branch...' : forkError || (commits.length
                                    ? `${commits.length} commit${commits.length === 1 ? '' : 's'} ready on your branch`
                                    : 'No commits found on this branch yet')}
                            </p>
                            <p className="text-xs text-text-secondary leading-relaxed">
                                Vectr does not run your tests. Run them yourself before submitting.
                            </p>
                        </div>

                        <div className="pt-4 border-t border-[#222a38] space-y-2">
                            <div className="flex items-center justify-between">
                                <span className="text-xs font-medium text-text-secondary">Files changed</span>
                                <button
                                    type="button"
                                    onClick={handleRefreshTestingSteps}
                                    disabled={isRefreshingTestingSteps || isLocked}
                                    className="font-mono text-[11px] text-accent-blue hover:underline cursor-pointer disabled:opacity-50"
                                >
                                    {isRefreshingTestingSteps ? 'Refreshing...' : 'Refresh tests'}
                                </button>
                            </div>
                            {isLoadingDiff ? (
                                <p className="font-mono text-xs text-text-muted">Loading diff...</p>
                            ) : codeChanges ? (
                                <pre className="font-mono text-[11px] text-text-secondary bg-bg-canvas border border-[#222b38] rounded-lg p-3 overflow-x-auto max-h-36">
                                    {codeChanges}
                                </pre>
                            ) : (
                                <p className="font-mono text-xs text-text-muted">No diff detected yet.</p>
                            )}
                        </div>
                    </div>

                    <div className="h-[460px] min-h-0">
                        <NovaChat
                            key={`${repoName}#${issueNumber}`}
                            repoName={repoName}
                            issuesContext={condensedIssues}
                            activeIssueNumber={issueNumber}
                            externalMessages={chatMessages}
                            setExternalMessages={setChatMessages}
                            onPRUpdate={handlePRUpdate}
                            prContext={{
                                pr_title: prTitle,
                                pr_body: prBody,
                                code_diff: codeDiff,
                                commits: commits.length > 0
                                    ? commits.map((c) => (typeof c === 'string' ? `- ${c}` : `- ${c.message || ''} (by ${c.author || 'author'})`)).join('\n')
                                    : '',
                            }}
                        />
                    </div>
                </div>
            </div>
        </div>
    );
}

import { useMemo, useState } from 'react';

function CheckStatusIcon({ status }) {
    if (status === 'pass') {
        return (
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#4bce97" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" className="mt-0.5 shrink-0" aria-hidden="true">
                <polyline points="20 6 9 17 4 12" />
            </svg>
        );
    }
    if (status === 'warn') {
        return (
            <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#f59e0b" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="mt-0.5 shrink-0" aria-hidden="true">
                <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
                <line x1="12" y1="9" x2="12" y2="13" />
                <line x1="12" y1="17" x2="12.01" y2="17" />
            </svg>
        );
    }
    return (
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#f87171" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="mt-0.5 shrink-0" aria-hidden="true">
            <circle cx="12" cy="12" r="10" />
            <line x1="15" y1="9" x2="9" y2="15" />
            <line x1="9" y1="9" x2="15" y2="15" />
        </svg>
    );
}

/**
 * PRReadinessGrader — Evaluates pull request quality against real-world
 * open source maintainer standards.
 */
export default function PRReadinessGrader({
    prTitle = '',
    prBody = '',
    codeDiff = '',
    issueNumber = '',
    onApplyPolish,
    disabled = false,
}) {
    const [showBreakdown, setShowBreakdown] = useState(false);

    const analysis = useMemo(() => {
        let score = 0;
        const checks = [];

        const issueRegex = new RegExp(`(?:fixes|closes|resolves)\\s+#${issueNumber || '\\d+'}`, 'i');
        if (issueRegex.test(prBody) || issueRegex.test(prTitle)) {
            score += 25;
            checks.push({
                id: 'issue-link',
                label: `Links issue #${issueNumber || 'target'}`,
                status: 'pass',
                points: 25,
                hint: 'Maintainers rely on closing keywords (Fixes #...) to close issues on merge.',
            });
        } else {
            checks.push({
                id: 'issue-link',
                label: `Missing closing tag (Fixes #${issueNumber || '123'})`,
                status: 'fail',
                points: 0,
                hint: `Add "Fixes #${issueNumber || '123'}" in your PR description.`,
            });
        }

        const conventionalRegex = /^(feat|fix|docs|refactor|perf|test|chore|style|ci)(\([a-z0-9-_/.]+\))?:\s+.{6,}/i;
        if (conventionalRegex.test(prTitle.trim())) {
            score += 25;
            checks.push({
                id: 'title-spec',
                label: 'Conventional Commit title',
                status: 'pass',
                points: 25,
                hint: 'Clear prefix format helps automated changelogs and triage.',
            });
        } else {
            const hasPrefix = /^(feat|fix|docs|refactor|chore):/i.test(prTitle.trim());
            const points = hasPrefix ? 10 : 0;
            score += points;
            checks.push({
                id: 'title-spec',
                label: 'Use Conventional Commit prefix',
                status: points > 0 ? 'warn' : 'fail',
                points,
                hint: 'Prefer prefixes like "fix: ..." or "docs: ...".',
            });
        }

        const hasChecklist = /-\s*\[[ x]\]/i.test(prBody);
        const mentionsTests = /(test|verified|reproduced|checked|unit test|pytest|npm test|spec)/i.test(prBody);
        if (hasChecklist && mentionsTests) {
            score += 25;
            checks.push({
                id: 'testing-proof',
                label: 'Includes a test checklist',
                status: 'pass',
                points: 25,
                hint: 'Tick a box only after you have run that check.',
            });
        } else if (hasChecklist || mentionsTests) {
            score += 12;
            checks.push({
                id: 'testing-proof',
                label: 'Partial testing notes',
                status: 'warn',
                points: 12,
                hint: 'Add markdown checkboxes (`- [x] Unit tests pass`).',
            });
        } else {
            checks.push({
                id: 'testing-proof',
                label: 'No verification proof detected',
                status: 'fail',
                points: 0,
                hint: 'Include how you verified this change.',
            });
        }

        const bodyLength = prBody.trim().length;
        const hasSensitiveTerms = /(api[_-]?key|secret|password|token|\.env|node_modules)/i.test(codeDiff + prBody);
        if (hasSensitiveTerms) {
            checks.push({
                id: 'diff-hygiene',
                label: 'Sensitive term flagged in text/diff',
                status: 'fail',
                points: 0,
                hint: 'Verify no secrets, .env files, or build artifacts are included.',
            });
        } else if (bodyLength > 120 && prBody.includes('##')) {
            score += 25;
            checks.push({
                id: 'diff-hygiene',
                label: 'Structured markdown description',
                status: 'pass',
                points: 25,
                hint: 'Clear headers reduce reviewer back-and-forth.',
            });
        } else if (bodyLength > 40) {
            score += 15;
            checks.push({
                id: 'diff-hygiene',
                label: 'Description could be clearer',
                status: 'warn',
                points: 15,
                hint: 'Add "## Summary" and "## Verification" headers.',
            });
        } else {
            checks.push({
                id: 'diff-hygiene',
                label: 'Description is too brief',
                status: 'fail',
                points: 0,
                hint: 'Explain why this change is needed.',
            });
        }

        return { score: Math.min(100, Math.max(0, score)), checks };
    }, [prTitle, prBody, codeDiff, issueNumber]);

    const color = analysis.score >= 85 ? '#4bce97' : analysis.score >= 60 ? '#f59e0b' : '#f87171';
    const label = analysis.score >= 85 ? 'Ready to review' : analysis.score >= 60 ? 'Needs polish' : 'Incomplete';

    // Only fixes structure. It never rewrites the author's text or claims that checks ran.
    const handlePolish = () => {
        if (!onApplyPolish || disabled) return;
        const title = prTitle.trim();
        const hasType = /^(feat|fix|docs|refactor|perf|test|chore|style|ci)(\([^)]*\))?!?:/i.test(title);
        const subject = title.replace(/^Fix\s*#\d+:\s*/i, '').trim();

        let body = prBody.trim();
        if (!/^##\s/m.test(body)) body = `## Summary\n\n${body}`.trim();
        if (!/-\s*\[[ x]\]/i.test(body)) body += '\n\n## Verification\n\n- [ ] Tests pass locally\n- [ ] Change checked manually';
        if (issueNumber && !new RegExp(`(?:fixes|closes|resolves)\\s+#${issueNumber}\\b`, 'i').test(body)) {
            body += `\n\nFixes #${issueNumber}`;
        }
        onApplyPolish(hasType || !subject ? title : `fix: ${subject}`, body);
    };

    return (
        <div className="v-well p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                    <span className="font-mono text-lg font-semibold" style={{ color }}>{analysis.score}</span>
                    <div>
                        <div className="text-xs font-semibold text-text-primary">{label}</div>
                        <div className="text-[11px] font-mono text-text-muted">PR readiness score</div>
                    </div>
                </div>
                <div className="flex items-center gap-2">
                    <button
                        type="button"
                        onClick={() => setShowBreakdown(!showBreakdown)}
                        className="text-xs px-3 py-1.5 rounded-md border border-[#2a3444] text-text-secondary hover:text-text-primary cursor-pointer"
                    >
                        {showBreakdown ? 'Hide checks' : 'Checks'}
                    </button>
                    <button
                        type="button"
                        onClick={handlePolish}
                        disabled={disabled || analysis.score === 100}
                        className="v-btn-secondary v-btn-sm"
                    >
                        Fix structure
                    </button>
                </div>
            </div>

            <div className="w-full h-1 rounded-full bg-bg-canvas mt-3 overflow-hidden">
                <div className="h-full rounded-full transition-all duration-300" style={{ width: `${analysis.score}%`, backgroundColor: color }} />
            </div>

            {showBreakdown && (
                <div className="mt-3 pt-3 border-t border-[#263041] grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
                    {analysis.checks.map((check) => (
                        <div key={check.id} className="p-2.5 rounded-lg bg-bg-shell border border-[#222a38] flex items-start gap-2.5">
                            <CheckStatusIcon status={check.status} />
                            <div className="min-w-0 flex-1">
                                <div className="flex items-center justify-between gap-2">
                                    <span className="font-medium text-text-primary truncate">{check.label}</span>
                                    <span className="font-mono text-[10px] text-text-muted shrink-0">+{check.points}</span>
                                </div>
                                <p className="text-[11px] text-text-muted mt-0.5 leading-snug">{check.hint}</p>
                            </div>
                        </div>
                    ))}
                </div>
            )}
        </div>
    );
}

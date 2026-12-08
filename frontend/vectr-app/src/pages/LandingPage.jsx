import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import VectrBrand from '../components/VectrBrand';
import { ROUTES } from '../constants';
import { publicAPI } from '../services/api';
import { useToast } from '../components/Toast';
import { isValidRepoSlug, setPendingRepoRedirect, trackEvent } from '../lib/analytics';

const CURATED_SAMPLES = {
    'tiangolo/fastapi': {
        full_name: 'tiangolo/fastapi',
        description: 'FastAPI framework, high performance, easy to learn, fast to code, ready for production',
        language: 'Python',
        stars: 82000,
        open_issues_count: 145,
        opportunity_score: 78,
        congestion: 'Moderate',
        review_time: '< 3 days',
        issues: [
            {
                number: 11204,
                title: 'Docs: Clarify background tasks dependency cleanup behavior',
                labels: ['docs', 'good first issue'],
                difficulty: 'Beginner',
                acceptance_chance: 'High (96%)',
                comments: 2,
                html_url: 'https://github.com/tiangolo/fastapi/issues/11204',
            },
            {
                number: 11188,
                title: 'Add explicit type hints example for custom APIRoute subclasses',
                labels: ['enhancement', 'typing'],
                difficulty: 'Intermediate',
                acceptance_chance: 'Moderate (72%)',
                comments: 4,
                html_url: 'https://github.com/tiangolo/fastapi/issues/11188',
            },
        ],
    },
    'pallets/flask': {
        full_name: 'pallets/flask',
        description: 'The Python micro framework for building web applications.',
        language: 'Python',
        stars: 69000,
        open_issues_count: 28,
        opportunity_score: 83,
        congestion: 'Low',
        review_time: '< 48 hours',
        issues: [
            {
                number: 5492,
                title: 'Improve error message when CLI app factory returns None',
                labels: ['bug', 'good first issue'],
                difficulty: 'Beginner',
                acceptance_chance: 'High (96%)',
                comments: 1,
                html_url: 'https://github.com/pallets/flask/issues/5492',
            },
        ],
    },
    'vitejs/vite': {
        full_name: 'vitejs/vite',
        description: 'Next generation frontend tooling. It is fast.',
        language: 'TypeScript',
        stars: 72000,
        open_issues_count: 340,
        opportunity_score: 74,
        congestion: 'Moderate',
        review_time: '< 3 days',
        issues: [
            {
                number: 19201,
                title: 'docs: document SSR CSS preload behavior in multi-page builds',
                labels: ['documentation'],
                difficulty: 'Beginner',
                acceptance_chance: 'High (92%)',
                comments: 3,
                html_url: 'https://github.com/vitejs/vite/issues/19201',
            },
        ],
    },
};

export default function LandingPage({ initialSection = null }) {
    const navigate = useNavigate();
    const { showToast } = useToast();

    const [repoInput, setRepoInput] = useState('tiangolo/fastapi');
    const [preview, setPreview] = useState(CURATED_SAMPLES['tiangolo/fastapi']);
    const [loadingPreview, setLoadingPreview] = useState(false);
    const [previewError, setPreviewError] = useState('');
    const [badgeRepo, setBadgeRepo] = useState('owner/repo');
    const [badgeCopied, setBadgeCopied] = useState(false);

    useEffect(() => {
        trackEvent('landing_viewed', { section: initialSection || 'hero' });
        if (initialSection === 'explorer') {
            document.getElementById('explorer')?.scrollIntoView({ behavior: 'smooth' });
        }
    }, [initialSection]);

    const handleInspectRepo = useCallback(async (slug) => {
        const cleaned = (slug || '').trim();
        if (!isValidRepoSlug(cleaned)) {
            setPreviewError('Enter a valid repository in owner/repo format (e.g., tiangolo/fastapi).');
            return;
        }
        setRepoInput(cleaned);
        setPreviewError('');
        setLoadingPreview(true);
        trackEvent('demo_repo_previewed', { repo: cleaned });

        const [org, repo] = cleaned.split('/');
        try {
            const data = await publicAPI.preview(org, repo);
            setPreview(data);
        } catch (err) {
            if (CURATED_SAMPLES[cleaned]) {
                setPreview(CURATED_SAMPLES[cleaned]);
            } else {
                setPreviewError(err.message || 'Unable to load public repository preview right now.');
            }
        } finally {
            setLoadingPreview(false);
        }
    }, []);

    const handleStartWithRepo = (repoName, issueNumber = null) => {
        if (isValidRepoSlug(repoName)) {
            setPendingRepoRedirect(repoName);
        }
        trackEvent('cta_clicked', { location: 'explorer', repo: repoName, issue_number: issueNumber });
        navigate(`${ROUTES.LOGIN}?mode=signup${isValidRepoSlug(repoName) ? `&repo=${encodeURIComponent(repoName)}` : ''}`);
    };

    const safeBadgeSlug = isValidRepoSlug(badgeRepo) ? badgeRepo.trim() : 'owner/repo';
    const badgeMarkdown = `[![Open in Vectr](https://img.shields.io/badge/Open_in-Vectr-f59e0b?style=for-the-badge)](https://vectropensource.me/?repo=${encodeURIComponent(safeBadgeSlug)}&utm_source=github_badge)`;

    const handleCopyBadge = async () => {
        try {
            await navigator.clipboard.writeText(badgeMarkdown);
            setBadgeCopied(true);
            trackEvent('badge_copied', { repo: safeBadgeSlug, source: 'landing' });
            showToast('Maintainer badge Markdown copied!', 'success');
            setTimeout(() => setBadgeCopied(false), 2000);
        } catch {
            showToast('Copy failed — select and copy the snippet manually.', 'warning');
        }
    };

    return (
        <div className="min-h-screen bg-[#0c0c0c] text-[#fafafa]">
            {/* Header */}
            <header className="sticky top-0 z-40 border-b border-[#1e1e1e] bg-[#0c0c0c]/95 backdrop-blur-sm">
                <div className="max-w-6xl mx-auto px-6 py-3.5 flex items-center justify-between gap-4">
                    <VectrBrand logoSize={40} showTag={true} showSubtitle={false} />
                    <nav className="hidden md:flex items-center gap-6 text-xs text-[#a1a1aa]">
                        <a href="#workflow" className="hover:text-white transition-colors">Workflow</a>
                        <a href="#explorer" className="hover:text-white transition-colors">Live Explorer</a>
                        <a href="#badge" className="hover:text-white transition-colors">Maintainer Badge</a>
                    </nav>
                    <div className="flex items-center gap-3 shrink-0">
                        <button
                            type="button"
                            onClick={() => {
                                trackEvent('cta_clicked', { location: 'header_signin' });
                                navigate(ROUTES.LOGIN);
                            }}
                            className="btn-secondary text-xs px-3.5 py-2 whitespace-nowrap"
                        >
                            Sign In
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                trackEvent('cta_clicked', { location: 'header_signup' });
                                navigate(`${ROUTES.LOGIN}?mode=signup`);
                            }}
                            className="btn-primary text-xs px-4 py-2 whitespace-nowrap"
                        >
                            Start Contributing
                        </button>
                    </div>
                </div>
            </header>

            {/* Hero */}
            <section className="max-w-6xl mx-auto px-6 pt-14 pb-12">
                <div className="max-w-3xl space-y-5">
                    <span className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#141416] border border-[#26262a] text-xs font-mono text-amber-400">
                        <span className="w-1.5 h-1.5 rounded-full bg-amber-400" />
                        Open Source Issue Discovery & PR Copilot
                    </span>
                    <h1 className="text-3xl sm:text-5xl font-bold tracking-tight text-white leading-[1.15]">
                        Stop guessing which open-source issue to fix. Ship cleaner PRs faster.
                    </h1>
                    <p className="text-sm sm:text-base text-[#a1a1aa] leading-relaxed max-w-2xl">
                        Vectr scores GitHub repositories by maintainer responsiveness and issue congestion, generates concrete implementation roadmaps for unfamiliar codebases, and helps you draft review-ready pull requests.
                    </p>
                    <div className="flex flex-wrap items-center gap-3 pt-2">
                        <button
                            type="button"
                            onClick={() => {
                                trackEvent('cta_clicked', { location: 'hero_primary' });
                                navigate(`${ROUTES.LOGIN}?mode=signup`);
                            }}
                            className="btn-primary text-sm px-5 py-2.5 whitespace-nowrap"
                        >
                            Get Started Free
                        </button>
                        <a
                            href="#explorer"
                            className="btn-secondary text-sm px-5 py-2.5 whitespace-nowrap inline-flex items-center"
                        >
                            Inspect Live Issues
                        </a>
                    </div>
                </div>
            </section>

            {/* 3-Step Workflow */}
            <section id="workflow" className="max-w-6xl mx-auto px-6 pb-12">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    {[
                        {
                            step: '01',
                            title: 'Pick High-Opportunity Repos',
                            desc: 'Filter issues by Opportunity Score, congestion level, and maintainer review speed instead of fighting 50-PR threads.',
                        },
                        {
                            step: '02',
                            title: 'Understand the Codebase Fast',
                            desc: 'Get structured issue summaries, exact files to check, testing steps, and Ask Nova AI context inside one workspace.',
                        },
                        {
                            step: '03',
                            title: 'Draft & Ship Your Pull Request',
                            desc: 'Turn local fork diffs and commit history into clean, maintainer-ready PR titles, bodies, and readiness checks.',
                        },
                    ].map((card) => (
                        <div key={card.step} className="bg-[#121215] border border-[#222226] rounded-xl p-5 space-y-2">
                            <span className="text-xs font-mono font-bold text-amber-400">{card.step}</span>
                            <h2 className="text-sm font-semibold text-white">{card.title}</h2>
                            <p className="text-xs text-[#a1a1aa] leading-relaxed">{card.desc}</p>
                        </div>
                    ))}
                </div>
            </section>

            {/* Live Zero-Login Explorer */}
            <section id="explorer" className="max-w-6xl mx-auto px-6 pb-14">
                <div className="bg-[#121215] border border-[#222226] rounded-2xl p-6 space-y-5">
                    <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                        <div>
                            <h2 className="text-base font-semibold text-white">Live Public Issue Explorer (No Login Required)</h2>
                            <p className="text-xs text-[#a1a1aa] mt-1">
                                Try any public GitHub repository to preview its opportunity score and open issues right now.
                            </p>
                        </div>
                        <form
                            onSubmit={(e) => {
                                e.preventDefault();
                                handleInspectRepo(repoInput);
                            }}
                            className="flex items-center gap-2 w-full md:w-auto"
                        >
                            <input
                                type="text"
                                value={repoInput}
                                onChange={(e) => setRepoInput(e.target.value)}
                                placeholder="owner/repo (e.g. tiangolo/fastapi)"
                                aria-label="GitHub repository slug"
                                className="bg-[#0c0c0c] border border-[#2a2a2f] focus:border-amber-500/60 rounded-lg px-3 py-2 text-xs font-mono text-white w-full md:w-64 focus:outline-none"
                            />
                            <button
                                type="submit"
                                disabled={loadingPreview}
                                className="btn-primary text-xs px-4 py-2 whitespace-nowrap disabled:opacity-50"
                            >
                                {loadingPreview ? 'Loading...' : 'Inspect'}
                            </button>
                        </form>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                        {['tiangolo/fastapi', 'pallets/flask', 'vitejs/vite', 'vercel/next.js'].map((slug) => (
                            <button
                                key={slug}
                                type="button"
                                onClick={() => handleInspectRepo(slug)}
                                className={`text-xs font-mono px-3 py-1.5 rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                                    preview?.full_name?.toLowerCase() === slug.toLowerCase()
                                        ? 'bg-amber-500/10 border-amber-500/40 text-amber-300'
                                        : 'bg-[#0c0c0c] border-[#26262a] text-[#a1a1aa] hover:text-white'
                                }`}
                            >
                                {slug}
                            </button>
                        ))}
                    </div>

                    {previewError && (
                        <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-300">
                            {previewError}
                        </div>
                    )}

                    {preview && (
                        <div className="space-y-4">
                            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl bg-[#0c0c0c] border border-[#222226]">
                                <div className="space-y-1 min-w-0">
                                    <div className="flex items-center gap-2 flex-wrap">
                                        <span className="text-sm font-mono font-bold text-white">{preview.full_name}</span>
                                        <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-[#18181b] text-[#d4d4d8] border border-[#27272a]">
                                            {preview.language}
                                        </span>
                                    </div>
                                    <p className="text-xs text-[#a1a1aa] truncate">{preview.description}</p>
                                </div>
                                <div className="flex items-center gap-3 shrink-0 text-xs font-mono">
                                    <span className="px-2.5 py-1 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 whitespace-nowrap">
                                        Score {preview.opportunity_score}/100
                                    </span>
                                    <span className="px-2.5 py-1 rounded bg-[#18181b] border border-[#27272a] text-[#d4d4d8] whitespace-nowrap">
                                        {preview.congestion} · {preview.review_time}
                                    </span>
                                </div>
                            </div>

                            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                {(preview.issues || []).length === 0 ? (
                                    <div className="col-span-2 text-center py-6 text-xs text-[#71717a]">
                                        No open issues returned for this repository. Sign in with your GitHub PAT for full filtered browsing.
                                    </div>
                                ) : (
                                    preview.issues.map((issue) => (
                                        <div
                                            key={issue.number}
                                            className="p-4 rounded-xl bg-[#0c0c0c] border border-[#222226] flex flex-col justify-between gap-3"
                                        >
                                            <div className="space-y-2">
                                                <div className="flex items-center justify-between gap-2 text-[11px] font-mono">
                                                    <span className="text-amber-400">#{issue.number}</span>
                                                    <span className="text-[#a1a1aa]">{issue.difficulty} · {issue.acceptance_chance}</span>
                                                </div>
                                                <p className="text-xs font-medium text-white line-clamp-2">{issue.title}</p>
                                                {issue.labels?.length > 0 && (
                                                    <div className="flex flex-wrap gap-1.5">
                                                        {issue.labels.map((lbl) => (
                                                            <span key={lbl} className="text-[10px] px-2 py-0.5 rounded bg-[#16161a] border border-[#26262a] text-[#a1a1aa]">
                                                                {lbl}
                                                            </span>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                            <button
                                                type="button"
                                                onClick={() => handleStartWithRepo(preview.full_name, issue.number)}
                                                className="btn-secondary text-xs w-full py-1.5 justify-center whitespace-nowrap"
                                            >
                                                Generate AI Roadmap for #{issue.number}
                                            </button>
                                        </div>
                                    ))
                                )}
                            </div>
                        </div>
                    )}
                </div>
            </section>

            {/* Maintainer Badge Section */}
            <section id="badge" className="max-w-6xl mx-auto px-6 pb-16">
                <div className="bg-[#121215] border border-[#222226] rounded-2xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
                    <div className="space-y-2 max-w-xl">
                        <span className="text-xs font-mono uppercase tracking-wider text-amber-400">For Maintainers</span>
                        <h2 className="text-base font-semibold text-white">Add an &ldquo;Open in Vectr&rdquo; badge to CONTRIBUTING.md</h2>
                        <p className="text-xs text-[#a1a1aa] leading-relaxed">
                            Send first-time contributors directly into a guided codebase breakdown for your repository instead of answering basic setup questions repeatedly.
                        </p>
                    </div>
                    <div className="flex-1 max-w-lg space-y-2.5">
                        <div className="flex items-center gap-2">
                            <input
                                type="text"
                                value={badgeRepo}
                                onChange={(e) => setBadgeRepo(e.target.value)}
                                placeholder="your-org/your-repo"
                                aria-label="Maintainer badge repository slug"
                                className="bg-[#0c0c0c] border border-[#2a2a2f] rounded-lg px-3 py-1.5 text-xs font-mono text-white flex-1 focus:outline-none focus:border-amber-500/60"
                            />
                            <button
                                type="button"
                                onClick={handleCopyBadge}
                                className="btn-primary text-xs px-3.5 py-1.5 whitespace-nowrap"
                            >
                                {badgeCopied ? 'Copied!' : 'Copy Markdown'}
                            </button>
                        </div>
                        <pre className="p-2.5 rounded-lg bg-[#0c0c0c] border border-[#222226] text-[11px] font-mono text-[#a1a1aa] overflow-x-auto">
                            {badgeMarkdown}
                        </pre>
                    </div>
                </div>
            </section>
        </div>
    );
}

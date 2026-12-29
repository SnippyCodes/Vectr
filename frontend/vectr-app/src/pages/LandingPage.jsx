import { useState, useEffect, useLayoutEffect, useCallback, useRef } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ROUTES } from '../constants';
import { publicAPI } from '../services/api';
import { useToast } from '../components/Toast';
import { isValidRepoSlug, setPendingRepoRedirect, trackEvent } from '../lib/analytics';
import './landing.css';

const CURATED_SAMPLES = {
    'tiangolo/fastapi': {
        full_name: 'tiangolo/fastapi',
        description: 'FastAPI framework, high performance, easy to learn, fast to code, ready for production',
        language: 'Python',
        opportunity_score: 78,
        congestion: 'Moderate',
        review_time: '< 3 days',
        issues: [
            { number: 11204, title: 'Docs: Clarify background tasks dependency cleanup behavior', labels: ['docs', 'good first issue'], difficulty: 'Beginner', acceptance_chance: 'High (96%)' },
            { number: 11188, title: 'Add explicit type hints example for custom APIRoute subclasses', labels: ['enhancement', 'typing'], difficulty: 'Intermediate', acceptance_chance: 'Moderate (72%)' },
        ],
    },
    'pallets/flask': {
        full_name: 'pallets/flask',
        description: 'The Python micro framework for building web applications.',
        language: 'Python',
        opportunity_score: 83,
        congestion: 'Low',
        review_time: '< 48 hours',
        issues: [
            { number: 5492, title: 'Improve error message when CLI app factory returns None', labels: ['bug', 'good first issue'], difficulty: 'Beginner', acceptance_chance: 'High (96%)' },
        ],
    },
    'vitejs/vite': {
        full_name: 'vitejs/vite',
        description: 'Next generation frontend tooling. It is fast.',
        language: 'TypeScript',
        opportunity_score: 74,
        congestion: 'Moderate',
        review_time: '< 3 days',
        issues: [
            { number: 19201, title: 'docs: document SSR CSS preload behavior in multi-page builds', labels: ['documentation'], difficulty: 'Beginner', acceptance_chance: 'High (92%)' },
        ],
    },
};

const STORY_STEPS = [
    {
        num: '01',
        tag: 'DISCOVER',
        title: 'Skip the 50-PR dogpile.',
        body: 'Vectr ranks live GitHub repositories by maintainer review speed and issue congestion, so your first pull request actually gets seen.',
        illus: '/figma/illus-discover.svg',
        previewTitle: 'Matched issues',
        previewMeta: 'Python · Intermediate',
        lines: [
            { prefix: 'pallets/flask #5492', text: 'CLI error message when app factory returns None', tone: 'blue' },
            { prefix: 'tiangolo/fastapi #11204', text: 'Clarify background task dependency cleanup', tone: 'emerald' },
        ],
    },
    {
        num: '02',
        tag: 'UNDERSTAND',
        title: 'See the exact files that matter.',
        body: 'Instead of parsing 60-comment threads, Nova summarizes the issue context, surfaces the files involved, and builds a concrete test checklist.',
        illus: '/figma/illus-studio.svg',
        previewTitle: 'Nova · Studio roadmap',
        previewMeta: 'Read-only context',
        lines: [
            { prefix: 'SUMMARY', text: 'Update tutorial link and add a curl example for root endpoint', tone: 'blue' },
            { prefix: 'VERIFY', text: 'python ./scripts/docs.py live', tone: 'emerald' },
        ],
    },
    {
        num: '03',
        tag: 'DRAFT PR',
        title: 'Ship pull requests maintainers approve.',
        body: 'Turn your fork diff and commit history into a clean Conventional Commit title, structured markdown body, and readiness check before opening on GitHub.',
        illus: '/figma/illus-pr.svg',
        previewTitle: 'Draft pull request',
        previewMeta: 'Closes #4920',
        lines: [
            { prefix: 'TITLE', text: 'docs: fix broken tutorial link and add curl note', tone: 'blue' },
            { prefix: 'STATUS', text: 'Tests complete · Ready for GitHub review', tone: 'emerald' },
        ],
    },
];

const WORLD_ROUTES = [
    { start: { lat: 37.7749, lng: -122.4194 }, end: { lat: 51.5074, lng: -0.1278 } },
    { start: { lat: 51.5074, lng: -0.1278 }, end: { lat: 28.6139, lng: 77.209 } },
    { start: { lat: 28.6139, lng: 77.209 }, end: { lat: 35.6762, lng: 139.6503 } },
    { start: { lat: -33.8688, lng: 151.2093 }, end: { lat: 37.7749, lng: -122.4194 } },
];

const projectPoint = (lat, lng) => ({
    x: (lng + 180) * (800 / 360),
    y: (90 - lat) * (400 / 180),
});

export default function LandingPage({ initialSection = null }) {
    const navigate = useNavigate();
    const { showToast } = useToast();
    const rootRef = useRef(null);
    const stepRefs = useRef([]);

    const [activeStep, setActiveStep] = useState(0);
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

    useEffect(() => {
        let rafId = null;
        const update = () => {
            rafId = null;
            const el = rootRef.current;
            if (!el) return;
            const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
            el.style.setProperty('--scroll-progress', Math.min(1, Math.max(0, window.scrollY / max)).toFixed(4));
            el.style.setProperty('--hero-scroll', Math.min(1, Math.max(0, window.scrollY / Math.max(1, window.innerHeight * 0.85))).toFixed(4));
        };
        const onScroll = () => { if (rafId === null) rafId = window.requestAnimationFrame(update); };
        update();
        window.addEventListener('scroll', onScroll, { passive: true });
        window.addEventListener('resize', onScroll, { passive: true });
        return () => {
            window.removeEventListener('scroll', onScroll);
            window.removeEventListener('resize', onScroll);
            if (rafId !== null) window.cancelAnimationFrame(rafId);
        };
    }, []);

    useLayoutEffect(() => {
        const root = rootRef.current;
        const nodes = root?.querySelectorAll('[data-reveal]');
        if (!root || !nodes?.length) return;

        // Without IntersectionObserver, leave everything visible (no hidden start state).
        if (!('IntersectionObserver' in window)) {
            nodes.forEach((n) => n.classList.add('is-visible'));
            return;
        }

        // Only hide reveal elements once JS is running and observing them, so
        // content can never get stuck at opacity 0 if scripting/observer fails.
        root.classList.add('js-reveal');

        const io = new IntersectionObserver(
            (entries) => entries.forEach((e) => {
                if (e.isIntersecting) {
                    e.target.classList.add('is-visible');
                    io.unobserve(e.target);
                }
            }),
            { threshold: 0.12, rootMargin: '0px 0px -32px 0px' }
        );
        nodes.forEach((n) => io.observe(n));

        return () => {
            io.disconnect();
            root.classList.remove('js-reveal');
        };
    }, []);

    useEffect(() => {
        const targets = stepRefs.current.filter(Boolean);
        if (!targets.length) return;
        const io = new IntersectionObserver(
            (entries) => entries.forEach((e) => {
                if (e.isIntersecting) {
                    const idx = Number(e.target.dataset.stepIndex);
                    if (!Number.isNaN(idx)) setActiveStep(idx);
                }
            }),
            { rootMargin: '-38% 0px -38% 0px', threshold: 0.05 }
        );
        targets.forEach((t) => io.observe(t));
        return () => io.disconnect();
    }, []);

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
            setPreview(await publicAPI.preview(org, repo));
        } catch (err) {
            if (CURATED_SAMPLES[cleaned]) setPreview(CURATED_SAMPLES[cleaned]);
            else setPreviewError(err.message || 'Unable to load public repository preview right now.');
        } finally {
            setLoadingPreview(false);
        }
    }, []);

    const handleStartWithRepo = (repoName, issueNumber = null) => {
        if (isValidRepoSlug(repoName)) setPendingRepoRedirect(repoName);
        trackEvent('cta_clicked', { location: 'explorer', repo: repoName, issue_number: issueNumber });
        navigate(`${ROUTES.LOGIN}?mode=signup${isValidRepoSlug(repoName) ? `&repo=${encodeURIComponent(repoName)}` : ''}`);
    };

    const safeBadgeSlug = isValidRepoSlug(badgeRepo) ? badgeRepo.trim() : 'owner/repo';
    const badgeMarkdown = `[![Open in Vectr](https://img.shields.io/badge/Open_in-Vectr-579dff?style=for-the-badge)](https://vectropensource.me/?repo=${encodeURIComponent(safeBadgeSlug)}&utm_source=github_badge)`;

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
        <div ref={rootRef} className="landing-root" style={{ '--story-progress': ((activeStep + 1) / STORY_STEPS.length).toFixed(3) }}>
            <header className="landing-header">
                <div className="landing-header-inner">
                    <Link to={ROUTES.HOME} className="vectr-wordmark" aria-label="Vectr home">
                        <img src="/figma/vectr-mark.svg" alt="" width="28" height="28" />
                        <span className="vectr-wordmark-text !text-[19px]">VECTR</span>
                    </Link>
                    <nav className="hidden md:flex items-center gap-8 text-sm text-text-secondary" aria-label="Landing">
                        <a href="#workflow" className="hover:text-text-primary transition-colors">How it works</a>
                        <a href="#explorer" className="hover:text-text-primary transition-colors">Live explorer</a>
                        <Link to={ROUTES.PRICING} className="hover:text-text-primary transition-colors">Pricing</Link>
                        <a href="#badge" className="hover:text-text-primary transition-colors">For maintainers</a>
                    </nav>
                    <div className="flex items-center gap-3 shrink-0">
                        <button type="button" onClick={() => { trackEvent('cta_clicked', { location: 'header_signin' }); navigate(ROUTES.LOGIN); }} className="v-btn-secondary v-btn-sm">
                            Sign in
                        </button>
                        <button type="button" onClick={() => { trackEvent('cta_clicked', { location: 'header_signup' }); navigate(`${ROUTES.LOGIN}?mode=signup`); }} className="v-btn-primary v-btn-sm">
                            Get started
                        </button>
                    </div>
                </div>
                <div className="landing-progress-track" aria-hidden="true"><div className="landing-progress-bar" /></div>
            </header>

            <section className="landing-wrap landing-hero">
                <div className="landing-hero-grid">
                    <div>
                        <p className="v-eyebrow landing-hero-enter">
                            ~/ VECTR <span className="mx-2 text-[#4c586b]">/</span> OPEN SOURCE MENTOR
                        </p>
                        <h1 className="landing-hero-title landing-hero-enter landing-hero-enter-2">
                            Your first open source
                            <span>pull request.</span>
                        </h1>
                        <p className="landing-hero-sub landing-hero-enter landing-hero-enter-3">
                            Find GitHub issues that match your skills, follow a codebase roadmap with Nova, and turn your diff into a pull request maintainers want to merge.
                        </p>
                        <div className="mt-8 flex flex-wrap items-center gap-3 landing-hero-enter landing-hero-enter-4">
                            <button type="button" onClick={() => { trackEvent('cta_clicked', { location: 'hero_primary' }); navigate(`${ROUTES.LOGIN}?mode=signup`); }} className="v-btn-primary">
                                <span>Get started</span>
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                    <line x1="5" y1="12" x2="19" y2="12" /><polyline points="12 5 19 12 12 19" />
                                </svg>
                            </button>
                            <a href="#explorer" className="v-btn-secondary">Inspect live issues</a>
                        </div>
                    </div>
                    <div className="landing-hero-art" aria-hidden="true">
                        <img src="/figma/illus-dashboard.svg" alt="" width="520" height="380" />
                    </div>
                </div>
                <a href="#workflow" className="landing-scroll-cue">
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                        <line x1="12" y1="5" x2="12" y2="19" /><polyline points="19 12 12 19 5 12" />
                    </svg>
                    <span>Scroll the contributor workflow</span>
                </a>
            </section>

            <section id="workflow" className="story-section">
                <div className="landing-wrap">
                    <div className="mb-12 max-w-2xl reveal" data-reveal>
                        <p className="v-eyebrow">~/ WORKFLOW</p>
                        <h2 className="mt-3 text-[clamp(30px,3.6vw,46px)] font-bold tracking-[-0.03em] leading-[1.08] text-text-primary">
                            From cold start to merged PR in three steps.
                        </h2>
                    </div>
                    <div className="story-grid">
                        <div className="story-steps">
                            <div className="story-rail" aria-hidden="true"><div className="story-rail-fill" /></div>
                            {STORY_STEPS.map((step, idx) => (
                                <article
                                    key={step.num}
                                    data-step-index={idx}
                                    ref={(el) => { stepRefs.current[idx] = el; }}
                                    onClick={() => {
                                        setActiveStep(idx);
                                        stepRefs.current[idx]?.scrollIntoView({ behavior: 'smooth', block: 'center' });
                                    }}
                                    className={`story-step relative${activeStep === idx ? ' is-active' : ''}`}
                                >
                                    <span className="story-step-dot" aria-hidden="true" />
                                    <span className="story-step-kicker">{step.num} / {step.tag}</span>
                                    <h2>{step.title}</h2>
                                    <p>{step.body}</p>
                                </article>
                            ))}
                        </div>
                        <div className="story-stage-wrap">
                            <div className="story-stage">
                                {STORY_STEPS.map((step, idx) => (
                                    <div key={step.num} className={`story-panel${activeStep === idx ? ' is-active' : ''}`} aria-hidden={activeStep !== idx}>
                                        <div className="flex items-center justify-between gap-4 border-b border-[#1f2836] pb-4">
                                            <div>
                                                <div className="font-mono text-[11px] uppercase tracking-[0.08em] text-accent-blue">{step.num} · {step.tag}</div>
                                                <div className="text-base font-semibold text-text-primary mt-0.5">{step.previewTitle}</div>
                                            </div>
                                            <span className="font-mono text-[11px] text-text-muted px-2.5 py-1 rounded-md bg-bg-well border border-[#263041] whitespace-nowrap">{step.previewMeta}</span>
                                        </div>
                                        <div className="flex items-center justify-center py-2">
                                            <img src={step.illus} alt="" width="320" height="200" className="w-full max-w-[260px] h-auto" />
                                        </div>
                                        <div className="space-y-2.5">
                                            {step.lines.map((line) => (
                                                <div key={line.prefix} className="rounded-lg bg-bg-canvas border border-[#222b38] px-4 py-3 flex flex-col sm:flex-row sm:items-center gap-2 sm:gap-4">
                                                    <span className={`font-mono text-[11px] shrink-0 ${line.tone === 'emerald' ? 'text-accent-emerald' : 'text-accent-blue'}`}>{line.prefix}</span>
                                                    <span className="text-xs text-text-secondary truncate">{line.text}</span>
                                                </div>
                                            ))}
                                        </div>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                </div>
            </section>

            <section id="explorer" className="border-t border-[#1e2633] py-20">
                <div className="landing-wrap">
                    <div className="v-card p-6 md:p-8 space-y-6 reveal" data-reveal>
                        <div className="flex flex-col md:flex-row md:items-end justify-between gap-5">
                            <div>
                                <p className="v-eyebrow">~/ LIVE EXPLORER</p>
                                <h2 className="mt-2 text-2xl font-bold tracking-[-0.02em] text-text-primary">Inspect any public repository right now</h2>
                                <p className="text-sm text-text-secondary mt-1.5">No login required. Preview opportunity score, congestion, and open issues before creating an account.</p>
                            </div>
                            <form onSubmit={(e) => { e.preventDefault(); handleInspectRepo(repoInput); }} className="flex items-center gap-2 w-full md:w-auto">
                                <input id="explorer-repo-input" name="repo" type="text" value={repoInput} onChange={(e) => setRepoInput(e.target.value)} placeholder="owner/repo" aria-label="GitHub repository slug" className="v-input font-mono text-xs md:w-60 h-[42px]" />
                                <button type="submit" disabled={loadingPreview} className="v-btn-primary v-btn-sm h-[42px]">{loadingPreview ? 'Loading...' : 'Inspect'}</button>
                            </form>
                        </div>

                        <div className="flex flex-wrap items-center gap-2">
                            {['tiangolo/fastapi', 'pallets/flask', 'vitejs/vite', 'vercel/next.js'].map((slug) => (
                                <button
                                    key={slug}
                                    type="button"
                                    onClick={() => handleInspectRepo(slug)}
                                    className={`font-mono text-xs px-3 py-1.5 rounded-md border transition-colors cursor-pointer whitespace-nowrap ${
                                        preview?.full_name?.toLowerCase() === slug.toLowerCase()
                                            ? 'bg-bg-well border-[#579dff] text-accent-blue'
                                            : 'bg-bg-canvas border-[#232b38] text-text-secondary hover:text-text-primary hover:border-[#364459]'
                                    }`}
                                >
                                    {slug}
                                </button>
                            ))}
                        </div>

                        {previewError && <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-300" role="alert">{previewError}</div>}

                        {preview && (
                            <div className="space-y-4">
                                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 p-4 rounded-xl bg-bg-canvas border border-[#222b38]">
                                    <div className="min-w-0 space-y-1">
                                        <div className="flex items-center gap-2 flex-wrap">
                                            <span className="font-mono text-sm font-semibold text-text-primary">{preview.full_name}</span>
                                            <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-bg-well border border-[#283244] text-text-secondary">{preview.language}</span>
                                        </div>
                                        <p className="text-xs text-text-muted truncate">{preview.description}</p>
                                    </div>
                                    <div className="flex items-center gap-2 shrink-0 font-mono text-xs">
                                        <span className="px-2.5 py-1 rounded-md bg-accent-emerald/10 border border-accent-emerald/30 text-accent-emerald whitespace-nowrap">Score {preview.opportunity_score}/100</span>
                                        <span className="px-2.5 py-1 rounded-md bg-bg-well border border-[#283244] text-text-secondary whitespace-nowrap">{preview.congestion} · {preview.review_time}</span>
                                    </div>
                                </div>
                                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                                    {(preview.issues || []).length === 0 ? (
                                        <div className="col-span-2 text-center py-6 text-xs text-text-muted">No open issues returned for this repository. Sign in with your GitHub token for full filtered browsing.</div>
                                    ) : preview.issues.map((issue) => (
                                        <div key={issue.number} className="p-4 rounded-xl bg-bg-canvas border border-[#222b38] flex flex-col justify-between gap-3">
                                            <div className="space-y-2">
                                                <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                                                    <span className="text-accent-blue">#{issue.number}</span>
                                                    <span className="text-text-muted">{issue.difficulty} · {issue.acceptance_chance}</span>
                                                </div>
                                                <p className="text-sm font-medium text-text-primary line-clamp-2">{issue.title}</p>
                                                {issue.labels?.length > 0 && (
                                                    <div className="flex flex-wrap gap-1.5">
                                                        {issue.labels.map((lbl) => (
                                                            <span key={lbl} className="font-mono text-[10px] px-2 py-0.5 rounded bg-bg-well border border-[#263041] text-text-secondary">{lbl}</span>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                            <button type="button" onClick={() => handleStartWithRepo(preview.full_name, issue.number)} className="v-btn-secondary v-btn-sm w-full">
                                                Open roadmap for #{issue.number} ↗
                                            </button>
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                    </div>
                </div>
            </section>

            <section className="border-t border-[#1e2633] py-20">
                <div className="landing-wrap grid grid-cols-1 lg:grid-cols-[0.9fr_1.1fr] gap-10 items-center">
                    <div className="reveal" data-reveal>
                        <p className="v-eyebrow">~/ BUILT FOR REAL REPOS</p>
                        <h2 className="mt-3 text-[clamp(26px,3vw,38px)] font-bold tracking-[-0.03em] leading-[1.12] text-text-primary">
                            Contribute to repositories across the globe.
                        </h2>
                        <p className="mt-4 text-sm text-text-secondary leading-relaxed max-w-md">
                            Vectr reads live GitHub context, encrypts your personal access token at rest, and runs Nova strictly read-only—proposing drafts you explicitly review and submit.
                        </p>
                        <div className="mt-7 grid grid-cols-3 gap-4 border-t border-[#1e2633] pt-6">
                            <div><div className="font-mono text-sm font-semibold text-text-primary">Read-only</div><div className="text-xs text-text-muted mt-1">Nova protocol</div></div>
                            <div><div className="font-mono text-sm font-semibold text-text-primary">Live API</div><div className="text-xs text-text-muted mt-1">GitHub issues</div></div>
                            <div><div className="font-mono text-sm font-semibold text-text-primary">BYOK</div><div className="text-xs text-text-muted mt-1">Free tier ready</div></div>
                        </div>
                    </div>
                    <div className="reveal reveal-delay-1" data-reveal>
                        <div className="relative w-full aspect-[2/1] v-card p-3 flex items-center justify-center overflow-hidden">
                            <img src="/world-map.svg" alt="" width="800" height="400" draggable={false} className="w-full h-full object-contain pointer-events-none select-none [mask-image:linear-gradient(to_bottom,transparent,white_12%,white_88%,transparent)]" />
                            <svg viewBox="0 0 800 400" className="absolute inset-3 w-[calc(100%-24px)] h-[calc(100%-24px)] pointer-events-none" aria-hidden="true">
                                {WORLD_ROUTES.map(({ start, end }, i) => {
                                    const p1 = projectPoint(start.lat, start.lng);
                                    const p2 = projectPoint(end.lat, end.lng);
                                    const midX = (p1.x + p2.x) / 2;
                                    const midY = Math.min(p1.y, p2.y) - 50;
                                    return (
                                        <g key={i}>
                                            <path d={`M ${p1.x} ${p1.y} Q ${midX} ${midY} ${p2.x} ${p2.y}`} pathLength="1" fill="none" stroke="#579dff" strokeWidth="1.8" className={`map-arc${i > 0 ? ` map-arc-delay-${i}` : ''}`} />
                                            <circle cx={p1.x} cy={p1.y} r="3.2" fill="#8ab4f0" />
                                            <circle cx={p2.x} cy={p2.y} r="3.2" fill="#579dff" />
                                        </g>
                                    );
                                })}
                            </svg>
                        </div>
                    </div>
                </div>
            </section>

            <section id="badge" className="border-t border-[#1e2633] py-16">
                <div className="landing-wrap">
                    <div className="v-card p-6 md:p-8 flex flex-col lg:flex-row lg:items-center justify-between gap-6 reveal" data-reveal>
                        <div className="space-y-2 max-w-lg">
                            <p className="v-eyebrow">~/ FOR MAINTAINERS</p>
                            <h2 className="text-xl font-bold text-text-primary">Add an "Open in Vectr" badge to CONTRIBUTING.md</h2>
                            <p className="text-sm text-text-secondary leading-relaxed">Send first-time contributors straight into a guided breakdown of your repository.</p>
                        </div>
                        <div className="flex-1 max-w-lg space-y-2.5">
                            <div className="flex items-center gap-2">
                                <input id="badge-repo-input" name="badgeRepo" type="text" value={badgeRepo} onChange={(e) => setBadgeRepo(e.target.value)} placeholder="your-org/your-repo" aria-label="Maintainer badge repository slug" className="v-input font-mono text-xs h-[40px] flex-1" />
                                <button type="button" onClick={handleCopyBadge} className="v-btn-primary v-btn-sm h-[40px]">{badgeCopied ? 'Copied!' : 'Copy markdown'}</button>
                            </div>
                            <pre className="p-3 rounded-lg bg-bg-canvas border border-[#222b38] text-[11px] font-mono text-text-secondary whitespace-pre-wrap break-all leading-relaxed">{badgeMarkdown}</pre>
                        </div>
                    </div>
                </div>
            </section>

            <section className="border-t border-[#1e2633] py-16">
                <div className="landing-wrap flex flex-col sm:flex-row sm:items-center justify-between gap-6 reveal" data-reveal>
                    <h2 className="text-2xl sm:text-3xl font-bold tracking-[-0.025em] text-text-primary">Ready to contribute?</h2>
                    <button type="button" onClick={() => { trackEvent('cta_clicked', { location: 'footer_cta' }); navigate(`${ROUTES.LOGIN}?mode=signup`); }} className="v-btn-primary">
                        <span>Get started</span>
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                            <line x1="5" y1="12" x2="19" y2="12" /><polyline points="12 5 19 12 12 19" />
                        </svg>
                    </button>
                </div>
            </section>

            <footer className="border-t border-[#1e2633] py-8">
                <div className="landing-wrap flex flex-wrap items-center justify-between gap-4 text-xs text-text-muted">
                    <Link to={ROUTES.HOME} className="vectr-wordmark">
                        <img src="/figma/vectr-mark.svg" alt="" width="22" height="22" />
                        <span className="vectr-wordmark-text !text-[14px]">VECTR</span>
                    </Link>
                    <div className="flex flex-wrap items-center gap-5">
                        <Link to={ROUTES.PRICING} className="hover:text-text-primary transition-colors">Pricing</Link>
                        <Link to={ROUTES.TERMS} className="hover:text-text-primary transition-colors">Terms</Link>
                        <Link to={ROUTES.PRIVACY} className="hover:text-text-primary transition-colors">Privacy</Link>
                        <Link to={ROUTES.COOKIES} className="hover:text-text-primary transition-colors">Cookies</Link>
                        <Link to={ROUTES.REFUNDS} className="hover:text-text-primary transition-colors">Refunds</Link>
                        <a href="https://github.com/SnippyCodes/Vectr" target="_blank" rel="noopener noreferrer" className="hover:text-text-primary transition-colors">GitHub ↗</a>
                        <Link to={ROUTES.LOGIN} className="hover:text-text-primary transition-colors">Sign in →</Link>
                    </div>
                </div>
            </footer>
        </div>
    );
}

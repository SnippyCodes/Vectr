import { useState, useEffect } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { authAPI, billingAPI } from '../services/api';
import { useToast } from '../components/Toast';
import { EXPERIENCE_LEVELS, PAT_SCOPES, PAT_TUTORIAL_STEPS, ROUTES } from '../constants';
import LLMKeyVaultSection from '../components/LLMKeyVaultSection';
import { isValidRepoSlug, trackEvent } from '../lib/analytics';

const fieldClass = 'w-full rounded-lg border border-[#2a3444] bg-bg-shell px-3 py-2 text-sm text-text-primary placeholder:text-text-muted transition-colors focus:border-[#579dff] focus:outline-none focus:ring-2 focus:ring-[#579dff]/15';

export default function SettingsPage() {
    const { user, updateUser, logout } = useAuth();
    const navigate = useNavigate();
    const location = useLocation();
    const { showToast } = useToast();

    const [updatingExp, setUpdatingExp] = useState(false);
    const [copiedScope, setCopiedScope] = useState('');
    const [selectedImage, setSelectedImage] = useState(null);
    const [badgeRepo, setBadgeRepo] = useState('owner/repo');
    const [billing, setBilling] = useState(null);

    const billingSuccess = new URLSearchParams(location.search).get('billing') === 'success';

    useEffect(() => {
        let active = true;
        let attempts = 0;
        let timer = null;
        const load = () => {
            billingAPI.me()
                .then((data) => {
                    if (!active) return;
                    setBilling(data);
                    attempts += 1;
                    if (billingSuccess && data.tier !== 'pro' && attempts < 5) {
                        timer = setTimeout(load, 2000);
                    }
                })
                .catch(() => { /* billing optional */ });
        };
        load();
        return () => { active = false; if (timer) clearTimeout(timer); };
    }, [billingSuccess]);

    const handleExperienceChange = async (e) => {
        const newLevel = e.target.value;
        setUpdatingExp(true);
        try {
            await authAPI.updateExperience(newLevel);
            updateUser({ experienceLevel: newLevel });
            showToast('Experience level updated successfully!', 'success');
        } catch (err) {
            showToast(err.message || 'Failed to update experience level.', 'error');
        } finally {
            setUpdatingExp(false);
        }
    };

    const handleCopyScope = (scopeName) => {
        navigator.clipboard.writeText(scopeName);
        setCopiedScope(scopeName);
        showToast(`Copied scope '${scopeName}' to clipboard`, 'info');
        setTimeout(() => setCopiedScope(''), 2000);
    };

    const handleLogout = () => {
        logout();
        navigate(ROUTES.LOGIN);
    };

    return (
        <div className="min-h-screen bg-bg-canvas text-text-primary">
            <div className="mx-auto max-w-6xl space-y-6 px-5 py-8 md:px-10 md:py-10">
                <header className="space-y-2">
                    <p className="v-eyebrow">~/ SETTINGS · KEY VAULT</p>
                    <h1 className="text-[clamp(28px,3.2vw,40px)] font-bold leading-tight tracking-[-0.03em] text-text-primary">
                        Settings <span className="text-accent-blue">&amp; key vault</span>
                    </h1>
                    <p className="max-w-2xl text-sm leading-relaxed text-text-secondary">
                        Manage your AI provider keys, contributor profile, GitHub token guide, and billing in one place.
                    </p>
                </header>

                <LLMKeyVaultSection />

                {/* Plan & Billing Card (Razorpay) */}
                <section className="v-card space-y-4 p-5 sm:p-6">
                    <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border-subtle pb-4">
                        <div>
                            <h2 className="text-base font-semibold text-text-primary">Plan &amp; billing</h2>
                            <p className="mt-1 text-sm text-text-secondary">
                                BYOK stays free forever. Vectr Pro adds managed Nova credits with zero API key setup.
                            </p>
                        </div>
                        <span className={`rounded-md border px-2.5 py-1 font-mono text-xs ${
                            billing?.tier === 'pro'
                                ? 'border-accent-emerald/30 bg-accent-emerald/10 text-accent-emerald'
                                : 'border-[#283244] bg-bg-well text-text-secondary'
                        }`}>
                            {billing?.tier === 'pro' ? 'Vectr Pro' : 'Community Free'}
                        </span>
                    </div>

                    {billingSuccess && billing?.tier !== 'pro' && (
                        <div className="rounded-lg border border-accent-blue/30 bg-accent-blue/10 p-3 text-xs text-accent-blue">
                            Confirming payment with Razorpay... this usually takes a few seconds.
                        </div>
                    )}

                    {billing?.tier === 'pro' && (
                        <div className="space-y-1.5">
                            <div className="flex items-center justify-between font-mono text-xs text-text-secondary">
                                <span>Managed AI runs this month</span>
                                <span>{billing.quota_used} / {billing.quota_limit}</span>
                            </div>
                            <div className="h-1.5 w-full overflow-hidden rounded-full bg-bg-well">
                                <div
                                    className="h-full rounded-full bg-[#579dff] transition-all"
                                    style={{ width: `${Math.min(100, (billing.quota_used / Math.max(1, billing.quota_limit)) * 100)}%` }}
                                />
                            </div>
                            {billing.current_period_end && (
                                <p className="font-mono text-[11px] text-text-muted">
                                    {billing.cancel_at_period_end ? 'Cancels on ' : 'Active through '}
                                    {new Date(billing.current_period_end).toLocaleDateString()}
                                </p>
                            )}
                        </div>
                    )}

                    <div className="flex flex-wrap items-center gap-3">
                        <Link to={ROUTES.PRICING} className="v-btn-primary v-btn-sm">
                            {billing?.tier === 'pro' ? 'Extend pass or sponsor' : 'Upgrade to Pro'}
                        </Link>
                    </div>
                </section>

                {/* Account Details Card */}
                <section className="v-card space-y-5 p-5 sm:p-6">
                    <div className="border-b border-border-subtle pb-4">
                        <h2 className="text-base font-semibold text-text-primary">Contributor profile</h2>
                        <p className="mt-1 text-sm text-text-secondary">
                            Details attached to your Vectr account and contribution matches.
                        </p>
                    </div>

                    <div className="grid grid-cols-1 gap-5 md:grid-cols-3">
                        <div>
                            <p className="mb-1.5 font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-text-muted">Email address</p>
                            <p className="break-all font-mono text-sm font-medium text-text-primary">{user?.email || 'contributor@vectr.ai'}</p>
                        </div>
                        <div>
                            <p className="mb-1.5 font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-text-muted">GitHub username</p>
                            {user?.githubUsername ? (
                                <span className="inline-flex items-center gap-1.5 rounded-md border border-[#3f6499] bg-[#579dff]/10 px-2.5 py-1 font-mono text-xs font-semibold text-accent-blue">
                                    @{user.githubUsername}
                                </span>
                            ) : (
                                <span className="font-mono text-xs italic text-text-muted">Not connected</span>
                            )}
                        </div>
                        <div>
                            <p className="mb-1.5 font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-text-muted">Experience level</p>
                            <div className="flex items-center gap-2">
                                <select
                                    aria-label="Experience level"
                                    value={user?.experienceLevel || 'Intermediate'}
                                    onChange={handleExperienceChange}
                                    disabled={updatingExp}
                                    className={`${fieldClass} cursor-pointer`}
                                >
                                    {EXPERIENCE_LEVELS.map((level) => (
                                        <option key={level.value} value={level.value}>
                                            {level.label}
                                        </option>
                                    ))}
                                </select>
                                {updatingExp && <span className="h-3.5 w-3.5 shrink-0 animate-spin rounded-full border-2 border-[#579dff] border-t-transparent" />}
                            </div>
                        </div>
                    </div>

                    <div className="flex items-center justify-between gap-3 border-t border-border-subtle pt-4">
                        <button
                            type="button"
                            onClick={handleLogout}
                            className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-[#e34935]/30 bg-[#e34935]/10 px-3.5 py-2 font-mono text-xs font-semibold text-[#fca5a5] transition-colors hover:bg-[#e34935]/15"
                        >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="shrink-0" aria-hidden="true">
                                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                                <polyline points="16 17 21 12 16 7" />
                                <line x1="21" y1="12" x2="9" y2="12" />
                            </svg>
                            Sign out
                        </button>
                        <span className="font-mono text-[11px] text-text-muted">Vectr AI</span>
                    </div>
                </section>

                {/* GitHub PAT Tutorial */}
                <section className="v-card space-y-5 p-5 sm:p-6">
                    <div className="flex flex-col justify-between gap-4 border-b border-border-subtle pb-4 sm:flex-row sm:items-center">
                        <div>
                            <h2 className="text-base font-semibold text-text-primary">
                                GitHub token generation &amp; scopes guide
                            </h2>
                            <p className="mt-1 text-sm text-text-secondary">
                                Follow the steps below to create a GitHub Personal Access Token (PAT), or re-validate an existing one.
                            </p>
                        </div>

                        <button
                            type="button"
                            onClick={() => navigate(ROUTES.PAT)}
                            className="v-btn-primary v-btn-sm shrink-0 cursor-pointer"
                        >
                            Connect / re-validate PAT →
                        </button>
                    </div>

                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                        {PAT_TUTORIAL_STEPS.map((step) => (
                            <div
                                key={step.num}
                                className="flex flex-col justify-between rounded-xl border border-border-default bg-bg-shell p-4 transition-colors hover:border-border-hover"
                            >
                                <div>
                                    <div className="mb-2 flex items-center justify-between gap-2">
                                        <span className="font-mono text-lg font-bold text-accent-blue">{step.num}</span>
                                        <span className="rounded border border-border-default bg-bg-card px-2 py-0.5 font-mono text-[10px] text-text-muted">
                                            {step.badge}
                                        </span>
                                    </div>
                                    <h3 className="mb-1 text-sm font-semibold text-text-primary">{step.title}</h3>
                                    <p className="mb-3 text-xs leading-relaxed text-text-secondary">{step.desc}</p>

                                    <div
                                        onClick={() => setSelectedImage(step.image)}
                                        className="group relative my-1 cursor-pointer overflow-hidden rounded-lg border border-border-default bg-bg-canvas transition-colors hover:border-[#3f6499]"
                                    >
                                        <img
                                            src={step.image}
                                            alt={step.title}
                                            className="h-36 w-full object-cover object-top transition-transform duration-300 group-hover:scale-105"
                                        />
                                        <div className="absolute inset-0 flex items-center justify-center bg-[#0e1218]/80 opacity-0 transition-opacity group-hover:opacity-100">
                                            <span className="rounded-md border border-[#3f6499] bg-bg-card px-2.5 py-1 font-mono text-[11px] text-accent-blue">
                                                Click to enlarge
                                            </span>
                                        </div>
                                    </div>
                                </div>

                                {step.actionUrl && (
                                    <a
                                        href={step.actionUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#2a3444] bg-bg-card px-3 py-2 text-xs font-semibold text-accent-blue transition-colors hover:border-[#579dff] hover:text-text-primary"
                                    >
                                        {step.actionLabel}
                                    </a>
                                )}
                            </div>
                        ))}
                    </div>

                    <div className="space-y-3 rounded-xl border border-border-default bg-bg-shell p-4">
                        <h3 className="flex items-center gap-2 text-sm font-semibold text-text-primary">
                            <span className="h-1.5 w-1.5 rounded-full bg-accent-blue" />
                            Required GitHub scopes (click to copy)
                        </h3>
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 md:grid-cols-4">
                            {PAT_SCOPES.map((s) => (
                                <button
                                    key={s.name}
                                    type="button"
                                    onClick={() => handleCopyScope(s.name)}
                                    className={`cursor-pointer rounded-lg border p-2.5 text-left transition-colors ${
                                        copiedScope === s.name
                                            ? 'border-accent-emerald/50 bg-accent-emerald/10 text-accent-emerald'
                                            : 'border-border-default bg-bg-card text-text-primary hover:border-[#3f6499]'
                                    }`}
                                >
                                    <div className="flex items-center justify-between gap-2">
                                        <span className={`font-mono text-xs font-semibold ${copiedScope === s.name ? 'text-accent-emerald' : 'text-accent-blue'}`}>{s.name}</span>
                                        <span className="font-mono text-[10px] text-text-muted">{copiedScope === s.name ? 'Copied!' : 'Copy'}</span>
                                    </div>
                                    <div className="mt-1 truncate font-mono text-[10px] text-text-muted">{s.desc}</div>
                                </button>
                            ))}
                        </div>
                    </div>
                </section>

                {/* Maintainer Badge Card */}
                <section className="v-card space-y-3 p-5 sm:p-6">
                    <div className="border-b border-border-subtle pb-4">
                        <h2 className="text-base font-semibold text-text-primary">
                            Maintainer &ldquo;Open in Vectr&rdquo; badge
                        </h2>
                        <p className="mt-1 text-sm text-text-secondary">
                            Add this badge to CONTRIBUTING.md so contributors jump directly to your repo&apos;s guided issues.
                        </p>
                    </div>
                    <div className="flex flex-col gap-2 sm:flex-row">
                        <input
                            type="text"
                            aria-label="Repository slug for maintainer badge"
                            value={badgeRepo}
                            onChange={(e) => setBadgeRepo(e.target.value)}
                            placeholder="owner/repo"
                            className={`${fieldClass} h-[38px] flex-1 py-0 font-mono text-xs`}
                        />
                        <button
                            type="button"
                            onClick={async () => {
                                const slug = isValidRepoSlug(badgeRepo) ? badgeRepo.trim() : 'owner/repo';
                                const md = `[![Open in Vectr](https://img.shields.io/badge/Open_in-Vectr-f59e0b?style=for-the-badge)](https://vectropensource.me/?repo=${encodeURIComponent(slug)}&utm_source=github_badge)`;
                                try {
                                    await navigator.clipboard.writeText(md);
                                    trackEvent('badge_copied', { repo: slug, source: 'settings' });
                                    showToast('Maintainer badge Markdown copied!', 'success');
                                } catch {
                                    showToast('Copy failed — copy manually.', 'warning');
                                }
                            }}
                            className="v-btn-secondary v-btn-sm shrink-0 whitespace-nowrap"
                        >
                            Copy Markdown
                        </button>
                    </div>
                </section>
            </div>

            {selectedImage && (
                <div onClick={() => setSelectedImage(null)} className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4">
                    <div className="relative w-full max-w-4xl overflow-hidden rounded-xl border border-border-default bg-bg-card p-2" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-between border-b border-border-subtle px-4 py-2.5">
                            <span className="font-mono text-xs text-accent-blue">GitHub setup screenshot preview</span>
                            <button
                                type="button"
                                aria-label="Close preview"
                                onClick={() => setSelectedImage(null)}
                                className="cursor-pointer rounded-md p-1 text-text-muted transition-colors hover:bg-bg-well hover:text-text-primary"
                            >
                                ✕
                            </button>
                        </div>
                        <img src={selectedImage} alt="Enlarged GitHub setup screenshot" className="h-auto max-h-[80vh] w-full rounded-b-lg object-contain" />
                    </div>
                </div>
            )}
        </div>
    );
}

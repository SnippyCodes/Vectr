import { useState, useEffect } from 'react';
import { Link, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { authAPI, billingAPI } from '../services/api';
import { useToast } from '../components/Toast';
import { EXPERIENCE_LEVELS, PAT_SCOPES, PAT_TUTORIAL_STEPS, ROUTES } from '../constants';
import LLMKeyVaultSection from '../components/LLMKeyVaultSection';
import { isValidRepoSlug, trackEvent } from '../lib/analytics';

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
        <div className="p-4 sm:p-6 md:p-8 max-w-6xl mx-auto fade-in space-y-6 bg-[#080808] min-h-screen text-[#fafafa] select-none">
            <div>
                <div className="flex items-center gap-3 mb-1.5 flex-wrap">
                    <div className="vectr-wordmark">
                        <img src="/figma/vectr-mark.svg" alt="" width="26" height="26" />
                        <span className="vectr-wordmark-text !text-[17px]">VECTR</span>
                    </div>
                    <span className="text-[#333333] hidden sm:inline">|</span>
                    <h1 className="text-xl font-bold text-white tracking-tight font-mono uppercase">
                        Cockpit Settings & Vault
                    </h1>
                </div>
                <p className="text-xs font-mono text-[#888888]">
                    Manage your multi-LLM API keys, contributor experience tier, and GitHub personal access tokens.
                </p>
            </div>

            <LLMKeyVaultSection />

            {/* Plan & Billing Card (Razorpay) */}
            <div className="v-card p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#232b38] pb-3">
                    <div>
                        <h2 className="text-sm font-semibold text-white">Plan & Billing</h2>
                        <p className="text-xs text-text-muted mt-0.5">
                            BYOK stays free forever. Vectr Pro adds managed Nova credits with zero API key setup.
                        </p>
                    </div>
                    <span className={`font-mono text-xs px-2.5 py-1 rounded-md border ${
                        billing?.tier === 'pro'
                            ? 'bg-accent-emerald/10 border-accent-emerald/30 text-accent-emerald'
                            : 'bg-bg-well border-[#283244] text-text-secondary'
                    }`}>
                        {billing?.tier === 'pro' ? 'Vectr Pro' : 'Community Free'}
                    </span>
                </div>

                {billingSuccess && billing?.tier !== 'pro' && (
                    <div className="p-3 rounded-lg bg-accent-blue/10 border border-accent-blue/30 text-xs text-accent-blue">
                        Confirming payment with Razorpay... this usually takes a few seconds.
                    </div>
                )}

                {billing?.tier === 'pro' && (
                    <div className="space-y-1.5">
                        <div className="flex items-center justify-between text-xs font-mono text-text-secondary">
                            <span>Managed AI runs this month</span>
                            <span>{billing.quota_used} / {billing.quota_limit}</span>
                        </div>
                        <div className="w-full h-1.5 rounded-full bg-bg-canvas overflow-hidden">
                            <div
                                className="h-full bg-[#579dff] rounded-full transition-all"
                                style={{ width: `${Math.min(100, (billing.quota_used / Math.max(1, billing.quota_limit)) * 100)}%` }}
                            />
                        </div>
                        {billing.current_period_end && (
                            <p className="text-[11px] font-mono text-text-muted">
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
            </div>

            {/* Account Details Card */}
            <div className="cockpit-panel p-6 space-y-6">
                <h2 className="text-sm font-bold font-mono uppercase text-white flex items-center gap-2 border-b border-[#262626] pb-3">
                    <span className="w-2 h-2 rounded-[1px] bg-[#e0681a]" />
                    Contributor Profile
                </h2>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                    <div>
                        <p className="text-xs text-[#888888] mb-1 font-mono uppercase">Email Address</p>
                        <p className="text-white font-mono font-medium text-sm">{user?.email || 'contributor@vectr.ai'}</p>
                    </div>
                    <div>
                        <p className="text-xs text-[#888888] mb-1 font-mono uppercase">GitHub Username</p>
                        <p className="text-white font-medium text-sm flex items-center gap-2">
                            {user?.githubUsername ? (
                                <span className="px-2.5 py-0.5 rounded-[3px] bg-[#141414] text-[#e0681a] border border-[#e0681a]/30 font-mono text-xs font-bold">
                                    @{user.githubUsername}
                                </span>
                            ) : (
                                <span className="text-[#666666] font-mono italic text-xs">Not connected</span>
                            )}
                        </p>
                    </div>
                    <div>
                        <p className="text-xs text-[#888888] mb-1 font-mono uppercase">Experience Level</p>
                        <div className="flex items-center gap-2">
                            <select
                                value={user?.experienceLevel || 'Intermediate'}
                                onChange={handleExperienceChange}
                                disabled={updatingExp}
                                className="bg-[#121212] border border-[#262626] focus:border-[#e0681a] rounded-[4px] px-3 py-1.5 text-white text-xs font-mono focus:outline-none cursor-pointer w-full"
                            >
                                {EXPERIENCE_LEVELS.map((level) => (
                                    <option key={level.value} value={level.value}>
                                        {level.label}
                                    </option>
                                ))}
                            </select>
                            {updatingExp && <span className="w-3.5 h-3.5 border-2 border-[#e0681a] border-t-transparent rounded-full animate-spin shrink-0" />}
                        </div>
                    </div>
                </div>

                <div className="pt-4 border-t border-[#1f1f1f] flex items-center justify-between">
                    <button
                        onClick={handleLogout}
                        className="flex items-center gap-2 px-3.5 py-1.5 text-xs font-mono font-semibold rounded-[4px] text-[#ef4444] bg-[#220d0d] hover:bg-[#2d1111] border border-[#ef4444]/30 transition-all cursor-pointer"
                    >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="shrink-0">
                            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                            <polyline points="16 17 21 12 16 7" />
                            <line x1="21" y1="12" x2="9" y2="12" />
                        </svg>
                        Sign Out
                    </button>
                    <span className="text-xs text-[#666666] font-mono">Vectr AI</span>
                </div>
            </div>

            {/* Visual GitHub PAT Tutorial */}
            <div className="cockpit-panel p-6 space-y-6">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#262626] pb-4">
                    <div>
                        <h2 className="text-sm font-bold font-mono uppercase text-white flex items-center gap-2">
                            <span className="w-2 h-2 rounded-[1px] bg-[#e0681a]" />
                            GitHub PAT Generation & Scopes Guide
                        </h2>
                        <p className="text-xs text-[#888888] font-mono mt-0.5">
                            Follow the screenshot instructions below to generate a new GitHub Personal Access Token (PAT).
                        </p>
                    </div>

                    <button
                        onClick={() => navigate(ROUTES.PAT)}
                        className="cockpit-btn-orange px-4 py-2 text-xs font-mono uppercase tracking-wide cursor-pointer flex items-center justify-center gap-2 shrink-0"
                    >
                        Connect / Re-Validate PAT →
                    </button>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    {PAT_TUTORIAL_STEPS.map((step) => (
                        <div
                            key={step.num}
                            className="bg-[#0e0e0e] p-4 rounded-[4px] border border-[#222222] hover:border-[#e0681a] transition-colors flex flex-col justify-between"
                        >
                            <div>
                                <div className="flex items-center justify-between mb-2">
                                    <span className="text-xl font-bold font-mono text-[#e0681a]">{step.num}</span>
                                    <span className="px-2 py-0.5 text-[10px] font-mono rounded-[2px] bg-[#141414] text-[#888888] border border-[#262626]">
                                        {step.badge}
                                    </span>
                                </div>
                                <h3 className="text-sm font-semibold font-mono text-white mb-1">{step.title}</h3>
                                <p className="text-xs text-[#888888] font-mono leading-relaxed mb-3">{step.desc}</p>

                                <div
                                    onClick={() => setSelectedImage(step.image)}
                                    className="relative rounded-[4px] overflow-hidden border border-[#262626] bg-black cursor-pointer hover:border-[#e0681a] transition-all my-1 group"
                                >
                                    <img
                                        src={step.image}
                                        alt={step.title}
                                        className="w-full h-36 object-cover object-top group-hover:scale-105 transition-transform duration-300"
                                    />
                                    <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                                        <span className="text-[11px] text-[#e0681a] font-mono bg-[#111111] px-2.5 py-1 rounded-[3px] border border-[#e0681a]/40">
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
                                    className="mt-3 w-full py-1.5 px-3 text-xs font-mono font-bold text-center rounded-[3px] bg-[#141414] hover:bg-[#1a1a1a] text-[#e0681a] border border-[#262626] hover:border-[#e0681a] transition-colors flex items-center justify-center gap-1.5"
                                >
                                    {step.actionLabel}
                                </a>
                            )}
                        </div>
                    ))}
                </div>

                <div className="bg-[#0e0e0e] p-4 rounded-[4px] border border-[#222222] space-y-3">
                    <h3 className="text-xs font-bold text-white font-mono uppercase tracking-wider flex items-center gap-2">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#e0681a]" />
                        Required GitHub Scopes (Click to Copy)
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2">
                        {PAT_SCOPES.map((s) => (
                            <button
                                key={s.name}
                                onClick={() => handleCopyScope(s.name)}
                                className={`p-2.5 rounded-[3px] border text-left transition-all cursor-pointer ${
                                    copiedScope === s.name
                                        ? 'bg-[#0e1f13] border-[#22c55e] text-[#22c55e]'
                                        : 'bg-[#111111] border-[#222222] hover:border-[#e0681a] text-white'
                                }`}
                            >
                                <div className="flex items-center justify-between">
                                    <span className="font-mono text-xs font-bold text-[#e0681a]">{s.name}</span>
                                    <span className="text-[10px] font-mono text-[#888888]">{copiedScope === s.name ? 'Copied!' : 'Copy'}</span>
                                </div>
                                <div className="text-[10px] font-mono text-[#888888] mt-1 truncate">{s.desc}</div>
                            </button>
                        ))}
                    </div>
                </div>
            </div>

            {/* Maintainer Badge Card */}
            <div className="cockpit-panel p-6 space-y-3">
                <h2 className="text-sm font-bold font-mono uppercase text-white flex items-center gap-2 border-b border-[#262626] pb-3">
                    <span className="w-2 h-2 rounded-[1px] bg-[#e0681a]" />
                    Maintainer &ldquo;Open in Vectr&rdquo; Badge
                </h2>
                <p className="text-xs font-mono text-[#888888]">
                    Add this badge to CONTRIBUTING.md so contributors jump directly to your repo&apos;s guided issues.
                </p>
                <div className="flex flex-col sm:flex-row gap-2">
                    <input
                        type="text"
                        value={badgeRepo}
                        onChange={(e) => setBadgeRepo(e.target.value)}
                        placeholder="owner/repo"
                        className="bg-[#121212] border border-[#262626] rounded-[4px] px-3 py-1.5 text-xs font-mono text-white flex-1 focus:outline-none focus:border-[#e0681a]"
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
                        className="btn-secondary text-xs px-3.5 py-1.5 whitespace-nowrap"
                    >
                        Copy Markdown
                    </button>
                </div>
            </div>

            {selectedImage && (
                <div onClick={() => setSelectedImage(null)} className="fixed inset-0 bg-black/90 z-50 flex items-center justify-center p-4">
                    <div className="relative max-w-4xl w-full bg-[#0d0d0d] border border-[#e0681a]/40 rounded-[6px] overflow-hidden p-2" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-between px-4 py-2 border-b border-[#262626]">
                            <span className="text-xs font-mono text-[#e0681a]">GitHub Setup Screenshot Preview</span>
                            <button onClick={() => setSelectedImage(null)} className="text-[#888888] hover:text-white p-1 cursor-pointer">
                                ✕
                            </button>
                        </div>
                        <img src={selectedImage} alt="Enlarged GitHub Setup Screenshot" className="w-full h-auto max-h-[80vh] object-contain" />
                    </div>
                </div>
            )}
        </div>
    );
}

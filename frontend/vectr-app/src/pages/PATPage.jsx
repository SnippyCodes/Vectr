import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { patAPI } from '../services/api';
import { PAT_SCOPES, PAT_TUTORIAL_STEPS, ROUTES } from '../constants';
import { useToast } from '../components/Toast';
import { peekPendingRepoRedirect, trackEvent } from '../lib/analytics';

export default function PATPage() {
    const [pat, setPat] = useState('');
    const [showPat, setShowPat] = useState(false);
    const [error, setError] = useState('');
    const [loading, setLoading] = useState(false);
    const [copiedScope, setCopiedScope] = useState('');
    const [selectedImage, setSelectedImage] = useState(null);
    const { user, updateUser, logout } = useAuth();
    const navigate = useNavigate();
    const { showToast } = useToast();

    const isPatFormatValid = pat.trim().startsWith('ghp_') || pat.trim().startsWith('github_pat_');

    const handleCopyScope = (scopeName) => {
        navigator.clipboard.writeText(scopeName);
        setCopiedScope(scopeName);
        showToast(`Copied scope '${scopeName}' to clipboard`, 'info');
        setTimeout(() => setCopiedScope(''), 2000);
    };

    const handleSubmit = async () => {
        const trimmed = pat.trim();
        if (!trimmed) {
            setError('Please enter your GitHub Personal Access Token');
            return;
        }
        if (!isPatFormatValid) {
            setError('Invalid PAT format. GitHub PATs start with ghp_ or github_pat_');
            return;
        }
        if (!user?.email) {
            setError('No active user session found. Please return to the login page and sign in.');
            return;
        }

        setError('');
        setLoading(true);
        try {
            const data = await patAPI.validate(trimmed);
            updateUser({ hasPat: true, githubUsername: data.github_username });
            trackEvent('pat_connected', { github_username: data.github_username });
            showToast(`PAT validated! Connected as ${data.github_username}`, 'success');
            const pendingRepo = peekPendingRepoRedirect();
            const target = pendingRepo ? `${ROUTES.CONTRIBUTE}?repo=${encodeURIComponent(pendingRepo)}` : ROUTES.DASHBOARD;
            setTimeout(() => navigate(target), 500);
        } catch (err) {
            setError(err.message || 'Failed to validate PAT. Please check your token permissions and try again.');
        } finally {
            setLoading(false);
        }
    };

    const handleSkip = () => {
        trackEvent('pat_skipped');
        showToast('Entering in read-only mode. You can set up your PAT anytime in Settings.', 'info');
        navigate(ROUTES.DASHBOARD);
    };

    return (
        <div className="relative flex min-h-screen flex-col overflow-x-hidden bg-bg-canvas font-sans text-text-primary">
            <header className="sticky top-0 z-50 w-full border-b border-[#202835] bg-bg-shell">
                <div className="mx-auto flex h-[68px] w-full max-w-5xl items-center justify-between gap-4 px-5 md:px-8">
                    <div className="flex items-center gap-4">
                        <div className="vectr-wordmark">
                            <img src="/figma/vectr-mark.svg" alt="" width="28" height="28" />
                            <span className="vectr-wordmark-text !text-[18px]">VECTR</span>
                        </div>
                        <span className="hidden items-center gap-1.5 rounded-full border border-accent-blue/25 bg-accent-blue/10 px-3 py-1 font-mono text-xs font-medium text-accent-blue sm:inline-flex">
                            <span className="h-1.5 w-1.5 rounded-full bg-accent-blue" />
                            Step 1 of 2: Connect GitHub PAT
                        </span>
                    </div>

                    <div className="flex items-center gap-3">
                        {user?.email && (
                            <div className="hidden items-center gap-2 rounded-full border border-border-default bg-bg-card px-3 py-1.5 text-xs text-text-secondary md:flex">
                                <span className="h-2 w-2 rounded-full bg-accent-emerald" />
                                <span>{user.email}</span>
                                {user.experienceLevel && (
                                    <span className="ml-1 rounded border border-border-default bg-bg-shell px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider text-text-muted">
                                        {user.experienceLevel}
                                    </span>
                                )}
                            </div>
                        )}
                        <button
                            type="button"
                            onClick={logout}
                            className="flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1.5 text-xs text-text-muted transition-colors hover:bg-bg-well hover:text-text-primary"
                            title="Sign Out"
                        >
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                                <polyline points="16 17 21 12 16 7" />
                                <line x1="21" y1="12" x2="9" y2="12" />
                            </svg>
                            Sign Out
                        </button>
                    </div>
                </div>
            </header>

            <main className="z-10 mx-auto flex w-full max-w-5xl flex-1 flex-col gap-8 px-5 py-10 md:px-8">
                <div className="mx-auto max-w-2xl space-y-3 text-center">
                    <p className="v-eyebrow">~/ ONBOARDING · GITHUB ACCESS</p>
                    <h1 className="text-3xl font-bold tracking-[-0.03em] text-text-primary md:text-4xl">
                        Connect your GitHub account
                    </h1>
                    <p className="text-sm leading-relaxed text-text-secondary md:text-base">
                        Follow the visual screenshots below to create your GitHub Personal Access Token (PAT) and grant Vectr permission to scan issues &amp; generate pull requests.
                    </p>
                </div>

                <div className="space-y-4">
                    <h2 className="flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-text-muted">
                        <span className="h-2 w-2 rounded-full bg-accent-blue" />
                        GitHub visual setup screenshots (click image to enlarge)
                    </h2>

                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                        {PAT_TUTORIAL_STEPS.map((step) => (
                            <div
                                key={step.num}
                                className="group relative flex flex-col justify-between rounded-xl border border-border-default bg-bg-card p-5 transition-colors hover:border-border-hover"
                            >
                                <div>
                                    <div className="mb-3 flex items-center justify-between gap-2">
                                        <span className="font-mono text-2xl font-bold text-accent-blue">{step.num}</span>
                                        <span className="rounded border border-border-default bg-bg-shell px-2.5 py-0.5 font-mono text-[11px] text-text-muted">
                                            {step.badge}
                                        </span>
                                    </div>
                                    <h3 className="mb-1 text-base font-semibold text-text-primary">{step.title}</h3>
                                    <p className="mb-3 text-xs leading-relaxed text-text-secondary">{step.desc}</p>

                                    <div
                                        onClick={() => setSelectedImage(step.image)}
                                        className="relative my-2 cursor-pointer overflow-hidden rounded-lg border border-border-default bg-bg-canvas transition-colors group-hover:border-[#3f6499]"
                                    >
                                        <img
                                            src={step.image}
                                            alt={step.title}
                                            className="h-44 w-full object-cover object-top transition-transform duration-500 group-hover:scale-105"
                                        />
                                        <div className="absolute inset-0 flex items-end justify-between bg-[#0e1218]/80 p-3 opacity-0 transition-opacity group-hover:opacity-100">
                                            <span className="font-mono text-[11px] text-accent-blue">Click to enlarge screenshot</span>
                                        </div>
                                    </div>
                                </div>

                                {step.actionUrl && (
                                    <a
                                        href={step.actionUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="mt-3 flex w-full items-center justify-center gap-1.5 rounded-lg border border-[#2a3444] bg-bg-shell px-3 py-2 text-xs font-semibold text-accent-blue transition-colors hover:border-[#579dff] hover:text-text-primary"
                                    >
                                        {step.actionLabel}
                                    </a>
                                )}
                            </div>
                        ))}
                    </div>

                    <div className="space-y-3 rounded-xl border border-border-default bg-bg-card p-5">
                        <h3 className="flex items-center gap-2 text-sm font-semibold text-text-primary">
                            <span className="h-1.5 w-1.5 rounded-full bg-accent-blue" />
                            Scope quick reference (click any scope tag to copy)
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
                                            : 'border-border-default bg-bg-shell text-text-primary hover:border-[#3f6499]'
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
                </div>

                {/* PAT Input Form */}
                <section className="space-y-6 rounded-xl border border-[#263f5e] bg-bg-card p-6 md:p-8">
                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border-subtle pb-4">
                        <div className="flex items-center gap-3">
                            <div className="flex h-10 w-10 items-center justify-center rounded-lg border border-[#263f5e] bg-bg-shell text-accent-blue">
                                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
                                    <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                                    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                                </svg>
                            </div>
                            <div>
                                <h2 className="text-lg font-bold text-text-primary">Enter personal access token</h2>
                                <p className="text-xs text-text-muted">Encrypted securely with Fernet symmetric encryption before storing.</p>
                            </div>
                        </div>

                        {pat.trim() && (
                            <span
                                className={`flex items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-xs ${
                                    isPatFormatValid
                                        ? 'border-accent-emerald/30 bg-accent-emerald/10 text-accent-emerald'
                                        : 'border-status-waiting/30 bg-status-waiting/10 text-status-waiting'
                                }`}
                            >
                                <span className={`h-1.5 w-1.5 rounded-full ${isPatFormatValid ? 'bg-accent-emerald' : 'bg-status-waiting'}`} />
                                {isPatFormatValid ? 'Format valid' : 'Invalid prefix'}
                            </span>
                        )}
                    </div>

                    {error && (
                        <div role="alert" className="rounded-lg border border-[#e34935]/35 bg-[#e34935]/10 p-3.5 text-xs text-[#ffb8af]">
                            {error}
                        </div>
                    )}

                    <div className="space-y-2">
                        <label htmlFor="pat-input" className="block font-mono text-[11px] font-medium uppercase tracking-[0.08em] text-text-secondary">
                            GitHub Personal Access Token (PAT)
                        </label>
                        <div className="relative">
                            <input
                                id="pat-input"
                                type={showPat ? 'text' : 'password'}
                                value={pat}
                                onChange={(e) => {
                                    setPat(e.target.value);
                                    if (error) setError('');
                                }}
                                onKeyDown={(e) => e.key === 'Enter' && !loading && handleSubmit()}
                                placeholder="ghp_xxxxxxxxxxxxxxxxxxxxxxxxxxxx or github_pat_..."
                                className="w-full rounded-lg border border-[#2a3444] bg-bg-shell px-4 py-3 pr-14 font-mono text-sm text-text-primary outline-none transition-colors placeholder:text-text-muted focus:border-[#579dff] focus:ring-2 focus:ring-[#579dff]/15"
                                autoComplete="off"
                                spellCheck={false}
                                disabled={loading}
                            />
                            <button
                                type="button"
                                onClick={() => setShowPat(!showPat)}
                                className="absolute right-3.5 top-1/2 -translate-y-1/2 cursor-pointer font-mono text-xs text-text-secondary transition-colors hover:text-text-primary"
                                tabIndex={-1}
                            >
                                {showPat ? 'Hide' : 'Show'}
                            </button>
                        </div>
                    </div>

                    <div className="flex flex-col items-center justify-between gap-3 pt-2 sm:flex-row">
                        <button
                            type="button"
                            onClick={handleSkip}
                            disabled={loading}
                            className="w-full cursor-pointer rounded-lg px-4 py-2.5 text-xs font-semibold text-text-muted transition-colors hover:bg-bg-well hover:text-text-primary sm:w-auto"
                        >
                            Explore Dashboard (Read-Only)
                        </button>

                        <button
                            id="pat-submit-btn"
                            type="button"
                            disabled={!pat.trim() || loading}
                            onClick={handleSubmit}
                            className="v-btn-primary cursor-pointer"
                        >
                            {loading ? 'Validating Token...' : 'Validate & Connect PAT →'}
                        </button>
                    </div>
                </section>
            </main>

            {selectedImage && (
                <div
                    onClick={() => setSelectedImage(null)}
                    className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4"
                >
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

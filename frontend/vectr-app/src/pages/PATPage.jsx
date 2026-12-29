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
        <div className="min-h-screen flex flex-col bg-[#051424] text-text-primary font-sans relative overflow-x-hidden">
            <header className="w-full border-b border-white/[0.08] bg-[#0c0c0c]/90 backdrop-blur-md sticky top-0 z-50 px-6 py-3.5 flex items-center justify-between">
                <div className="flex items-center gap-4">
                    <div className="vectr-wordmark">
                        <img src="/figma/vectr-mark.svg" alt="" width="28" height="28" />
                        <span className="vectr-wordmark-text !text-[18px]">VECTR</span>
                    </div>
                    <span className="ml-2 px-3 py-1 text-xs font-mono font-medium rounded-full bg-[#22d3ee]/10 text-[#22d3ee] border border-[#22d3ee]/25 flex items-center gap-1.5">
                        <span className="w-1.5 h-1.5 rounded-full bg-[#22d3ee]" />
                        Step 1 of 2: Connect GitHub PAT
                    </span>
                </div>

                <div className="flex items-center gap-4">
                    {user?.email && (
                        <div className="flex items-center gap-2 text-xs text-text-secondary bg-white/5 px-3 py-1.5 rounded-full border border-white/10">
                            <span className="w-2 h-2 rounded-full bg-emerald-400" />
                            <span>{user.email}</span>
                            {user.experienceLevel && (
                                <span className="ml-1 text-[10px] px-1.5 py-0.5 rounded bg-white/10 text-text-muted uppercase tracking-wider font-mono">
                                    {user.experienceLevel}
                                </span>
                            )}
                        </div>
                    )}
                    <button
                        onClick={logout}
                        className="text-xs text-text-muted hover:text-white transition-colors flex items-center gap-1 px-2 py-1 rounded hover:bg-white/5 cursor-pointer"
                        title="Sign Out"
                    >
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                            <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                            <polyline points="16 17 21 12 16 7" />
                            <line x1="21" y1="12" x2="9" y2="12" />
                        </svg>
                        Sign Out
                    </button>
                </div>
            </header>

            <main className="flex-1 max-w-5xl w-full mx-auto px-4 py-10 z-10 flex flex-col gap-8">
                <div className="text-center max-w-2xl mx-auto space-y-3">
                    <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-cyan-500/10 border border-cyan-500/30 text-cyan-400 text-xs font-mono tracking-wide">
                        Visual Step-by-Step GitHub Setup
                    </div>
                    <h1 className="text-3xl md:text-4xl font-bold tracking-tight text-white">Connect Your GitHub Account</h1>
                    <p className="text-text-secondary text-sm md:text-base leading-relaxed">
                        Follow the visual screenshots below to create your GitHub Personal Access Token (PAT) and grant Vectr AI permission to scan issues & generate pull requests.
                    </p>
                </div>

                <div className="space-y-4">
                    <h2 className="text-xs font-semibold uppercase tracking-wider text-text-muted font-mono flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-cyan-400" />
                        GitHub Visual Setup Screenshots (Click Image to Enlarge)
                    </h2>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
                        {PAT_TUTORIAL_STEPS.map((step) => (
                            <div
                                key={step.num}
                                className="glass-card p-5 relative group border border-white/10 hover:border-cyan-500/40 transition-all duration-300 flex flex-col justify-between"
                            >
                                <div>
                                    <div className="flex items-center justify-between mb-3">
                                        <span className="text-2xl font-bold font-mono text-cyan-400/90">{step.num}</span>
                                        <span className="px-2.5 py-0.5 text-[11px] font-mono rounded bg-white/5 text-text-muted border border-white/10">
                                            {step.badge}
                                        </span>
                                    </div>
                                    <h3 className="text-base font-semibold text-white mb-1">{step.title}</h3>
                                    <p className="text-xs text-text-secondary leading-relaxed mb-3">{step.desc}</p>

                                    <div
                                        onClick={() => setSelectedImage(step.image)}
                                        className="relative rounded-lg overflow-hidden border border-white/10 bg-black/40 group-hover:border-cyan-500/50 cursor-pointer transition-all my-2"
                                    >
                                        <img
                                            src={step.image}
                                            alt={step.title}
                                            className="w-full h-44 object-cover object-top hover:scale-105 transition-transform duration-500"
                                        />
                                        <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-end justify-between p-3">
                                            <span className="text-[11px] text-cyan-300 font-mono">Click to enlarge screenshot</span>
                                        </div>
                                    </div>
                                </div>

                                {step.actionUrl && (
                                    <a
                                        href={step.actionUrl}
                                        target="_blank"
                                        rel="noopener noreferrer"
                                        className="mt-3 w-full py-2 px-3 text-xs font-semibold text-center rounded bg-cyan-500/10 hover:bg-cyan-500/20 text-cyan-400 border border-cyan-500/30 transition-all flex items-center justify-center gap-1.5"
                                    >
                                        {step.actionLabel}
                                    </a>
                                )}
                            </div>
                        ))}
                    </div>

                    <div className="glass-card p-5 border border-white/10 space-y-3">
                        <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                            <span className="w-1.5 h-1.5 rounded-full bg-cyan-400" />
                            Scope Quick Reference (Click any scope tag to copy)
                        </h3>
                        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-2">
                            {PAT_SCOPES.map((s) => (
                                <button
                                    key={s.name}
                                    onClick={() => handleCopyScope(s.name)}
                                    className={`p-2.5 rounded-lg border text-left transition-all cursor-pointer ${
                                        copiedScope === s.name
                                            ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-400'
                                            : 'bg-black/40 border-white/10 hover:border-cyan-500/30 text-white'
                                    }`}
                                >
                                    <div className="flex items-center justify-between">
                                        <span className="font-mono text-xs font-semibold text-cyan-400">{s.name}</span>
                                        <span className="text-[10px] text-text-muted">{copiedScope === s.name ? 'Copied!' : 'Copy'}</span>
                                    </div>
                                    <div className="text-[10px] text-text-muted mt-1 truncate">{s.desc}</div>
                                </button>
                            ))}
                        </div>
                    </div>
                </div>

                {/* PAT Input Form */}
                <div className="glass-card-accent p-6 md:p-8 space-y-6 relative overflow-hidden border border-cyan-500/20">
                    <div className="flex items-center justify-between border-b border-white/10 pb-4">
                        <div className="flex items-center gap-3">
                            <div className="p-2 rounded-lg bg-cyan-500/10 text-cyan-400 border border-cyan-500/20">
                                <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                    <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
                                    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
                                </svg>
                            </div>
                            <div>
                                <h3 className="text-lg font-bold text-white">Enter Personal Access Token</h3>
                                <p className="text-xs text-text-muted">Encrypted securely with Fernet symmetric encryption before storing.</p>
                            </div>
                        </div>

                        {pat.trim() && (
                            <span
                                className={`text-xs px-2.5 py-1 rounded-full font-mono flex items-center gap-1.5 ${
                                    isPatFormatValid
                                        ? 'bg-emerald-500/15 text-emerald-400 border border-emerald-500/30'
                                        : 'bg-amber-500/15 text-amber-400 border border-amber-500/30'
                                }`}
                            >
                                <span className={`w-1.5 h-1.5 rounded-full ${isPatFormatValid ? 'bg-emerald-400' : 'bg-amber-400'}`} />
                                {isPatFormatValid ? 'Format Valid' : 'Invalid Prefix'}
                            </span>
                        )}
                    </div>

                    {error && (
                        <div className="p-3.5 rounded-lg text-xs bg-red-500/10 border border-red-500/30 text-red-400">
                            {error}
                        </div>
                    )}

                    <div className="space-y-2">
                        <label htmlFor="pat-input" className="block text-xs font-mono uppercase tracking-wider text-text-secondary">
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
                                className="w-full bg-[#050b14] border border-white/15 focus:border-cyan-400 rounded-lg px-4 py-3 text-sm font-mono text-white placeholder:text-text-muted/50 outline-none transition-all pr-12"
                                autoComplete="off"
                                disabled={loading}
                            />
                            <button
                                type="button"
                                onClick={() => setShowPat(!showPat)}
                                className="absolute right-3.5 top-1/2 -translate-y-1/2 text-text-muted hover:text-white transition-colors text-xs font-mono cursor-pointer"
                                tabIndex={-1}
                            >
                                {showPat ? 'Hide' : 'Show'}
                            </button>
                        </div>
                    </div>

                    <div className="flex flex-col sm:flex-row items-center justify-between gap-3 pt-2">
                        <button
                            type="button"
                            onClick={handleSkip}
                            disabled={loading}
                            className="w-full sm:w-auto px-4 py-2.5 rounded-lg text-xs font-semibold text-text-muted hover:text-white hover:bg-white/5 transition-all cursor-pointer"
                        >
                            Explore Dashboard (Read-Only)
                        </button>

                        <button
                            id="pat-submit-btn"
                            type="button"
                            disabled={!pat.trim() || loading}
                            onClick={handleSubmit}
                            className="cockpit-btn-orange px-5 py-2.5 text-xs font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-50"
                        >
                            {loading ? 'Validating Token...' : 'Validate & Connect PAT →'}
                        </button>
                    </div>
                </div>
            </main>

            {selectedImage && (
                <div
                    onClick={() => setSelectedImage(null)}
                    className="fixed inset-0 bg-black/85 backdrop-blur-md z-50 flex items-center justify-center p-4"
                >
                    <div className="relative max-w-4xl w-full bg-[#0a1120] border border-cyan-500/30 rounded-xl overflow-hidden p-2" onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-between px-4 py-2 border-b border-white/10">
                            <span className="text-xs font-mono text-cyan-400">GitHub Setup Screenshot Preview</span>
                            <button onClick={() => setSelectedImage(null)} className="text-text-muted hover:text-white p-1 cursor-pointer">
                                ✕
                            </button>
                        </div>
                        <img src={selectedImage} alt="Enlarged GitHub Setup Screenshot" className="w-full h-auto max-h-[80vh] object-contain rounded-b-lg" />
                    </div>
                </div>
            )}
        </div>
    );
}

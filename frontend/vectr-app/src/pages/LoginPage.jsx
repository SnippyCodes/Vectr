import { useState, useEffect } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { signInWithPopup, signInWithRedirect, getRedirectResult } from 'firebase/auth';
import { auth, oauthReady, clearOAuthSession, googleProvider, githubProvider } from '../config/firebaseConfig';
import { useAuth } from '../context/AuthContext';
import { authAPI, wakeServer } from '../services/api';
import { preloadAppPages } from '../lib/pages';
import { EXPERIENCE_LEVELS, ROUTES } from '../constants';
import { useToast } from '../components/Toast';
import FeaturesSection from '../components/FeaturesSection';
import { trackEvent } from '../lib/analytics';

function passwordStrength(pw) {
    if (!pw) return { score: 0, label: '' };
    let score = 0;
    if (pw.length >= 6) score += 1;
    if (pw.length >= 8) score += 1;
    if (/[A-Z]/.test(pw) && /[a-z]/.test(pw)) score += 1;
    if (/\d/.test(pw) || /[^A-Za-z0-9]/.test(pw)) score += 1;
    const labels = ['', 'Weak', 'Fair', 'Good', 'Strong password'];
    return { score, label: labels[score] };
}

function LevelGlyph({ level }) {
    const bars = level === 'Beginner' ? 1 : level === 'Intermediate' ? 2 : 3;
    return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            {bars >= 1 && <polyline points="7 17 12 12 17 17" />}
            {bars >= 2 && <polyline points="7 12 12 7 17 12" />}
            {bars >= 3 && <polyline points="7 7 12 2 17 7" />}
        </svg>
    );
}

export default function LoginPage() {
    const location = useLocation();
    const initialMode = new URLSearchParams(location.search).get('mode') === 'signup' ? 'signup' : 'login';
    const [mode, setMode] = useState(initialMode); // 'login' | 'signup' | 'forgot'
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [level, setLevel] = useState(EXPERIENCE_LEVELS[0].value);
    const [error, setError] = useState('');
    const [info, setInfo] = useState('');
    const [loading, setLoading] = useState(false);
    const [slow, setSlow] = useState(false);
    const [googleLoading, setGoogleLoading] = useState(false);
    const [githubLoading, setGithubLoading] = useState(false);
    const { login } = useAuth();
    const { showToast } = useToast();

    useEffect(() => {
        oauthReady.then(() => getRedirectResult(auth))
            .then(async (result) => {
                if (result?.user) {
                    const firebaseToken = await result.user.getIdToken().finally(clearOAuthSession);
                    const data = await authAPI.googleLogin(firebaseToken);
                    login({
                        email: data.email,
                        hasPat: data.has_pat,
                        authType: 'oauth',
                        token: data.access_token,
                        experienceLevel: data.experience_level,
                        isFounder: !!data.is_founder,
                    });
                    trackEvent('login_completed', { method: 'oauth_redirect', has_pat: data.has_pat });
                    showToast('Signed in successfully', 'success');
                }
            })
            .catch((err) => {
                setError(err?.message || 'OAuth redirect sign-in failed.');
            });
    }, [login, showToast]);

    const switchMode = (nextMode) => {
        setMode(nextMode);
        setError('');
        setInfo('');
    };

    const handleOAuthLogin = async (provider, authType, loadingSetter, label) => {
        setError('');
        setInfo('');
        loadingSetter(true);
        try {
            await oauthReady;
            const result = await signInWithPopup(auth, provider);
            const firebaseToken = await result.user.getIdToken().finally(clearOAuthSession);
            const data = await authAPI.googleLogin(firebaseToken);
            login({
                email: data.email,
                hasPat: data.has_pat,
                authType,
                token: data.access_token,
                experienceLevel: data.experience_level,
                isFounder: !!data.is_founder,
            });
            trackEvent('login_completed', { method: authType, has_pat: data.has_pat });
            showToast(`Signed in with ${label} successfully`, 'success');
        } catch (err) {
            if (err.code === 'auth/popup-blocked' || err.message?.includes('popup-blocked')) {
                try {
                    showToast('Popup blocked by browser. Redirecting to sign in...', 'info');
                    await signInWithRedirect(auth, provider);
                    return;
                } catch {
                    setError('Browser blocked the popup. Please allow popups or use Email/Password sign in.');
                }
            } else {
                setError(err.message || `${label} sign-in failed. Please try again.`);
            }
        } finally {
            loadingSetter(false);
        }
    };

    const handleEmailAuth = async (e) => {
        e.preventDefault();
        if (!email.trim() || !password.trim()) {
            setError('Please fill in all fields');
            return;
        }
        setError('');
        setInfo('');
        setLoading(true);
        try {
            if (mode === 'signup') {
                const data = await authAPI.emailSignup(email.trim(), password, level);
                login({
                    email: data.email,
                    hasPat: data.has_pat,
                    authType: 'email',
                    token: data.access_token,
                    experienceLevel: data.experience_level || level,
                    isFounder: !!data.is_founder,
                });
                trackEvent('signup_completed', { method: 'email', experience_level: level });
                showToast('Account created! Now set up your GitHub PAT.', 'success');
            } else {
                const data = await authAPI.emailLogin(email.trim(), password);
                login({
                    email: data.email,
                    hasPat: data.has_pat,
                    authType: 'email',
                    token: data.access_token,
                    experienceLevel: data.experience_level || 'Intermediate',
                    isFounder: !!data.is_founder,
                });
                trackEvent('login_completed', { method: 'email', has_pat: data.has_pat });
                showToast(data.has_pat ? 'Welcome back!' : 'Welcome back! Please connect your GitHub PAT.', 'success');
            }
        } catch (err) {
            setError(err.message || 'Authentication failed. Please check your credentials.');
        } finally {
            setLoading(false);
        }
    };

    const handleForgotSubmit = (e) => {
        e.preventDefault();
        setError('');
        if (!email.trim()) {
            setError('Enter the email linked to your Vectr account.');
            return;
        }
        setInfo('Email password resets are not configured on this server yet. If you signed up with GitHub or Google, sign in with that button directly.');
    };

    const anyLoading = loading || googleLoading || githubLoading;

    useEffect(() => { preloadAppPages(); }, []);

    // Explain a cold start instead of leaving a silent spinner. OAuth waits on the visitor, so skip it.
    useEffect(() => {
        if (!loading) return undefined;
        const timer = setTimeout(() => setSlow(true), 3000);
        return () => { clearTimeout(timer); setSlow(false); };
    }, [loading]);

    const strength = passwordStrength(password);

    return (
        <div className="login-page">
            {/* ─── Left Panel: Obsidian Cockpit Auth ────────────────── */}
            <div className="login-left">
                <div className="login-top-bar">
                    <Link to={ROUTES.HOME} className="vectr-wordmark" aria-label="Vectr home">
                        <img src="/figma/vectr-mark.svg" alt="" width="28" height="28" />
                        <span className="vectr-wordmark-text !text-[18px]">VECTR</span>
                    </Link>
                    <Link to={ROUTES.HOME} className="login-back-home">
                        ← Back to home
                    </Link>
                </div>

                <div className="login-left-inner" onFocusCapture={wakeServer}>
                    {mode === 'forgot' ? (
                        <>
                            <button type="button" className="login-inline-back" onClick={() => switchMode('login')}>
                                ← Back to sign in
                            </button>

                            <div className="login-mail-badge" aria-hidden="true">
                                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                                    <rect x="3" y="5" width="18" height="14" rx="2" />
                                    <polyline points="3 7 12 13 21 7" />
                                </svg>
                            </div>

                            <h1 className="login-heading">Reset your password</h1>
                            <p className="login-subtitle">
                                Enter the email linked to your Vectr account and we'll help you get back in.
                            </p>

                            {error && <div role="alert" className="login-error">{error}</div>}
                            {info && <div role="status" className="login-info-banner">{info}</div>}

                            <form onSubmit={handleForgotSubmit} className="login-form">
                                <div className="login-field">
                                    <label htmlFor="reset-email">Email</label>
                                    <input
                                        id="reset-email"
                                        type="email"
                                        value={email}
                                        onChange={(e) => setEmail(e.target.value)}
                                        placeholder="you@example.com"
                                        required
                                        autoComplete="email"
                                    />
                                </div>

                                <button type="submit" className="v-btn-primary w-full">
                                    Send reset link
                                </button>
                            </form>

                            <div className="login-oauth-note">
                                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="shrink-0 mt-0.5 text-text-muted" aria-hidden="true">
                                    <circle cx="12" cy="12" r="10" />
                                    <line x1="12" y1="16" x2="12" y2="12" />
                                    <line x1="12" y1="8" x2="12.01" y2="8" />
                                </svg>
                                <p>
                                    Signed up with GitHub or Google? There's no password to reset. Use the same button on the sign-in page.
                                </p>
                            </div>
                        </>
                    ) : (
                        <>
                            <h1 className="login-heading">
                                {mode === 'signup' ? 'Create your account' : 'Welcome back'}
                            </h1>
                            <p className="login-subtitle">
                                {mode === 'signup'
                                    ? 'Get three issue matches tailored to your experience in under a minute.'
                                    : 'Sign in to pick up your open source issues and Nova drafts.'}
                            </p>

                            {error && <div role="alert" className="login-error">{error}</div>}

                            <div className="login-social-row">
                                <button
                                    onClick={() => handleOAuthLogin(githubProvider, 'github', setGithubLoading, 'GitHub')}
                                    disabled={anyLoading}
                                    className="login-social-btn"
                                    type="button"
                                >
                                    {githubLoading ? (
                                        <span className="spinner" />
                                    ) : (
                                        <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
                                            <path d="M12 0C5.37 0 0 5.37 0 12c0 5.31 3.435 9.795 8.205 11.385.6.105.825-.255.825-.57 0-.285-.015-1.23-.015-2.235-3.015.555-3.795-.735-4.035-1.41-.135-.345-.72-1.41-1.23-1.695-.42-.225-1.02-.78-.015-.795.945-.015 1.62.87 1.845 1.23 1.08 1.815 2.805 1.305 3.495.99.105-.78.42-1.305.765-1.605-2.67-.3-5.46-1.335-5.46-5.925 0-1.305.465-2.385 1.23-3.225-.12-.3-.54-1.53.12-3.18 0 0 1.005-.315 3.3 1.23.96-.27 1.98-.405 3-.405s2.04.135 3 .405c2.295-1.56 3.3-1.23 3.3-1.23.66 1.65.24 2.88.12 3.18.765.84 1.23 1.905 1.23 3.225 0 4.605-2.805 5.625-5.475 5.925.435.375.81 1.095.81 2.22 0 1.605-.015 2.895-.015 3.3 0 .315.225.69.825.57A12.02 12.02 0 0024 12c0-6.63-5.37-12-12-12z" />
                                        </svg>
                                    )}
                                    <span>GitHub</span>
                                </button>

                                <button
                                    onClick={() => handleOAuthLogin(googleProvider, 'google', setGoogleLoading, 'Google')}
                                    disabled={anyLoading}
                                    className="login-social-btn"
                                    type="button"
                                >
                                    {googleLoading ? (
                                        <span className="spinner" />
                                    ) : (
                                        <svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true">
                                            <path fill="#EA4335" d="M12 5c1.6 0 3 .6 4.1 1.6l3.1-3.1C17.3 1.7 14.8 1 12 1 7.5 1 3.7 3.6 1.9 7.3l3.7 2.9C6.5 7.3 9 5 12 5z" />
                                            <path fill="#4285F4" d="M23.5 12.3c0-.8-.1-1.6-.2-2.3H12v4.5h6.5c-.3 1.5-1.1 2.8-2.4 3.7l3.7 2.9c2.2-2 3.7-5 3.7-8.8z" />
                                            <path fill="#FBBC05" d="M5.6 14.8c-.3-.8-.4-1.7-.4-2.8s.1-2 .4-2.8L1.9 6.3C.7 8.7 0 10.3 0 12s.7 3.3 1.9 5.7l3.7-2.9z" />
                                            <path fill="#34A853" d="M12 23c3.2 0 6-1.1 8-3l-3.7-2.9c-1.1.7-2.5 1.2-4.3 1.2-3 0-5.5-2.3-6.4-5.2L1.9 16C3.7 19.7 7.5 23 12 23z" />
                                        </svg>
                                    )}
                                    <span>Google</span>
                                </button>
                            </div>

                            <div className="login-divider">
                                <span className="login-divider-line" />
                                <span className="login-divider-text">
                                    {mode === 'signup' ? 'or sign up with email' : 'or sign in with email'}
                                </span>
                                <span className="login-divider-line" />
                            </div>

                            <form onSubmit={handleEmailAuth} className="login-form">
                                <div className="login-field">
                                    <label htmlFor="login-email">Email</label>
                                    <input
                                        id="login-email"
                                        type="email"
                                        value={email}
                                        onChange={(e) => setEmail(e.target.value)}
                                        placeholder="you@example.com"
                                        required
                                        autoComplete="email"
                                        disabled={anyLoading}
                                    />
                                </div>

                                <div className="login-field">
                                    <div className="flex items-center justify-between mb-1.5">
                                        <label htmlFor="login-password" className="!mb-0">Password</label>
                                        {mode === 'login' && (
                                            <button
                                                type="button"
                                                onClick={() => switchMode('forgot')}
                                                className="text-xs text-accent-blue hover:underline cursor-pointer bg-transparent border-none"
                                            >
                                                Forgot password?
                                            </button>
                                        )}
                                    </div>
                                    <input
                                        id="login-password"
                                        type="password"
                                        value={password}
                                        onChange={(e) => setPassword(e.target.value)}
                                        placeholder={mode === 'signup' ? 'At least 8 characters' : 'Enter your password'}
                                        required
                                        minLength={mode === 'signup' ? 8 : undefined}
                                        autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                                        disabled={anyLoading}
                                    />
                                    {mode === 'signup' && password.length > 0 && (
                                        <div className="login-strength">
                                            <div className="login-strength-bars" aria-hidden="true">
                                                {[1, 2, 3, 4].map((seg) => (
                                                    <span
                                                        key={seg}
                                                        className={seg <= strength.score ? `is-on level-${strength.score}` : ''}
                                                    />
                                                ))}
                                            </div>
                                            <span className={`login-strength-label level-${strength.score}`}>
                                                {strength.label}
                                            </span>
                                        </div>
                                    )}
                                </div>

                                {mode === 'signup' && (
                                    <fieldset className="login-field">
                                        <legend className="text-[13px] font-medium text-text-secondary mb-2">
                                            Experience level
                                        </legend>
                                        <div className="login-level-grid">
                                            {EXPERIENCE_LEVELS.map((l) => {
                                                const active = level === l.value;
                                                return (
                                                    <button
                                                        key={l.value}
                                                        type="button"
                                                        aria-pressed={active}
                                                        onClick={() => setLevel(l.value)}
                                                        disabled={anyLoading}
                                                        className={`login-level-card${active ? ' is-selected' : ''}`}
                                                    >
                                                        <span className="login-level-glyph">
                                                            <LevelGlyph level={l.value} />
                                                        </span>
                                                        <span className="login-level-title">{l.label}</span>
                                                        <span className="login-level-desc">
                                                            {l.value === 'Beginner' ? 'New to OSS' : l.value === 'Intermediate' ? 'A few PRs' : 'Large codebases'}
                                                        </span>
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    </fieldset>
                                )}

                                <button type="submit" disabled={anyLoading} className="v-btn-primary w-full mt-1" id="auth-submit-btn">
                                    {loading ? (
                                        <>
                                            <span className="spinner" /> Please wait...
                                        </>
                                    ) : mode === 'signup' ? (
                                        'Create account'
                                    ) : (
                                        'Sign in'
                                    )}
                                </button>
                                {slow && (
                                    <p className="text-xs text-text-secondary mt-2" role="status">
                                        Starting the server. This can take up to 15 seconds after a quiet period.
                                    </p>
                                )}
                            </form>

                            {mode === 'signup' && (
                                <p className="login-legal">
                                    By creating an account you agree to Vectr&apos;s{' '}
                                    <Link to={ROUTES.TERMS} className="underline hover:text-text-primary">Terms</Link>,{' '}
                                    <Link to={ROUTES.PRIVACY} className="underline hover:text-text-primary">Privacy Policy</Link>, and{' '}
                                    <Link to={ROUTES.COOKIES} className="underline hover:text-text-primary">Cookie Policy</Link>.
                                </p>
                            )}

                            <div className="login-toggle">
                                {mode === 'signup' ? (
                                    <p>
                                        Already have an account?{' '}
                                        <button type="button" onClick={() => switchMode('login')}>
                                            Sign in
                                        </button>
                                    </p>
                                ) : (
                                    <p>
                                        Don't have an account?{' '}
                                        <button type="button" onClick={() => switchMode('signup')}>
                                            Create account
                                        </button>
                                    </p>
                                )}
                            </div>
                        </>
                    )}
                </div>

                <footer className="login-footer">
                    <span>© 2026 Vectr</span>
                    <span className="flex items-center gap-2">
                        <Link to={ROUTES.PRIVACY} className="hover:text-text-primary">Privacy</Link>
                        <span>·</span>
                        <Link to={ROUTES.TERMS} className="hover:text-text-primary">Terms</Link>
                        <span>·</span>
                        <Link to={ROUTES.COOKIES} className="hover:text-text-primary">Cookies</Link>
                        <span>·</span>
                        <Link to={ROUTES.REFUNDS} className="hover:text-text-primary">Refunds</Link>
                    </span>
                </footer>
            </div>

            {/* ─── Right Panel: Original FeaturesSection fitted to single screen ─── */}
            <FeaturesSection />
        </div>
    );
}

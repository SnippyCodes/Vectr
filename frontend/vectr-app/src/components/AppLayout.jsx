import { useState, useRef, useEffect } from 'react';
import { Link, NavLink, Outlet, useNavigate, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ROUTES } from '../constants';

/**
 * Obsidian Cockpit top navigation shell matching the Figma design system.
 * Pages like Login and PAT use their own full-screen layout.
 */
export default function AppLayout() {
    const { user, logout } = useAuth();
    const navigate = useNavigate();
    const location = useLocation();
    const [menuOpen, setMenuOpen] = useState(false);
    const [notifOpen, setNotifOpen] = useState(false);
    const [mobileOpen, setMobileOpen] = useState(false);
    const menuRef = useRef(null);
    const notifRef = useRef(null);

    const displayName = user?.githubUsername || user?.email?.split('@')[0] || 'Contributor';
    const experienceLevel = user?.experienceLevel || 'Beginner';
    const initial = displayName.charAt(0).toUpperCase();

    const isStudioRoute = location.pathname.startsWith('/issue/') || location.pathname.startsWith('/draft-pr/');

    useEffect(() => {
        const handleOutside = (e) => {
            if (menuRef.current && !menuRef.current.contains(e.target)) setMenuOpen(false);
            if (notifRef.current && !notifRef.current.contains(e.target)) setNotifOpen(false);
        };
        document.addEventListener('mousedown', handleOutside);
        return () => document.removeEventListener('mousedown', handleOutside);
    }, []);

    const closeAllMenus = () => {
        setMobileOpen(false);
        setMenuOpen(false);
        setNotifOpen(false);
    };

    const handleLogout = () => {
        closeAllMenus();
        logout();
        navigate(ROUTES.LOGIN);
    };

    const navItems = [
        { to: ROUTES.DASHBOARD, label: 'Dashboard' },
        { to: ROUTES.CONTRIBUTE, label: 'Find issues', forceActive: isStudioRoute },
        { to: ROUTES.PROGRAMS, label: 'Programs' },
        { to: ROUTES.PAT, label: 'GitHub token' },
        { to: ROUTES.PRICING, label: 'Pricing' },
        { to: ROUTES.SETTINGS, label: 'Settings' },
        ...(user?.isFounder ? [{ to: ROUTES.GROWTH, label: 'Growth' }] : []),
    ];

    return (
        <div className="app-layout">
            <header className="vectr-topnav">
                <div className="vectr-topnav-inner">
                    <Link to={ROUTES.DASHBOARD} className="vectr-wordmark" aria-label="Vectr dashboard">
                        <img src="/figma/vectr-mark.svg" alt="" width="30" height="30" />
                        <span className="vectr-wordmark-text">VECTR</span>
                    </Link>

                    <nav className="vectr-topnav-links" aria-label="Workspace">
                        {navItems.map(({ to, label, forceActive }) => (
                            <NavLink
                                key={to}
                                to={to}
                                onClick={closeAllMenus}
                                className={({ isActive }) =>
                                    `vectr-topnav-link${isActive || forceActive ? ' is-active' : ''}`
                                }
                            >
                                {label}
                            </NavLink>
                        ))}
                    </nav>

                    <div className="vectr-topnav-right">
                        <div className="relative" ref={notifRef}>
                            <button
                                type="button"
                                className="vectr-icon-btn"
                                aria-label="Notifications"
                                aria-expanded={notifOpen}
                                onClick={() => { setNotifOpen(v => !v); setMenuOpen(false); }}
                            >
                                <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round">
                                    <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
                                    <path d="M13.73 21a2 2 0 0 1-3.46 0" />
                                </svg>
                                {!user?.hasPat && (
                                    <span className="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-amber-400" />
                                )}
                            </button>

                            {notifOpen && (
                                <div className="absolute right-0 mt-2 w-72 v-card p-4 shadow-2xl z-50">
                                    <div className="text-xs font-mono uppercase tracking-wider text-text-muted mb-2">Status</div>
                                    <p className="text-sm text-text-primary font-medium">
                                        {user?.hasPat ? 'GitHub token connected' : 'GitHub token needed'}
                                    </p>
                                    <p className="text-xs text-text-secondary mt-1">
                                        {user?.hasPat
                                            ? 'You can browse repositories, analyze issues, and draft pull requests.'
                                            : 'Connect your personal access token to track contributions and open PRs.'}
                                    </p>
                                    {!user?.hasPat && (
                                        <Link to={ROUTES.PAT} onClick={closeAllMenus} className="v-btn-primary v-btn-sm mt-3 w-full">
                                            Connect token
                                        </Link>
                                    )}
                                </div>
                            )}
                        </div>

                        <span className="vectr-nav-divider" aria-hidden="true" />

                        <div className="relative" ref={menuRef}>
                            <button
                                type="button"
                                className="flex items-center gap-3 cursor-pointer rounded-lg px-1.5 py-1 hover:bg-white/[0.04] transition-colors"
                                aria-expanded={menuOpen}
                                aria-haspopup="menu"
                                onClick={() => { setMenuOpen(v => !v); setNotifOpen(false); }}
                            >
                                <span className="vectr-avatar" aria-hidden="true">{initial}</span>
                                <span className="vectr-account-meta text-left leading-tight">
                                    <span className="block text-[13px] font-semibold text-text-primary max-w-[160px] truncate">{displayName}</span>
                                    <span className="block text-[11px] text-text-muted">{experienceLevel} contributor</span>
                                </span>
                                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="text-text-muted shrink-0">
                                    <path d="M6 9l6 6 6-6" />
                                </svg>
                            </button>

                            {menuOpen && (
                                <div role="menu" className="absolute right-0 mt-2 w-56 v-card p-1.5 shadow-2xl z-50">
                                    <div className="px-3 py-2 border-b border-border-default mb-1">
                                        <div className="text-xs font-semibold text-text-primary truncate">{displayName}</div>
                                        <div className="text-[11px] font-mono text-text-muted truncate">{user?.email}</div>
                                    </div>
                                    <Link role="menuitem" to={ROUTES.PAT} onClick={closeAllMenus} className="block px-3 py-2 rounded-md text-sm text-text-secondary hover:text-text-primary hover:bg-bg-well">
                                        GitHub token
                                    </Link>
                                    <Link role="menuitem" to={ROUTES.SETTINGS} onClick={closeAllMenus} className="block px-3 py-2 rounded-md text-sm text-text-secondary hover:text-text-primary hover:bg-bg-well">
                                        Settings
                                    </Link>
                                    <button
                                        role="menuitem"
                                        type="button"
                                        onClick={handleLogout}
                                        className="w-full text-left px-3 py-2 rounded-md text-sm text-red-400 hover:bg-red-500/10 cursor-pointer"
                                    >
                                        Sign out
                                    </button>
                                </div>
                            )}
                        </div>

                        <button
                            type="button"
                            className="vectr-icon-btn vectr-mobile-toggle"
                            aria-label="Toggle navigation"
                            aria-expanded={mobileOpen}
                            onClick={() => setMobileOpen(v => !v)}
                        >
                            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                {mobileOpen ? (
                                    <><line x1="18" y1="6" x2="6" y2="18" /><line x1="6" y1="6" x2="18" y2="18" /></>
                                ) : (
                                    <><line x1="4" y1="7" x2="20" y2="7" /><line x1="4" y1="12" x2="20" y2="12" /><line x1="4" y1="17" x2="20" y2="17" /></>
                                )}
                            </svg>
                        </button>
                    </div>
                </div>

                {mobileOpen && (
                    <nav aria-label="Mobile workspace" className="bg-bg-shell border-t border-border-default px-5 py-3 flex flex-col gap-1">
                        {navItems.map(({ to, label, forceActive }) => (
                            <NavLink
                                key={to}
                                to={to}
                                onClick={closeAllMenus}
                                className={({ isActive }) =>
                                    `px-3 py-2.5 rounded-lg text-sm font-medium ${
                                        isActive || forceActive
                                            ? 'bg-bg-well text-accent-blue font-semibold'
                                            : 'text-text-primary hover:bg-bg-well'
                                    }`
                                }
                            >
                                {label}
                            </NavLink>
                        ))}
                    </nav>
                )}
            </header>

            <main className="app-main">
                <Outlet />
            </main>
        </div>
    );
}

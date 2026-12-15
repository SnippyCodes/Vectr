import { createContext, useContext, useState, useEffect, useCallback } from 'react';
import { clearCredentials, setSessionToken } from '../services/session';
import { clearOAuthSession } from '../config/firebaseConfig';
import { identifyUser, resetAnalytics } from '../lib/analytics';

const AuthContext = createContext(null);
const LOGOUT_SIGNAL = 'vectr_logout';

export function AuthProvider({ children }) {
    const [user, setUser] = useState(null);

    const endSession = useCallback(() => {
        clearCredentials();
        void clearOAuthSession().catch(() => console.warn('Firebase sign-out failed.'));
        setUser(null);
        resetAnalytics();
    }, []);

    useEffect(() => {
        const handleStorage = (event) => {
            if (event.key === LOGOUT_SIGNAL && event.newValue) endSession();
        };
        window.addEventListener('storage', handleStorage);
        window.addEventListener('vectr-session-expired', endSession);
        return () => {
            window.removeEventListener('storage', handleStorage);
            window.removeEventListener('vectr-session-expired', endSession);
        };
    }, [endSession]);

    const login = useCallback((userData) => {
        if (!userData.token) throw new Error('Sign-in did not return a session token.');
        setSessionToken(userData.token);
        identifyUser(userData.email, { experienceLevel: userData.experienceLevel || 'Intermediate' });
        setUser({
            email: userData.email,
            hasPat: userData.hasPat || false,
            authType: userData.authType || 'email',
            githubUsername: userData.githubUsername || null,
            experienceLevel: userData.experienceLevel || 'Intermediate',
            isFounder: !!userData.isFounder,
            loginAt: new Date().toISOString(),
        });
    }, []);

    const logout = useCallback(() => {
        endSession();
        try {
            localStorage.setItem(LOGOUT_SIGNAL, crypto.randomUUID());
            localStorage.removeItem(LOGOUT_SIGNAL);
        } catch {
            // The current tab has already signed out.
        }
    }, [endSession]);

    const updateUser = useCallback((updates) => {
        setUser(prev => prev ? { ...prev, ...updates } : null);
    }, []);

    const value = {
        user,
        isAuthenticated: !!user,
        login,
        logout,
        updateUser,
    };

    return (
        <AuthContext.Provider value={value}>
            {children}
        </AuthContext.Provider>
    );
}

export function useAuth() {
    const context = useContext(AuthContext);
    if (!context) throw new Error('useAuth must be used within an AuthProvider');
    return context;
}

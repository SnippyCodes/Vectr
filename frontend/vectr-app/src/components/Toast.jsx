import { redactCredentials } from "../services/aiInputs";
import { useEffect, useState, useCallback, createContext, useContext } from 'react';

/**
 * Lightweight toast/notification system.
 * Usage: const { showToast } = useToast();
 *        showToast('Operation successful', 'success');
 */
const ToastContext = createContext(null);

export function ToastProvider({ children }) {
    const [toast, setToast] = useState(null);
    const [paused, setPaused] = useState(false);
    const showToast = useCallback((message, type = 'info') => {
        setToast({ message: redactCredentials(String(message)), type });
    }, []);

    useEffect(() => {
        if (!toast || paused) return;
        const timer = setTimeout(() => setToast(null), toast.type === 'error' ? 10000 : 5000);
        return () => clearTimeout(timer);
    }, [toast, paused]);

    const colors = { success: '#86efac', warning: '#fde047', error: '#fca5a5', info: '#7dd3fc' };
    return (
        <ToastContext.Provider value={{ showToast }}>
            {children}
            {toast && (
                <div className="fixed top-4 left-1/2 -translate-x-1/2 z-[100] flex items-center gap-3 max-w-[92vw] w-max rounded-xl border border-zinc-700 bg-zinc-900 px-4 py-2 text-sm shadow-xl"
                    style={{ color: colors[toast.type] || colors.info }}
                    onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)}
                    onFocus={() => setPaused(true)} onBlur={() => setPaused(false)}>
                    <span className="max-w-sm [overflow-wrap:anywhere]" role={toast.type === 'error' ? 'alert' : 'status'}>
                        {toast.message}
                    </span>
                    <button type="button" aria-label="Dismiss notification" className="text-xl size-8 shrink-0"
                        onClick={() => { setToast(null); setPaused(false); }}>×</button>
                </div>
            )}
        </ToastContext.Provider>
    );
}

export function useToast() {
    const context = useContext(ToastContext);
    if (!context) throw new Error('useToast must be used within a ToastProvider');
    return context;
}

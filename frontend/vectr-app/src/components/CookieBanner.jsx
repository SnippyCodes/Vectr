import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ROUTES } from '../constants';
import { getCookieConsent, setCookieConsent } from '../lib/analytics';

export default function CookieBanner() {
    const [consent, setConsent] = useState(() => getCookieConsent());

    if (consent) return null;

    const choose = (value) => {
        setCookieConsent(value);
        setConsent(value);
    };

    return (
        <aside
            aria-label="Cookie preferences"
            className="sticky bottom-0 inset-x-0 z-50 border-t border-[#263041] bg-bg-shell/95 backdrop-blur"
        >
            <div className="max-w-6xl mx-auto px-5 md:px-10 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <p className="text-xs text-text-secondary leading-relaxed">
                    Vectr uses essential storage for sign-in and optional analytics to improve onboarding. No ad trackers. See our{' '}
                    <Link to={ROUTES.COOKIES} className="text-accent-blue hover:underline">Cookie Policy</Link>{' '}
                    and{' '}
                    <Link to={ROUTES.PRIVACY} className="text-accent-blue hover:underline">Privacy Policy</Link>.
                </p>
                <div className="flex items-center gap-2 shrink-0">
                    <button type="button" onClick={() => choose('essential')} className="v-btn-secondary v-btn-sm">
                        Essential only
                    </button>
                    <button type="button" onClick={() => choose('accepted')} className="v-btn-primary v-btn-sm">
                        Accept
                    </button>
                </div>
            </div>
        </aside>
    );
}

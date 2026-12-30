import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ROUTES } from '../constants';

const DOCS = {
    [ROUTES.TERMS]: {
        title: 'Terms of Service',
        eyebrow: '~/ LEGAL · TERMS',
        updated: 'December 29, 2026',
        sections: [
            {
                heading: '1. Service overview',
                body: 'Vectr (vectropensource.me) helps developers discover open-source issues, plan fixes with AI assistance, and draft pull requests. Community Free remains free forever when you bring your own API key (BYOK).',
            },
            {
                heading: '2. Accounts, GitHub tokens, and BYOK keys',
                body: 'You are responsible for keeping your login credentials, GitHub Personal Access Token (PAT), and any third-party AI provider API keys secure. Only connect repositories you are authorized to access and comply with each repository’s license and contribution guidelines.',
            },
            {
                heading: '3. Paid plans & prepaid passes',
                body: 'Vectr Pro passes (30-day or 1-year) include 250 managed Nova mentor runs per calendar month with zero surprise auto-renewals. Prices are displayed in INR (₹) for visitors in India and USD ($) elsewhere. Payments are processed by Razorpay.',
            },
            {
                heading: '4. Sponsored repository slots',
                body: 'Sponsored listings run for 30 days from verified payment and are clearly labeled "Sponsored" on Find issues. Vectr reserves the right to hide listings that contain malicious code, spam, illegal content, or deceptive claims.',
            },
            {
                heading: '5. Acceptable use',
                body: 'Do not abuse rate limits, attempt unauthorized access to other accounts, submit automated spam pull requests to open-source maintainers, or probe Vectr’s billing and security controls.',
            },
            {
                heading: '6. Availability & limitation of liability',
                body: 'Vectr is provided "as is" without warranties of uninterrupted uptime or PR acceptance by third-party maintainers. To the maximum extent permitted by law, Vectr’s total liability for any claim relating to paid services is limited to the amount you paid in the preceding 30 days.',
            },
            {
                heading: '7. Governing law & contact',
                body: 'These terms are governed by the laws of India. Questions or notices can be sent to support@vectropensource.me.',
            },
        ],
    },
    [ROUTES.PRIVACY]: {
        title: 'Privacy Policy',
        eyebrow: '~/ LEGAL · PRIVACY',
        updated: 'December 29, 2026',
        sections: [
            {
                heading: '1. Data we collect',
                body: 'When you sign in, we store your email address, profile preferences (experience level, preferred languages), saved contribution progress, and optionally an encrypted GitHub PAT so Vectr can fetch issues and draft pull requests for you.',
            },
            {
                heading: '2. AI keys (BYOK) & prompts',
                body: 'If you supply your own Groq, OpenRouter, Gemini, or other AI key, it stays in your browser or is forwarded transiently solely to fulfill your request. Managed Pro requests use Vectr’s server-side AI credentials and count toward your monthly quota.',
            },
            {
                heading: '3. Payment information',
                body: 'Vectr does not collect or store card numbers, UPI PINs, or bank details. All payments are processed directly by Razorpay under Razorpay’s PCI-DSS compliant privacy and security policies. We store only order/payment IDs, plan key, status, and expiration date.',
            },
            {
                heading: '4. Region detection & analytics',
                body: 'Standard proxy country headers (or browser timezone locally) are used solely to show INR or USD pricing automatically. Basic privacy-friendly product analytics run only in line with your cookie preferences (no third-party advertising trackers or session recordings).',
            },
            {
                heading: '5. Your rights & deletion',
                body: 'You can revoke your GitHub PAT or clear local keys anytime from Settings. To request account export or full deletion of your data, email support@vectropensource.me from your registered address.',
            },
        ],
    },
    [ROUTES.COOKIES]: {
        title: 'Cookie Policy',
        eyebrow: '~/ LEGAL · COOKIES',
        updated: 'December 29, 2026',
        sections: [
            {
                heading: '1. Essential storage (always on)',
                body: 'Vectr uses browser localStorage and sessionStorage strictly to keep you signed in, preserve your theme and onboarding progress, store your cookie consent choice, and temporarily remember your selected repository during sign-in.',
            },
            {
                heading: '2. Optional analytics',
                body: 'When accepted, privacy-focused analytics help us measure onboarding completion and fix drop-offs (for example, visit → signup → PAT connected). Session recording and advertising cookies are disabled.',
            },
            {
                heading: '3. Managing your preferences',
                body: 'You can choose "Essential only" in the cookie banner, clear site data in your browser settings at any time, or reopen the consent prompt by clearing the vectr_cookie_consent key in localStorage.',
            },
        ],
    },
    [ROUTES.REFUNDS]: {
        title: 'Refund & Cancellation Policy',
        eyebrow: '~/ LEGAL · REFUNDS',
        updated: 'December 29, 2026',
        sections: [
            {
                heading: '1. No auto-renewal cancellations needed',
                body: 'Vectr Pro 30-day and 1-year passes are one-time prepaid passes—they do not auto-renew. Simply stop renewing if you no longer need managed Nova credits; your account falls back cleanly to Community Free (BYOK).',
            },
            {
                heading: '2. 7-day refund window',
                body: 'If you purchased a Vectr Pro pass by mistake, experienced a duplicate charge, or used fewer than 5 managed Nova runs within 7 days of purchase, email support@vectropensource.me with your Razorpay Payment ID for a full refund.',
            },
            {
                heading: '3. Sponsored repository slots',
                body: 'If a sponsored repository listing cannot run or is removed by Vectr for moderation reasons before going live, a full refund is issued. Once active and displayed, partial refunds are handled on a pro-rated basis for technical outages caused by Vectr.',
            },
            {
                heading: '4. Processing time',
                body: 'Approved refunds are initiated through Razorpay back to the original payment method (UPI, card, or bank) and typically settle within 5–7 business days.',
            },
        ],
    },
};

const TABS = [
    { path: ROUTES.TERMS, label: 'Terms' },
    { path: ROUTES.PRIVACY, label: 'Privacy' },
    { path: ROUTES.COOKIES, label: 'Cookies' },
    { path: ROUTES.REFUNDS, label: 'Refunds' },
];

export default function LegalPage() {
    const { pathname } = useLocation();
    const { isAuthenticated } = useAuth();
    const doc = DOCS[pathname] || DOCS[ROUTES.TERMS];

    return (
        <div className="min-h-screen bg-bg-canvas text-text-primary flex flex-col">
            <header className="border-b border-[#202835] bg-bg-shell">
                <div className="max-w-4xl mx-auto h-[74px] px-5 md:px-10 flex items-center justify-between gap-4">
                    <Link to={ROUTES.HOME} className="vectr-wordmark">
                        <img src="/figma/vectr-mark.svg" alt="" width="28" height="28" />
                        <span className="vectr-wordmark-text !text-[18px]">VECTR</span>
                    </Link>
                    <div className="flex items-center gap-3">
                        <Link to={ROUTES.PRICING} className="text-xs font-mono text-text-muted hover:text-text-primary transition-colors">
                            Pricing
                        </Link>
                        <Link to={isAuthenticated ? ROUTES.DASHBOARD : ROUTES.LOGIN} className="v-btn-secondary v-btn-sm">
                            {isAuthenticated ? 'Dashboard' : 'Sign in'}
                        </Link>
                    </div>
                </div>
            </header>

            <main className="max-w-4xl w-full mx-auto px-5 md:px-10 py-12 flex-1 space-y-8">
                <div className="space-y-4">
                    <p className="v-eyebrow">{doc.eyebrow}</p>
                    <h1 className="text-3xl md:text-4xl font-bold tracking-[-0.03em]">{doc.title}</h1>
                    <p className="text-xs font-mono text-text-muted">Last updated: {doc.updated} · vectropensource.me</p>

                    <nav className="inline-flex flex-wrap gap-1 rounded-lg border border-[#263041] bg-bg-shell p-1" aria-label="Legal documents">
                        {TABS.map((tab) => (
                            <Link
                                key={tab.path}
                                to={tab.path}
                                className={`px-3 py-1.5 rounded-md font-mono text-xs transition-colors ${
                                    pathname === tab.path
                                        ? 'bg-bg-well text-text-primary font-semibold'
                                        : 'text-text-muted hover:text-text-primary'
                                }`}
                            >
                                {tab.label}
                            </Link>
                        ))}
                    </nav>
                </div>

                <div className="v-card p-6 md:p-8 space-y-6">
                    {doc.sections.map((section) => (
                        <section key={section.heading} className="space-y-2">
                            <h2 className="text-base font-semibold text-text-primary">{section.heading}</h2>
                            <p className="text-sm text-text-secondary leading-relaxed">{section.body}</p>
                        </section>
                    ))}
                </div>
            </main>

            <footer className="border-t border-[#1e2633] py-6">
                <div className="max-w-4xl mx-auto px-5 md:px-10 flex flex-wrap items-center justify-between gap-4 text-xs text-text-muted">
                    <span>© 2026 Vectr · support@vectropensource.me</span>
                    <div className="flex flex-wrap items-center gap-4">
                        <Link to={ROUTES.TERMS} className="hover:text-text-primary transition-colors">Terms</Link>
                        <Link to={ROUTES.PRIVACY} className="hover:text-text-primary transition-colors">Privacy</Link>
                        <Link to={ROUTES.COOKIES} className="hover:text-text-primary transition-colors">Cookies</Link>
                        <Link to={ROUTES.REFUNDS} className="hover:text-text-primary transition-colors">Refunds</Link>
                    </div>
                </div>
            </footer>
        </div>
    );
}

import { useState, useEffect } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { billingAPI } from '../services/api';
import { ROUTES } from '../constants';
import { useToast } from '../components/Toast';
import { isValidRepoSlug, trackEvent } from '../lib/analytics';

function detectDefaultCurrency() {
    try {
        const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || '';
        return tz === 'Asia/Kolkata' || tz === 'Asia/Calcutta' ? 'INR' : 'USD';
    } catch {
        return 'USD';
    }
}

function loadRazorpayScript() {
    if (window.Razorpay) return Promise.resolve(true);
    return new Promise((resolve) => {
        const script = document.createElement('script');
        script.src = 'https://checkout.razorpay.com/v1/checkout.js';
        script.async = true;
        script.onload = () => resolve(true);
        script.onerror = () => resolve(false);
        document.body.appendChild(script);
    });
}

export default function PricingPage() {
    const { isAuthenticated } = useAuth();
    const navigate = useNavigate();
    const { showToast } = useToast();

    const [currency, setCurrency] = useState(detectDefaultCurrency);
    const [yearly, setYearly] = useState(false);
    const [billingEnabled, setBillingEnabled] = useState(true);
    const [busyKey, setBusyKey] = useState('');
    const [sponsorRepo, setSponsorRepo] = useState('');
    const [sponsorTagline, setSponsorTagline] = useState('');

    useEffect(() => {
        billingAPI.plans()
            .then((data) => {
                setBillingEnabled(Boolean(data.billing_enabled));
                const resolvedCurrency = data.default_currency === 'INR' || data.default_currency === 'USD'
                    ? data.default_currency
                    : currency;
                if (resolvedCurrency !== currency) setCurrency(resolvedCurrency);
                trackEvent('pricing_viewed', {
                    currency: resolvedCurrency,
                    country: data.detected_country || 'local',
                    provider: 'razorpay',
                });
            })
            .catch(() => {
                setBillingEnabled(false);
                trackEvent('pricing_viewed', { currency, country: 'local', provider: 'razorpay' });
            });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);

    const proPlanKey = currency === 'INR'
        ? (yearly ? 'pro_1y_inr' : 'pro_30d_inr')
        : (yearly ? 'pro_1y_usd' : 'pro_30d_usd');
    const supporterPlanKey = currency === 'INR' ? 'supporter_inr' : 'supporter_usd';

    const proPrice = currency === 'INR'
        ? (yearly ? '₹2,199' : '₹249')
        : (yearly ? '$79' : '$9');
    const supporterPrice = currency === 'INR' ? '₹419' : '$5';
    const proPeriod = yearly ? '1-year prepaid pass' : '30-day prepaid pass';

    const openRazorpay = async (order, keyTag) => {
        const loaded = await loadRazorpayScript();
        if (!loaded || !window.Razorpay) {
            showToast('Could not load Razorpay Checkout. Check your network and retry.', 'error');
            setBusyKey('');
            return;
        }
        const rzp = new window.Razorpay({
            key: order.key_id,
            amount: order.amount,
            currency: order.currency,
            order_id: order.order_id,
            name: 'Vectr',
            description: order.label,
            prefill: { email: order.prefill_email },
            theme: { color: '#579dff' },
            handler: async (response) => {
                try {
                    await billingAPI.verify({
                        razorpay_order_id: response.razorpay_order_id,
                        razorpay_payment_id: response.razorpay_payment_id,
                        razorpay_signature: response.razorpay_signature,
                    });
                    trackEvent('payment_verified', { plan_key: order.plan_key, provider: 'razorpay' });
                    showToast('Payment verified! Your plan is now active.', 'success');
                    navigate(`${ROUTES.SETTINGS}?billing=success`);
                } catch (err) {
                    showToast(err.message || 'Verification pending — refresh Settings in a few seconds.', 'warning');
                } finally {
                    setBusyKey('');
                }
            },
            modal: {
                ondismiss: () => setBusyKey(''),
            },
        });
        rzp.on('payment.failed', (resp) => {
            showToast(resp?.error?.description || 'Payment failed. Please try another method.', 'error');
            setBusyKey('');
        });
        rzp.open();
        trackEvent('razorpay_modal_opened', { plan_key: keyTag });
    };

    const startCheckout = async (planKey) => {
        if (!isAuthenticated) {
            navigate(`${ROUTES.LOGIN}?mode=signup&next=${encodeURIComponent(ROUTES.PRICING)}`);
            return;
        }
        setBusyKey(planKey);
        try {
            const order = await billingAPI.createOrder(planKey);
            await openRazorpay(order, planKey);
        } catch (err) {
            showToast(err.message || 'Could not start Razorpay checkout.', 'error');
            setBusyKey('');
        }
    };

    const startSponsorCheckout = async (e) => {
        e.preventDefault();
        if (!isAuthenticated) {
            navigate(`${ROUTES.LOGIN}?mode=signup&next=${encodeURIComponent(ROUTES.PRICING)}`);
            return;
        }
        if (!isValidRepoSlug(sponsorRepo.trim())) {
            showToast('Enter a valid repository slug in owner/repo format.', 'warning');
            return;
        }
        setBusyKey('sponsor');
        try {
            const order = await billingAPI.createSponsoredOrder(sponsorRepo.trim(), sponsorTagline.trim());
            await openRazorpay(order, 'sponsor_30d_usd');
        } catch (err) {
            showToast(err.message || 'Could not start sponsor checkout.', 'error');
            setBusyKey('');
        }
    };

    return (
        <div className="min-h-screen bg-bg-canvas text-text-primary flex flex-col">
            <header className="border-b border-[#202835] bg-bg-shell">
                <div className="max-w-6xl mx-auto h-[74px] px-5 md:px-10 flex items-center justify-between gap-4">
                    <Link to={ROUTES.HOME} className="vectr-wordmark">
                        <img src="/figma/vectr-mark.svg" alt="" width="28" height="28" />
                        <span className="vectr-wordmark-text !text-[18px]">VECTR</span>
                    </Link>
                    <Link to={isAuthenticated ? ROUTES.DASHBOARD : `${ROUTES.LOGIN}?next=${encodeURIComponent(ROUTES.PRICING)}`} className="v-btn-secondary v-btn-sm">
                        {isAuthenticated ? 'Dashboard' : 'Sign in'}
                    </Link>
                </div>
            </header>

            <main className="max-w-6xl w-full mx-auto px-5 md:px-10 py-14 flex-1 space-y-12">
                <div className="flex flex-col md:flex-row md:items-end justify-between gap-6">
                    <div className="max-w-2xl">
                        <p className="v-eyebrow">~/ PRICING · POWERED BY RAZORPAY</p>
                        <h1 className="mt-3 text-[clamp(34px,4vw,52px)] font-bold tracking-[-0.035em] leading-[1.06]">
                            Free for the community.
                            <span className="block text-accent-blue">Paid for zero-setup speed.</span>
                        </h1>
                        <p className="mt-4 text-base text-text-secondary leading-relaxed">
                            {currency === 'INR'
                                ? 'Bring your own free Groq, OpenRouter, or Gemini key and use Vectr at ₹0 forever—or pick a prepaid Pro pass via UPI, RuPay, or Cards.'
                                : 'Bring your own free Groq, OpenRouter, or Gemini key and use Vectr at $0 forever—or pick a prepaid Pro pass with Visa, Mastercard, or Amex.'}
                        </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-3 shrink-0">
                        <span className="px-3 py-2 rounded-lg border border-[#263041] bg-bg-shell font-mono text-xs text-text-muted">
                            {currency === 'INR' ? 'Region: India (INR ₹)' : 'Region: Global (USD $)'}
                        </span>
                        <button
                            type="button"
                            aria-pressed={yearly}
                            onClick={() => setYearly((v) => !v)}
                            className={`px-3.5 py-2 rounded-lg border font-mono text-xs cursor-pointer transition-colors ${
                                yearly ? 'border-[#579dff] bg-bg-well text-accent-blue' : 'border-[#263041] bg-bg-shell text-text-secondary'
                            }`}
                        >
                            {yearly ? '1-Year (save ~25%)' : '30-Day Pass'}
                        </button>
                    </div>
                </div>

                {!billingEnabled && (
                    <div className="p-4 rounded-xl bg-bg-card border border-[#283244] text-sm text-text-secondary">
                        Razorpay checkout is not turned on yet for this environment. Community Free (BYOK) works fully today.
                    </div>
                )}

                <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                    <section className="v-card p-7 flex flex-col gap-5">
                        <div>
                            <p className="font-mono text-xs uppercase tracking-[0.08em] text-text-muted">Community</p>
                            <h2 className="text-2xl font-bold mt-2">{currency === 'INR' ? '₹0' : '$0'}</h2>
                            <p className="text-xs text-text-muted mt-1">Forever · BYOK</p>
                        </div>
                        <ul className="space-y-2.5 text-sm text-text-secondary flex-1">
                            <li>Issue discovery & Live Explorer</li>
                            <li>Contribution studio & Draft PR</li>
                            <li>Unlimited Nova chat with your own free Groq / OpenRouter / Gemini key</li>
                            <li>Encrypted GitHub PAT storage</li>
                        </ul>
                        <Link to={isAuthenticated ? ROUTES.DASHBOARD : `${ROUTES.LOGIN}?mode=signup`} className="v-btn-secondary w-full">
                            {isAuthenticated ? 'Open dashboard' : 'Start free'}
                        </Link>
                    </section>

                    <section className="v-card p-7 flex flex-col gap-5 border-[#3f6499]">
                        <div className="flex items-start justify-between gap-2">
                            <div>
                                <p className="font-mono text-xs uppercase tracking-[0.08em] text-accent-blue">Vectr Pro</p>
                                <h2 className="text-3xl font-bold mt-2">{proPrice}</h2>
                                <p className="text-xs text-text-muted mt-1">{proPeriod}</p>
                            </div>
                            <span className="font-mono text-[11px] px-2 py-0.5 rounded bg-accent-blue/10 text-accent-blue border border-accent-blue/30">
                                {currency === 'INR' ? 'UPI Ready' : 'Popular'}
                            </span>
                        </div>
                        <ul className="space-y-2.5 text-sm text-text-secondary flex-1">
                            <li><strong className="text-text-primary">No API key required</strong></li>
                            <li>250 managed Nova mentor runs / month</li>
                            <li>Automatic model failover & priority caching</li>
                            <li>{currency === 'INR' ? 'Pay with UPI, GPay, PhonePe, RuPay, or Cards' : 'Pay with Visa, Mastercard, Amex, or international cards'}</li>
                            <li>Zero surprise auto-renewals</li>
                        </ul>
                        <button
                            type="button"
                            disabled={!billingEnabled || busyKey === proPlanKey}
                            onClick={() => startCheckout(proPlanKey)}
                            className="v-btn-primary w-full"
                        >
                            {busyKey === proPlanKey ? 'Opening Razorpay...' : `Get Pro (${proPrice})`}
                        </button>
                    </section>

                    <section className="v-card p-7 flex flex-col gap-5">
                        <div>
                            <p className="font-mono text-xs uppercase tracking-[0.08em] text-accent-emerald">Supporter</p>
                            <h2 className="text-2xl font-bold mt-2">{supporterPrice}</h2>
                            <p className="text-xs text-text-muted mt-1">One-time contribution</p>
                        </div>
                        <ul className="space-y-2.5 text-sm text-text-secondary flex-1">
                            <li>Keeps free hosting online for students</li>
                            <li>Supports open-source tooling development</li>
                            <li>No feature paywalls — pure goodwill</li>
                        </ul>
                        <button
                            type="button"
                            disabled={!billingEnabled || busyKey === supporterPlanKey}
                            onClick={() => startCheckout(supporterPlanKey)}
                            className="v-btn-secondary w-full"
                        >
                            {busyKey === supporterPlanKey ? 'Opening Razorpay...' : `Support Vectr (${supporterPrice})`}
                        </button>
                    </section>
                </div>

                <section className="v-card p-7 grid grid-cols-1 lg:grid-cols-[1.05fr_0.95fr] gap-6 items-center">
                    <div className="space-y-2">
                        <p className="v-eyebrow">~/ FOR MAINTAINERS & DEVTOOLS</p>
                        <h2 className="text-2xl font-bold tracking-[-0.02em]">Sponsor a repository slot — $99 / 30 days</h2>
                        <p className="text-sm text-text-secondary leading-relaxed">
                            Feature your open-source repository at the top of <strong className="text-text-primary">Find issues</strong> (clearly labeled <span className="font-mono text-accent-blue">Sponsored</span>). Two sponsors fund hosting and AI credits for hundreds of free contributors.
                        </p>
                    </div>
                    <form onSubmit={startSponsorCheckout} className="space-y-3">
                        <input
                            id="sponsor-repo-input"
                            name="sponsorRepo"
                            type="text"
                            value={sponsorRepo}
                            onChange={(e) => setSponsorRepo(e.target.value)}
                            placeholder="your-org/your-repo"
                            required
                            className="v-input font-mono text-xs"
                        />
                        <input
                            id="sponsor-tagline-input"
                            name="sponsorTagline"
                            type="text"
                            maxLength={160}
                            value={sponsorTagline}
                            onChange={(e) => setSponsorTagline(e.target.value)}
                            placeholder="Short tagline (e.g. Fast Python API framework)"
                            className="v-input text-xs"
                        />
                        <button
                            type="submit"
                            disabled={!billingEnabled || busyKey === 'sponsor'}
                            className="v-btn-primary w-full"
                        >
                            {busyKey === 'sponsor' ? 'Opening Razorpay...' : 'Sponsor repository ($99 / 30d)'}
                        </button>
                        {currency === 'INR' && (
                            <p className="text-[11px] font-mono text-text-muted text-center">
                                B2B sponsorships are billed in USD ($99 / 30d).
                            </p>
                        )}
                    </form>
                </section>

                <p className="text-center text-xs text-text-muted">
                    By purchasing a pass or sponsoring a repository, you agree to Vectr’s{' '}
                    <Link to={ROUTES.TERMS} className="text-text-secondary hover:text-text-primary underline underline-offset-2">Terms of Service</Link>,{' '}
                    <Link to={ROUTES.PRIVACY} className="text-text-secondary hover:text-text-primary underline underline-offset-2">Privacy Policy</Link>,{' '}
                    <Link to={ROUTES.COOKIES} className="text-text-secondary hover:text-text-primary underline underline-offset-2">Cookie Policy</Link>, and{' '}
                    <Link to={ROUTES.REFUNDS} className="text-text-secondary hover:text-text-primary underline underline-offset-2">Refund Policy</Link>.
                </p>
            </main>

            <footer className="border-t border-[#1e2633] py-6">
                <div className="max-w-6xl mx-auto px-5 md:px-10 flex flex-wrap items-center justify-between gap-4 text-xs text-text-muted">
                    <span>© 2026 Vectr · support@vectropensource.me</span>
                    <div className="flex flex-wrap items-center gap-5">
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

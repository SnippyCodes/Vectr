import { useState } from 'react';
import { novaAPI } from '../services/api';
import { keyError, redactCredentials } from '../services/aiInputs';
import { useLLM } from '../context/LLMProviderContext';
import { useToast } from './Toast';
import ProviderIcon from './ProviderIcon';

const fieldClass = 'w-full rounded-lg border border-[#2a3444] bg-bg-shell px-3 py-2 text-xs font-mono text-text-primary placeholder:text-text-muted transition-colors focus:border-[#579dff] focus:outline-none focus:ring-2 focus:ring-[#579dff]/15';

function LockIcon({ className = 'h-4 w-4' }) {
    return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <rect x="4" y="11" width="16" height="10" rx="2" />
            <path d="M8 11V7a4 4 0 0 1 8 0v4" />
        </svg>
    );
}

function ShieldIcon({ className = 'h-4 w-4' }) {
    return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 3 5 6v5c0 4.4 2.9 8.4 7 10 4.1-1.6 7-5.6 7-10V6l-7-3Z" />
            <path d="m9 12 2 2 4-4" />
        </svg>
    );
}

function KeyIcon({ className = 'h-3.5 w-3.5' }) {
    return (
        <svg className={className} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="7.5" cy="15.5" r="4.5" />
            <path d="m10.7 12.3 8.8-8.8" />
            <path d="m16 7 3 3" />
        </svg>
    );
}

export default function LLMKeyVaultSection() {
    const {
        providers,
        activeProviderId,
        setActiveProviderId,
        updateProviderKey,
        setModelsForProvider,
        setModelForProvider,
        setCustomModelForProvider,
        isConfigured,
    } = useLLM();
    const { showToast } = useToast();

    const [keyInputs, setKeyInputs] = useState(() => {
        const initial = {};
        Object.entries(providers).forEach(([id, p]) => {
            initial[id] = { apiKey: p.apiKey || '' };
        });
        return initial;
    });

    const [customInputs, setCustomInputs] = useState({});
    const [showKey, setShowKey] = useState({});
    const [loadingModels, setLoadingModels] = useState({});

    const refreshLiveModels = async (providerId, rawKey, { silent = false } = {}) => {
        const key = (rawKey || '').trim();
        const error = keyError(providerId, key);
        if (error) {
            if (!silent) showToast(error, 'error');
            return;
        }
        setLoadingModels((prev) => ({ ...prev, [providerId]: true }));
        try {
            const res = await novaAPI.listModels(providerId, key);
            if (Array.isArray(res?.models) && res.models.length > 0) {
                setModelsForProvider(providerId, res.models);
                if (!silent) {
                    showToast(`Loaded ${res.models.length} live models for ${providers[providerId].name}.`, 'success');
                }
            }
        } catch (err) {
            const msg = err?.message || 'Could not fetch live models.';
            if (!silent) showToast(msg, 'error');
            else showToast(`Key saved, but live model check failed: ${msg}`, 'warning');
        } finally {
            setLoadingModels((prev) => ({ ...prev, [providerId]: false }));
        }
    };

    const handleInputChange = (providerId, field, value) => {
        setKeyInputs((prev) => ({
            ...prev,
            [providerId]: { ...prev[providerId], [field]: value },
        }));
    };

    const handleSaveKey = (providerId) => {
        const data = { ...keyInputs[providerId] };
        data.apiKey = data.apiKey.trim();
        const error = keyError(providerId, data.apiKey);
        if (error) return showToast(error, 'error');
        const model = customInputs[providerId]?.trim();
        if (model != null) {
            if (!/^[a-zA-Z0-9_.:/@+-]{1,180}$/.test(model) || redactCredentials(model) !== model) {
                return showToast('Enter a model ID or choose a preset.', 'error');
            }
            setCustomModelForProvider(providerId, model);
        }
        updateProviderKey(providerId, data);
        setShowKey(prev => ({ ...prev, [providerId]: false }));
        setActiveProviderId(providerId);
        showToast(`${providers[providerId].name} selected. Checking live models...`, 'success');
        // Non-blocking background refresh so saving never slows down the user.
        refreshLiveModels(providerId, data.apiKey, { silent: true });
    };

    const freeGatewayList = Object.values(providers).filter((p) => p.category === 'free_gateway');
    const frontierList = Object.values(providers).filter((p) => p.category !== 'free_gateway');

    const renderProviderCard = (p) => {
        const inputs = keyInputs[p.id] || {};
        const isVisible = showKey[p.id];
        const isPrimary = activeProviderId === p.id;
        const configured = isConfigured(p.id);
        const isKnownPreset = p.models?.some((m) => (typeof m === 'string' ? m : m.id) === p.currentModel);
        const isCustomModelActive = customInputs[p.id] != null || Boolean(p.currentModel && !isKnownPreset);

        return (
            <div
                key={p.id}
                className={`flex h-full flex-col gap-3.5 rounded-xl border p-4 transition-colors ${
                    isPrimary
                        ? 'border-[#3f6499] bg-[#141d2b]'
                        : 'border-border-default bg-bg-shell hover:border-border-hover'
                }`}
            >
                <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#283244] bg-bg-well text-accent-blue">
                            <ProviderIcon providerId={p.id} className="h-4 w-4" />
                        </span>
                        <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                                <h3 className="text-sm font-semibold text-text-primary">{p.name}</h3>
                                {p.isFreeTier && (
                                    <span className="rounded border border-accent-emerald/25 bg-accent-emerald/10 px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wide text-accent-emerald">
                                        Free tier
                                    </span>
                                )}
                                {isPrimary && (
                                    <span className="rounded border border-[#3f6499] bg-[#579dff]/10 px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase tracking-wide text-accent-blue">
                                        Active
                                    </span>
                                )}
                            </div>
                            <p className="mt-0.5 text-[11px] leading-snug text-text-muted">{p.tagline}</p>
                        </div>
                    </div>

                    <button
                        type="button"
                        aria-pressed={isPrimary}
                        onClick={() => setActiveProviderId(p.id)}
                        className={`shrink-0 rounded-md px-2.5 py-1.5 font-mono text-[10px] font-medium transition-colors cursor-pointer ${
                            isPrimary
                                ? 'border border-[#3f6499] bg-[#579dff]/10 text-accent-blue'
                                : 'border border-transparent text-text-secondary hover:border-border-hover hover:bg-bg-well hover:text-text-primary'
                        }`}
                    >
                        {isPrimary ? 'Selected' : 'Set active'}
                    </button>
                </div>

                {p.freeTierNote && (
                    <p className="rounded-lg border border-border-subtle bg-bg-card p-2.5 font-mono text-[10px] leading-relaxed text-text-secondary">
                        {p.freeTierNote}
                    </p>
                )}

                <div className="flex items-center justify-between gap-2 rounded-lg border border-border-subtle bg-bg-card px-3 py-2 font-mono text-[10px]">
                    <span className="text-text-muted">
                        Speed <strong className="ml-1 font-medium text-accent-emerald">{p.latency || '—'}</strong>
                    </span>
                    <span className="flex items-center gap-1.5 text-text-muted">
                        Key
                        <strong className={`inline-flex items-center gap-1.5 font-medium ${configured ? 'text-accent-emerald' : 'text-text-secondary'}`}>
                            <span className={`h-1.5 w-1.5 rounded-full ${configured ? 'bg-accent-emerald' : 'bg-text-muted'}`} />
                            {configured ? 'Configured' : 'Server default'}
                        </strong>
                    </span>
                </div>

                <div>
                    <div className="mb-1.5 flex items-center justify-between gap-2">
                        <label
                            htmlFor={`${p.id}-api-key`}
                            className="inline-flex items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-[0.08em] text-text-muted"
                        >
                            <LockIcon className="h-3 w-3" />
                            API key ({p.keyFormatPrefix}...)
                        </label>
                        <a
                            href={p.docsUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-[11px] font-medium text-accent-blue transition-colors hover:text-[#a9c8f5] hover:underline"
                        >
                            {p.isFreeTier ? 'Get free key' : 'Get key'} ↗
                        </a>
                    </div>
                    <div className="relative">
                        <input
                            id={`${p.id}-api-key`}
                            type={isVisible ? 'text' : 'password'}
                            aria-label={p.name + ' API key'}
                            autoComplete="off"
                            spellCheck={false}
                            value={inputs.apiKey}
                            onChange={(e) => handleInputChange(p.id, 'apiKey', e.target.value)}
                            placeholder={p.isFreeTier ? `Paste free ${p.name} key...` : `Paste your ${p.name} key...`}
                            className={`${fieldClass} pr-16`}
                        />
                        <button
                            type="button"
                            aria-label={`${isVisible ? 'Hide' : 'Show'} ${p.name} API key`}
                            onClick={() => setShowKey((prev) => ({ ...prev, [p.id]: !prev[p.id] }))}
                            className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded-md px-2 py-1 font-mono text-[10px] font-medium text-text-secondary transition-colors hover:bg-bg-well hover:text-text-primary cursor-pointer"
                        >
                            {isVisible ? 'Hide' : 'Show'}
                        </button>
                    </div>
                </div>

                <div className="space-y-2">
                    <div>
                        <div className="mb-1.5 flex items-center justify-between gap-2">
                            <label
                                htmlFor={`${p.id}-model`}
                                className="inline-flex items-center gap-1.5 font-mono text-[10px] font-medium uppercase tracking-[0.08em] text-text-muted"
                            >
                                Default model
                                {p.liveLoaded && (
                                    <span className="rounded border border-accent-emerald/25 bg-accent-emerald/10 px-1.5 py-0.5 text-[9px] text-accent-emerald normal-case tracking-normal">
                                        {p.models.length} live
                                    </span>
                                )}
                            </label>
                            <div className="flex items-center gap-2">
                                {isCustomModelActive && (
                                    <span className="font-mono text-[10px] text-accent-blue">Custom</span>
                                )}
                                <button
                                    type="button"
                                    disabled={Boolean(loadingModels[p.id]) || !inputs.apiKey?.trim()}
                                    onClick={() => refreshLiveModels(p.id, inputs.apiKey)}
                                    className="font-mono text-[10px] font-medium text-accent-blue transition-colors hover:text-[#a9c8f5] disabled:cursor-not-allowed disabled:opacity-40 cursor-pointer"
                                >
                                    {loadingModels[p.id] ? 'Checking...' : 'Refresh live'}
                                </button>
                            </div>
                        </div>
                        <select
                            id={`${p.id}-model`}
                            aria-label={p.name + ' model'}
                            value={isCustomModelActive ? '__custom__' : p.currentModel}
                            onChange={(e) => {
                                const value = e.target.value;
                                setCustomInputs(prev => ({ ...prev, [p.id]: value === '__custom__' ? '' : undefined }));
                                if (value !== '__custom__') setModelForProvider(p.id, value);
                            }}
                            className={`${fieldClass} cursor-pointer pr-8`}
                        >
                            {p.models?.map((m) => {
                                const mId = typeof m === 'string' ? m : m.id;
                                const mName = typeof m === 'string' ? m : m.name;
                                return (
                                    <option key={mId} value={mId}>
                                        {mName} {m.isFree ? '• [FREE]' : ''} {m.tag ? `(${m.tag})` : ''}
                                    </option>
                                );
                            })}
                            {p.allowCustomModel && (
                                <option value="__custom__">
                                    Custom model ID
                                </option>
                            )}
                        </select>
                    </div>

                    {p.allowCustomModel && isCustomModelActive && (
                        <div className="space-y-1.5 rounded-lg border border-border-subtle bg-bg-card p-3">
                            <div className="flex items-center justify-between gap-2">
                                <span className="font-mono text-[10px] text-text-muted">
                                    {p.id === 'openrouter' ? 'Custom OpenRouter model slug' : 'Custom Groq model ID'}
                                </span>
                                <span className="font-mono text-[9px] text-text-muted">Model name only</span>
                            </div>
                            <input
                                type="text"
                                value={customInputs[p.id] ?? (isCustomModelActive ? p.currentModel : '')}
                                aria-label={p.name + ' custom model ID'}
                                onChange={(e) => {
                                    const value = e.target.value;
                                    if (redactCredentials(value) !== value) {
                                        showToast('Paste credentials in the API key field above.', 'error');
                                        return;
                                    }
                                    setCustomInputs(prev => ({ ...prev, [p.id]: value }));
                                }}
                                placeholder={p.id === 'openrouter' ? 'e.g. meta-llama/llama-3.3-70b-instruct:free' : 'e.g. llama-3.1-8b-instant'}
                                className={fieldClass}
                            />
                        </div>
                    )}
                </div>

                <div className="mt-auto flex items-center justify-between gap-3 border-t border-border-subtle pt-3">
                    <span className="font-mono text-[10px] text-text-muted">
                        {configured ? 'Key active for this session' : 'Using server default'}
                    </span>
                    <button
                        type="button"
                        onClick={() => handleSaveKey(p.id)}
                        className="inline-flex h-8 shrink-0 items-center justify-center gap-1.5 rounded-md bg-[#579dff] px-3 text-xs font-semibold text-[#091e42] transition-colors hover:bg-[#70adff] cursor-pointer"
                    >
                        <KeyIcon />
                        Save &amp; use
                    </button>
                </div>
            </div>
        );
    };

    return (
        <section className="v-card space-y-6 p-5 sm:p-6">
            <div className="flex flex-col gap-4 border-b border-border-subtle pb-5 sm:flex-row sm:items-start sm:justify-between">
                <div className="space-y-2">
                    <h2 className="text-xl font-bold tracking-[-0.02em] text-text-primary">
                        AI providers and API keys
                    </h2>
                    <p className="max-w-2xl text-sm leading-relaxed text-text-secondary">
                        Pick the provider that powers Nova, paste its API key, and save. Free-tier keys from Groq, OpenRouter, and Gemini work without a card.
                    </p>
                </div>
                <span className="inline-flex shrink-0 items-center gap-2 self-start rounded-lg border border-[#263041] bg-bg-shell px-3 py-2 font-mono text-[11px] text-text-secondary">
                    <ShieldIcon className="h-3.5 w-3.5 text-accent-emerald" />
                    Session-only storage
                </span>
            </div>

            <div className="flex items-start gap-3 rounded-xl border border-[#263f5e] bg-[#121c2a] p-4">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-[#263f5e] bg-bg-shell text-accent-blue">
                    <LockIcon />
                </span>
                <div className="space-y-0.5">
                    <p className="text-sm font-semibold text-text-primary">Your keys stay private to this browser tab</p>
                    <p className="text-xs leading-relaxed text-text-secondary">
                        Keys are held in memory only — never written to disk — and are cleared when you refresh or sign out. They are sent along only with the AI requests you make.
                    </p>
                </div>
            </div>

            <div className="space-y-3">
                <div className="flex items-center justify-between gap-3 border-b border-border-subtle pb-2.5">
                    <div className="flex items-center gap-2.5">
                        <span className="flex h-6 w-6 items-center justify-center rounded-md border border-accent-emerald/25 bg-accent-emerald/10 text-accent-emerald">
                            <svg className="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <path d="M20 12v7a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-7" />
                                <path d="M2 7h20v5H2z" />
                                <path d="M12 22V7" />
                                <path d="M12 7H7.5a2.5 2.5 0 0 1 0-5C11 2 12 7 12 7Z" />
                                <path d="M12 7h4.5a2.5 2.5 0 0 0 0-5C13 2 12 7 12 7Z" />
                            </svg>
                        </span>
                        <h3 className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-text-primary">
                            Free tier &amp; open gateways
                        </h3>
                    </div>
                    <span className="font-mono text-[10px] text-text-muted">0 cost · no card</span>
                </div>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">{freeGatewayList.map(renderProviderCard)}</div>
            </div>

            <div className="space-y-3">
                <div className="flex items-center justify-between gap-3 border-b border-border-subtle pb-2.5">
                    <div className="flex items-center gap-2.5">
                        <span className="flex h-6 w-6 items-center justify-center rounded-md border border-[#283244] bg-bg-well text-accent-blue">
                            <KeyIcon className="h-3.5 w-3.5" />
                        </span>
                        <h3 className="font-mono text-[11px] font-semibold uppercase tracking-[0.08em] text-text-primary">
                            Frontier direct APIs
                        </h3>
                    </div>
                    <span className="font-mono text-[10px] text-text-muted">BYOK · account credits</span>
                </div>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">{frontierList.map(renderProviderCard)}</div>
            </div>
        </section>
    );
}

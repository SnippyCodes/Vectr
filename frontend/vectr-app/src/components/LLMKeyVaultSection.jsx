import { keyError, redactCredentials } from '../services/aiInputs';
import { useState } from 'react';
import { useLLM } from '../context/LLMProviderContext';
import { useToast } from './Toast';
import ProviderIcon from './ProviderIcon';

export default function LLMKeyVaultSection() {
    const {
        providers,
        activeProviderId,
        setActiveProviderId,
        updateProviderKey,
        setModelForProvider,
        setCustomModelForProvider,
        isConfigured,
    } = useLLM();
    const { showToast } = useToast();

    const [keyInputs, setKeyInputs] = useState(() => {
        const initial = {};
        Object.entries(providers).forEach(([id, p]) => {
            initial[id] = {
                apiKey: p.apiKey || '',
                awsAccessKey: p.awsAccessKey || '',
                awsSecretKey: p.awsSecretKey || '',
                awsRegion: p.awsRegion || 'us-east-1',
            };
        });
        return initial;
    });

    const [customInputs, setCustomInputs] = useState({});
    const [showKey, setShowKey] = useState({});

    const handleInputChange = (providerId, field, value) => {
        setKeyInputs((prev) => ({
            ...prev,
            [providerId]: { ...prev[providerId], [field]: value },
        }));
    };

    const handleSaveKey = (providerId) => {
        const data = { ...keyInputs[providerId] };
        data.apiKey = data.apiKey.trim();
        if (providerId !== 'nova') {
            const error = keyError(providerId, data.apiKey);
            if (error) return showToast(error, 'error');
        } else if (!data.awsAccessKey.trim() || !data.awsSecretKey.trim()) {
            return showToast('Enter both AWS credentials.', 'error');
        }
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
        showToast(`${providers[providerId].name} selected. Key cleared on refresh.`, 'success');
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
                className={`p-4 rounded-[6px] border space-y-3.5 transition-colors ${
                    isPrimary ? 'bg-[#121212] border-[#e0681a]' : 'bg-[#0e0e0e] border-[#262626] hover:border-[#383838]'
                }`}
            >
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                        <span className="text-amber-400">
                            <ProviderIcon providerId={p.id} className="w-4 h-4" />
                        </span>
                        <div>
                            <div className="flex items-center gap-2 flex-wrap">
                                <h3 className="text-sm font-bold font-mono text-white">{p.name}</h3>
                                {p.isFreeTier && (
                                    <span className="px-1.5 py-0.2 rounded-[2px] bg-emerald-500/10 text-emerald-400 border border-emerald-500/30 text-[9px] font-mono font-bold">
                                        FREE TIER
                                    </span>
                                )}
                                {isPrimary && (
                                    <span className="px-1.5 py-0.2 rounded-[2px] bg-[#e0681a] text-[#080808] text-[9px] font-mono font-bold">
                                        PRIMARY
                                    </span>
                                )}
                            </div>
                            <span className="text-[10px] font-mono text-[#888888]">{p.tagline}</span>
                        </div>
                    </div>

                    <button
                        onClick={() => setActiveProviderId(p.id)}
                        className={`px-2 py-0.5 text-[10px] font-mono rounded cursor-pointer ${
                            isPrimary ? 'text-[#e0681a] font-bold underline' : 'text-[#888888] hover:text-white'
                        }`}
                    >
                        {isPrimary ? 'Selected' : 'Make Primary'}
                    </button>
                </div>

                {p.freeTierNote && (
                    <div className="text-[10px] font-mono text-zinc-400 bg-zinc-950/70 p-2 rounded-[4px] border border-zinc-800/80 leading-relaxed">
                        {p.freeTierNote}
                    </div>
                )}

                <div className="flex items-center justify-between bg-[#080808] p-2 rounded-[4px] border border-[#222222] text-[10px] font-mono">
                    <span className="text-[#888888]">
                        Speed: <strong className="text-[#22c55e]">{p.latency}</strong>
                    </span>
                    <span className="text-[#444444]">|</span>
                    <span className="text-[#888888]">
                        Key:{' '}
                        <strong className={configured ? 'text-[#22c55e]' : 'text-zinc-400'}>
                            {configured ? 'Configured' : 'Server Default'}
                        </strong>
                    </span>
                </div>

                {p.id === 'nova' ? (
                    <div className="space-y-2">
                        <div>
                            <label className="text-[10px] font-mono uppercase text-[#888888] block mb-1">AWS Access Key ID</label>
                            <input
                                type="text"
                                value={inputs.awsAccessKey}
                                onChange={(e) => handleInputChange(p.id, 'awsAccessKey', e.target.value)}
                                placeholder="AKIAIOSFODNN7EXAMPLE"
                                className="w-full bg-[#141414] border border-[#262626] focus:border-[#e0681a] rounded-[4px] px-3 py-1.5 text-xs font-mono text-white focus:outline-none"
                            />
                        </div>
                        <div>
                            <label className="text-[10px] font-mono uppercase text-[#888888] block mb-1">AWS Secret Access Key</label>
                            <div className="relative">
                                <input
                                    type={isVisible ? 'text' : 'password'}
                                    value={inputs.awsSecretKey}
                                    onChange={(e) => handleInputChange(p.id, 'awsSecretKey', e.target.value)}
                                    placeholder="Optional session override"
                                    className="w-full bg-[#141414] border border-[#262626] focus:border-[#e0681a] rounded-[4px] px-3 py-1.5 text-xs font-mono text-white focus:outline-none pr-12"
                                />
                                <button
                                    type="button"
                                    onClick={() => setShowKey((prev) => ({ ...prev, [p.id]: !prev[p.id] }))}
                                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-mono text-[#888888] hover:text-white cursor-pointer"
                                >
                                    {isVisible ? 'Hide' : 'Show'}
                                </button>
                            </div>
                        </div>
                    </div>
                ) : (
                    <div>
                        <div className="flex items-center justify-between mb-1">
                            <label className="text-[10px] font-mono uppercase text-[#888888]">
                                API Key ({p.keyFormatPrefix}...)
                            </label>
                            <a href={p.docsUrl} target="_blank" rel="noopener noreferrer" className="text-[10px] font-mono text-[#e0681a] hover:underline">
                                {p.isFreeTier ? 'Get Free Key ↗' : 'Get Key ↗'}
                            </a>
                        </div>
                        <div className="relative">
                            <input
                                type={isVisible ? 'text' : 'password'}
                                aria-label={p.name + ' API key'}
                                autoComplete="off"
                                value={inputs.apiKey}
                                onChange={(e) => handleInputChange(p.id, 'apiKey', e.target.value)}
                                placeholder={p.isFreeTier ? `Paste free ${p.name} key...` : `Paste your ${p.name} key...`}
                                className="w-full bg-[#141414] border border-[#262626] focus:border-[#e0681a] rounded-[4px] px-3 py-1.5 text-xs font-mono text-white focus:outline-none pr-12"
                            />
                            <button
                                type="button"
                                onClick={() => setShowKey((prev) => ({ ...prev, [p.id]: !prev[p.id] }))}
                                className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-mono text-[#888888] hover:text-white cursor-pointer"
                            >
                                {isVisible ? 'Hide' : 'Show'}
                            </button>
                        </div>
                    </div>
                )}

                <div className="space-y-2">
                    <div>
                        <div className="flex items-center justify-between mb-1">
                            <label className="text-[10px] font-mono uppercase text-[#888888]">Default Model Selection</label>
                            {isCustomModelActive && <span className="text-[9px] font-mono text-amber-400">Custom model</span>}
                        </div>
                        <select
                            aria-label={p.name + ' model'}
                            value={isCustomModelActive ? '__custom__' : p.currentModel}
                            onChange={(e) => {
                                const value = e.target.value;
                                setCustomInputs(prev => ({ ...prev, [p.id]: value === '__custom__' ? '' : undefined }));
                                if (value !== '__custom__') setModelForProvider(p.id, value);
                            }}
                            className="w-full bg-[#141414] border border-[#262626] focus:border-[#e0681a] rounded-[4px] px-2.5 py-1.5 text-xs font-mono text-white focus:outline-none cursor-pointer"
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
                        <div className="bg-[#0a0a0a] p-2.5 rounded-[4px] border border-[#1f1f1f] space-y-1.5">
                            <div className="flex items-center justify-between">
                                <span className="text-[10px] font-mono text-[#888888]">
                                    {p.id === 'openrouter' ? 'Custom OpenRouter Model Slug' : 'Custom Groq Model ID'}
                                </span>
                                <span className="text-[9px] font-mono text-zinc-500">Model name only</span>
                            </div>
                            <div className="flex items-center gap-1.5">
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
                                    className="flex-1 bg-[#141414] border border-[#262626] focus:border-[#e0681a] rounded-[4px] px-2.5 py-1 text-xs font-mono text-white focus:outline-none"
                                />

                            </div>
                        </div>
                    )}
                </div>

                <div className="pt-2 border-t border-[#1f1f1f] flex items-center justify-end">
                    <button
                        type="button"
                        onClick={() => handleSaveKey(p.id)}
                        className="cockpit-btn-orange px-4 py-1.5 text-xs font-semibold cursor-pointer"
                    >
                        Save &amp; use
                    </button>
                </div>
            </div>
        );
    };

    return (
        <div className="cockpit-panel p-6 space-y-8">
            <div className="border-b border-[#262626] pb-4">
                <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-[1px] bg-[#e0681a]" />
                    <h2 className="text-lg font-bold font-mono uppercase text-white tracking-wide">
                        AI providers and API keys
                    </h2>
                </div>
                <p className="text-xs font-mono text-[#888888] mt-1">
                    Configure API credentials for free providers (Groq, OpenRouter, Gemini) and frontier models. Keys are used only for AI requests and are cleared on refresh or sign-out.
                </p>
            </div>

            <div className="space-y-4">
                <div className="border-b border-[#262626] pb-2">
                    <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-emerald-400" />
                        <h3 className="text-xs font-bold font-mono uppercase text-white tracking-wider">
                            Free Tier & Open Gateways (0 Cost / No Card Required)
                        </h3>
                    </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">{freeGatewayList.map(renderProviderCard)}</div>
            </div>

            <div className="space-y-4">
                <div className="border-b border-[#262626] pb-2">
                    <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-amber-400" />
                        <h3 className="text-xs font-bold font-mono uppercase text-white tracking-wider">
                            Frontier Direct APIs (BYOK / Account Credits)
                        </h3>
                    </div>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">{frontierList.map(renderProviderCard)}</div>
            </div>
        </div>
    );
}

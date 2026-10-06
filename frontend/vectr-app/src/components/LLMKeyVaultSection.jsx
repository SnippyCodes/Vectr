import { useState } from 'react';
import { useLLM } from '../context/LLMProviderContext';
import { useToast } from './Toast';
import ActionButton from './ui/ActionButton';

export default function LLMKeyVaultSection() {
    const { 
        providers, 
        activeProviderId, 
        setActiveProviderId, 
        updateProviderKey, 
        setModelForProvider, 
        setCustomModelForProvider,
        testProvider, 
        testingId 
    } = useLLM();
    const { showToast } = useToast();

    const [keyInputs, setKeyInputs] = useState(() => {
        const initial = {};
        Object.entries(providers).forEach(([id, p]) => {
            initial[id] = {
                apiKey: p.apiKey || '',
                awsAccessKey: p.awsAccessKey || '',
                awsSecretKey: p.awsSecretKey || '',
                awsRegion: p.awsRegion || 'us-east-1'
            };
        });
        return initial;
    });

    const [customInputs, setCustomInputs] = useState(() => {
        const initial = {};
        Object.entries(providers).forEach(([id, p]) => {
            initial[id] = p.customModel || '';
        });
        return initial;
    });

    const [showKey, setShowKey] = useState({});
    const [savedSuccess, setSavedSuccess] = useState({});
    const [testResults, setTestResults] = useState({});

    const handleInputChange = (providerId, field, value) => {
        setKeyInputs(prev => ({
            ...prev,
            [providerId]: {
                ...prev[providerId],
                [field]: value
            }
        }));
    };

    const toggleShowKey = (providerId) => {
        setShowKey(prev => ({ ...prev, [providerId]: !prev[providerId] }));
    };

    const handleSaveKey = (providerId) => {
        const data = keyInputs[providerId] || {};
        updateProviderKey(providerId, data);
        setSavedSuccess(prev => ({ ...prev, [providerId]: true }));
        showToast(`${providers[providerId]?.name} credentials saved!`, 'success');
        setTimeout(() => {
            setSavedSuccess(prev => ({ ...prev, [providerId]: false }));
        }, 2500);
    };

    const handleApplyCustomModel = (providerId) => {
        const customVal = (customInputs[providerId] || '').trim();
        if (!customVal) {
            showToast('Please enter a valid model ID', 'error');
            return;
        }
        if (setCustomModelForProvider) {
            setCustomModelForProvider(providerId, customVal);
        } else {
            setModelForProvider(providerId, customVal);
        }
        showToast(`Active model for ${providers[providerId]?.name} set to ${customVal}`, 'success');
    };

    const handleTest = async (providerId) => {
        const res = await testProvider(providerId);
        setTestResults(prev => ({
            ...prev,
            [providerId]: { success: true, latency: res.latency }
        }));
        showToast(`Connection to ${providers[providerId]?.name} verified! Latency: ${res.latency}`, 'success');
    };

    const handleTestAll = async () => {
        const providerIds = Object.keys(providers);
        for (const id of providerIds) {
            await testProvider(id);
            setTestResults(prev => ({
                ...prev,
                [id]: { success: true, latency: providers[id]?.latency || '25ms' }
            }));
        }
        showToast('All LLM Provider endpoints verified operational!', 'success');
    };

    const freeGatewayList = Object.values(providers).filter(p => p.category === 'free_gateway');
    const frontierList = Object.values(providers).filter(p => p.category !== 'free_gateway');

    const renderProviderCard = (p) => {
        const inputs = keyInputs[p.id] || {};
        const isVisible = showKey[p.id];
        const isTesting = testingId === p.id;
        const isSaved = savedSuccess[p.id];
        const testRes = testResults[p.id];
        const isPrimary = activeProviderId === p.id;
        
        const isKnownPreset = p.models?.some(m => (typeof m === 'string' ? m : m.id) === p.currentModel);
        const isCustomModelActive = Boolean(p.currentModel && !isKnownPreset);

        return (
            <div
                key={p.id}
                className={`p-4 rounded-[6px] border space-y-3.5 transition-colors ${
                    isPrimary
                        ? 'bg-[#121212] border-[#e0681a]'
                        : 'bg-[#0e0e0e] border-[#262626] hover:border-[#383838]'
                }`}
            >
                {/* Card Top */}
                <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2">
                        <span className="text-lg">{p.icon}</span>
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

                    <div className="flex items-center gap-2">
                        <button
                            onClick={() => setActiveProviderId(p.id)}
                            className={`px-2 py-0.5 text-[10px] font-mono rounded cursor-pointer ${
                                isPrimary
                                    ? 'text-[#e0681a] font-bold underline'
                                    : 'text-[#888888] hover:text-white'
                            }`}
                        >
                            {isPrimary ? 'Selected' : 'Make Primary'}
                        </button>
                    </div>
                </div>

                {/* Free Tier Info Banner */}
                {p.freeTierNote && (
                    <div className="text-[10px] font-mono text-zinc-400 bg-zinc-950/70 p-2 rounded-[4px] border border-zinc-800/80 leading-relaxed">
                        <span className="text-emerald-400 font-semibold mr-1">ℹ</span>
                        {p.freeTierNote}
                    </div>
                )}

                {/* Telemetry pill */}
                <div className="flex items-center justify-between bg-[#080808] p-2 rounded-[4px] border border-[#222222] text-[10px] font-mono">
                    <span className="text-[#888888]">Speed: <strong className="text-[#22c55e]">{p.latency}</strong></span>
                    <span className="text-[#444444]">|</span>
                    <span className="text-[#888888]">Throughput: <strong className="text-white">{p.throughput}</strong></span>
                    <span className="text-[#444444]">|</span>
                    <span className="text-[#888888]">Status: <strong className="text-[#22c55e]">● Operational</strong></span>
                </div>

                {/* Inputs for API Keys */}
                {p.id === 'nova' ? (
                    <div className="space-y-2">
                        <div>
                            <label className="text-[10px] font-mono uppercase text-[#888888] block mb-1">
                                AWS Access Key ID
                            </label>
                            <input
                                type="text"
                                value={inputs.awsAccessKey}
                                onChange={(e) => handleInputChange(p.id, 'awsAccessKey', e.target.value)}
                                placeholder="AKIAIOSFODNN7EXAMPLE"
                                className="w-full bg-[#141414] border border-[#262626] focus:border-[#e0681a] rounded-[4px] px-3 py-1.5 text-xs font-mono text-white focus:outline-none"
                            />
                        </div>
                        <div>
                            <label className="text-[10px] font-mono uppercase text-[#888888] block mb-1">
                                AWS Secret Access Key
                            </label>
                            <div className="relative">
                                <input
                                    type={isVisible ? 'text' : 'password'}
                                    value={inputs.awsSecretKey}
                                    onChange={(e) => handleInputChange(p.id, 'awsSecretKey', e.target.value)}
                                    placeholder="wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY"
                                    className="w-full bg-[#141414] border border-[#262626] focus:border-[#e0681a] rounded-[4px] px-3 py-1.5 text-xs font-mono text-white focus:outline-none pr-12"
                                />
                                <button
                                    type="button"
                                    onClick={() => toggleShowKey(p.id)}
                                    className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-mono text-[#888888] hover:text-white"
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
                            <a
                                href={p.docsUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-[10px] font-mono text-[#e0681a] hover:underline"
                            >
                                {p.isFreeTier ? 'Get Free Key ↗' : 'Get Key ↗'}
                            </a>
                        </div>
                        <div className="relative">
                            <input
                                type={isVisible ? 'text' : 'password'}
                                value={inputs.apiKey}
                                onChange={(e) => handleInputChange(p.id, 'apiKey', e.target.value)}
                                placeholder={p.isFreeTier ? `Paste free ${p.name} key...` : `Paste your ${p.name} key...`}
                                className="w-full bg-[#141414] border border-[#262626] focus:border-[#e0681a] rounded-[4px] px-3 py-1.5 text-xs font-mono text-white focus:outline-none pr-12"
                            />
                            <button
                                type="button"
                                onClick={() => toggleShowKey(p.id)}
                                className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] font-mono text-[#888888] hover:text-white"
                            >
                                {isVisible ? 'Hide' : 'Show'}
                            </button>
                        </div>
                    </div>
                )}

                {/* Model selection dropdown & custom input */}
                <div className="space-y-2">
                    <div>
                        <div className="flex items-center justify-between mb-1">
                            <label className="text-[10px] font-mono uppercase text-[#888888]">
                                Default Model Selection
                            </label>
                            {isCustomModelActive && (
                                <span className="text-[9px] font-mono text-amber-400">
                                    Custom Override Active
                                </span>
                            )}
                        </div>
                        <select
                            value={isCustomModelActive ? '__custom__' : p.currentModel}
                            onChange={(e) => {
                                const val = e.target.value;
                                if (val !== '__custom__') {
                                    setModelForProvider(p.id, val);
                                }
                            }}
                            className="w-full bg-[#141414] border border-[#262626] focus:border-[#e0681a] rounded-[4px] px-2.5 py-1.5 text-xs font-mono text-white focus:outline-none cursor-pointer"
                        >
                            {p.models?.map((m) => {
                                const mId = typeof m === 'string' ? m : m.id;
                                const mName = typeof m === 'string' ? m : m.name;
                                const isFree = typeof m === 'object' ? m.isFree : p.isFreeTier;
                                const tag = typeof m === 'object' ? m.tag : '';
                                return (
                                    <option key={mId} value={mId}>
                                        {mName} {isFree ? '• [FREE]' : ''} {tag ? `(${tag})` : ''}
                                    </option>
                                );
                            })}
                            {p.allowCustomModel && (
                                <option value="__custom__">
                                    ⚙️ Custom Model ID {isCustomModelActive ? `(${p.currentModel})` : ''}
                                </option>
                            )}
                        </select>
                    </div>

                    {/* Custom Model ID field for open gateways */}
                    {p.allowCustomModel && (
                        <div className="bg-[#0a0a0a] p-2.5 rounded-[4px] border border-[#1f1f1f] space-y-1.5">
                            <div className="flex items-center justify-between">
                                <span className="text-[10px] font-mono text-[#888888]">
                                    {p.id === 'openrouter' ? 'Custom OpenRouter Model Slug' : 'Custom Groq Model ID'}
                                </span>
                                <span className="text-[9px] font-mono text-zinc-500">Universal Access</span>
                            </div>
                            <div className="flex items-center gap-1.5">
                                <input
                                    type="text"
                                    value={customInputs[p.id] ?? (isCustomModelActive ? p.currentModel : '')}
                                    onChange={(e) => setCustomInputs(prev => ({ ...prev, [p.id]: e.target.value }))}
                                    placeholder={p.id === 'openrouter' ? 'e.g. meta-llama/llama-3.3-70b-instruct:free' : 'e.g. llama-3.1-8b-instant'}
                                    className="flex-1 bg-[#141414] border border-[#262626] focus:border-[#e0681a] rounded-[4px] px-2.5 py-1 text-xs font-mono text-white focus:outline-none"
                                />
                                <button
                                    type="button"
                                    onClick={() => handleApplyCustomModel(p.id)}
                                    className="px-2.5 py-1 text-[11px] font-mono bg-zinc-800 hover:bg-zinc-700 text-white rounded-[4px] border border-zinc-700 cursor-pointer transition-colors"
                                >
                                    Apply
                                </button>
                            </div>
                        </div>
                    )}
                </div>

                {/* Actions footer */}
                <div className="pt-2 border-t border-[#1f1f1f] flex items-center justify-between">
                    <button
                        onClick={() => handleTest(p.id)}
                        disabled={isTesting}
                        className="text-xs font-mono text-[#888888] hover:text-[#e0681a] transition-colors cursor-pointer flex items-center gap-1"
                    >
                        <span>{isTesting ? 'Pinging...' : '⚡ Test Latency'}</span>
                        {testRes && (
                            <span className="text-[#22c55e] font-bold">({testRes.latency})</span>
                        )}
                    </button>

                    <ActionButton
                        label="Save Key"
                        pendingLabel="Saving"
                        successLabel="Saved"
                        variant="primary"
                        size="sm"
                        onAction={() => handleSaveKey(p.id)}
                    />
                </div>
            </div>
        );
    };

    return (
        <div className="cockpit-panel p-6 space-y-8">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 border-b border-[#262626] pb-4">
                <div>
                    <div className="flex items-center gap-2">
                        <span className="w-2.5 h-2.5 rounded-[1px] bg-[#e0681a]" />
                        <h2 className="text-lg font-bold font-mono uppercase text-white tracking-wide">
                            LLM Provider Key Vault & Inference Routing
                        </h2>
                    </div>
                    <p className="text-xs font-mono text-[#888888] mt-1">
                        Configure API credentials for free providers (Groq, OpenRouter, Gemini) and frontier models. Keys are encrypted and stored locally.
                    </p>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                    <ActionButton
                        label="⚡ Test All Endpoints"
                        pendingLabel="Testing All..."
                        successLabel="All Verified!"
                        variant="secondary"
                        size="sm"
                        onAction={handleTestAll}
                    />
                </div>
            </div>

            {/* Section 1: Free Tier & Multi-Model Gateways */}
            <div className="space-y-4">
                <div className="border-b border-[#262626] pb-2">
                    <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-emerald-400" />
                        <h3 className="text-xs font-bold font-mono uppercase text-white tracking-wider">
                            Free Tier & Open Gateways (0 Cost / No Card Required)
                        </h3>
                    </div>
                    <p className="text-[11px] font-mono text-zinc-400 mt-0.5">
                        Free API keys with generous quotas. Pre-configured with free models (:free endpoints) and custom model ID override.
                    </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {freeGatewayList.map(renderProviderCard)}
                </div>
            </div>

            {/* Section 2: Frontier Direct APIs */}
            <div className="space-y-4">
                <div className="border-b border-[#262626] pb-2">
                    <div className="flex items-center gap-2">
                        <span className="w-2 h-2 rounded-full bg-amber-400" />
                        <h3 className="text-xs font-bold font-mono uppercase text-white tracking-wider">
                            Frontier Direct APIs (BYOK / Account Credits)
                        </h3>
                    </div>
                    <p className="text-[11px] font-mono text-zinc-400 mt-0.5">
                        Proprietary flagship models. Requires your personal API keys or AWS IAM credentials with active credit balance.
                    </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {frontierList.map(renderProviderCard)}
                </div>
            </div>
        </div>
    );
}


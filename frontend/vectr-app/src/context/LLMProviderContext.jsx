import { createContext, useContext, useState, useEffect, useCallback } from 'react';

const STORAGE_KEY = 'vectr_llm_provider_config_v2';
const LEGACY_STORAGE_KEY = 'vectr_llm_provider_config_v1';

const DEFAULT_PROVIDERS = {
    groq: {
        id: 'groq',
        name: 'Groq LPU',
        tagline: 'Ultra-low latency inference (Free LPU)',
        category: 'free_gateway',
        isFreeTier: true,
        freeTierNote: 'Free developer key at console.groq.com. Generous rate limits on ultra-fast LPUs with zero billing.',
        models: [
            { id: 'llama-3.3-70b-versatile', name: 'Llama 3.3 70B Versatile', isFree: true, tag: 'Recommended' },
            { id: 'deepseek-r1-distill-llama-70b', name: 'DeepSeek R1 Distill 70B', isFree: true, tag: 'Reasoning' },
            { id: 'llama-3.1-8b-instant', name: 'Llama 3.1 8B Instant', isFree: true, tag: 'Turbo' },
            { id: 'mixtral-8x7b-32768', name: 'Mixtral 8x7B (32k)', isFree: true, tag: 'MoE' },
        ],
        currentModel: 'llama-3.3-70b-versatile',
        allowCustomModel: true,
        customModel: '',
        apiKey: '',
        latency: '14ms',
        throughput: '820 t/s',
        keyFormatPrefix: 'gsk_',
        docsUrl: 'https://console.groq.com/keys',
    },
    openrouter: {
        id: 'openrouter',
        name: 'OpenRouter Gateway',
        tagline: 'Universal multi-model & free endpoints',
        category: 'free_gateway',
        isFreeTier: true,
        freeTierNote: 'Direct access to OpenRouter :free endpoints with zero token costs, plus 300+ open-weights & frontier models.',
        models: [
            { id: 'meta-llama/llama-3.3-70b-instruct:free', name: 'Llama 3.3 70B Instruct', isFree: true, tag: 'Best Free 70B' },
            { id: 'deepseek/deepseek-r1:free', name: 'DeepSeek R1', isFree: true, tag: 'Free Reasoning' },
            { id: 'google/gemini-2.0-flash-exp:free', name: 'Gemini 2.0 Flash Exp', isFree: true, tag: 'Free Flash' },
            { id: 'qwen/qwen-2.5-coder-32b-instruct:free', name: 'Qwen 2.5 Coder 32B', isFree: true, tag: 'Free Coding' },
            { id: 'mistralai/mistral-7b-instruct:free', name: 'Mistral 7B Instruct', isFree: true, tag: 'Free Lightweight' },
        ],
        currentModel: 'meta-llama/llama-3.3-70b-instruct:free',
        allowCustomModel: true,
        customModel: '',
        apiKey: '',
        latency: '42ms',
        throughput: '210 t/s',
        keyFormatPrefix: 'sk-or-v1-',
        docsUrl: 'https://openrouter.ai/keys',
    },
    gemini: {
        id: 'gemini',
        name: 'Google Gemini',
        tagline: 'Massive 2M token context window',
        category: 'free_gateway',
        isFreeTier: true,
        freeTierNote: 'Free API key with 15 RPM / 1M TPM quota via Google AI Studio. No billing required.',
        models: [
            { id: 'gemini-2.0-flash', name: 'Gemini 2.0 Flash', isFree: true, tag: 'Ultra-Fast Flash' },
            { id: 'gemini-1.5-flash', name: 'Gemini 1.5 Flash', isFree: true, tag: 'Standard Flash' },
            { id: 'gemini-1.5-pro', name: 'Gemini 1.5 Pro', isFree: true, tag: '2M Context' },
        ],
        currentModel: 'gemini-2.0-flash',
        allowCustomModel: false,
        customModel: '',
        apiKey: '',
        latency: '24ms',
        throughput: '340 t/s',
        keyFormatPrefix: 'AIza',
        docsUrl: 'https://aistudio.google.com/app/apikey',
    },
    nova: {
        id: 'nova',
        name: 'Amazon Nova (Bedrock)',
        tagline: 'AWS enterprise intelligence',
        category: 'frontier',
        isFreeTier: false,
        freeTierNote: 'Configured on backend via IAM or AWS Bedrock credentials.',
        models: [
            { id: 'amazon.nova-lite-v1:0', name: 'Amazon Nova Lite', isFree: false, tag: 'Fast & Cost-Effective' },
            { id: 'amazon.nova-pro-v1:0', name: 'Amazon Nova Pro', isFree: false, tag: 'Multimodal Complex' },
            { id: 'amazon.nova-micro-v1:0', name: 'Amazon Nova Micro', isFree: false, tag: 'Text Only' },
        ],
        currentModel: 'amazon.nova-lite-v1:0',
        allowCustomModel: false,
        customModel: '',
        apiKey: '',
        awsAccessKey: '',
        awsSecretKey: '',
        awsRegion: 'us-east-1',
        latency: '31ms',
        throughput: '240 t/s',
        keyFormatPrefix: 'AKIA',
        docsUrl: 'https://aws.amazon.com/bedrock/nova/',
    },
    openai: {
        id: 'openai',
        name: 'OpenAI',
        tagline: 'State-of-the-art coding logic',
        category: 'frontier',
        isFreeTier: false,
        freeTierNote: 'Requires OpenAI platform API key with paid balance.',
        models: [
            { id: 'gpt-4o', name: 'GPT-4o (Omni)', isFree: false, tag: 'Flagship' },
            { id: 'gpt-4o-mini', name: 'GPT-4o Mini', isFree: false, tag: 'Lightweight' },
            { id: 'o3-mini', name: 'o3-mini Reasoning', isFree: false, tag: 'STEM Reasoning' },
        ],
        currentModel: 'gpt-4o',
        allowCustomModel: false,
        customModel: '',
        apiKey: '',
        latency: '88ms',
        throughput: '120 t/s',
        keyFormatPrefix: 'sk-',
        docsUrl: 'https://platform.openai.com/api-keys',
    },
};

const LLMProviderContext = createContext(null);

export function LLMProvider({ children }) {
    const [providers, setProviders] = useState(() => {
        try {
            const saved = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
            if (saved) {
                const parsed = JSON.parse(saved);
                const savedProviders = parsed?.providers || {};
                const merged = {};
                Object.entries(DEFAULT_PROVIDERS).forEach(([id, defaultP]) => {
                    const savedP = savedProviders[id] || {};
                    let initialModel = savedP.currentModel || defaultP.currentModel;
                    if (id === 'openrouter' && initialModel === 'anthropic/claude-3.5-sonnet') {
                        initialModel = defaultP.currentModel;
                    }
                    merged[id] = {
                        ...defaultP,
                        apiKey: savedP.apiKey ?? defaultP.apiKey,
                        awsAccessKey: savedP.awsAccessKey ?? defaultP.awsAccessKey,
                        awsSecretKey: savedP.awsSecretKey ?? defaultP.awsSecretKey,
                        awsRegion: savedP.awsRegion ?? defaultP.awsRegion,
                        customModel: savedP.customModel || '',
                        currentModel: initialModel,
                        isConfigured: Boolean(savedP.apiKey || savedP.awsSecretKey),
                    };
                });
                return merged;
            }
        } catch {
            // fallback
        }
        return DEFAULT_PROVIDERS;
    });

    const [activeProviderId, setActiveProviderId] = useState(() => {
        try {
            const saved = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
            if (saved) {
                const parsed = JSON.parse(saved);
                if (parsed.activeProviderId && DEFAULT_PROVIDERS[parsed.activeProviderId]) {
                    return parsed.activeProviderId;
                }
            }
        } catch {
            // fallback
        }
        return 'groq';
    });

    useEffect(() => {
        try {
            localStorage.setItem(
                STORAGE_KEY,
                JSON.stringify({
                    providers,
                    activeProviderId,
                    updatedAt: new Date().toISOString(),
                })
            );
        } catch (e) {
            console.error('Failed to save LLM config to localStorage', e);
        }
    }, [providers, activeProviderId]);

    const updateProviderKey = useCallback((providerId, keyUpdates) => {
        setProviders((prev) => {
            if (!prev[providerId]) return prev;
            return {
                ...prev,
                [providerId]: {
                    ...prev[providerId],
                    ...keyUpdates,
                    isConfigured: Boolean(keyUpdates.apiKey || keyUpdates.awsSecretKey),
                },
            };
        });
    }, []);

    const setModelForProvider = useCallback((providerId, model) => {
        setProviders((prev) => {
            if (!prev[providerId]) return prev;
            return {
                ...prev,
                [providerId]: {
                    ...prev[providerId],
                    currentModel: model,
                },
            };
        });
    }, []);

    const setCustomModelForProvider = useCallback((providerId, customModelSlug) => {
        setProviders((prev) => {
            if (!prev[providerId]) return prev;
            const trimmed = (customModelSlug || '').trim();
            return {
                ...prev,
                [providerId]: {
                    ...prev[providerId],
                    customModel: trimmed,
                    currentModel: trimmed || prev[providerId].models[0]?.id || prev[providerId].currentModel,
                },
            };
        });
    }, []);

    const activeProvider = providers[activeProviderId] || providers.groq;

    return (
        <LLMProviderContext.Provider
            value={{
                providers,
                activeProviderId,
                activeProvider,
                setActiveProviderId,
                updateProviderKey,
                setModelForProvider,
                setCustomModelForProvider,
                isConfigured: (id) => Boolean(providers[id]?.apiKey || providers[id]?.awsSecretKey),
            }}
        >
            {children}
        </LLMProviderContext.Provider>
    );
}

export function useLLM() {
    const ctx = useContext(LLMProviderContext);
    if (!ctx) throw new Error('useLLM must be used within an LLMProvider');
    return ctx;
}

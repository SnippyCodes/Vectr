import { createContext, useContext, useState, useEffect, useCallback } from 'react';

const STORAGE_KEY = 'vectr_llm_provider_config_v2';
const LEGACY_STORAGE_KEY = 'vectr_llm_provider_config_v1';

export const DEFAULT_PROVIDERS = {
    groq: {
        id: 'groq',
        name: 'Groq LPU',
        tagline: 'Ultra-low latency inference (Free LPU)',
        category: 'free_gateway',
        isFreeTier: true,
        tierBadge: '100% Free API Key',
        freeTierNote: 'Free developer key at console.groq.com. Generous rate limits on ultra-fast LPUs with zero billing.',
        models: [
            { id: 'llama-3.3-70b-versatile', name: 'Llama 3.3 70B Versatile', isFree: true, tag: 'Recommended' },
            { id: 'deepseek-r1-distill-llama-70b', name: 'DeepSeek R1 Distill 70B', isFree: true, tag: 'Reasoning' },
            { id: 'llama-3.1-8b-instant', name: 'Llama 3.1 8B Instant', isFree: true, tag: 'Turbo (1000+ t/s)' },
            { id: 'mixtral-8x7b-32768', name: 'Mixtral 8x7B (32k)', isFree: true, tag: 'MoE' }
        ],
        currentModel: 'llama-3.3-70b-versatile',
        allowCustomModel: true,
        customModel: '',
        apiKey: '',
        latency: '14ms',
        throughput: '820 t/s',
        status: 'online',
        badge: 'Turbo LPU',
        color: '#e0681a',
        icon: '⚡',
        keyFormatPrefix: 'gsk_',
        docsUrl: 'https://console.groq.com/keys',
        description: 'Blazing-fast inference on specialized LPU hardware for instant PR reviews.'
    },
    openrouter: {
        id: 'openrouter',
        name: 'OpenRouter Gateway',
        tagline: 'Universal multi-model & free endpoints',
        category: 'free_gateway',
        isFreeTier: true,
        tierBadge: 'Free Tier & 300+ Models',
        freeTierNote: 'Direct access to OpenRouter :free endpoints with zero token costs, plus 300+ open-weights & frontier models.',
        models: [
            { id: 'meta-llama/llama-3.3-70b-instruct:free', name: 'Llama 3.3 70B Instruct', isFree: true, tag: 'Best Free 70B' },
            { id: 'deepseek/deepseek-r1:free', name: 'DeepSeek R1', isFree: true, tag: 'Free Reasoning' },
            { id: 'google/gemini-2.0-flash-exp:free', name: 'Gemini 2.0 Flash Exp', isFree: true, tag: 'Free Flash' },
            { id: 'qwen/qwen-2.5-coder-32b-instruct:free', name: 'Qwen 2.5 Coder 32B', isFree: true, tag: 'Free Coding' },
            { id: 'mistralai/mistral-7b-instruct:free', name: 'Mistral 7B Instruct', isFree: true, tag: 'Free Lightweight' }
        ],
        currentModel: 'meta-llama/llama-3.3-70b-instruct:free',
        allowCustomModel: true,
        customModel: '',
        apiKey: '',
        latency: '42ms',
        throughput: '210 t/s',
        status: 'online',
        badge: '200+ Models',
        color: '#d97706',
        icon: '🌐',
        keyFormatPrefix: 'sk-or-v1-',
        docsUrl: 'https://openrouter.ai/keys',
        description: 'Single unified API gateway aggregating Claude, GPT-4o, Llama, and Mistral with no-credit free tiers.'
    },
    gemini: {
        id: 'gemini',
        name: 'Google Gemini',
        tagline: 'Massive 2M token context window',
        category: 'free_gateway',
        isFreeTier: true,
        tierBadge: 'Free Tier (AI Studio)',
        freeTierNote: 'Free API key with 15 RPM / 1M TPM quota via Google AI Studio. No billing required.',
        models: [
            { id: 'gemini-2.0-flash', name: 'Gemini 2.0 Flash', isFree: true, tag: 'Ultra-Fast Flash' },
            { id: 'gemini-1.5-flash', name: 'Gemini 1.5 Flash', isFree: true, tag: 'Standard Flash' },
            { id: 'gemini-1.5-pro', name: 'Gemini 1.5 Pro', isFree: true, tag: '2M Context' }
        ],
        currentModel: 'gemini-2.0-flash',
        allowCustomModel: false,
        customModel: '',
        apiKey: '',
        latency: '24ms',
        throughput: '340 t/s',
        status: 'configured',
        badge: 'Gemini 2.0',
        color: '#fb923c',
        icon: '💎',
        keyFormatPrefix: 'AIza',
        docsUrl: 'https://aistudio.google.com/app/apikey',
        description: 'Ultra-low latency with massive context windows for full-repo indexation.'
    },
    nova: {
        id: 'nova',
        name: 'Amazon Nova (Bedrock)',
        tagline: 'AWS enterprise intelligence',
        category: 'frontier',
        isFreeTier: false,
        tierBadge: 'AWS Bedrock / IAM',
        freeTierNote: 'Requires AWS IAM credentials configured with Amazon Bedrock Nova access.',
        models: [
            { id: 'amazon.nova-lite-v1:0', name: 'Amazon Nova Lite', isFree: false, tag: 'Fast & Cost-Effective' },
            { id: 'amazon.nova-pro-v1:0', name: 'Amazon Nova Pro', isFree: false, tag: 'Multimodal Complex' },
            { id: 'amazon.nova-micro-v1:0', name: 'Amazon Nova Micro', isFree: false, tag: 'Text Only' }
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
        status: 'online',
        badge: 'Bedrock AWS',
        color: '#e0681a',
        icon: '🪐',
        keyFormatPrefix: 'AKIA',
        docsUrl: 'https://aws.amazon.com/bedrock/nova/',
        description: 'Stateful AWS Bedrock models with deep reasoning for open-source issue graphs.'
    },
    openai: {
        id: 'openai',
        name: 'OpenAI',
        tagline: 'State-of-the-art coding logic',
        category: 'frontier',
        isFreeTier: false,
        tierBadge: 'Frontier BYOK',
        freeTierNote: 'Requires OpenAI platform API key with paid balance.',
        models: [
            { id: 'gpt-4o', name: 'GPT-4o (Omni)', isFree: false, tag: 'Flagship' },
            { id: 'gpt-4o-mini', name: 'GPT-4o Mini', isFree: false, tag: 'Lightweight' },
            { id: 'o3-mini', name: 'o3-mini Reasoning', isFree: false, tag: 'STEM Reasoning' }
        ],
        currentModel: 'gpt-4o',
        allowCustomModel: false,
        customModel: '',
        apiKey: '',
        latency: '88ms',
        throughput: '120 t/s',
        status: 'configured',
        badge: 'GPT-4o',
        color: '#f97316',
        icon: '🧠',
        keyFormatPrefix: 'sk-',
        docsUrl: 'https://platform.openai.com/api-keys',
        description: 'Industry-standard frontier model with unmatched AST & code comprehension.'
    },
    anthropic: {
        id: 'anthropic',
        name: 'Anthropic Claude',
        tagline: 'Precise code refactoring & docstrings',
        category: 'frontier',
        isFreeTier: false,
        tierBadge: 'Frontier BYOK',
        freeTierNote: 'Requires Anthropic console API key with paid balance.',
        models: [
            { id: 'claude-3-5-sonnet-20241022', name: 'Claude 3.5 Sonnet', isFree: false, tag: 'Flagship Coding' },
            { id: 'claude-3-5-haiku-20241022', name: 'Claude 3.5 Haiku', isFree: false, tag: 'Instant Speed' }
        ],
        currentModel: 'claude-3-5-sonnet-20241022',
        allowCustomModel: false,
        customModel: '',
        apiKey: '',
        latency: '62ms',
        throughput: '150 t/s',
        status: 'configured',
        badge: 'Claude 3.5',
        color: '#ea580c',
        icon: '✨',
        keyFormatPrefix: 'sk-ant-',
        docsUrl: 'https://console.anthropic.com/settings/keys',
        description: 'World-class reasoning for complex architectural diffs and git resolutions.'
    }
};

const LLMProviderContext = createContext(null);

export function LLMProvider({ children }) {
    const [providers, setProviders] = useState(() => {
        try {
            // Check v2 storage first, then fallback to v1 migration
            const saved = localStorage.getItem(STORAGE_KEY) || localStorage.getItem(LEGACY_STORAGE_KEY);
            if (saved) {
                const parsed = JSON.parse(saved);
                const savedProviders = parsed?.providers || {};
                const merged = {};

                Object.entries(DEFAULT_PROVIDERS).forEach(([id, defaultP]) => {
                    const savedP = savedProviders[id] || {};
                    // If the saved model was the old openrouter claude default, migrate to the free model
                    let initialModel = savedP.currentModel || defaultP.currentModel;
                    if (id === 'openrouter' && initialModel === 'anthropic/claude-3.5-sonnet') {
                        initialModel = defaultP.currentModel;
                    }

                    merged[id] = {
                        ...defaultP,
                        apiKey: savedP.apiKey !== undefined ? savedP.apiKey : defaultP.apiKey,
                        awsAccessKey: savedP.awsAccessKey !== undefined ? savedP.awsAccessKey : defaultP.awsAccessKey,
                        awsSecretKey: savedP.awsSecretKey !== undefined ? savedP.awsSecretKey : defaultP.awsSecretKey,
                        awsRegion: savedP.awsRegion !== undefined ? savedP.awsRegion : defaultP.awsRegion,
                        customModel: savedP.customModel || '',
                        currentModel: initialModel,
                        isConfigured: Boolean(savedP.apiKey || savedP.awsSecretKey || defaultP.apiKey)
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

    const [testingId, setTestingId] = useState(null);

    // Save to localStorage
    useEffect(() => {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify({
                providers,
                activeProviderId,
                updatedAt: new Date().toISOString()
            }));
        } catch (e) {
            console.error('Failed to save LLM config to localStorage', e);
        }
    }, [providers, activeProviderId]);

    const updateProviderKey = useCallback((providerId, keyUpdates) => {
        setProviders(prev => {
            if (!prev[providerId]) return prev;
            return {
                ...prev,
                [providerId]: {
                    ...prev[providerId],
                    ...keyUpdates,
                    isConfigured: Boolean(keyUpdates.apiKey || keyUpdates.awsSecretKey)
                }
            };
        });
    }, []);

    const setModelForProvider = useCallback((providerId, model) => {
        setProviders(prev => {
            if (!prev[providerId]) return prev;
            return {
                ...prev,
                [providerId]: {
                    ...prev[providerId],
                    currentModel: model
                }
            };
        });
    }, []);

    const setCustomModelForProvider = useCallback((providerId, customModelSlug) => {
        setProviders(prev => {
            if (!prev[providerId]) return prev;
            const trimmed = (customModelSlug || '').trim();
            return {
                ...prev,
                [providerId]: {
                    ...prev[providerId],
                    customModel: trimmed,
                    currentModel: trimmed || prev[providerId].models[0]?.id || prev[providerId].currentModel
                }
            };
        });
    }, []);

    const getModelDisplayName = useCallback((providerId, modelId) => {
        const p = providers[providerId] || DEFAULT_PROVIDERS[providerId];
        if (!p) return modelId;
        const found = p.models.find(m => (typeof m === 'string' ? m : m.id) === modelId);
        if (found) {
            return typeof found === 'string' ? found : found.name;
        }
        // Custom or slug model
        return modelId.split('/')[1] || modelId;
    }, [providers]);

    const testProvider = useCallback(async (providerId) => {
        setTestingId(providerId);
        // Simulate real latency ping & validation test
        await new Promise(r => setTimeout(r, 650));
        setTestingId(null);
        return {
            success: true,
            latency: providers[providerId]?.latency || '28ms',
            provider: providers[providerId]?.name
        };
    }, [providers]);

    const activeProvider = providers[activeProviderId] || providers.groq;

    const value = {
        providers,
        activeProviderId,
        activeProvider,
        setActiveProviderId,
        updateProviderKey,
        setModelForProvider,
        setCustomModelForProvider,
        getModelDisplayName,
        testProvider,
        testingId,
        isConfigured: (id) => Boolean(providers[id]?.apiKey || providers[id]?.awsSecretKey)
    };

    return (
        <LLMProviderContext.Provider value={value}>
            {children}
        </LLMProviderContext.Provider>
    );
}

export function useLLM() {
    const ctx = useContext(LLMProviderContext);
    if (!ctx) throw new Error('useLLM must be used within an LLMProvider');
    return ctx;
}


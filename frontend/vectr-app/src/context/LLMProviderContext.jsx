import { createContext, useContext, useState, useLayoutEffect, useCallback } from 'react';

import { useAuth } from './AuthContext';
import { setActiveProvider } from '../services/session';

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
            { id: 'llama-3.1-8b-instant', name: 'Llama 3.1 8B Instant', isFree: true, tag: 'Turbo' },
            { id: 'meta-llama/llama-4-scout-17b-16e-instruct', name: 'Llama 4 Scout 17B', isFree: true, tag: 'Fast' },
            { id: 'qwen/qwen3-32b', name: 'Qwen 3 32B', isFree: true, tag: 'Coding' },
        ],
        currentModel: 'llama-3.3-70b-versatile',
        allowCustomModel: true,
        customModel: '',
        apiKey: '',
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
            { id: 'gemini-2.5-flash', name: 'Gemini 2.5 Flash', isFree: true, tag: 'Recommended' },
            { id: 'gemini-2.0-flash', name: 'Gemini 2.0 Flash', isFree: true, tag: 'Fast' },
            { id: 'gemini-2.5-pro', name: 'Gemini 2.5 Pro', isFree: true, tag: 'Reasoning' },
        ],
        currentModel: 'gemini-2.5-flash',
        allowCustomModel: false,
        customModel: '',
        apiKey: '',
        keyFormatPrefix: 'AIza',
        docsUrl: 'https://aistudio.google.com/app/apikey',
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
        keyFormatPrefix: 'sk-',
        docsUrl: 'https://platform.openai.com/api-keys',
    },
};

const LLMProviderContext = createContext(null);

export function LLMProvider({ children }) {
    const { user } = useAuth();
    return <ProviderSession key={user?.loginAt || 'guest'}>{children}</ProviderSession>;
}

function ProviderSession({ children }) {
    const [providers, setProviders] = useState(DEFAULT_PROVIDERS);
    const [activeProviderId, setActiveProviderId] = useState('groq');

    const updateProviderKey = useCallback((providerId, keyUpdates) => {
        setProviders((prev) => {
            if (!prev[providerId]) return prev;
            return {
                ...prev,
                [providerId]: {
                    ...prev[providerId],
                    ...keyUpdates,
                    isConfigured: Boolean(keyUpdates.apiKey),
                },
            };
        });
    }, []);

    const setModelsForProvider = useCallback((providerId, models) => {
        setProviders((prev) => {
            if (!prev[providerId] || !Array.isArray(models) || models.length === 0) return prev;
            const current = prev[providerId].currentModel;
            const stillValid = models.some((m) => m.id === current);
            return {
                ...prev,
                [providerId]: {
                    ...prev[providerId],
                    models,
                    currentModel: stillValid ? current : models[0].id,
                    liveLoaded: true,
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

    useLayoutEffect(() => {
        setActiveProvider(activeProvider);
        return () => setActiveProvider(null);
    }, [activeProvider]);

    return (
        <LLMProviderContext.Provider
            value={{
                providers,
                activeProviderId,
                activeProvider,
                setActiveProviderId,
                updateProviderKey,
                setModelsForProvider,
                setModelForProvider,
                setCustomModelForProvider,
                isConfigured: (id) => Boolean(providers[id]?.apiKey),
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

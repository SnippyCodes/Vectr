import { STORAGE_KEYS } from '../constants';

export let sessionToken = null;
export let activeProvider = null;

export function setSessionToken(token) {
    sessionToken = token;
}

export function setActiveProvider(provider) {
    activeProvider = provider;
}

export function clearLegacyCredentials() {
    for (const storageName of ['localStorage', 'sessionStorage']) {
        try {
            const storage = window[storageName];
            for (const key of [STORAGE_KEYS.USER, 'vectr_llm_provider_config_v1', 'vectr_llm_provider_config_v2']) {
                storage.removeItem(key);
            }
        } catch {
            // Storage can be disabled by browser privacy settings.
        }
    }
}

export function clearCredentials() {
    sessionToken = null;
    activeProvider = null;
    clearLegacyCredentials();
}

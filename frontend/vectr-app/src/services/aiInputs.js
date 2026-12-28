const credential = /\b(?:gsk_|sk-|AIza|AKIA|ASIA|ghp_|github_pat_)[\w.-]+/g;

export function redactCredentials(text) {
    return text.replace(credential, '[redacted]');
}

export function keyError(provider, key) {
    if (!key || /\s/.test(key)) return 'Enter an API key without spaces.';
    const prefixes = { groq: 'gsk_', openrouter: 'sk-or-', openai: 'sk-', gemini: 'AIza' };
    if (!key.startsWith(prefixes[provider]) || (provider === 'openai' && key.startsWith('sk-or-'))) {
        return 'Check that the key matches the selected provider.';
    }
    return '';
}

export function restoreConversation(raw) {
    const records = JSON.parse(raw || '[]');
    if (!Array.isArray(records)) return [];
    return records.filter(m => ['assistant', 'user'].includes(m?.role) && typeof m.content === 'string'
        && !m.content.includes('To enable full live AI responses'))
        .map(({ role, content }) => ({ role, content: redactCredentials(content) }));
}

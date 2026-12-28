import { useLLM } from '../context/LLMProviderContext';
import { keyError, redactCredentials } from '../services/aiInputs';
import { useState, useRef, useEffect } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { novaAPI } from '../services/api';

export default function NovaChat({
    repoName = '',
    issuesContext = [],
    activeIssueNumber = null,
    externalMessages,
    setExternalMessages,
    onApproachUpdate = null,
    onPRUpdate = null,
    prContext = null,
}) {
    const [internalMessages, setInternalMessages] = useState([]);
    const messages = externalMessages !== undefined ? externalMessages : internalMessages;
    const setMessages = setExternalMessages || setInternalMessages;

    const { activeProvider, isConfigured, updateProviderKey } = useLLM();
    const [proposal, setProposal] = useState(null);
    const [error, setError] = useState('');
    const [editingKey, setEditingKey] = useState(false);
    const [input, setInput] = useState('');
    const [loading, setLoading] = useState(false);
    const chatEndRef = useRef(null);

    useEffect(() => {
        chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, [messages]);

    const isNovaEnabled = import.meta.env.VITE_USE_NOVA !== 'false';

    if (!isNovaEnabled) {
        return (
            <div className="bg-bg-shell border border-border-default rounded-xl flex flex-col h-full overflow-hidden items-center justify-center p-6 text-center">
                <img src="/figma/vectr-mark.svg" alt="" width="32" height="32" className="mb-3 opacity-80" />
                <h3 className="text-base font-semibold text-text-primary mb-1.5">Nova is disabled</h3>
                <p className="text-text-secondary text-xs max-w-xs leading-relaxed">
                    AI features are turned off in environment configuration. Set <code className="font-mono text-accent-blue">VITE_USE_NOVA=true</code> to enable.
                </p>
            </div>
        );
    }

    const sendMessage = async (question = input) => {
        const trimmed = question.trim();
        if (!trimmed || loading || editingKey) return;

        if (redactCredentials(trimmed) !== trimmed) {
            setInput('');
            setError('Use the key field above for credentials. Nothing was sent.');
            return;
        }
        setError('');
        setProposal(null);
        const userMsg = { role: 'user', content: trimmed };
        const newMessages = [...messages, userMsg];
        setMessages(newMessages);
        setInput('');
        setLoading(true);

        try {
            const res = await novaAPI.ask(repoName, issuesContext, newMessages, activeIssueNumber, prContext);

            setMessages([
                ...newMessages,
                { role: 'assistant', content: res.reply, sources: res.sources, runId: res.run_id },
            ]);
            if ((res.updated_pr && onPRUpdate) || (res.updated_approach && onApproachUpdate)) {
                setProposal(res);
            }
        } catch (err) {
            setMessages(messages);
            setInput(trimmed);
            setError(err.message || 'No response. Send your question again.');
        } finally {
            setLoading(false);
        }
    };

    const handleKeyDown = (e) => {
        if (!e.nativeEvent.isComposing && e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            sendMessage();
        }
    };

    const clearChat = () => {
        setProposal(null);
        setMessages([]);
        setError('');
    };

    const repoShort = repoName ? repoName.split('/').pop() : '';
    const subtitle = activeIssueNumber && repoShort
        ? `AI mentor · ${repoShort} #${activeIssueNumber}`
        : `${activeProvider.name} · ${isConfigured(activeProvider.id) ? 'Key active' : 'Server defaults'}`;

    return (
        <div className="bg-bg-shell border border-border-default rounded-xl flex flex-col h-full overflow-hidden">
            {/* Header */}
            <div className="flex items-center justify-between gap-2 px-5 py-4 border-b border-[#1f2734]">
                <div className="flex items-center gap-3 min-w-0">
                    <img src="/figma/vectr-mark.svg" alt="" width="24" height="24" className="shrink-0" />
                    <div className="min-w-0">
                        <h3 className="text-[15px] font-semibold text-text-primary leading-tight">Nova</h3>
                        <p className="text-[12px] text-text-muted truncate">{subtitle}</p>
                    </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                    <span className="inline-flex items-center gap-1.5 font-mono text-[11px] font-medium text-accent-emerald">
                        <span className="w-1.5 h-1.5 rounded-full bg-accent-emerald" />
                        Online
                    </span>
                    {activeProvider.id !== 'nova' && (
                        <button
                            type="button"
                            className="text-[11px] text-accent-blue hover:underline cursor-pointer"
                            aria-expanded={editingKey}
                            disabled={loading}
                            onClick={() => setEditingKey(!editingKey)}
                        >
                            {editingKey ? 'Cancel' : isConfigured(activeProvider.id) ? 'Key' : 'Add key'}
                        </button>
                    )}
                    {messages.length > 0 && (
                        <button
                            type="button"
                            disabled={loading}
                            onClick={clearChat}
                            className="text-[11px] text-text-muted hover:text-text-primary cursor-pointer"
                            aria-label="Clear chat"
                        >
                            Clear
                        </button>
                    )}
                </div>
            </div>

            {editingKey && activeProvider.id !== 'nova' && (
                <form
                    className="px-4 py-3 border-b border-[#1f2734] bg-bg-card text-xs text-text-secondary"
                    onSubmit={(event) => {
                        event.preventDefault();
                        const field = event.currentTarget.elements.apiKey;
                        const apiKey = field.value.trim();
                        const problem = keyError(activeProvider.id, apiKey);
                        if (problem) {
                            field.setCustomValidity(problem);
                            field.reportValidity();
                            return;
                        }
                        updateProviderKey(activeProvider.id, { apiKey });
                        setEditingKey(false);
                        setError('');
                    }}
                >
                    <label className="block">
                        <span className="text-text-muted">{activeProvider.name} API key (cleared on refresh)</span>
                        <input
                            className="v-input mt-2 py-2 text-xs"
                            type="password"
                            name="apiKey"
                            required
                            autoComplete="off"
                            onInput={(event) => event.target.setCustomValidity('')}
                        />
                    </label>
                    <button type="submit" className="v-btn-primary v-btn-sm mt-2">Use key</button>
                </form>
            )}

            {/* Messages */}
            <div role="log" aria-label="Conversation" className="flex-1 overflow-y-auto px-4 py-4 space-y-3 min-h-0 [overflow-wrap:anywhere]">
                {messages.length === 0 && (
                    <div className="flex flex-col items-start justify-center h-full space-y-3 px-1">
                        <div className="rounded-xl bg-bg-well border border-[#242e3e] px-4 py-3 text-[13px] text-text-secondary leading-relaxed max-w-[92%]">
                            {prContext
                                ? 'Ask Nova to review your diff, tighten the PR summary, or draft maintainer-ready verification notes.'
                                : 'Ask Nova why a change is needed, which files to edit, or how to verify your fix locally.'}
                        </div>
                        <div className="flex flex-wrap gap-2">
                            {(prContext
                                ? ['Draft a PR from my changes', 'Review my PR', 'Improve my PR description']
                                : ['Summarize this issue', 'Propose a step-by-step plan and tests', 'What files should I modify?']
                            ).map((q) => (
                                <button
                                    key={q}
                                    type="button"
                                    onClick={() => sendMessage(q)}
                                    className="text-xs px-3 py-1.5 rounded-lg border border-[#283244] bg-bg-card text-text-secondary hover:text-text-primary hover:border-[#3c4b64] transition-colors cursor-pointer"
                                >
                                    {q}
                                </button>
                            ))}
                        </div>
                    </div>
                )}

                {messages.map((msg, i) => (
                    <div
                        key={i}
                        className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                    >
                        <div
                            className={`rounded-xl px-4 py-3 text-[13px] leading-relaxed max-w-[90%] ${
                                msg.role === 'user'
                                    ? 'bg-[#232d3d] text-text-primary border border-[#303d52]'
                                    : 'bg-bg-well text-text-secondary border border-[#242e3e]'
                            }`}
                        >
                            {msg.role === 'assistant' ? (
                                <div className="markdown-body !text-[13px] !leading-relaxed">
                                    <ReactMarkdown skipHtml disallowedElements={['img']} remarkPlugins={[remarkGfm]}>
                                        {msg.content}
                                    </ReactMarkdown>
                                    {msg.sources?.length > 0 && (
                                        <p className="mt-2 pt-2 border-t border-[#263041] font-mono text-[10px] text-accent-blue" title={msg.runId}>
                                            Context · {msg.sources.join(' · ')}
                                        </p>
                                    )}
                                </div>
                            ) : (
                                <span className="whitespace-pre-wrap">{msg.content}</span>
                            )}
                        </div>
                    </div>
                ))}

                {loading && (
                    <div className="flex items-center gap-2 text-text-muted text-xs px-3 py-2">
                        <span className="dot-wave text-accent-blue">
                            <span /><span /><span />
                        </span>
                        Nova is thinking...
                    </div>
                )}

                {proposal && (
                    <section className="rounded-xl border border-[#365078] bg-bg-card p-3.5 text-xs text-text-primary">
                        <h4 className="font-semibold">{proposal.updated_pr?.pr_title || 'Proposed approach'}</h4>
                        <p className="my-2.5 text-text-secondary whitespace-pre-wrap max-h-40 overflow-y-auto">
                            {proposal.updated_pr?.pr_body || proposal.updated_approach}
                        </p>
                        <div className="flex items-center gap-2">
                            <button
                                type="button"
                                className="v-btn-primary v-btn-sm"
                                onClick={() => {
                                    if (proposal.updated_pr) onPRUpdate(proposal.updated_pr);
                                    else onApproachUpdate(proposal.updated_approach);
                                    setProposal(null);
                                }}
                            >
                                {proposal.updated_pr ? 'Apply to draft' : 'Use approach'}
                            </button>
                            <button type="button" className="v-btn-secondary v-btn-sm" onClick={() => setProposal(null)}>
                                Discard
                            </button>
                        </div>
                    </section>
                )}
                <div ref={chatEndRef} />
            </div>

            {error && <p role="alert" className="px-4 py-2 text-xs text-amber-200 border-t border-[#1f2734]">{error}</p>}

            {/* Composer */}
            <div className="p-4 border-t border-[#1f2734]">
                <div className="flex items-center gap-2 rounded-xl bg-bg-canvas border border-[#283244] pl-3.5 pr-1.5 py-1.5 focus-within:border-[#579dff] transition-colors">
                    <input
                        type="text"
                        value={input}
                        onChange={(e) => setInput(e.target.value)}
                        onKeyDown={handleKeyDown}
                        maxLength={4000}
                        placeholder="Ask Nova a question..."
                        className="min-w-0 flex-1 bg-transparent border-none outline-none text-[13px] text-text-primary placeholder:text-text-muted py-1.5"
                        disabled={loading}
                        aria-label="Ask Nova a question"
                    />
                    <button
                        type="button"
                        onClick={() => sendMessage()}
                        disabled={loading || editingKey || !input.trim()}
                        className="w-9 h-9 rounded-lg bg-[#579dff] text-[#091e42] flex items-center justify-center hover:bg-[#70adff] disabled:opacity-40 disabled:cursor-not-allowed shrink-0 transition-colors cursor-pointer"
                        aria-label="Send message"
                    >
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                            <line x1="12" y1="19" x2="12" y2="5" />
                            <polyline points="5 12 12 5 19 12" />
                        </svg>
                    </button>
                </div>
            </div>
        </div>
    );
}

import { useState, useEffect } from 'react';
import { growthAPI } from '../services/api';
import { useToast } from '../components/Toast';
import { isValidRepoSlug, trackEvent } from '../lib/analytics';

const CAMPAIGN_CHANNELS = [
    { id: 'devto', label: 'DEV.to Article' },
    { id: 'show_hn', label: 'Show HN' },
    { id: 'reddit', label: 'r/opensource' },
    { id: 'x', label: 'X / Twitter' },
    { id: 'github_badge', label: 'GitHub Badge' },
];

export default function GrowthPage() {
    const { showToast } = useToast();
    const [metrics, setMetrics] = useState(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState('');
    const [utmSource, setUtmSource] = useState('devto');
    const [utmRepo, setUtmRepo] = useState('');

    useEffect(() => {
        let mounted = true;
        growthAPI
            .metrics()
            .then((data) => {
                if (mounted) setMetrics(data);
            })
            .catch((err) => {
                if (mounted) setError(err.message || 'Unable to load founder growth metrics.');
            })
            .finally(() => {
                if (mounted) setLoading(false);
            });
        return () => {
            mounted = false;
        };
    }, []);

    const generatedUrl = (() => {
        const params = new URLSearchParams({ utm_source: utmSource, utm_medium: 'launch' });
        if (isValidRepoSlug(utmRepo)) {
            params.set('repo', utmRepo.trim());
        }
        return `https://vectropensource.me/?${params.toString()}`;
    })();

    const handleCopyUrl = async () => {
        try {
            await navigator.clipboard.writeText(generatedUrl);
            trackEvent('utm_link_copied', { utm_source: utmSource });
            showToast('Tracked campaign URL copied!', 'success');
        } catch {
            showToast('Copy failed — copy the link manually.', 'warning');
        }
    };

    return (
        <div className="p-6 max-w-6xl mx-auto space-y-6 bg-[#0c0c0c] min-h-screen text-[#fafafa]">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                    <h1 className="text-xl font-bold text-white tracking-tight">Growth & Traffic Analytics</h1>
                    <p className="text-xs text-[#a1a1aa] mt-0.5">
                        Database conversion funnel and UTM campaign attribution for vectropensource.me
                    </p>
                </div>
                <div className="flex items-center gap-2 flex-wrap">
                    <a
                        href="https://vercel.com/analytics"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn-secondary text-xs px-3 py-1.5 whitespace-nowrap"
                    >
                        Vercel Traffic
                    </a>
                    <a
                        href="https://dash.cloudflare.com"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn-secondary text-xs px-3 py-1.5 whitespace-nowrap"
                    >
                        Cloudflare Analytics
                    </a>
                    <a
                        href="https://us.posthog.com"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="btn-secondary text-xs px-3 py-1.5 whitespace-nowrap"
                    >
                        PostHog Funnel
                    </a>
                </div>
            </div>

            {loading ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {[1, 2, 3, 4].map((i) => (
                        <div key={i} className="skeleton-shimmer h-24 rounded-xl" />
                    ))}
                </div>
            ) : error ? (
                <div className="p-4 rounded-xl bg-[#131316] border border-amber-500/30 text-xs text-amber-300">
                    {error} — Set <code className="font-mono text-white">FOUNDER_EMAILS=you@domain.com</code> in backend environment variables to enable this endpoint.
                </div>
            ) : (
                <>
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        <div className="bg-[#121215] border border-[#222226] rounded-xl p-4">
                            <p className="text-xs text-[#a1a1aa]">Total Signups</p>
                            <p className="text-2xl font-bold font-mono text-white mt-1">{metrics.total_users}</p>
                        </div>
                        <div className="bg-[#121215] border border-[#222226] rounded-xl p-4">
                            <p className="text-xs text-[#a1a1aa]">GitHub PAT Connected</p>
                            <p className="text-2xl font-bold font-mono text-amber-400 mt-1">
                                {metrics.pat_connected_users}{' '}
                                <span className="text-xs text-[#a1a1aa]">({metrics.pat_conversion_pct}%)</span>
                            </p>
                        </div>
                        <div className="bg-[#121215] border border-[#222226] rounded-xl p-4">
                            <p className="text-xs text-[#a1a1aa]">Users Exploring Issues</p>
                            <p className="text-2xl font-bold font-mono text-white mt-1">{metrics.active_issue_users}</p>
                        </div>
                        <div className="bg-[#121215] border border-[#222226] rounded-xl p-4">
                            <p className="text-xs text-[#a1a1aa]">Pull Requests Submitted</p>
                            <p className="text-2xl font-bold font-mono text-emerald-400 mt-1">
                                {metrics.prs_submitted}{' '}
                                <span className="text-xs text-[#a1a1aa]">({metrics.pr_conversion_pct}%)</span>
                            </p>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                        <div className="bg-[#121215] border border-[#222226] rounded-xl p-4">
                            <p className="text-xs text-[#a1a1aa]">Estimated MRR (USD)</p>
                            <p className="text-2xl font-bold font-mono text-emerald-400 mt-1">${Number(metrics.estimated_mrr_usd || 0).toFixed(2)}</p>
                        </div>
                        <div className="bg-[#121215] border border-[#222226] rounded-xl p-4">
                            <p className="text-xs text-[#a1a1aa]">Active Pro Users</p>
                            <p className="text-2xl font-bold font-mono text-white mt-1">{metrics.active_pro_users || 0}</p>
                        </div>
                        <div className="bg-[#121215] border border-[#222226] rounded-xl p-4">
                            <p className="text-xs text-[#a1a1aa]">Sponsored Repos</p>
                            <p className="text-2xl font-bold font-mono text-[#8ab4f0] mt-1">{metrics.active_sponsored_slots || 0}</p>
                        </div>
                        <div className="bg-[#121215] border border-[#222226] rounded-xl p-4">
                            <p className="text-xs text-[#a1a1aa]">Managed AI Runs (Month)</p>
                            <p className="text-2xl font-bold font-mono text-white mt-1">{metrics.managed_runs_this_month || 0}</p>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                        <div className="bg-[#121215] border border-[#222226] rounded-xl p-5 space-y-3">
                            <h2 className="text-sm font-semibold text-white">Top Targeted Repositories ({metrics.unique_repos_targeted} total)</h2>
                            {metrics.top_repos?.length ? (
                                <div className="space-y-2">
                                    {metrics.top_repos.map((r) => (
                                        <div key={r.repo_name} className="flex items-center justify-between p-2.5 rounded-lg bg-[#0c0c0c] border border-[#1f1f24] text-xs font-mono">
                                            <span className="text-white truncate">{r.repo_name}</span>
                                            <span className="text-amber-400 shrink-0">{r.contributions} started</span>
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <p className="text-xs text-[#71717a]">No repository contributions recorded yet.</p>
                            )}
                        </div>

                        <div className="bg-[#121215] border border-[#222226] rounded-xl p-5 space-y-3">
                            <h2 className="text-sm font-semibold text-white">Experience Tier Mix</h2>
                            <div className="space-y-2">
                                {Object.entries(metrics.experience_breakdown || {}).map(([tier, count]) => (
                                    <div key={tier} className="flex items-center justify-between p-2.5 rounded-lg bg-[#0c0c0c] border border-[#1f1f24] text-xs font-mono">
                                        <span className="text-[#d4d4d8]">{tier}</span>
                                        <span className="text-white">{count} users</span>
                                    </div>
                                ))}
                            </div>
                        </div>
                    </div>
                </>
            )}

            {/* UTM Campaign Link Builder */}
            <div className="bg-[#121215] border border-[#222226] rounded-xl p-5 space-y-3">
                <h2 className="text-sm font-semibold text-white">Tracked Launch Link Builder</h2>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                    <select
                        value={utmSource}
                        onChange={(e) => setUtmSource(e.target.value)}
                        className="bg-[#0c0c0c] border border-[#26262a] rounded-lg px-3 py-2 text-xs font-mono text-white"
                    >
                        {CAMPAIGN_CHANNELS.map((c) => (
                            <option key={c.id} value={c.id}>{c.label}</option>
                        ))}
                    </select>
                    <input
                        type="text"
                        value={utmRepo}
                        onChange={(e) => setUtmRepo(e.target.value)}
                        placeholder="Optional repo slug (owner/repo)"
                        className="bg-[#0c0c0c] border border-[#26262a] rounded-lg px-3 py-2 text-xs font-mono text-white"
                    />
                    <button type="button" onClick={handleCopyUrl} className="btn-primary text-xs px-4 py-2 whitespace-nowrap">
                        Copy Campaign URL
                    </button>
                </div>
                <div className="p-2.5 rounded-lg bg-[#0c0c0c] border border-[#222226] text-xs font-mono text-amber-300 break-all">
                    {generatedUrl}
                </div>
            </div>
        </div>
    );
}

import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { ROUTES } from '../constants';
import { programsAPI } from '../services/api';
import { issuesForOrg, issuesForRepo, withNext } from '../lib/navigation';
import { ListSkeleton } from '../components/Skeleton';

const PAGE_SIZE = 20;

// Dates are plain calendar days, so format them in UTC to avoid shifting by a day.
const formatDate = (iso) => new Date(`${iso}T00:00:00Z`).toLocaleDateString(undefined, {
    day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
});

const isPast = (iso) => iso < new Date().toISOString().slice(0, 10);

function ExternalLink({ href, children }) {
    if (!href) return null;
    return (
        <a href={href} target="_blank" rel="noopener noreferrer" className="text-accent-blue hover:underline">
            {children} ↗
        </a>
    );
}

function ProgramCard({ program }) {
    const next = program.milestones.find((m) => !isPast(m.date));
    return (
        <article className="v-card p-6 space-y-4">
            <div>
                <h2 className="text-[20px] font-bold tracking-[-0.02em] text-text-primary">
                    {program.name}{program.edition ? ` ${program.edition}` : ''}
                </h2>
                <p className="mt-2 text-sm text-text-secondary leading-relaxed">{program.summary}</p>
            </div>

            {program.milestones.length > 0 && (
                <ol className="space-y-2 text-sm">
                    {program.milestones.map((m) => (
                        <li key={m.label} className={`flex justify-between gap-4 ${m === next ? 'text-accent-blue font-semibold' : isPast(m.date) ? 'text-text-muted' : 'text-text-secondary'}`}>
                            <span>{m.label}{m === next ? ' (next)' : isPast(m.date) ? ' (passed)' : ''}</span>
                            <time dateTime={m.date} className="font-mono text-xs whitespace-nowrap">{formatDate(m.date)}</time>
                        </li>
                    ))}
                </ol>
            )}

            {program.projects.length > 0 && (
                <div>
                    <h3 className="text-xs font-medium text-text-muted mb-2">{program.projects_label}</h3>
                    <div className="flex flex-wrap gap-2">
                        {program.projects.map((slug) => (
                            <Link
                                key={slug}
                                to={slug.includes('/') ? issuesForRepo(slug) : issuesForOrg(slug)}
                                className="font-mono text-[11px] px-2.5 py-1 rounded-md bg-bg-well border border-border-default text-text-secondary hover:text-accent-blue"
                            >
                                {slug}
                            </Link>
                        ))}
                    </div>
                </div>
            )}

            <p className="text-xs text-text-muted">
                {program.note}{program.checked ? ` Checked ${formatDate(program.checked)}.` : ''}
            </p>
            <div className="flex flex-wrap gap-4 text-sm">
                <ExternalLink href={program.url}>Official site</ExternalLink>
                {program.source_url !== program.url && <ExternalLink href={program.source_url}>Dates and details</ExternalLink>}
            </div>
        </article>
    );
}

function OrgRow({ org }) {
    const issuesPath = org.github_repo ? issuesForRepo(org.github_repo) : org.github_owner ? issuesForOrg(org.github_owner) : null;
    return (
        <li className="py-5 flex flex-col sm:flex-row sm:items-start justify-between gap-4">
            <div className="min-w-0 space-y-2">
                <h3 className="text-[16px] font-semibold text-text-primary">{org.name}</h3>
                <p className="text-sm text-text-secondary">{org.tagline}</p>
                <p className="font-mono text-[11px] text-text-muted">{[...org.tech_tags, ...org.topic_tags].slice(0, 8).join(' · ')}</p>
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs">
                    <ExternalLink href={org.ideas_url}>Project ideas</ExternalLink>
                    <ExternalLink href={org.guidance_url}>Contributor guide</ExternalLink>
                    <ExternalLink href={org.ai_policy_url}>AI policy</ExternalLink>
                    <ExternalLink href={org.url}>GSoC page</ExternalLink>
                </div>
            </div>
            <div className="shrink-0 text-sm">
                {issuesPath
                    ? <Link to={issuesPath} className="v-btn-secondary v-btn-sm" aria-label={`Browse issues for ${org.name}`}>Browse issues</Link>
                    : <ExternalLink href={org.source_url || org.url}>Not on GitHub</ExternalLink>}
            </div>
        </li>
    );
}

export default function ProgramsPage() {
    const { isAuthenticated } = useAuth();
    const [programs, setPrograms] = useState(null);
    const [gsoc, setGsoc] = useState(null);
    const [error, setError] = useState('');
    const [query, setQuery] = useState('');
    const [limit, setLimit] = useState(PAGE_SIZE);

    useEffect(() => {
        let active = true;
        programsAPI.list()
            .then((data) => { if (active) setPrograms(data); })
            .catch((err) => { if (active) { setPrograms([]); setError(err.message || 'Could not load programs.'); } });
        programsAPI.gsocOrgs()
            .then((data) => { if (active) setGsoc(data); })
            .catch(() => { if (active) setGsoc({ orgs: [] }); });
        return () => { active = false; };
    }, []);

    const matches = useMemo(() => {
        const words = query.toLowerCase().split(/\s+/).filter(Boolean);
        return (gsoc?.orgs || []).filter((org) => {
            const text = [org.name, org.tagline, ...org.tech_tags, ...org.topic_tags].join(' ').toLowerCase();
            return words.every((word) => text.includes(word));
        });
    }, [gsoc, query]);

    const isOlderList = gsoc?.year && gsoc.year < 2027;

    const content = (
        <div className="max-w-[1440px] w-full mx-auto px-5 md:px-[clamp(20px,4.5vw,72px)] py-10 pb-16 text-text-primary">
            <section className="pb-8 border-b border-border-default">
                <h1 className="text-[clamp(34px,3.8vw,48px)] font-bold tracking-[-0.03em] leading-[1.08]">Open source programs</h1>
                <p className="mt-3 text-[15px] text-text-secondary max-w-2xl">
                    Find a program, choose an organization, and start with one of its open issues. Early, useful contributions help mentors get to know you before you apply.
                </p>
            </section>

            {error && <p className="mt-6 text-sm text-red-300" role="alert">{error}</p>}

            <section className="mt-8 grid grid-cols-1 lg:grid-cols-2 gap-5 items-start" aria-label="Programs">
                {programs === null
                    ? <div className="v-card p-6 lg:col-span-2"><ListSkeleton rows={4} /></div>
                    : programs.map((program) => <ProgramCard key={program.slug} program={program} />)}
            </section>

            <section className="mt-12" aria-labelledby="gsoc-orgs">
                <h2 id="gsoc-orgs" className="text-[22px] font-bold tracking-[-0.02em]">
                    Google Summer of Code organizations{gsoc?.year ? ` (${gsoc.year})` : ''}
                </h2>
                {isOlderList && (
                    <p className="mt-2 text-sm text-text-secondary max-w-2xl">
                        These took part in {gsoc.year}. The 2027 list is due on February 18, 2027, and returning is not guaranteed.
                    </p>
                )}

                {gsoc === null ? (
                    <div className="v-card p-6 mt-5"><ListSkeleton rows={5} /></div>
                ) : gsoc.orgs.length === 0 ? (
                    <p className="v-card p-6 mt-5 text-sm text-text-secondary">
                        The organization list is unavailable right now.{' '}
                        <ExternalLink href={gsoc.source_url || 'https://summerofcode.withgoogle.com/'}>Browse it on Google&apos;s site</ExternalLink>
                    </p>
                ) : (
                    <>
                        <label className="block mt-5 max-w-xl">
                            <span className="block text-[13px] font-medium text-text-secondary mb-2">Search by name, technology or topic</span>
                            <input
                                type="search"
                                className="v-input"
                                placeholder="python machine learning"
                                value={query}
                                onChange={(e) => { setQuery(e.target.value); setLimit(PAGE_SIZE); }}
                            />
                        </label>
                        <p className="mt-3 font-mono text-xs text-text-muted" role="status">{matches.length} organizations</p>
                        <ul className="mt-2 divide-y divide-border-default border-y border-border-default">
                            {matches.slice(0, limit).map((org) => <OrgRow key={org.url} org={org} />)}
                        </ul>
                        {matches.length > limit && (
                            <button type="button" className="v-btn-secondary v-btn-sm mt-5" onClick={() => setLimit(limit + PAGE_SIZE)}>
                                Show more
                            </button>
                        )}
                        <p className="mt-4 text-xs text-text-muted">
                            Source: <ExternalLink href={gsoc.source_url}>Google Summer of Code</ExternalLink>. Vectr is not affiliated with these programs.
                        </p>
                    </>
                )}
            </section>
        </div>
    );

    if (isAuthenticated) return content;
    return (
        <div className="min-h-screen bg-bg-canvas">
            <header className="border-b border-border-default bg-bg-shell">
                <div className="max-w-[1440px] mx-auto h-[74px] px-5 md:px-[clamp(20px,4.5vw,72px)] flex items-center justify-between gap-4">
                    <Link to={ROUTES.HOME} className="vectr-wordmark">
                        <img src="/figma/vectr-mark.svg" alt="" width="28" height="28" />
                        <span className="vectr-wordmark-text !text-[18px]">VECTR</span>
                    </Link>
                    <Link to={withNext(ROUTES.LOGIN, ROUTES.PROGRAMS)} className="v-btn-secondary v-btn-sm">Sign in</Link>
                </div>
            </header>
            <main>{content}</main>
        </div>
    );
}

import React from "react";

/**
 * Features section adapted from Aceternity UI, customized for Vectr.
 * Shows on the right side of the login page.
 */
export default function FeaturesSection() {
    const features = [
        {
            title: "AI-Powered Issue Discovery",
            description:
                "Find low-congestion open source issues matched to your skill level using Vectr AI.",
            skeleton: <SkeletonOne />,
            className:
                "col-span-1 lg:col-span-4 border-b lg:border-r border-[#202835]",
        },
        {
            title: "Smart Code Guidance",
            description:
                "Get AI-driven walkthroughs, summaries, and testing steps for every issue.",
            skeleton: <SkeletonTwo />,
            className: "border-b col-span-1 lg:col-span-2 border-[#202835]",
        },
        {
            title: "Auto Draft PRs",
            description:
                "Generate pull request drafts with AI-assisted diffs and commit analysis.",
            skeleton: <SkeletonThree />,
            className:
                "col-span-1 lg:col-span-3 lg:border-r border-[#202835]",
        },
        {
            title: "Global Open Source Impact",
            description:
                "Join thousands of developers contributing to projects around the world with Vectr.",
            skeleton: <SkeletonFour />,
            className: "col-span-1 lg:col-span-3 border-b lg:border-none",
        },
    ];

    return (
        <div className="login-right">
            <div className="login-features-wrapper">
                <div className="features-section">
                    <div className="features-header">
                        <h4 className="features-title">
                            Everything you need to contribute
                        </h4>
                        <p className="features-subtitle">
                            From AI-powered issue matching to automated PR drafts, Vectr
                            streamlines your open source journey end-to-end.
                        </p>
                    </div>
                    <div className="features-grid-wrapper">
                        <div className="features-grid">
                            {features.map((feature) => (
                                <FeatureCard key={feature.title} className={feature.className}>
                                    <FeatureTitle>{feature.title}</FeatureTitle>
                                    <FeatureDescription>{feature.description}</FeatureDescription>
                                    <div className="feature-skeleton-wrapper">{feature.skeleton}</div>
                                </FeatureCard>
                            ))}
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

const FeatureCard = ({ children, className }) => {
    return (
        <div className={["feature-card", className].filter(Boolean).join(" ")}>
            {children}
        </div>
    );
};

const FeatureTitle = ({ children }) => {
    return <p className="feature-title">{children}</p>;
};

const FeatureDescription = ({ children }) => {
    return <p className="feature-description">{children}</p>;
};

/* ─── Skeleton One: Dashboard Preview ─────────────────────────────── */
const SkeletonOne = () => {
    return (
        <div className="skeleton-one">
            <div className="skeleton-one-card">
                <div className="skeleton-one-inner">
                    <img
                        src="/feature-dashboard.png"
                        alt="Vectr dashboard preview"
                        width={800}
                        height={800}
                        className="skeleton-one-img"
                    />
                </div>
            </div>
        </div>
    );
};

/* ─── Skeleton Two: Language Chips ────────────────────────────────── */
const SkeletonTwo = () => {
    const languagesRow1 = [
        { name: "Python", color: "#3572A5" },
        { name: "JavaScript", color: "#f1e05a" },
        { name: "TypeScript", color: "#3178c6" },
        { name: "Rust", color: "#dea584" },
        { name: "Go", color: "#00ADD8" },
    ];
    const languagesRow2 = [
        { name: "C++", color: "#f34b7d" },
        { name: "Ruby", color: "#701516" },
        { name: "Java", color: "#b07219" },
        { name: "Kotlin", color: "#A97BFF" },
        { name: "Swift", color: "#F05138" },
    ];

    return (
        <div className="skeleton-two">
            <div className="skeleton-two-fade-left"></div>
            <div className="skeleton-two-fade-right"></div>
            <div className="skeleton-two-row">
                {languagesRow1.map((lang, idx) => (
                    <div
                        key={"row1-" + idx}
                        className="skeleton-two-card transition-transform duration-150 hover:scale-105 hover:z-20"
                    >
                        <div className="skeleton-two-card-inner">
                            <span
                                className="skeleton-two-dot"
                                style={{ backgroundColor: lang.color }}
                            />
                            <span className="skeleton-two-name">{lang.name}</span>
                        </div>
                    </div>
                ))}
            </div>
            <div className="skeleton-two-row" style={{ marginLeft: "20px" }}>
                {languagesRow2.map((lang, idx) => (
                    <div
                        key={"row2-" + idx}
                        className="skeleton-two-card transition-transform duration-150 hover:scale-105 hover:z-20"
                    >
                        <div className="skeleton-two-card-inner">
                            <span
                                className="skeleton-two-dot"
                                style={{ backgroundColor: lang.color }}
                            />
                            <span className="skeleton-two-name">{lang.name}</span>
                        </div>
                    </div>
                ))}
            </div>
        </div>
    );
};

/* ─── Skeleton Three: Diff Preview ───────────────────────────────── */
const SkeletonThree = () => {
    return (
        <div className="skeleton-three">
            <div className="skeleton-three-inner">
                <div className="skeleton-diff">
                    <div className="skeleton-diff-header">
                        <span className="skeleton-diff-filename">
                            src/core/matching.py
                        </span>
                        <span className="skeleton-diff-badge">+12 -3</span>
                    </div>
                    <div className="skeleton-diff-body">
                        <div className="skeleton-diff-line skeleton-diff-context">
                            <span className="skeleton-diff-ln">14</span>
                            <span>def match_issues(profile):</span>
                        </div>
                        <div className="skeleton-diff-line skeleton-diff-remove">
                            <span className="skeleton-diff-ln">15</span>
                            <span>- score = simple_match(profile)</span>
                        </div>
                        <div className="skeleton-diff-line skeleton-diff-add">
                            <span className="skeleton-diff-ln">15</span>
                            <span>+ score = nova.embed(profile)</span>
                        </div>
                        <div className="skeleton-diff-line skeleton-diff-add">
                            <span className="skeleton-diff-ln">16</span>
                            <span>+ rank = sort_by_skill(score)</span>
                        </div>
                        <div className="skeleton-diff-line skeleton-diff-context">
                            <span className="skeleton-diff-ln">17</span>
                            <span>  return rank</span>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

/* ─── Skeleton Four: Global Contribution Routes ─────────────────── */
const WORLD_ROUTES = [
    { start: { lat: 37.7749, lng: -122.4194 }, end: { lat: 51.5074, lng: -0.1278 } },   // SF → London
    { start: { lat: 51.5074, lng: -0.1278 }, end: { lat: 28.6139, lng: 77.209 } },      // London → New Delhi
    { start: { lat: 28.6139, lng: 77.209 }, end: { lat: 35.6762, lng: 139.6503 } },     // New Delhi → Tokyo
    { start: { lat: -33.8688, lng: 151.2093 }, end: { lat: 37.7749, lng: -122.4194 } }, // Sydney → SF
];

const projectPoint = (lat, lng) => ({
    x: (lng + 180) * (800 / 360),
    y: (90 - lat) * (400 / 180),
});

const SkeletonFour = () => {
    return (
        <div className="skeleton-four">
            <div className="relative w-full max-w-[460px] aspect-[2/1] flex items-center justify-center">
                <img
                    src="/world-map.svg"
                    alt=""
                    width="800"
                    height="400"
                    draggable={false}
                    className="w-full h-full object-contain pointer-events-none select-none [mask-image:linear-gradient(to_bottom,transparent,white_12%,white_88%,transparent)]"
                />
                <svg viewBox="0 0 800 400" className="absolute inset-0 w-full h-full pointer-events-none" aria-hidden="true">
                    <defs>
                        <linearGradient id="route-grad" x1="0%" y1="0%" x2="100%" y2="0%">
                            <stop offset="0%" stopColor="#579dff" stopOpacity="0.2" />
                            <stop offset="50%" stopColor="#579dff" stopOpacity="1" />
                            <stop offset="100%" stopColor="#4bce97" stopOpacity="0.85" />
                        </linearGradient>
                    </defs>
                    {WORLD_ROUTES.map(({ start, end }, i) => {
                        const p1 = projectPoint(start.lat, start.lng);
                        const p2 = projectPoint(end.lat, end.lng);
                        const midX = (p1.x + p2.x) / 2;
                        const midY = Math.min(p1.y, p2.y) - 50;
                        return (
                            <g key={i}>
                                <path
                                    d={`M ${p1.x} ${p1.y} Q ${midX} ${midY} ${p2.x} ${p2.y}`}
                                    fill="none"
                                    stroke="url(#route-grad)"
                                    strokeWidth="1.8"
                                />
                                <circle cx={p1.x} cy={p1.y} r="7" fill="#579dff" fillOpacity="0.22" />
                                <circle cx={p1.x} cy={p1.y} r="3.2" fill="#579dff" />
                                <circle cx={p2.x} cy={p2.y} r="7" fill="#4bce97" fillOpacity="0.22" />
                                <circle cx={p2.x} cy={p2.y} r="3.2" fill="#4bce97" />
                            </g>
                        );
                    })}
                </svg>
            </div>
        </div>
    );
};

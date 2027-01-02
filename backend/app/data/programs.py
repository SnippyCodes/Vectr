"""Open source programs shown on /programs.

To add a program, append an entry. Only list dates published by the organizer,
and update `checked` whenever you verify them. `checked: None` means the entry
is a link only and makes no claim about dates.
"""

PROGRAMS = [
    {
        "slug": "gsoc",
        "name": "Google Summer of Code",
        "edition": "2027",
        "summary": "Paid, mentored open source projects with organizations selected by Google. You apply with a written proposal.",
        "url": "https://summerofcode.withgoogle.com/",
        "source_url": "https://developers.google.com/open-source/gsoc/timeline",
        "checked": "2027-01-02",
        "milestones": [
            {"label": "Organizations announced", "date": "2027-02-18"},
            {"label": "Proposals open", "date": "2027-03-15"},
            {"label": "Proposal deadline (18:00 UTC)", "date": "2027-03-30"},
            {"label": "Accepted contributors announced", "date": "2027-04-29"},
            {"label": "Coding begins", "date": "2027-05-24"},
        ],
        "note": "Dates can shift. Confirm them on the official timeline.",
        "projects": [],
    },
    {
        "slug": "esoc",
        "name": "European Summer of Code",
        "edition": "2026",
        "summary": "Stipends for contributors new to open source, run by hubs across Europe. You register, then apply to specific projects.",
        "url": "https://www.esoc.dev/",
        "source_url": "https://github.com/european-summer-of-code/esoc2026",
        "checked": "2027-01-02",
        "milestones": [],
        "note": "2027 dates are not announced yet. In 2026, applications ran from February 18 to April 30 in two batches.",
        "projects_label": "Affiliated projects in 2026",
        "projects": [
            "aiondemand", "openml", "prefix-dev/pixi", "pgmpy/pgmpy", "pykalman/pykalman",
            "sktime/pytorch-forecasting", "pytorch-tabular/pytorch_tabular", "gc-os-ai/pyaptamer",
            "conda/rattler", "sktime/skbase", "shap/shap", "sktime/skpro", "sktime/sktime",
        ],
    },
    {
        "slug": "outreachy",
        "name": "Outreachy",
        "edition": None,
        "summary": "Paid, remote internships in open source for people who face under-representation or discrimination in tech.",
        "url": "https://www.outreachy.org/",
        "source_url": "https://www.outreachy.org/",
        "checked": None,
        "milestones": [],
        "note": "See the official site for current dates and eligibility.",
        "projects": [],
    },
    {
        "slug": "lfx",
        "name": "LFX Mentorship",
        "edition": None,
        "summary": "Mentorships on Linux Foundation projects, offered in several terms.",
        "url": "https://mentorship.lfx.linuxfoundation.org/",
        "source_url": "https://mentorship.lfx.linuxfoundation.org/",
        "checked": None,
        "milestones": [],
        "note": "See the official site for current terms and projects.",
        "projects": [],
    },
    {
        "slug": "hacktoberfest",
        "name": "Hacktoberfest",
        "edition": None,
        "summary": "A month-long open source event each October that welcomes first-time contributors.",
        "url": "https://hacktoberfest.com/",
        "source_url": "https://hacktoberfest.com/",
        "checked": None,
        "milestones": [],
        "note": "See the official site for current rules.",
        "projects": [],
    },
]

# Google publishes each year's organizations on this date. Before it, show the previous year.
GSOC_ORGS_PUBLISHED = {2027: "2027-02-18"}
GSOC_LATEST_KNOWN_YEAR = 2026

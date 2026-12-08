# Vectr Launch & Awareness Kit (`vectropensource.me`)

Pre-tagged UTM links flow directly into PostHog (`utm_source`, `utm_medium`) and Vercel Analytics so you can compare which channel drives real signups and connected PATs.

---

## 1. Zero-Code Dashboards to Turn On Today
1. **Cloudflare Analytics (DNS level):** Open Cloudflare -> `vectropensource.me` -> **Analytics & Logs -> Traffic** and **Web Analytics** (shows all human + bot requests even with ad-blockers).
2. **Vercel Analytics:** Enable **Analytics** in your Vercel project dashboard (wired via `<Analytics />` in `App.jsx`).
3. **PostHog Conversion Funnel:** Create a free project at `https://us.posthog.com`, set `VITE_POSTHOG_KEY` in Vercel Environment Variables, and inspect the 5-step funnel: `landing_viewed` -> `demo_repo_previewed` -> `signup_completed` -> `pat_connected` -> `pr_submitted`.
4. **Founder Metrics Page (`/growth`):** Add `FOUNDER_EMAILS=your@email.com` in backend `.env.prod` to view live Postgres conversion totals + generate UTM links inside Vectr.

---

## 2. Show HN Post
**Title:** `Show HN: Vectr – Find low-congestion GitHub issues and get an AI PR roadmap`

**URL:** `https://vectropensource.me/?utm_source=show_hn&utm_medium=launch`

**Body:**
> Hi HN! Most developers who want to contribute to open source hit the same wall: popular repos have 400+ open issues, half already have draft PRs attached, and jumping into a large unfamiliar codebase is intimidating.
>
> I built **Vectr** (`https://vectropensource.me/?utm_source=show_hn&utm_medium=launch`) to fix both sides:
> - **Opportunity & Congestion Scoring:** Scores repos and open issues by maintainer review speed and starter friendliness.
> - **Codebase Walkthroughs:** Summarizes an issue, points to relevant files, suggests testing steps, and helps draft a clean PR from your fork commits.
> - **Live Zero-Login Explorer:** Paste any `owner/repo` on the homepage to inspect scored issues before creating an account.
>
> Tech stack: FastAPI + Postgres/SQLite + React/Tailwind + multi-provider BYOK AI (Groq/OpenRouter with 429 auto-rotation, Gemini, Bedrock). Would love feedback on what still feels clunky!

---

## 3. Reddit (`r/opensource`, `r/ExperiencedDevs`, `r/learnprogramming`)
**Title:** `I built a free tool that scores GitHub repos by maintainer congestion and gives you an AI roadmap for your first PR`

**Body:**
> Trying to pick your next open-source issue usually means scrolling through dozens of stale threads. I put together **Vectr** (`https://vectropensource.me/?utm_source=reddit&utm_medium=launch`) where you can:
> 1. Inspect any public repo on the landing page without signing up.
> 2. See congestion levels and acceptance likelihood per issue.
> 3. Get step-by-step testing instructions and PR draft help from your fork commits.
>
> Built as an open project; happy to hear which languages or repos you want prioritized next.

---

## 4. DEV.to Article Outline
- **URL Link:** `https://vectropensource.me/?utm_source=devto&utm_medium=launch`
- **Title:** `Why First-Time Open Source Contributors Quit (And How I Built Vectr to Fix the Issue Discovery Funnel)`
- **Sections:**
  1. The 50-comment stale issue trap (`0-500` vs `300-8,000` star sweet spot)
  2. How Opportunity & Congestion scoring works under the hood (`repos.py`)
  3. Generating testing checklists and PR drafts from fork diffs
  4. Try your own repo live at `https://vectropensource.me/explore?utm_source=devto`

---

## 5. Maintainer Outreach / `CONTRIBUTING.md` Badge
Paste this one-line badge into any repo's `CONTRIBUTING.md` (replace `owner/repo`):
```markdown
[![Open in Vectr](https://img.shields.io/badge/Open_in-Vectr-f59e0b?style=for-the-badge)](https://vectropensource.me/?repo=owner/repo&utm_source=github_badge)
```

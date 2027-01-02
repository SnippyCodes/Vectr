# Vectr

**Open-Source Issue Discovery & AI PR Copilot**

Vectr helps developers find low-congestion, high-opportunity GitHub issues, understand unfamiliar codebases with read-only AI roadmaps (**Nova**), and open cleaner pull requests. It also helps newcomers prepare for programs such as Google Summer of Code and European Summer of Code. Live at **[vectropensource.me](https://vectropensource.me)**.

---

## Features

- **Issue Discovery** — Searches live, unassigned GitHub issues by language, experience level, type and organization. Repository opportunity scores are estimates based on stars and open issue counts, not measured review speed.
- **Open Source Programs** — Key dates for GSoC 2027, ESoC information, and a searchable list of GSoC organizations with their ideas lists, contributor guides and AI policies.
- **Project Rules** — Shows each repository's contributing guide and starts your draft from its pull request template.
- **Nova AI Copilot** — Read-only roadmap builder with issue summaries, affected file hints, and concrete verification steps (OpenRouter + user BYOK for Groq, OpenRouter, Gemini, OpenAI, or Ollama).
- **Draft PR Studio** — Reads the `fix/issue-N` branch on your fork through the GitHub API, checks the structure of your draft, and opens the pull request against the project's default branch. Vectr does not run your tests.
- **Proposal Export** — Copies your pull requests as a Markdown list for program applications.
- **Encrypted GitHub PAT Storage** — Fernet-encrypted in Postgres. Only the `public_repo` scope is needed.
- **Razorpay Billing & Geo Pricing** — Free forever with BYOK; optional prepaid Pro passes (`₹249 / 30d` INR or `$9 / 30d` USD) and B2B Sponsored Repository Slots (`$99 / 30d`).
- **Multi-Provider Auth** — Google, GitHub, and email/password sign-in via Firebase Auth + FastAPI JWTs.

---

## Production Architecture (`$0/mo` Hybrid)

| Layer | Service |
| --- | --- |
| **Frontend** | React 19 + Vite + Tailwind CSS (`vectropensource.me`) on **Vercel** |
| **Backend API** | FastAPI (Python) on **Azure Container Apps** (Consumption, `uaenorth`) |
| **Database** | **Neon Postgres** (SQLAlchemy, pooled, `?sslmode=require`) |
| **AI Providers** | **OpenRouter** (managed failover) + **BYOK** (Groq, OpenRouter, Gemini, OpenAI, Ollama) |
| **Payments** | **Razorpay** Orders API + Checkout JS modal |
| **Auth** | **Firebase Auth** (Google, GitHub, Email) |
| **CI/CD** | GitHub Actions (`Verify` + passwordless OIDC `deploy-azure.yml` via `ghcr.io`) |

---

## Local Development

### Backend

```powershell
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r backend/requirements.txt
copy backend\.env.example backend\.env
cd backend
uvicorn app.main:app --reload
```

Runs at `http://localhost:8000` (uses local SQLite if `DATABASE_URL` is unset). Interactive docs at `http://localhost:8000/docs`.

### Frontend

```powershell
cd frontend/vectr-app
npm install
copy .env.example .env
npm run dev
```

Runs at `http://localhost:5173`.

---

## Verification

```powershell
pytest backend/tests -q
npm --prefix frontend/vectr-app run lint
npm --prefix frontend/vectr-app run build
node scripts/test-client-api.mjs
```

See [DEPLOYMENT.md](DEPLOYMENT.md) for Azure Container Apps deployment and secret configuration.

---

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Report vulnerabilities through [SECURITY.md](SECURITY.md).

---

## License

[MIT](LICENSE) — built by [@SnippyCodes](https://github.com/SnippyCodes).

# Vectr

**Open-Source Issue Discovery & AI PR Copilot**

Vectr helps developers find low-congestion, high-opportunity GitHub issues, understand unfamiliar codebases with read-only AI roadmaps (**Nova**), and draft cleaner pull requests faster. Live at **[vectropensource.me](https://vectropensource.me)**.

---

## Features

- **Issue Discovery & Opportunity Scoring** — Ranks live GitHub repositories by maintainer review speed and issue congestion.
- **Nova AI Copilot** — Read-only roadmap builder with issue summaries, affected file hints, and concrete verification steps (OpenRouter + user BYOK for Groq, OpenRouter, Gemini, OpenAI, or Ollama).
- **Draft PR Studio** — Turns your fork diff and commit history into a Conventional Commit PR title, structured body, and readiness check.
- **Encrypted GitHub PAT Storage** — Fernet-encrypted PAT storage in Postgres.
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

## License

MIT — built by [@SnippyCodes](https://github.com/SnippyCodes).

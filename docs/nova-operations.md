# Nova release checks

Deploy the API before the web client. The client checks for `nova_protocol: 2` in
`GET /health` before calling `POST /nova/ask`. An old backend can otherwise
return a placeholder with HTTP 200. Health confirms compatibility only.

## Configuration

- Use HTTPS and point the frontend build's `VITE_API_URL` at the matching API.
  Keep `VITE_USE_NOVA` and backend `USE_NOVA` enabled. Leave
  `VECTR_LOCAL_PREVIEW` unset in production.
- Configure production database credentials, a stable JWT signing secret and
  a Fernet encryption key outside the repository. Set `ENV=production`.
- Select Groq in Settings and enter a newly issued key in the API key field,
  or provision `GROQ_API_KEY` on the backend. The browser keeps keys in memory.
  A refresh or sign-out clears them. A key being set does not verify access.
  Keep provider secrets out of frontend build variables, logs and analytics.
- Exclude request headers, bodies and chat responses from proxy and tracing
  logs. The app saves issue conversations with contribution progress.
  Use only repositories and providers approved for that data.

## Chat behavior and limits

Each run includes the latest question, up to seven prior messages and issue
context. The assistant can request one additional read of up to two available
snapshots. Repository analysis may be cached, test notes are user records and
PR changes come from the browser. None prove a test passed. A proposal can
be applied in the UI. Chat has no shell, repository write or PR publishing tool.

The chat endpoint limits requests to 20 per minute per client IP per worker
and admits eight concurrent runs per worker. The response deadline is 48 seconds.
Provider retries on HTTP 429 can increase billable attempts. A timeout does
not cancel an already running provider request. Set an upstream request size
limit, shared quotas and provider spending limits before scaling. Verify trusted
proxy IP forwarding and set the proxy response timeout above 48 seconds.

## Release smoke test

1. Run `python -m pytest backend/tests -q`, frontend lint and build, and
   `node scripts/test-client-api.mjs`. The latter uses an isolated database
   and a simulated provider.
2. Check the deployed API health response and frontend API origin. With a
   staging account and a fresh, low-quota key, open a public issue. Ask for
   a short summary and compare it to the actual description.
3. Request a plan. Discard it and confirm the existing approach is unchanged.
   Apply a second proposal and verify the saved issue after reopening.
   Review a sample PR diff, then discard the draft without publishing.
4. Test a rejected fixture key. Verify that the question is restored, the key
   stays out of the UI and logs, and a replacement key can answer it.
5. Measure latency and rate limits under expected load. If compatibility or
   inference fails, pause rollout and restore the last working frontend and API
   pair. The Azure deployment workflow updates the backend container image but
   does not roll back or release the frontend automatically.

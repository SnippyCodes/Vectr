# Deploying Vectr on Microsoft Azure (`$0/mo` Hybrid)

Recommended stack for **Azure for Students** (`$0/mo` baseline):
- **Backend API:** Azure Container Apps (Consumption plan, `min-replicas: 0`, `0.25 vCPU / 0.5 GiB`)
- **Container Registry:** GitHub Container Registry (`ghcr.io/snippycodes/vectr-api`) — `$0/mo`
- **Database:** Neon Postgres Free Tier (`?sslmode=require`) — `$0/mo`
- **Frontend:** Vercel Free or Azure Static Web Apps Free (`https://vectropensource.me`) — `$0/mo`
- **Payments:** Razorpay Orders API + Webhooks

> `render.yaml` is temporarily kept as a fallback until Azure is verified live.

---

## 1. Provision Azure Resources (PowerShell)

```powershell
# 1. Sign in to Azure for Students
az login
az account show --query "{name:name, id:id, state:state}" -o table

# 2. Create isolated resource group & Container Apps environment
$RG = "vectr-prod-rg"
$LOC = "uaenorth"   # Current production region

az group create --name $RG --location $LOC
az containerapp env create --name vectr-env --resource-group $RG --location $LOC

# 3. Create the Container App (scales to zero when idle)
# Uses a placeholder image until the first GitHub Actions push to ghcr.io completes.
az containerapp create `
  --name vectr-api `
  --resource-group $RG `
  --environment vectr-env `
  --image mcr.microsoft.com/azuredocs/containerapps-helloworld:latest `
  --target-port 8000 `
  --ingress external `
  --cpu 0.25 --memory 0.5Gi `
  --min-replicas 0 --max-replicas 1
```

## 2. Configure Secrets & Environment Variables

Store sensitive values as **Container App Secrets** (never plain env vars or git):

```powershell
az containerapp secret set --name vectr-api --resource-group $RG --secrets `
  database-url="<NEON_DATABASE_URL_WITH_SSLMODE_REQUIRE>" `
  encryption-key="<FERNET_KEY>" `
  jwt-secret="<RANDOM_64_CHARACTER_STRING>" `
  groq-api-key="<GROQ_KEY>" `
  razorpay-key-id="<RAZORPAY_KEY_ID>" `
  razorpay-key-secret="<RAZORPAY_KEY_SECRET>" `
  razorpay-webhook-secret="<RAZORPAY_WEBHOOK_SECRET>"

az containerapp update --name vectr-api --resource-group $RG --set-env-vars `
  ENV=production `
  DATABASE_URL=secretref:database-url `
  ENCRYPTION_KEY=secretref:encryption-key `
  JWT_SECRET=secretref:jwt-secret `
  AI_PROVIDER=groq `
  GROQ_API_KEY=secretref:groq-api-key `
  FIREBASE_PROJECT_ID=vectropensource `
  FRONTEND_URL=https://vectropensource.me `
  PUBLIC_APP_URL=https://vectropensource.me `
  FOUNDER_EMAILS=your-founder-email@example.com `
  BILLING_ENABLED=true `
  RAZORPAY_KEY_ID=secretref:razorpay-key-id `
  RAZORPAY_KEY_SECRET=secretref:razorpay-key-secret `
  RAZORPAY_WEBHOOK_SECRET=secretref:razorpay-webhook-secret
```

- `ENV=production` turns on the missing-secret checks, hides `/docs`, and makes rate limits use the client address added by the Azure ingress. Set it only behind that ingress.
- Generate `JWT_SECRET` with `python -c "import secrets; print(secrets.token_urlsafe(48))"`. Adding or changing it signs everyone out.
- Never change `ENCRYPTION_KEY` on a live deployment. Saved GitHub tokens become unreadable.

## 3. Configure GitHub Actions OIDC (No Stored Azure Passwords)

Create an Azure AD app + federated credential for `SnippyCodes/Vectr`, then add these **GitHub Repository Secrets**:
- `AZURE_CLIENT_ID`
- `AZURE_TENANT_ID`
- `AZURE_SUBSCRIPTION_ID`

And optional **Repository Variables**:
- `AZURE_RESOURCE_GROUP` (default: `vectr-prod-rg`)
- `AZURE_CONTAINER_APP` (default: `vectr-api`)

Trigger **Actions → Deploy Backend to Azure → Run workflow** once to push `ghcr.io/snippycodes/vectr-api:latest` and update `vectr-api`.

## 4. Cut Over Frontend & Razorpay

1. Get your Azure API URL:
   ```powershell
   az containerapp show --name vectr-api --resource-group $RG --query "properties.configuration.ingress.fqdn" -o tsv
   ```
2. Set `VITE_API_URL=https://<fqdn>` in Vercel / Azure Static Web Apps and redeploy frontend.
3. Verify `https://<fqdn>/health` returns `200 OK`.
4. In **Razorpay Dashboard → Settings → Webhooks**, point the webhook to `https://<fqdn>/billing/webhook` subscribed to `payment.captured`, `order.paid` and `refund.processed`. Turn on automatic payment capture.
5. Run one Razorpay **Test Mode** payment (`success@razorpay`) before enabling Live Mode keys. Close the tab before the success message once, to confirm the webhook alone activates the plan, then refund it.
6. Full refunds remove the matching pass or slot. Partial refunds, and refunds of passes that have already run out, are logged as `needs_review` or `needs_manual_review` and must be handled by hand.

## 5. Manual AWS Console Cleanup (Avoid Surprise Charges)

Check **AWS Console (`us-east-1`)** and clean up anything previously created:
1. **Lightsail** → Delete `vectr-backend-prod` instance and release `vectr-static-ip`.
2. **S3** → Empty and delete `vectr-production-backups` (if created).
3. **IAM** → Deactivate and delete any Vectr access keys.
4. **EC2 → Key Pairs** → Delete `vectr-key` (and delete any local `.pem` file).
5. **Billing → Budgets** → Keep a `$1` zero-spend alert active.

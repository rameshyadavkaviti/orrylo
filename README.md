# ORRYLO — Public Source of Truth

ORRYLO combines an informational/disclosure website with a separately deployed Phase 1 research runtime for persistent software-agent identities. The objective is increasingly human-like economic behavior over time; this is not yet an empirically verified result.

## Public site architecture

The website provides independent routes: `/`, `/vision`, `/technology`, `/rylo`, `/transparency`, and `/status`. Shared fixed navigation and footer live in the Next.js App Router root layout. As of 2026-12-06, the public RYLO purchase modal and Albedo purchase entry points have been removed. The RYLO page remains informational and links to external Stellar Explorer asset and issuer details. Do not restore website purchase functionality without new owner approval. Unreleased financial roadmaps and token-allocation proposals are not presented in public website routes or quote API responses. The public focus is human-centered AI research, with clear limitations and market-risk disclosures. Next.js generates the sitemap at `/sitemap.xml`.

## Stack

Next.js App Router, React 19, TypeScript/TSX, Tailwind CSS. Official RYLO logo is available at `/logo.png`.

## Run

Requires Node.js 22.12+.

```sh
npm install
npm run dev
npm run typecheck
npm run build
npm start
```

Railway: set build command `npm run build` and start command `npm start`. Runtime honors `PORT` (default 3000); `/healthz` responds with JSON.

## Agent Core

The isolated service in [`services/agent-core`](services/agent-core) verifies environment-configured Stellar key pairs and immediately creates durable, unique agents with separate causal seeds, state, memory, narratives, episodes and evaluations. It has no transaction-signing or submission adapter. See its README and design manifest for contracts and evidence boundaries.

## Source of truth

Read [AGENTS.md](AGENTS.md), [product scope](docs/PRODUCT_SCOPE.md), [decisions](docs/DECISIONS.md), [architecture](docs/ARCHITECTURE.md), [claims](docs/CLAIMS_AND_EVIDENCE.md), [integrity](docs/MARKET_INTEGRITY.md), and [deployment](docs/DEPLOYMENT.md). The website remains informational and operationally separate from Agent Core. No live trading execution is authorized. Do not import private VEYRIX data, keys or secrets.

## Legacy RYLO bonus backend (not exposed on the public website)

The repository retains backend code for the previously designed 36% RYLO promotional bonus for eligible website purchases of at least 500 RYLO. This is legacy functionality only: the public website purchase flow has been removed, so the campaign is not accessible to visitors through orrylo.com. Do not activate, advertise or treat this campaign as available without new owner approval and a separately verified purchase and fulfillment flow.

Server-side API stores a transaction hash when the legacy site flow prepares the buyer's exact Stellar XDR, then the isolated payout worker independently verifies its successful source account, path payment and destination on Horizon. Durable PostgreSQL records, an advisory lock and an on-chain-identifiable signed payout envelope prevent duplicate transfers. A payout that cannot be reconciled stays in manual review, not auto re-signed.

Provisioning and activation details below are retained for historical maintenance only. They do not authorize restoring the website purchase interface. Never put a funding wallet secret into the web service.

In a separate Railway service from this repository, the historical worker start command is `npm run bonus:worker`. Its signer secret belongs only in that worker's sealed Railway environment variable. The source wallet must be different from the issuer and funded with transferable RYLO and XLM. The website must not display this campaign as active.

### Bonus anti-abuse and payout activation

The legacy flow required Albedo to sign a fresh, short-lived wallet-ownership challenge before the website prepared a transaction. The server verified the signature and consumed the nonce atomically with the budget reservation. This mechanism is not currently reachable from the public website.

### Updated bonus promotion terms (2026-11-25)

Promotion `rylo_bonus_v2` replaced the original unactivated 50%-over-1,000 preview. The historic minimum was 500 RYLO inclusive; the historic bonus rate was 36% of a verified purchase. These terms are retained for database/history interpretation only and are not an active public offer.

## Create Token integration (27 Nov 2026)

`/create-token` redirects to the independently deployed ORRYLO Token Studio at `https://orrylo-production.up.railway.app/create-token`, linked from the primary navbar, mobile navigation, home page and footer. The Studio's frontend is branded to match the charcoal / muted-rose RYLO logo and has a return link to the public site. Its code remains in the private `rameshyadavkaviti/orrylo-outdated` repository on `rebuild/clean-mvp`. No issuer keys, payment processing, sessions or signer services were migrated into the public frontend. A future `create.orrylo.com` custom domain would require verified DNS and auth-origin configuration before switching links.

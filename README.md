# ORRYLO — Editorial publication and research project

ORRYLO's public website is being redesigned as a mobile-first editorial publication inspired by classic newspapers and modern digital magazines. The homepage centers on news and articles, with a featured story, latest coverage, topic categories, search, date filters and dedicated reading pages.

## Public site

- Next.js App Router, React 19, TypeScript/TSX, Tailwind CSS.
- Editorial visual system: warm paper background, serif headlines, restrained teal accents, compact metadata and mobile-first layouts.
- Routes: `/`, `/search`, `/about`, `/category/[slug]`, and `/article/[slug]`.
- Editorial seed content in `lib/editorial.ts` is illustrative preview copy, not a verified live news feed. Replace it with sourced and fact-checked articles before presenting the site as a live newsroom.
- No wallet purchase, trading, custody or agent-control UI.
- Existing Stellar asset records and home-domain obligations must remain intact.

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

## ORRYLO research and trading systems

The isolated service in [`services/agent-core`](services/agent-core) is the existing legacy research runtime for persistent software-agent identities; its documented market observer and execution adapter focus on RYLO/XLM. It is not the new multi-asset arbitrage engine.

The owner-approved direction for the separate 24/7, multi-asset Stellar market-intelligence and arbitrage engine is documented in [`docs/MULTI_ASSET_ARBITRAGE_SPEC.md`](docs/MULTI_ASSET_ARBITRAGE_SPEC.md). It covers broad asset discovery without an arbitrary fixed asset/pair cap, event-driven and minute-level reevaluation, multi-hop and cross-venue opportunities, autonomous capital allocation under explicit risk controls, and verified settlement/P&L. This is an approved specification, not an implemented or profitable live system.

## Source of truth

Read [`AGENTS.md`](AGENTS.md), [product scope](docs/PRODUCT_SCOPE.md), [decisions](docs/DECISIONS.md), [architecture](docs/ARCHITECTURE.md), [claims](docs/CLAIMS_AND_EVIDENCE.md), [integrity](docs/MARKET_INTEGRITY.md), and [deployment](docs/DEPLOYMENT.md). Keep research claims evidence-qualified and do not expose private keys, participant data or secrets.

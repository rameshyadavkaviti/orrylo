# ORRYLO — Agent instructions

This PUBLIC repository is the Source of Truth for ORRYLO.

## Public website direction (owner decision, 2026-12-08)
- orrylo.com is a mobile-first editorial publication: a classic newspaper/magazine reading experience with modern responsive implementation using Next.js, React, TypeScript and Tailwind CSS.
- The homepage is a news and article index with search, topic categories, date filters, featured story and article detail pages.
- The public editorial site is a separate presentation layer. Do not imply that editorial stories are official ORRYLO research findings or market statements.
- Preview content must be clearly identified as illustrative until replaced by sourced, fact-checked reporting. Never fabricate current events, sources, quotations, links or dates.
- Preserve clear editorial standards: source attribution, publication/update dates, distinction between reporting and analysis, and corrections where appropriate.
- Keep existing Stellar asset metadata/home-domain obligations intact. Do not remove issuer or asset verification records, alter token configuration, or introduce wallet purchase/trading functionality into the editorial website.

## ORRYLO research and agent systems
- ORRYLO's research objective includes autonomous software agents with independent identities, memory and experience-dependent economic decision-making. This is a research goal, not a claim that agents are human or conscious.
- ORRYLO agents are NOT VEYRIX human-profile replicas. Do not import VEYRIX private code or participant data.
- The owner has now approved the product direction for a separate, continuously operating, multi-asset Stellar market-intelligence and arbitrage engine. Follow `docs/MULTI_ASSET_ARBITRAGE_SPEC.md` as the active owner-approved specification.
- The new engine must discover and evaluate the broad universe of generally valid Stellar assets and supported venues without an arbitrary fixed asset/pair count, fixed quote asset, or XLM/USDC/RYLO dependency. SHX, AQUA, yXLM, Stellar BTC representations, ZARZ and emerging/trending assets are examples, not an exhaustive allowlist.
- The engine is intended to observe and decide continuously 24/7, use event-driven updates where available and at least minute-level reevaluation, and evaluate all discovered assets fairly through scalable scheduling.
- Keep asset discovery, market data, strategy, opportunity simulation, capital allocation, execution and settlement/P&L reconciliation as separate components. Do not bolt the new engine onto the legacy RYLO/XLM-only Agent Core observer.
- Autonomous allocation is approved as a product objective, but live signing requires explicit numeric risk limits, verified execution controls, testing and separate owner approval. Do not invent risk parameters.
- Distinguish architecture proposals from implemented capabilities. Record decisions in `docs/DECISIONS.md`; do not claim deployment, profitability or live execution without evidence.

## Scope and integrity
- The public website is not an exchange, custody service, trading runtime or agent dashboard.
- Retain capital/security controls and market-integrity safeguards: no wash/self-trades, fabricated volume, deceptive demand or price manipulation.
- Different AI agents, wallets or personas do not establish different beneficial owners. Attribute internal/common-controller and external fills truthfully.
- Do not report submitted orders, simulated quotes or internal fills as realized external profit.

## Claims, privacy and security
- Disclose AI participation clearly when discussing ORRYLO market research. Claims about actual market share require attributable executed trades, ownership mapping, a defined window and verifiable evidence.
- Never commit private keys, seeds, Railway secrets, confidential agreements, private wallet mappings, or participant data.

## Deployment and process
- The public site deploys separately from trading/research services. Do not delete legacy storage, signer services or repositories as part of website work.
- Record product decisions in `docs/DECISIONS.md` and distinguish approved direction, proposed architecture and implemented functionality.

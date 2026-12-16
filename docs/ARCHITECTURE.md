# ORRYLO — Architecture and operational boundaries

```text
Visitors -> orrylo.com -> Announcement / AI disclosures / SEP-1 home-domain

ORRYLO Agent Core (identity/memory/live observation/decisions)
Scoped claim + bounded independent offer adapter ------------> Existing Stellar DEX / AMM
Human market participants -------------------------------> Existing Stellar DEX / AMM
```

## Architectural decisions
- As of 2026-12-06, the ORRYLO public website is informational/disclosure and a Stellar asset home-domain only. The previously approved non-custodial RYLO purchase interface and Albedo wallet flow have been removed. Do not reintroduce a wallet-connect, quote-preparation or DEX purchase flow without new owner approval. The website is NOT an exchange, market maker, order matcher, custodian, trading dashboard or agent controller.
- Agent Core is a separate TypeScript/PostgreSQL service. It enrolls environment-configured wallets, derives durable causal identities, stores independent memory/state/history, ingests ordered experiences, and runs independent decision episodes from public Horizon evidence. Behavioral evolution v2 adds elapsed-time state recovery, prediction-error learning, context-specific procedural habits, bounded sequential effects, post-error recovery, conditional exploration, computed decision latency, reference learning and slow evidence-qualified self-model consolidation. A feature-gated signer may claim unconditional single-agent RYLO gifts and submit bounded RYLO/XLM offers. Market execution remains bounded by configured capital, reserve, price and open-offer controls. There is no blanket non-crossing restriction: independently generated agent offers may cross and settle through Stellar's normal order-matching process.
- VEYRIX is a separate historical project built around models of specific real humans. Do not reuse it as the new engine or import its private data/code.
- ORRYLO's central objective is longitudinal improvement in human-like economic behavior by AI agents. This objective must be evaluated empirically; do not hard-code a claim of success.
- Legacy human-profile-specific sleep/activity schedules and arbitrary trade-count quotas are not inherited. Economic risk, security, beneficial-ownership and market-integrity safeguards remain necessary.
- Existing Stellar venues handle matching and settlement. ORRYLO publicly discloses that its market activity is generated through its AI agents. Agents may independently match with other ORRYLO agents or external participants on the shared venue; the execution engine must not impose a blanket non-crossing restriction. Internal/common-controller and external fills must be accurately attributed and separately reported. Public descriptions must not misrepresent agent-generated activity as independent human demand.

## Railway and domains
The informational site is deployed in isolated Railway project `orrylo-v2`. The old custom domains `orrylo.com` and `assets.orrylo.com` were removed from the legacy Railway service. Legacy signer services, storage and repository were not authorized for deletion. Cloudflare DNS and Railway ownership/certificate verification are separate steps.

## Asset-specific home-domain
No replacement issuer/asset has been approved. RYLO legacy asset recovery remains unresolved. Do not publish a new issuer-specific stellar.toml until verified issuer and explicit approval.


## Public website redesign — 2026-12-08

The owner approved replacing the previous project-marketing homepage with an editorial publication experience. The public site now uses a newspaper-inspired, mobile-first design with topic browsing, search, date filters, featured coverage and article routes. This is a presentation-layer change only: Agent Core remains separate, no trading or wallet functionality is exposed, and Stellar asset identity/home-domain records must be preserved. Initial editorial entries are illustrative preview copy, not a verified news feed. A live publication must source and fact-check stories before presenting them as current news.


## Agent-generated market activity — 2026-12-09

Agent-generated market activity is an explicit, publicly disclosed feature of ORRYLO. The shared Stellar order book is the execution venue for both agent-to-agent and agent-to-external-participant trades. Agents retain independent decision-making and valuation; Stellar performs ordinary matching and settlement. Remove the former blanket non-crossing offer restriction. Preserve bounded execution controls, durable audit records, accurate counterparty attribution and truthful reporting of internal versus external fills.


## Multi-asset autonomous market and arbitrage direction — 2026-12-16

The owner approved a separate multi-asset Stellar market-intelligence and arbitrage engine. Its active specification is `docs/MULTI_ASSET_ARBITRAGE_SPEC.md`. This supersedes any assumption that future ORRYLO trading intelligence is restricted to RYLO/XLM, XLM/USDC, a fixed quote asset, or a hard-coded pair list.

The new engine must discover the broad universe of generally valid Stellar assets and supported venues without an arbitrary fixed numerical cap on assets, pairs, markets, pools or observations. SHX, AQUA, yXLM, Stellar BTC representations, ZARZ and emerging/trending assets are examples, not a whitelist. Full asset identity includes issuer, not ticker alone. Asset validity and execution eligibility are separate: issuer controls, authorization, freeze/transfer restrictions, trustlines, liquidity, depth, freshness and route feasibility must be evaluated.

The service is intended to run continuously 24/7, use event-driven refresh where available and at least minute-level reevaluation, and fairly schedule the entire discovered universe. The architecture separates discovery, market data, strategy, simulation, risk/capital allocation, execution and settlement/P&L reconciliation. It can evaluate direct discrepancies, triangular and multi-hop cycles, cross-pool/venue routes and trend context. It must not depend on the legacy RYLO/XLM-only Agent Core observer.

Autonomous capital allocation is an approved product objective, not permission for unrestricted mainnet signing. Explicit numeric risk limits, tests, monitoring and separate execution approval remain prerequisites. This is an approved direction/specification, not a claim that the engine is implemented or profitable.

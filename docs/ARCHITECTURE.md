# ORRYLO — Architecture and operational boundaries

```text
Visitors -> orrylo.com -> Announcement / AI disclosures / SEP-1 home-domain

ORRYLO Agent Core (identity/memory/live observation/decisions)
Scoped claim + bounded independent offer adapter -> Global Risk Controller -> Existing Stellar DEX / AMM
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


## Global risk controller — accepted 15 XLM policy

Every live RYLO/XLM offer must pass through the Agent Core global risk controller. Before the first trade, the controller persists a baseline for the exact configured wallet set. It marks each wallet in XLM using native balance plus RYLO at a reliable two-sided executable best bid, sums positive per-wallet drawdowns without netting one agent's gains against another's losses, and allocates the 15 XLM gross-loss budget proportionally to baseline wallet equity. An agent reaching its allocated share is stopped individually; a gross system loss of 15 XLM latches the global kill switch.

The controller also limits aggregate outstanding BUY-offer commitment to 15 XLM, reuses decision-loop wallet snapshots and reconciles fills from the global RYLO/XLM trade feed by trade cursor and the matching Horizon ledger sequence (30-second trade polling), while the mark-to-market monitor runs every 15 seconds, then attempts to cancel all RYLO/XLM offers on a trip, blocks trading when market/account/database inputs are unreliable, and requires the configured wallet set to remain unchanged. Baseline and stop state persist in PostgreSQL across restarts. Authenticated operational visibility is available at Agent Core `GET /v1/risk`; readiness requires a fresh armed risk snapshot.

Claim execution is mutually exclusive with live market execution until claim inflows can be included in the risk ledger. External deposits/withdrawals to agent wallets are not currently reconciled automatically and must be treated as an operator-controlled change. This controller is a mark-to-market stop threshold, not a guaranteed maximum realized loss: market gaps, fills before observation/cancellation, Horizon outages and external flows can cause overshoot. Resetting/re-baselining requires explicit operator review; no automatic reset is provided.

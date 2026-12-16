# Independent Single-Agent Stellar Arbitrage Specification

**Status:** OWNER-APPROVED PRODUCT DIRECTION; architecture specification, not implemented or permission to enable mainnet execution.
**Decision date:** 2026-12-16
**Product identity:** Standalone product, completely separate from ORRYLO.
**Agent topology:** Exactly ONE high-quality autonomous arbitrage agent.
**Infrastructure note:** This product currently uses this repository/Railway capacity solely because of infrastructure limitations. Hosting reuse does not imply ORRYLO ownership, integration, or runtime dependency.

## 1. Product objective and identity

Build one continuously operating autonomous Stellar arbitrage agent that discovers, evaluates and can execute the best currently feasible buy, sell, swap and arbitrage opportunities across the broad universe of generally valid Stellar assets and supported venues.

This is a standalone product, not an ORRYLO subsystem or an extension of ORRYLO Agent Core. It must not inherit ORRYLO's branding, multi-agent identity/memory framework, database assumptions, RYLO/XLM-only observer or trading policies. Its architecture and deployment must remain portable away from ORRYLO infrastructure.

There is exactly one agent. Do not create an agent swarm, multiple independent agents, agent-per-asset workers, or token-specific personas. Internal modules and bounded worker processes may support ingestion, computation and execution, but they are subordinate components of the same agent and do not possess independent goals, identities, capital allocation or trading authority. The single agent owns one integrated perception-analysis-decision-allocation-execution-reconciliation-learning loop.

The objective is opportunity discovery and risk-adjusted net returns, not a promise or guarantee of profit.

## 2. Asset universe and discovery

- No arbitrary fixed numerical cap on the number of assets, markets, pools, order books, routes, or data observations the research universe may cover.
- Discover assets and venues continuously from Stellar network data and supported venue/protocol registries. Paginate and process the complete discoverable universe; do not silently truncate it to a hard-coded top-N list.
- Asset identity is the full Stellar asset identifier (asset type/code plus issuer, or native XLM), never the ticker/symbol alone. Different issuers using the same code are distinct assets.
- Treat BTC as a category/example of Stellar-issued or bridged BTC representations where available; do not assume native Bitcoin is a Stellar asset.
- Examples such as SHX, AQUA, yXLM, ZARZ and trend-emerging assets must be discovered and assessed under the same general rules. Examples are not an exclusive list.
- "Generally valid" means technically identifiable and supported by trustworthy network evidence. It does not mean every asset is safe or tradeable. Validate issuer identity, authorization/freeze flags, trustline requirements, transfer restrictions, venue support, liquidity, market depth, quote freshness and execution feasibility.
- Do not require a fixed minimum asset count or a preselected quote asset. Assets with no viable route remain visible as discovered but non-executable, with the exact reason recorded.
- Do not infer legitimacy, issuer identity, price, liquidity or trend from a ticker, social post, token list, or unverified metadata alone.

## 3. Continuous observation and decision cadence

- The single agent is intended to operate continuously, 24 hours a day, including weekends, subject to service availability and network health.
- Evaluate the complete discovered universe through scalable subordinate ingestion/compute workers. "Concurrent" means no asset/pair family is permanently excluded because another is being evaluated; use bounded workers, pagination, prioritization by freshness/volatility/market activity and fair scheduling to avoid overload. These workers are not autonomous agents and cannot make independent trading decisions.
- Combine event-driven updates where supported with recurring minute-level refresh/re-evaluation. A minute snapshot is a baseline, not a reason to ignore faster material changes.
- Re-evaluate candidate routes immediately when relevant order-book, AMM, trade, asset, balance, fee, or network-state evidence changes.
- Maintain multi-timescale context: immediate/streaming changes, minute-level changes, and longer trend/history windows. Store source, ledger/sequence, observation time, freshness and provenance.
- If data is stale, incomplete, inconsistent across ledgers, or unavailable, mark the affected candidate unavailable and do not trade on guessed values.

## 4. Market and strategy coverage

The single agent's strategy engine must be extensible and evaluate, at minimum:
- direct asset-to-asset price discrepancies across Stellar order books and AMM pools;
- triangular and multi-hop cycles across any eligible assets, not only cycles returning to XLM or USDC;
- alternative path and venue combinations, including routes that traverse multiple pools/order books when supported;
- cross-venue and cross-pool discrepancies where execution and settlement can be safely composed;
- trend and momentum context derived from observed trades, depth, volume, liquidity changes and validated external signals where such sources are explicitly integrated.

Trend signals may help rank or size an opportunity but are not proof of executable price or guaranteed future direction. Social/news signals must be attributed, timestamped, freshness-scored and treated as lower-confidence evidence than executable on-chain quotes.

## 5. Opportunity evaluation

For each candidate, calculate executable input/output amounts using current venue state and the intended trade size. Include:
- venue and network fees;
- price impact and slippage across every leg;
- available depth and pool reserves;
- trustline, authorization, reserve and balance requirements;
- transaction/operation limits and path/route feasibility;
- quote and ledger freshness;
- partial-fill, offer-liability and settlement risks;
- exposure concentration, asset/issuer risk and opportunity cost of locked capital.

Rank by expected risk-adjusted net outcome, not headline percentage spread. A displayed spread, submitted offer, simulated quote, or internal fill is not by itself realized profit.

Where possible, compose multi-leg operations atomically in one Stellar transaction. If a route cannot be executed atomically, model each leg's failure and inventory risk explicitly; do not treat it as a risk-free arbitrage.

## 6. Autonomous capital allocation

The one agent may independently choose the asset, route, direction, size, timing and distribution of available capital. It must not be forced to keep capital in XLM or USDC.

Autonomy is bounded by owner-configured hard controls: per-trade and aggregate exposure, daily loss/drawdown, minimum free reserve, issuer/asset risk policy, stale-data rejection, emergency pause and transaction safety. These numeric parameters must be explicitly configured and tested before mainnet signing is enabled; they must never be invented by the model or inferred from a prompt.

The allocator must account for existing holdings and liabilities, avoid duplicate/conflicting commitments, and compare the expected benefit of a new trade with holding, reducing exposure, or doing nothing. "No trade" is a valid decision.

## 7. Execution, verification and learning

- Keep ingestion, market discovery, strategy evaluation, capital allocation, signing/execution, and settlement/P&L reconciliation as separable internal components under one agent authority and one decision loop.
- Do not couple the arbitrage engine to ORRYLO Agent Core's legacy RYLO/XLM-only observer, identities, memory or decision loop.
- Execution must use supported Stellar transactions/operations and verify preconditions, submission result, transaction inclusion, operation results and final balances.
- An ambiguous submission outcome must trigger reconciliation before any retry; never blindly resubmit.
- Persist every observation, candidate, rejection reason, decision, allocation, transaction, fill, fee and realized P&L with traceable identifiers.
- Update performance and learning only from reconciled settlement outcomes, not submitted orders or simulated profits.
- Attribute internal/common-controller fills separately from external fills. Never report internal activity as independent demand or external profit.

## 8. Required operating modes

1. **Discovery mode:** continuous full-universe asset/venue discovery and data-quality monitoring.
2. **Research mode:** route discovery, historical analysis and opportunity simulation.
3. **Paper mode:** live data with simulated decisions and fills; no signing.
4. **Mainnet execution mode:** only after independent tests, explicit numeric risk configuration, operational monitoring, reconciliation and owner approval.

The system must fail closed for execution while required controls or trustworthy data are missing, without stopping discovery and research.

## 9. Acceptance criteria

- Exactly one autonomous arbitrage agent; no multi-agent swarm or independent agent-per-asset topology.
- Product identity and runtime are independent of ORRYLO; Railway/repository reuse is hosting only.
- No hard-coded dependency on XLM, USDC, RYLO, or any single quote asset.
- No arbitrary top-N asset/pair cutoff in the product universe.
- Full asset identity includes issuer; duplicate tickers are never merged.
- Examples including SHX, AQUA, yXLM, Stellar BTC representations and ZARZ are discoverable when present and are evaluated by common validity/risk rules.
- 24/7 continuous operation design, event-driven refresh where available, and at least minute-level full-universe reevaluation with fair scheduling.
- Candidate routes can start/end in any eligible asset and can include multiple hops/venues.
- Every rejection has a machine-readable reason; stale or invalid data cannot reach signing.
- Report simulated, submitted, filled, internal, external and realized-profit figures separately.
- Mainnet execution remains disabled until configured limits and end-to-end verification are complete.

## 10. Infrastructure and coexistence boundaries

This product currently resides in this repository and may run on ORRYLO's Railway capacity only as a temporary infrastructure workaround. This must not create dependency on ORRYLO's website, Agent Core, databases, wallet identities, signing services, or product roadmap. Keep environment variables, deployment services, data stores, observability and permissions isolated. Design for later migration to dedicated infrastructure without changing the product identity or single-agent architecture.

ORRYLO's legacy Agent Core and public editorial website remain separate systems. Preserve their historical records; do not claim they are the arbitrage agent or that they implement this specification.

## 11. Non-goals and integrity

No wash trading, fabricated volume, deceptive demand, coordinated price/turnover targets, or misrepresentation of internal fills. No guarantee of profit. Asset-universe breadth does not remove asset-level risk controls. This document approves the product direction and design work only; it does not authorize deployment, signing, or movement of funds.

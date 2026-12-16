# Accepted decisions and open questions

| Date | Status | Decision |
|---|---|---|
| 2026-11-20 | ACCEPTED | Public GitHub repo `rameshyadavkaviti/orrylo` is the Source of Truth for ORRYLO agents and architects. |
| 2026-11-20 | ACCEPTED | orrylo.com is solely an informational/disclosure and possible Stellar asset home-domain, not a trading execution system. |
| 2026-11-20 | ACCEPTED | Defining research goal: each ORRYLO AI agent should progressively develop more human-like economic behavior and decision-making over time. |
| 2026-11-20 | ACCEPTED | ORRYLO agents are not required to be replicas of specific humans or derived from individual human profiles. The earlier VEYRIX model is NOT the ORRYLO engine. |
| 2026-11-20 | ACCEPTED | AI participation and the ambition for an AI-led market will be explicitly disclosed publicly. Actual majority AI trading volume is a claim requiring verification before publication as fact. |
| 2026-11-20 | ACCEPTED | ORRYLO will have its own separate agent system; its detailed design will be provided by the owner later. Do not preemptively define cognitive architecture or implement models. |
| 2026-11-20 | ACCEPTED | Do not inherit VEYRIX-specific artificial sleep windows, activity quotas, or unnecessary human-replica constraints. Preserve risk, security and market-integrity safeguards. |
| 2026-11-20 | ACCEPTED | No wash trades, coordinated fake volume, deceptive pricing, or manipulation, even when AI-led activity is disclosed. |
| 2026-11-20 | ACCEPTED | Investigate recovery of original RYLO before any replacement issuance. RYLOMA remains only an unapproved proposed name. |
| 2026-11-20 | ACCEPTED | Use isolated Railway project `orrylo-v2` for the public website. |
| 2026-11-20 | ACCEPTED | Disconnect both `orrylo.com` and `assets.orrylo.com` from the old Railway service; do not delete old bucket, signer services, or private repo as part of cutover. |
| 2026-11-20 | PENDING | Detailed ORRYLO agent architecture, learning mechanisms, evaluation benchmarks and trading implementation. |
| 2026-11-20 | PENDING | Actual AI trader count, live fills, proportion of AI-led volume, beneficial controllers, asset issuer and RYLO supply. |
| 2026-11-20 | PENDING | Asset-specific SEP-1 stellar.toml metadata and issuer verification. |
| 2026-11-21 | ACCEPTED | Agent Core Phase 1 architecture and implementation: separate Railway service plus PostgreSQL, immediate verified environment enrollment, unique persisted causal identity, bounded independent evolution, authenticated event ingestion, and numeric behavioral evaluation. |
| 2026-11-21 | ACCEPTED | Every admitted agent starts with strong but individually expressed RYLO competition and acquisition motives. These are motivational priors, never forced BUY, synchronized execution, price support, minimum activity or chart-shape objectives. |
| 2026-11-21 | DEFERRED | Stellar signing, live transaction submission, asset verification, beneficial-owner enforcement and capital/risk policy require a separate approved phase. |
| 2026-11-21 | ACCEPTED | Enable automatic RYLO/XLM market observation and independent decision episodes for all configured Agent Core identities. One public market snapshot may be shared as evidence, but appraisal, memory, state and action tendency remain agent-specific. |
| 2026-11-21 | IMPLEMENTED — BEHAVIORAL EVOLUTION V2 | Combine causal human-like-agent design with measurable natural-behavior dynamics: elapsed-time state recovery, reward-prediction error, context-specific procedural habits, bounded sequential effects, post-error recovery, conditional exploration, computed decision latency, reference learning and slow evidence-qualified self-model consolidation. Existing state v1 records upgrade in place on their next episode. These mechanisms do not force BUY, synchronize agents, add artificial sleep, weaken market-integrity controls or prove human-likeness. |
| 2026-11-21 | APPROVED — BLOCKED ON PARAMETERS | The owner approved real Stellar transactions and trading. Mainnet signing remains disabled until explicit per-trade/daily capital limits and related-wallet exclusions are configured. The known project-controlled 5,000 RYLO ask must not be crossed by project-controlled agents. |
| 2026-11-21 | IMPLEMENTED — SUPERSEDES BLOCKER ABOVE | Mainnet RYLO claim and public RYLO/XLM offer execution are implemented behind independent feature gates. Explicit limits are 0.1 XLM per order, 0.5 XLM rolling commitment per agent per 24 hours, 2 XLM minimum free balance, 0.1 XLM/RYLO maximum buy price and 3 open offers. New agent offers do not cross the observed opposite best price, so controlled agents cannot deliberately match the known project ask or each other at submission time. Offer submission is not rewarded as a successful fill. |

| 2026-11-20 | ACCEPTED | Proposed initial RYLO sale ask: **0.1 XLM per RYLO**. This is an offer price, not a guaranteed execution price, market floor, or price-stability commitment. |
| 2026-11-20 | ACCEPTED — PRODUCT REQUIREMENT | To become eligible for an ORRYLO AI agent, a wallet must connect and prove wallet control through **Albedo login initiated on the ORRYLO website**, then purchase a positive amount of the new RYLO asset. Exact minimum purchase, enrollment rules, launch and implementation are still pending; no agent activation is implied by a purchase alone. |
| 2026-11-20 | ACCEPTED — DESIGN PRINCIPLE | AI agents are not required to sell below their cost basis or to produce a prescribed downward price path. Any sale must arise from their own valuation, liquidity needs and risk decisions; no coordinated wash trading or artificial volume. |

| 2026-11-21 | ACCEPTED — COGNITIVE LEARNING PRINCIPLE | **Reward-based learning is a core requirement of ORRYLO agents.** Agents must learn from rewards, reward prediction, non-reward, and adverse outcomes, with individually variable sensitivity shaped by memory and experience. Rewards may include genuine economic outcomes, simulated psychological/social feedback, and explicitly designed incentives. Do not categorically exclude rewards after successful trades; instead distinguish natural market P&L from extra token incentives and evaluate unintended optimization, reward hacking, coordinated trading, and market-integrity risks. No reward scheme or token distribution is approved by this principle alone. |

| 2026-11-21 | ACCEPTED — TOKENOMICS POLICY (NOT YET EXECUTED) | RYLO V2 planned burn is **27%** of reference issuance (963,748,219), leaving **703,536,199.87 RYLO**; approved post-burn allocations: 30% agent learning/rewards, 20% ecosystem, 18% infrastructure/research, 15% strategic reserve, 10% team, 7% liquidity. **100% unlocked by month 18**, with month-0 limited liquidity and month-7 start for team/reserve. Initial ask reference **0.1 XLM/RYLO**. Full implementation, verification and precision schedule: `docs/RYLO_TOKENOMICS.md`. No burn, escrow or pool deployment is implied. |

| 2026-11-21 | ACCEPTED — WEBSITE PURCHASE UX | Add a non-custodial RYLO V2 purchase modal with a 1–10,000 token slider, 0.1 XLM/RYLO maximum spend reference, Albedo-controlled wallet connection, user-approved trustline and user-signed Stellar mainnet path payment. Submit only when Stellar Horizon supplies an executable quote at or below the price cap. Never silently create standing offers or imply guaranteed fills, fixed price, or automatic agent activation. |
| 2026-11-21 | DISCLOSURE | The tokenomics month-0 figure of 3,517,680.9993500 RYLO is a **planned unlock cap**, not verified inventory offered in the sale. Distinguish it from actual market liquidity and issued supply in the UI. |

| 2026-11-21 | IMPLEMENTED — LIVE ORDER BOOK | Public RYLO purchase dialog separately displays live directly listed RYLO quantity at or below 0.1 XLM from the Stellar mainnet order book (up to 200 price levels). This is distinct from the planned month-0 unlock cap; no specific beneficial seller or unverified first-offer inventory is asserted. |

| 2026-11-21 | ACCEPTED — MULTI-PAGE WEB UX | ORRYLO public site routes Home, Vision, Technology, RYLO, Transparency and Status independently with global fixed responsive navigation, consistent footer, current and evidence-qualified disclosures, and generated sitemap. Preserve Albedo buy functionality and Agent Core service. |
| 2026-11-21 | ACCEPTED — PUBLIC INFORMATION SCOPE | Keep unreleased tokenomics, future allocations, burn proposals and vesting schedules out of published website routes, purchase modal, and public quote API responses. Focus public product pages on potential benefits of behaviorally diverse, human-centered AI agents while qualifying unproven market effects. Retain truthful issuer, live liquidity, price-limit, risk and AI-participation disclosures. Internal planning remains distinct from public marketing. |

| 2026-11-24 | PROMOTION PROPOSAL — PENDING FUNDING AND FULFILLMENT | Proposed 50% extra RYLO for purchases **strictly greater than 1,000 RYLO** made through the website. Public website may show an eye-catching promotional preview and a mathematically correct bonus estimate, but **must not claim the reward is active or guaranteed until verified funding, an authenticated site-purchase proof, deduplicated fulfillment and automatic on-chain transfer are deployed and tested**. Do not convert this marketing-only calculation into an entitlement or claim success without on-chain evidence. |
| 2026-11-24 | IMPLEMENTED — BONUS BACKEND (INACTIVE UNTIL FUNDED) | Server-side website purchase transaction hash registry, PostgreSQL durable eligibility ledger, exact post-settlement Horizon verification, per-wallet/campaign deduplication, budget reservations and independently signed bounded payout worker are implemented. Public bonus remains in preview until a dedicated funded payout wallet is configured in a restricted Railway worker service and verified. Do not reuse agent keys or represent the campaign as live before test payout confirmation. |
| 2026-11-24 | SECURITY ADDENDUM — BONUS | Active bonus reservation requires a recent nonce-bound Albedo wallet signature verified server-side; nonce is consumed atomically on PostgreSQL to reduce unauthenticated reward-budget exhaustion. Website and payout worker remain independent. Worker can run every five minutes under Railway cron, signs only with dedicated bonus wallet, and never automatically signs a second transaction for ambiguous payouts. |
| 2026-11-25 | ACCEPTED — BONUS PROMOTION V2 | Replace the unactivated 50%-for-purchases-over-1,000 proposal with a new **36% bonus** for **website purchases of at least 500 RYLO (inclusive)**, once per wallet after verification and subject to funded fulfillment. Keep the promotional preview clearly inactive while the payout service is not provisioned. Use a new campaign identifier `rylo_bonus_v2` to avoid retroactively changing previous claim terms. The bonus ledger constraint must also accept quantity 500, including existing installations. |
| 2026-11-27 | ACCEPTED — TOKEN STUDIO INTEGRATION | Main ORRYLO website gains a prominent `Create Token` link and `/create-token` redirect to the separately deployed token builder hosted at `orrylo-production.up.railway.app/create-token`. Harmonize its frontend with the charcoal/muted-rose identity, including logo and return navigation. Do not copy or migrate protected signer, wallet-secret, auth-cookie, payment or legacy issuer functions into the public ORRYLO repository. Studio still distinguishes available features from gated offerings. |
| 2026-12-06 | ACCEPTED — WEBSITE PURCHASE OPTION REMOVAL | Remove the public RYLO purchase entry points and Albedo purchase modal from the ORRYLO website. Keep the RYLO information page, issuer details and external Stellar Explorer links. This supersedes the earlier website purchase UX and buy-functionality preservation decisions. |

## Interpretation
Human-like behavioral evolution is a **research objective**, not a verified daily result, literal human transformation, or consciousness claim. ORRYLO and VEYRIX must remain conceptually and operationally distinct.

## Separate initiatives
Prior XLM accumulation bots, multiasset strategies and market alerts are not part of the ORRYLO informational website without new approval. Historical VEYRIX P&L has not been independently audited.

## RYLO burn record — 2026-12-06

A burn of **70,700,776.1211507 RYLO** was reported successful from the distribution account. The reported pre-burn distribution balance was **471,338,508.2509774 RYLO**. Stellar transaction: [97d7c64e65048c8aa7354d7f31ea8f4b47e727877170c24532603718e8d347df](https://stellar.expert/explorer/public/tx/97d7c64e65048c8aa7354d7f31ea8f4b47e727877170c24532603718e8d347df), ledger **65854058**. Do not infer the total circulating-supply reduction or a final supply figure from the distribution-account balance alone.

## RYLO issuer lock — 2026-12-06

The issuer-lock operation for issuer `GDG7SGYLJQBLSN55ASHD7VCXYBEPYDK4EUIUTW6XWTBUDUHXK6ORRYLO` on Stellar Mainnet was reported successful. Reported transaction: [e9528c285064f26a24c749a037d6e8621c0deb9ce1b5779107b2c01226201244](https://stellar.expert/explorer/public/tx/e9528c285064f26a24c749a037d6e8621c0deb9ce1b5779107b2c01226201244), ledger **65854675**. Reported post-operation state: master signing weight **0** and `AUTH_IMMUTABLE` enabled. The pre-lock signer audit was reported as passed; remaining XLM was **4.1999800 XLM** at the time of the operation. Home domain: `orrylo.com`.

This record documents the supplied execution result; it is not an independent verification. Do not infer total supply, circulating supply, distribution fairness or market integrity from issuer immutability alone.


| 2026-12-08 | ACCEPTED — PUBLIC WEBSITE REDESIGN | Replace the dark ORRYLO project landing page with a mobile-first editorial publication inspired by classic newspapers and modern digital magazines. Homepage is a news/article index with featured story, latest coverage, categories, search, date filters and article pages. ORRYLO Agent Core and Stellar asset records remain separate; no wallet/trading UI is introduced. Editorial seed copy is preview-only and must not be presented as verified current reporting. |


| 2026-12-08 | ACCEPTED — RYLO BRAND PALETTE | Align the editorial website visual system with the RYLO mark: near-black backgrounds, charcoal/plum surfaces, rose-pink and magenta accents, soft pink highlights, and restrained glow/gradient details. Retain the newspaper-inspired editorial typography and layout; replace the prior teal-and-cream palette. |


| 2026-12-09 | ACCEPTED — AGENT-GENERATED MARKET ACTIVITY (SUPERSEDES CONFLICTING PRIOR RESTRICTIONS) | ORRYLO's market activity is explicitly disclosed as generated through its AI agents. Agent-to-agent matching and agent-to-external-participant matching are both permitted on the shared Stellar RYLO/XLM venue. Remove the blanket non-crossing restriction: independently generated agent orders may naturally cross and settle through Stellar's normal matching engine. No central system is to dictate counterparties or prices. All fills must remain auditable and accurately attributed; internal/common-controller fills and external fills are reported as distinct categories and must not be mislabeled. Existing capital, reserve, offer-cap, audit and emergency-pause controls remain in force. |


## Policy clarification — 2026-12-09

ORRYLO publicly discloses that its market activity is generated by its AI agents. Agent-generated activity is an intended feature of the project, including agent-to-agent and agent-to-external-participant executions on the shared Stellar venue. Historical decisions that imposed a blanket prohibition on agent-to-agent matching or required all new offers to be non-crossing are superseded. This does not authorize false reporting: internal and external fills must be accurately attributed, and public claims must match reconciled on-chain evidence.


## Agent decision observability — 2026-12-09

Every successfully committed agent decision episode must be durably stored in PostgreSQL (`agent_episodes`, `agent_memories`, `agent_states`) and individually observable in a structured `agent_decisions_recorded` batch log. Aggregate-only decision logging is insufficient and must not suppress per-agent audit records. The batch contains one record per agent with agent ID/alias, event, sequence/revision, action tendency, deliberation flag and timestamp; it must not expose wallet secrets or dump private cognitive state. A record is included only after its repository transaction commits. Batch records to avoid per-message logging rate limits; keep cycle-level aggregate metrics as supplemental telemetry.
## Complete decision persistence — 2026-12-09

The earlier decision-audit requirement was incomplete: PostgreSQL stored the input event and full trace column, but agent_episodes.result held only a receipt (event/agent IDs, sequence, revision, selected tendency and deliberation flag). This did not preserve the full decision result. Effective immediately, every newly committed episode must persist a versioned decision payload alongside its receipt containing:
- the complete action probability distribution and selected action tendency;
- all trace stages, attention/appraisal, active goals, fast proposal, deliberation probability/result, attribution, prediction error, selection temperature, decision latency, habit bias and recovery mode;
- state, learned-prior and identity deltas;
- learning and behavioral metrics; and
- identifiers of retrieved memories.

The existing transaction must atomically persist event, trace, full result, latest memory, updated state, evaluation metrics and audit event. A decision is counted as successfully recorded only after COMMIT. Duplicate replay must return the original full decision payload when available. Pre-existing rows written before decision-payload schema v1 are historical partial records; do not fabricate missing probabilities or internal traces for them.

For operational observability, emit compact JSON-line agent_decisions_recorded batches of at most 12 agents each, with an explicit complete or legacy_partial marker per agent. Keep each line below provider log-entry limits; one oversized cycle-wide event is not acceptable. Logs are a searchable index and delivery signal, not the canonical full record; PostgreSQL agent_episodes.result is authoritative. Never expose signing secrets or dump unrestricted private cognitive state.

Behavioral realism remains evidence-driven: preserve agent-specific stable traits, temporary state, episodic history and context; use ambiguity/history/feedback-dependent variation already produced by the cognitive process; do not add decorative randomness, force deliberation, synchronize actions, or weaken deterministic market/security invariants. Evaluate choice distributions, deliberation rates, entropy, latency, learning and recovery per agent as well as in aggregate.


| 2026-12-16 | ACCEPTED — UNIVERSAL MULTI-ASSET ARBITRAGE DIRECTION | Build a separate continuously operating Stellar market-intelligence and arbitrage engine that discovers and evaluates all generally valid/discoverable Stellar assets and supported venues, without an arbitrary fixed asset/pair count, fixed quote asset, or XLM/USDC/RYLO dependency. SHX, AQUA, yXLM, Stellar BTC representations, ZARZ and emerging/trending assets are examples, not an exhaustive allowlist. The system is intended to run 24/7, reevaluate the full universe at least every minute and react faster to material event-driven updates where available. It must evaluate direct, triangular, multi-hop and cross-venue/pool opportunities, with trend signals as qualified evidence. Autonomous allocation of available capital is approved as the target behavior, bounded by explicit risk controls. The legacy RYLO/XLM Agent Core is not the arbitrage engine. See `docs/MULTI_ASSET_ARBITRAGE_SPEC.md`. This approves design direction only; it does not enable mainnet signing or assert profitability. |

## Supersession and historical-record policy — 2026-12-16

Earlier RYLO/XLM-only and fixed-pair assumptions are superseded for the new arbitrage engine. Preserve historical decision records and the existing Agent Core implementation as historical/current separate components; do not erase audit history or claim that old behavior was multi-asset. Active specifications must follow `docs/MULTI_ASSET_ARBITRAGE_SPEC.md`.


## Product-boundary correction — 2026-12-16 (supersedes ambiguous wording above)

The multi-asset arbitrage initiative is **not an ORRYLO product, subsystem, agent network, or extension of ORRYLO Agent Core**. It is a standalone product. Its presence in this repository and use of ORRYLO's Railway capacity are temporary infrastructure conveniences caused by Railway limitations only. ORRYLO is a host location, not the product identity, owner, architecture, or runtime dependency.

The product has exactly **one high-quality autonomous arbitrage agent**. It is not a swarm, a multi-agent system, or one agent per asset. One integrated agent owns market perception, analysis, strategy selection, capital allocation, decisions, execution, settlement reconciliation and learning. Internal modules/workers may assist with computation and ingestion but have no independent agent identity, goals, capital allocation or trading authority.

The single agent must discover and continuously evaluate the broad Stellar asset universe and supported venues, without arbitrary fixed asset/pair caps or a fixed quote asset; operate 24/7; react to material event-driven changes where available; and reevaluate the complete discovered universe at least every minute. It must remain independent of ORRYLO Agent Core's RYLO/XLM observer, identities, memory, data model and policies.

This correction supersedes any earlier language that described the arbitrage engine as an ORRYLO-approved system or implied ORRYLO ownership/integration. Preserve ORRYLO's existing product and historical records unchanged. See `docs/MULTI_ASSET_ARBITRAGE_SPEC.md` for the standalone product specification. Repository co-location and Railway reuse do not imply shared architecture. No implementation, deployment, profitability or live signing is implied by this decision.

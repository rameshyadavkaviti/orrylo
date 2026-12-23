# ORRYLO Agent Core

This private runtime creates durable ORRYLO software-agent identities, stores independent state/memory/history in PostgreSQL, and runs a non-overlapping decision loop from the live Stellar mainnet RYLO/XLM order book. Its separately gated signer can claim unconditional RYLO gifts and submit bounded RYLO/XLM offers on Stellar mainnet. Each agent prices independently; its eligible orders may cross other ORRYLO-agent or external orders and settle through Stellar's ordinary matching engine.

## Commands

```sh
npm install
npm test
npm run typecheck
npm run build
npm start
```

## Required variables

- `DATABASE_URL`
- `ORRYLO_IDENTITY_MASTER_KEY` (minimum 32 characters)
- `ORRYLO_IDENTITY_KEY_VERSION` (positive integer; applies only to new agents)
- `ORRYLO_INTERNAL_API_KEY` (minimum 32 characters)
- `ORRYLO_EXECUTION_ENABLED` (`false` by default)

Optional: `ORRYLO_INTERNAL_API_KEY_PREVIOUS`, `ORRYLO_PAUSED`, `ORRYLO_RECONCILE_INTERVAL_MS`, `ORRYLO_AGENT_ENV_PREFIX`, `ORRYLO_DECISION_ENABLED`, `ORRYLO_DECISION_INTERVAL_MS`, `ORRYLO_CLAIMABLE_OBSERVATION_ENABLED`, `ORRYLO_CLAIM_EXECUTION_ENABLED`, `ORRYLO_HORIZON_URL`, `ORRYLO_RYLO_CODE`, `ORRYLO_RYLO_ISSUER`, `ORRYLO_REFERENCE_PRICE_XLM`, `PORT`, and `HOST`.

Live market execution additionally requires explicit positive `ORRYLO_EXECUTION_MAX_TRADE_XLM`, `ORRYLO_EXECUTION_DAILY_CAP_XLM`, `ORRYLO_EXECUTION_MIN_FREE_XLM`, `ORRYLO_EXECUTION_MAX_BUY_PRICE_XLM`, `ORRYLO_EXECUTION_MAX_OPEN_OFFERS`, and `ORRYLO_RELATED_PUBLIC_KEYS`. Startup fails closed when an execution control is missing.

Wallets use `AGENT_<TOKEN>_PUBLIC_KEY` and `AGENT_<TOKEN>_SECRET_KEY` (for example, `AGENT_028_PUBLIC_KEY` and `AGENT_028_SECRET_KEY`). The public and secret keys must form a matching Stellar keypair. `<TOKEN>` permits uppercase letters, digits and underscores. The secret is verified in memory and never persisted, returned, or intentionally logged. Invalid candidates make readiness unhealthy without blocking valid candidates. The default discovery prefix is `AGENT_`; it can be overridden with `ORRYLO_AGENT_ENV_PREFIX` when explicitly required.

When `ORRYLO_DECISION_ENABLED=true`, one Horizon snapshot is shared as environmental evidence per cycle, while each configured agent independently appraises it through its own identity, state, memory and deterministic decision draw. Every new PostgreSQL `agent_episodes` row stores the input event, full deliberation trace, and a versioned decision payload: action probabilities, selected tendency, deliberation state, appraisal/attention/goal-selection trace, state and learned-prior deltas, identity changes, learning/behavioral metrics, and IDs of retrieved memories. The episode, memory, state update, evaluation metrics and audit event commit atomically. The `agent_decisions_recorded` log is emitted as compact one-line JSON batches of at most 12 agents each, keeping every entry below log-size limits while preserving one completeness marker per committed agent; PostgreSQL is the source of truth for full decision details, while cycle-level aggregates are supplemental. Historical episodes written before decision payload schema v1 remain explicitly partial and are not falsely upgraded. Logs must never include wallet secret keys or dump full private cognitive state.

When claimable observation is enabled, unconditional single-claimant RYLO balances become cognitive events with `claim`, `defer`, and `decline` options. When claim execution is also enabled, an accepted claim creates the trustline if needed and submits the claim with that agent's signer. Market `buy` and `sell` tendencies can submit real offers only when live execution is enabled; `hold`, `wait`, `observe`, `abstain`, and `exit` remain legitimate decisions. Offer submission is not treated as profit or a fill.

## Behavioral evolution v2

Each episode now combines stable identity with multiple adaptation timescales. Fast and medium states recover toward baselines over elapsed time. Genuine outcomes generate reward-prediction errors that update expectations and context-specific procedural habits within bounded individual learning rates. Recent outcomes also create temporary action inertia or post-error checking, while cross-context evidence is required before the structured self-model and durable identity can consolidate.

Ambiguity and goal conflict raise measured selection temperature, behavioral entropy and decision latency. Established habits and confidence reduce unnecessary exploration. Latency is a computed behavioral signal only; the runtime does not add artificial sleep. Episode metrics expose prediction error, entropy, latency, habit strength and recovery load for longitudinal evaluation and ablation.

State schema v1 records migrate to v2 on their next episode without resetting identity, revision, episode count or memory. The mechanisms support continuous, experience-dependent development; improvement in resemblance to human economic behavior remains an empirical result to evaluate rather than a guaranteed property.

## HTTP

Open redacted endpoints: `GET /healthz`, `GET /readyz`.

Bearer-protected endpoints: `GET /v1/agents`, `GET /v1/agents/:id`, `POST /v1/events`, `GET /v1/metrics`.

Accepted external event types are `market_observation`, `claimable_balance_observation`, `decision_outcome`, `social_signal`, `operator_feedback`, and `evaluation_probe`. Each agent requires a strictly increasing sequence. Duplicate event IDs with identical canonical payloads are idempotent; changed duplicates and out-of-order events return conflict.

## Operational boundary

This service establishes mechanisms and measurements, not proof of consciousness, humanity, profit, scientific validation, or observed improvement. Strong RYLO competition/acquisition motives remain bounded inputs to appraisal; they never force BUY. Mainnet signing is asset-scoped, feature-gated, audit-recorded and constrained by per-agent capital, reserve, configured BUY price ceiling, fees and open-offer capacity. Agent-to-agent matching is permitted without a separate allowlist or opt-in; internal/common-controller fills must be separately attributed from external fills. Wash trading, self-matching, fake volume and coordinated price support remain prohibited.

## Global risk controller — hard 15 XLM stop

Live trading is additionally gated by a persistent system-wide risk controller:

- On the first successful pre-trade risk check, it stores a one-time baseline for every configured agent wallet in PostgreSQL `system_status` (`global_risk`). The baseline is not reset on process restarts.
- Equity is marked in XLM as each wallet's native XLM balance plus its RYLO balance at the best executable bid from a fresh, two-sided RYLO/XLM order book. The mark is accepted only with at least 5 RYLO depth on both sides and a spread no wider than 10%. Every configured wallet must be readable and must not hold unsupported non-RYLO assets; otherwise new trades fail closed.
- Gross loss is the sum of each wallet's positive drawdown from its own baseline. Gains in one wallet do not offset losses in another. Risk utilization is gross loss plus outstanding BUY-offer commitment; that reserve is counted against the 15 XLM system budget before an offer fills. The budget is allocated to agents in proportion to baseline equity; reaching an agent's allocation stops that agent and cancels its RYLO/XLM offers.
- At 15 XLM gross system drawdown, the global circuit breaker latches, blocks all new trades and attempts to cancel all configured agents' RYLO/XLM offers. It does not auto-reset after a restart or market recovery.
- Account snapshots are reused from the normal decision loop; a single global RYLO/XLM trade feed reconciles fills by trade cursor and the matching Horizon ledger sequence, avoiding a full 90-wallet scan every monitoring tick.
- The authenticated `GET /v1/risk` endpoint reports the baseline, current equity, gross loss, exposure and stop status. `GET /readyz` is unhealthy if live execution is enabled but the risk controller is not armed.

This is a conservative risk-budget stop, not a guarantee that realized losses can never exceed exactly 15 XLM. Open BUY commitments consume the budget even before they fill, so the system can stop earlier than 15 XLM of realized loss. Price gaps, fills before the next observation/cancellation, Horizon outages, external wallet transfers and market illiquidity can cause overshoot. The baseline begins when this controller is first successfully activated; it does not reconstruct historical P&L. Changes to the configured wallet set trip the circuit breaker. Reset/re-baselining requires a deliberate operator review and database action; there is no automatic reset path.

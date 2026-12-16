# Workspace architecture and system boundaries

This repository contains multiple distinct workstreams. Shared Git hosting or Railway infrastructure does not imply shared product identity, ownership, runtime, data model, or architecture.

## ORRYLO boundaries

ORRYLO's public editorial website is informational and separate from ORRYLO's legacy Agent Core. The legacy Agent Core retains its historical identity/memory and RYLO/XLM-focused research/runtime behavior. It is not the independent arbitrage agent.

## Independent Stellar Arbitrage Agent — owner clarification, 2026-12-16

The arbitrage product is completely independent of ORRYLO. It currently resides in this repository and may use ORRYLO's Railway capacity solely because of infrastructure limitations. This is temporary hosting/deployment reuse, not product integration. The agent must not depend on ORRYLO branding, website, Agent Core, agent identities, memory model, database assumptions, wallet population, or legacy trading logic.

The product has exactly **one autonomous agent**. It is not a multi-agent architecture, agent swarm, agent-per-asset design, or extension of ORRYLO Agent Core. The single agent owns the complete closed loop: broad market perception and discovery, analysis, strategy selection, risk-aware capital allocation, decision-making, execution, settlement reconciliation and learning. Internal services/modules may separate responsibilities, but remain components of this one agent.

Its active product specification is `docs/MULTI_ASSET_ARBITRAGE_SPEC.md`. It must discover and evaluate the broad Stellar asset and venue universe without arbitrary fixed numerical caps or a fixed quote asset; operate continuously 24/7; react to material event-driven changes where available; and reevaluate the full discovered universe at least every minute through fair scheduling. It must not be restricted to XLM/USDC or RYLO/XLM. Asset identity includes issuer, and technical validity is distinct from trade safety/executability.

The single agent may autonomously select asset, route, direction, size and timing, subject to explicit hard risk limits. Mainnet signing remains disabled until numeric risk parameters are configured, end-to-end execution and reconciliation are tested, monitoring and emergency controls are verified, and the owner separately approves live execution.

## Infrastructure boundary

Railway is currently reused only as a hosting constraint workaround. Keep deployment configuration isolated so the independent agent can later move to its own project/account/provider without changing its product identity or core architecture. Do not make ORRYLO services a runtime dependency.

## Historical and integrity requirements

Preserve ORRYLO's legacy implementation and audit records. Do not rewrite history to imply that the legacy Agent Core was multi-asset or that it was the arbitrage agent. Do not claim implementation, live trading, or profitability without evidence. No wash trading, fabricated volume, deceptive demand or price manipulation.

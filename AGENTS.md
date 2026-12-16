# Repository instructions

This repository is currently used as the Source of Truth and temporary hosting/deployment location for multiple distinct workstreams. Repository placement does not imply shared product identity, ownership, runtime, or architecture.

## ORRYLO
- ORRYLO's public website is a mobile-first editorial publication.
- ORRYLO's legacy Agent Core is a separate research/runtime system. Preserve its history and do not treat it as the arbitrage engine.
- Do not merge the independent arbitrage product's identity, roadmap, agent model, or runtime into ORRYLO's product scope.
- Keep ORRYLO website, legacy Agent Core and the independent arbitrage engine clearly separated in documentation and code.

## Independent Stellar Arbitrage Agent — owner clarification, 2026-12-16
- This is a standalone product, completely separate from ORRYLO. It is present in this repository only as a temporary infrastructure/deployment convenience because of Railway limitations. ORRYLO is a host/location, not the product owner, identity, parent system, or architecture.
- The product consists of exactly ONE high-quality autonomous arbitrage agent. Do not design a multi-agent network, agent swarm, agent-per-asset, or ORRYLO-style persistent agent population.
- One agent owns the integrated perception, market analysis, strategy selection, capital allocation, decision, execution and learning loop. Internal modules/services are allowed, but they serve this one agent and do not become independent agents.
- The single agent must discover and continuously evaluate the broad universe of generally valid/discoverable Stellar assets and supported venues without arbitrary fixed asset/pair caps or a fixed quote asset. SHX, AQUA, yXLM, Stellar BTC representations, ZARZ and emerging/trending assets are examples, not an exhaustive allowlist.
- The agent is intended to operate continuously 24/7, use event-driven updates where available and at least minute-level full-universe reevaluation with fair scheduling.
- Keep the engine independent of ORRYLO's Agent Core, identities, memories, database assumptions, trading policies and RYLO/XLM-only observer. Do not couple the two systems.
- Autonomous trading is the product objective, bounded by explicit risk controls. Do not invent numeric risk parameters. Mainnet signing requires verified execution controls, testing, monitoring and separate owner approval.
- Distinguish product specification from implementation. Never claim deployment, profitability or live execution without evidence.

## Security and market integrity
- No wash/self-trades, fabricated volume, deceptive demand or price manipulation.
- Attribute fills truthfully; distinguish internal/common-controller fills from external fills where applicable.
- Never commit private keys, seeds, Railway secrets, confidential agreements, private wallet mappings or participant data.

## Process
- Record owner decisions in `docs/DECISIONS.md`.
- Treat the independent arbitrage product specification as authoritative for that product only; it does not redefine ORRYLO.
- Preserve historical records and legacy systems unless explicitly instructed otherwise.

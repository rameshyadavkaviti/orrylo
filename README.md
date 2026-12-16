# Repository workspace — ORRYLO and independent Stellar arbitrage

This repository currently hosts distinct workstreams. Their co-location is an infrastructure convenience, not a shared product identity or architecture.

## ORRYLO
ORRYLO's public website is a mobile-first editorial publication. Its legacy Agent Core is a separate research/runtime system. Neither is the independent arbitrage product described below.

## Independent Stellar Arbitrage Agent

This is a **standalone product, completely separate from ORRYLO**. It is stored and may be deployed from this repository only because of current Railway infrastructure limitations. ORRYLO is not its parent product, owner, agent framework, or runtime dependency.

The product is exactly **one high-quality autonomous arbitrage agent**—not a swarm or multi-agent system. One integrated agent continuously discovers and evaluates the broad Stellar asset/market universe, identifies the best executable risk-adjusted opportunities, allocates available capital, and executes/reconciles decisions subject to explicit safety controls.

Its owner-approved specification is in [`docs/MULTI_ASSET_ARBITRAGE_SPEC.md`](docs/MULTI_ASSET_ARBITRAGE_SPEC.md). It covers broad asset discovery without arbitrary fixed caps or a fixed quote asset; examples include SHX, AQUA, yXLM, Stellar BTC representations, ZARZ and emerging/trending assets. The agent is intended to operate 24/7, react to material event-driven updates and reevaluate the full discoverable universe at least every minute.

The specification is a product direction, not evidence of implementation, profitability, deployment or authorization for mainnet signing. Numeric risk controls, end-to-end tests, monitoring and separate execution approval are prerequisites.

## Repository guidance

Read [`AGENTS.md`](AGENTS.md), [product scope](docs/PRODUCT_SCOPE.md), [decisions](docs/DECISIONS.md), [architecture](docs/ARCHITECTURE.md), and the [arbitrage specification](docs/MULTI_ASSET_ARBITRAGE_SPEC.md). Keep the independent agent architecturally isolated from ORRYLO's website and legacy Agent Core. Never expose private keys, participant data or secrets.

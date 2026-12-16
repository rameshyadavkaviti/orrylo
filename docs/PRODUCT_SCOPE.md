# Product scope and boundaries

This repository currently contains separate workstreams. Their co-location is an infrastructure convenience only.

## ORRYLO

ORRYLO's public website is an editorial publication. ORRYLO's legacy Agent Core is a separate research/runtime project with its own historical scope. Neither defines or owns the independent Stellar arbitrage product.

## Independent Stellar Arbitrage Agent — owner decision 2026-12-16

### Product identity

A standalone product, completely separate from ORRYLO. It is stored/deployed from this repository and may temporarily use ORRYLO's Railway infrastructure solely because of Railway limitations. This hosting arrangement must not create product, architecture, data, runtime or operational coupling. The product should remain portable to its own infrastructure.

### Core product

Exactly **one high-quality autonomous arbitrage agent**. No agent swarm, no multiple independent agents, and no agent-per-token model. One agent continuously perceives the market, analyzes opportunities, makes decisions, allocates capital, executes trades, reconciles settlement and learns from verified outcomes. Modular internal components are allowed but are not independent agents.

### Market coverage and operating objective

- Discover and evaluate the broad universe of generally valid/discoverable Stellar assets and supported venues, with no arbitrary fixed asset/pair/market/pool count and no fixed quote asset.
- Examples include SHX, AQUA, yXLM, Stellar BTC representations, ZARZ and emerging/trending assets; these are not an exhaustive allowlist.
- Run continuously 24/7, react to material event-driven changes where supported, and reevaluate the full discovered universe at least every minute using fair scalable scheduling.
- Identify the best executable risk-adjusted buy, sell, swap and arbitrage opportunities across direct, triangular, multi-hop and cross-venue/pool routes.
- Autonomously select asset, route, direction, size and timing without a forced XLM/USDC base or dependency on RYLO/XLM.
- Treat no-trade as a valid decision. Evaluate net outcomes after fees, slippage, liquidity, issuer/asset risk and execution feasibility.

### Safety and release boundary

Autonomous decision-making is the product objective, not permission for unrestricted signing. Explicit numeric risk limits, verified transaction controls, end-to-end tests, monitoring, emergency pause and separate owner approval are required before mainnet execution. No profitability or live deployment is implied.

### Non-goals

- Becoming an ORRYLO subsystem or using ORRYLO Agent Core as its agent framework.
- Multi-agent orchestration or a network of token-specific agents.
- A fixed quote-asset or preselected small-token universe.
- Treating social trends or token tickers as proof of legitimacy or executable liquidity.
- Reporting simulated or submitted trades as realized profit.

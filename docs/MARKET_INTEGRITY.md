# Market integrity requirements

1. AI agents must be disclosed as software; never pretend they are humans.
2. Separate AI profiles, key pairs and wallets do not prove independent beneficial ownership.
3. Prohibit wash trades, controlled-account self-matching, artificial turnover, coordinated price support, fake liquidity and pump-and-dump tactics.
4. Distinguish live independent fills from order submissions, internal fund transfers and transactions among commonly controlled accounts.
5. Publish independent counterparties, honest fees/price impact and investment performance only when audited.
6. Favor genuine market utility, organic demand and truthful disclosure over generated volume.
7. Do not present the venue as risk-free or guarantee market price, liquidity, asset value or principal preservation.
8. Live agent execution must remain feature-gated and enforce per-order and rolling daily capital caps, minimum free XLM, a maximum buy price, an open-offer cap, related-wallet configuration, non-crossing offers, durable audit records and an emergency pause.
9. A submitted offer is not a fill, revenue, profit or proof of successful trading. Learning from economic success must use reconciled settlement/P&L evidence, not submission alone.

Orrylo's homepage is informational and cannot by itself enforce any network-wide trading rules.

10. Prevent unbounded agent offer accumulation with an enforced per-wallet cap scoped to RYLO/XLM. The cognitive loop must continue even if a BUY/SELL attempt is blocked; record the precise reason.
11. Preserve standing RYLO/XLM orders without an arbitrary 45-minute expiry while an agent wallet has eight or fewer open pair offers. The maximum is eight total RYLO/XLM offers per agent (BUY and SELL combined). Only when over the cap, gradually cancel the oldest excess offers (up to four cancellations per transaction; sweep each wallet at most once every two minutes). Never touch non-RYLO asset pairs or create matching trades while cleaning. Existing legitimate bids are not automatically evidence of real external demand.
12. Maintenance transaction submission is not proof of profit or trading volume; count cancelled offers separately from executed trades. A Horizon maintenance failure must not suspend agent learning.

13. Live RYLO/XLM orders can be configured with a minimum notional (ORRYLO_EXECUTION_MIN_ORDER_XLM). A minimum is a strict funding filter, not a mandate to create bids. If free balance or RYLO holdings are insufficient, skip the offer without reducing reserve or changing independent agent decisions. Do not portray larger offers from commonly controlled wallets as organic independent demand.

14. Agent pricing must consume each agent's own persisted, gradually learned price anchor and learned risk tolerance. A sell order may be above or below reference according to valuation and liquidity stress; no agent is allocated a mandatory price tier, and a submitted offer must never be treated as verified acquisition cost. Higher buy bids remain subject to the configured buy-price cap, non-crossing guard, related-account prohibitions and available capital.

15. Distinct quotations must arise from each agent's persisted cognitive profile (risk tolerance, optimism, patience, prudence, novelty, opportunity-cost concern, ownership attachment, aspiration/regret sensitivity and acquisition motive) and its own learned market valuation. Do not assign centrally coordinated price tiers, inject random price offsets, or force uniqueness to manufacture apparent depth. Use Stellar's rational price representation rather than truncating micro-XLM quotes to seven decimal places. Genuine profile differences should produce naturally distinct prices where the market's rational price resolution permits; occasional equal prices are preferable to distorting valuations for cosmetic uniqueness. To prevent controlled accounts from matching one another, BUY quotes remain below the observed market midpoint and SELL quotes above it when a valid two-sided market exists.

16. The former mandatory 2-XLM order-size floor is disabled in production; a zero configured minimum lets an agent allocate only what its funded wallet and independent risk policy justify. Per-order max, outstanding liabilities, native reserve, price cap, and 8-offer cap remain in force. Reject economically insignificant sub-0.0001 XLM orders to avoid fee waste. Changing sizes does not imply genuine external demand and must not be used to camouflage coordinated liquidity.

17. A SELL offer must not require the discretionary free-XLM budget reserved for BUY offers; it must still meet the Stellar subentry reserve and transaction fee requirements and have genuinely unencumbered RYLO. A SELL action is never forced merely to balance the public order book.
18. A separately sampled market observer can identify old off-market BUY offers after at least three consistent snapshots, sufficient two-sided depth, a non-crossed spread below 10%, a minimum 20-minute offer age, and a price deviation factor above 1.65. Old underpriced SELL offers may be cancelled; high SELL asks remain the independent seller's choice. Missing, unreliable or volatile market observations cause a no-op except the longstanding over-cap cleanup. The objective is releasing obsolete liabilities, not building synthetic trading volume.
19. Following a market-regime dislocation larger than 2x relative to the agent's stored price reference, quote sizing can blend bounded observed mid-price evidence into the order price without overwriting the agent's learned value or claiming that submitted offers are completed trades. The system must still log trading constraints and respect per-wallet reserves and matching prohibitions.

20. Extremely wide spreads do not themselves establish a new fair price. If repeated observations corroborate the buy side with nontrivial two-sided depth, aged and radically off-market BUY liabilities may still be retired using the confirmed BID without misusing the midpoint. Old high SELL asks remain owner-directed; logging distinguishes submitted buys from sells and does not mislabel these orders as fills.

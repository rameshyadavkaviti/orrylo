import {
  Account,
  Asset,
  BASE_FEE,
  Horizon,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
} from "@stellar/stellar-sdk";

type LoadedAccount = Account & {
  balances: Array<Record<string, unknown>>;
  subentry_count?: number;
};
type BuiltTransaction = ReturnType<TransactionBuilder["build"]>;

type OrderAsset = { asset_type: string; asset_code?: string; asset_issuer?: string };
type AccountOffer = { id: string; selling: OrderAsset; buying: OrderAsset; amount?: string; price?: string; last_modified_time?: string };

export interface ConfirmedMarketQuote {
  bestBidXlm: number;
  bestAskXlm: number;
}
interface TradeServer {
  loadAccount(publicKey: string): Promise<LoadedAccount>;
  fetchBaseFee(): Promise<number>;
  offers(): {
    forAccount(publicKey: string): {
      limit(value: number): { call(): Promise<{ records: unknown[] }> };
    };
  };
  submitTransaction(transaction: BuiltTransaction): Promise<{ hash: string }>;
}

export interface TradeExecutionIntent {
  action: "buy" | "sell";
  publicKey: string;
  bestAskXlm: number | null;
  bestBidXlm: number | null;
  referencePriceXlm: number;
  // Stored, independently learned valuation; never substitute submitted offer prices for actual fills.
  learnedPriceAnchorXlm?: number;
  riskTolerance?: number;
  optimism?: number;
  patience?: number;
  scarcityExpectation?: number;
  marketPriceChange?: number;
  confidence: number;
  urgency: number;
  dailyCommittedXlm: number;
}

export type TradeExecutionResult =
  | { status: "submitted"; hash: string; action: "buy" | "sell"; priceXlm: number; amountRylo: number; maxXlm: number }
  | { status: "blocked"; reason: "FREE_RESERVE" | "NO_RYLO" | "INVALID_PRICE" | "SIGNER_MISMATCH" | "OPEN_OFFER_CAP" | "MIN_ORDER_NOTIONAL" | "DUST_ORDER" | "FEE_RESERVE" | "DAILY_CAP" };

const fixed7 = (value: number): string => value.toFixed(7);
const number = (value: unknown): number => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

async function withReadTimeout<T>(
  promise: Promise<T>,
  operation: string,
  timeoutMs = 12_000,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          const error = new Error(operation);
          error.name = "HorizonReadTimeoutError";
          reject(error);
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export class StellarTradeExecutor {
  private readonly rylo: Asset;
  private readonly lastSweep = new Map<string, number>();
  private readonly accountLocks = new Map<string, Promise<void>>();

  private async exclusive<T>(publicKey: string, work: () => Promise<T>): Promise<T> {
    const previous = this.accountLocks.get(publicKey) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => { release = resolve; });
    this.accountLocks.set(publicKey, current);
    await previous;
    try { return await work(); }
    finally {
      release();
      if (this.accountLocks.get(publicKey) === current) this.accountLocks.delete(publicKey);
    }
  }

  constructor(private readonly options: {
    ryloCode: string;
    ryloIssuer: string;
    maxTradeXlm: number;
    minOrderXlm?: number;
    dailyCapXlm: number;
    minFreeXlm: number;
    maxBuyPriceXlm: number;
    maxOpenOffers: number;
    requestTimeoutMs?: number;
    server?: TradeServer;
  }) {
    this.rylo = new Asset(options.ryloCode, options.ryloIssuer);
  }

  private server(): TradeServer {
    return this.options.server ?? new Horizon.Server("https://horizon.stellar.org") as unknown as TradeServer;
  }


  private relevantOffers(records: unknown[]): AccountOffer[] {
    return records.filter((value): value is AccountOffer => {
      if (!value || typeof value !== "object") return false;
      const o = value as Partial<AccountOffer>;
      const rylo = (asset?: OrderAsset) =>
        asset?.asset_code === this.options.ryloCode && asset?.asset_issuer === this.options.ryloIssuer &&
        (asset.asset_type === "credit_alphanum4" || asset.asset_type === "credit_alphanum12");
      return typeof o.id === "string" && /^\d+$/.test(o.id) &&
        ((o.selling?.asset_type === "native" && rylo(o.buying)) ||
         (rylo(o.selling) && o.buying?.asset_type === "native"));
    });
  }

  // Safe maintenance: cancellation only, scoped to the agent's RYLO/XLM pair.
  // Runs irrespective of BUY/SELL/HOLD and never produces a trade match.
  async maintain(publicKey: string, signer: Keypair, now = Date.now(), market?: ConfirmedMarketQuote):
    Promise<{ status: "noop" | "submitted" | "blocked"; removed: number; hash?: string; reason?: string }> {
    return this.exclusive(publicKey, () => this.maintainUnlocked(publicKey, signer, now, market));
  }

  private async maintainUnlocked(publicKey: string, signer: Keypair, now: number, market?: ConfirmedMarketQuote):
    Promise<{ status: "noop" | "submitted" | "blocked"; removed: number; hash?: string; reason?: string }> {
    if (signer.publicKey() !== publicKey) return { status: "blocked", removed: 0, reason: "SIGNER_MISMATCH" };
    if (now - (this.lastSweep.get(publicKey) ?? 0) < 120_000) return { status: "noop", removed: 0 };
    const server = this.server();
    const book = await withReadTimeout(server.offers().forAccount(publicKey).limit(200).call(), "HORIZON_OFFERS_TIMEOUT", this.options.requestTimeoutMs);
    const offers = this.relevantOffers(book.records);
    // Preserve every legitimate standing order while this wallet is at or below its
    // configured cap, even if the order is old. Only cancel surplus RYLO/XLM orders.
    const excess = Math.max(0, offers.length - this.options.maxOpenOffers);
    const oldestFirst = [...offers].sort((a, b) => {
      const at = a.last_modified_time ? Date.parse(a.last_modified_time) : NaN;
      const bt = b.last_modified_time ? Date.parse(b.last_modified_time) : NaN;
      if (Number.isFinite(at) && Number.isFinite(bt) && at !== bt) return at - bt;
      // Horizon offer IDs increase as offers are created; use them as a fallback
      // if a timestamp is absent or equal. Never touch another asset pair.
      const aid = BigInt(a.id), bid = BigInt(b.id);
      return aid < bid ? -1 : aid > bid ? 1 : 0;
    });
    // Use only a separately confirmed, adequately liquid, non-crossed market
    // snapshot to identify genuinely stale orders. Horizon represents BUY offers
    // as selling XLM / buying RYLO: its price must be inverted to XLM/RYLO.
    // Do not cancel a deliberate high-priced SELL just because the market fell.
    const confirmedBid = market && market.bestBidXlm > 0 &&
      market.bestAskXlm > market.bestBidXlm ? market.bestBidXlm : null;
    // An extreme spread is not a reliable sell valuation; preserve high asks.
    // The BID side can still be independently corroborated by stable snapshots.
    const confirmedNarrowMid = market && confirmedBid !== null &&
      market.bestAskXlm / market.bestBidXlm <= 1.10
      ? (market.bestBidXlm + market.bestAskXlm) / 2 : null;
    const marketStale = confirmedBid === null ? [] : oldestFirst.filter((offer) => {
      if (!offer.last_modified_time) return false;
      const age = now - Date.parse(offer.last_modified_time);
      if (!Number.isFinite(age) || age < 20 * 60_000) return false;
      const horizonPrice = Number(offer.price);
      if (!Number.isFinite(horizonPrice) || horizonPrice <= 0) return false;
      if (offer.selling.asset_type === "native") {
        const originalBuyXlm = 1 / horizonPrice;
        // Significant regime shift in either direction, not a tiny quote change.
        return originalBuyXlm > confirmedBid * 1.65 || originalBuyXlm < confirmedBid / 1.65;
      }
      // Only stale, substantially UNDERPRICED sells in a narrow, confirmed
      // market can be retired. Do not infer fair value from a wide spread.
      return confirmedNarrowMid !== null && horizonPrice < confirmedNarrowMid / 1.65;
    });
    const toRemove = new Map<string, AccountOffer>();
    for (const offer of oldestFirst.slice(0, excess)) toRemove.set(offer.id, offer);
    for (const offer of marketStale) toRemove.set(offer.id, offer);
    const cancel = [...toRemove.values()].slice(0, 4);
    if (!cancel.length) {
      this.lastSweep.set(publicKey, now);
      return { status: "noop", removed: 0 };
    }
    const [account, baseFee] = await Promise.all([
      withReadTimeout(server.loadAccount(publicKey), "HORIZON_ACCOUNT_TIMEOUT", this.options.requestTimeoutMs),
      withReadTimeout(server.fetchBaseFee(), "HORIZON_FEE_TIMEOUT", this.options.requestTimeoutMs),
    ]);
    const fee = String(Math.max(Number(BASE_FEE), baseFee));
    const native = account.balances.find((item) => item.asset_type === "native");
    const reserve = 0.5 * (2 + number(account.subentry_count));
    if (number(native?.balance) - reserve < (Number(fee) * cancel.length) / 10_000_000) {
      return { status: "blocked", removed: 0, reason: "FEE_RESERVE" };
    }
    let builder = new TransactionBuilder(account, { fee, networkPassphrase: Networks.PUBLIC });
    for (const offer of cancel) {
      const selling = offer.selling.asset_type === "native" ? Asset.native() : this.rylo;
      const buying = offer.buying.asset_type === "native" ? Asset.native() : this.rylo;
      builder = builder.addOperation(Operation.manageSellOffer({
        selling, buying, amount: "0", price: offer.price && Number(offer.price) > 0 ? offer.price : "1", offerId: offer.id,
      }));
    }
    const transaction = builder.setTimeout(60).build();
    transaction.sign(signer);
    const submitted = await server.submitTransaction(transaction);
    this.lastSweep.set(publicKey, now);
    return { status: "submitted", removed: cancel.length, hash: submitted.hash };
  }

  async inspect(publicKey: string): Promise<{ nativeBalanceXlm: number; ryloBalance: number; hasRyloTrustline: boolean; openOffers: number }> {
    const server = this.server();
    const [account, offers] = await Promise.all([
      withReadTimeout(server.loadAccount(publicKey), "HORIZON_ACCOUNT_TIMEOUT", this.options.requestTimeoutMs),
      withReadTimeout(server.offers().forAccount(publicKey).limit(200).call(), "HORIZON_OFFERS_TIMEOUT", this.options.requestTimeoutMs),
    ]);
    const native = account.balances.find((balance) => balance.asset_type === "native");
    const trustline = account.balances.find((balance) =>
      balance.asset_code === this.options.ryloCode && balance.asset_issuer === this.options.ryloIssuer);
    return {
      nativeBalanceXlm: number(native?.balance),
      ryloBalance: number(trustline?.balance) - number(trustline?.selling_liabilities),
      hasRyloTrustline: Boolean(trustline),
      openOffers: this.relevantOffers(offers.records).length,
    };
  }

  async execute(intent: TradeExecutionIntent, signer: Keypair): Promise<TradeExecutionResult> {
    return this.exclusive(intent.publicKey, () => this.executeUnlocked(intent, signer));
  }

  private async executeUnlocked(intent: TradeExecutionIntent, signer: Keypair): Promise<TradeExecutionResult> {
    if (signer.publicKey() !== intent.publicKey) return { status: "blocked", reason: "SIGNER_MISMATCH" };
    const server = this.server();
    const [account, open] = await Promise.all([
      withReadTimeout(server.loadAccount(intent.publicKey), "HORIZON_ACCOUNT_TIMEOUT", this.options.requestTimeoutMs),
      withReadTimeout(server.offers().forAccount(intent.publicKey).limit(200).call(), "HORIZON_OFFERS_TIMEOUT", this.options.requestTimeoutMs),
    ]);
    const currentOffers = this.relevantOffers(open.records);
    // If the account is at/over its RYLO/XLM offer limit, atomically retire
    // its oldest pair-specific offer(s) and place the new decision in the same
    // transaction. Never cancel unrelated asset pairs or another account's offers.
    const replacementCount = Math.max(0, currentOffers.length - this.options.maxOpenOffers + 1);
    const oldestOffers = [...currentOffers].sort((a, b) => {
      const at = a.last_modified_time ? Date.parse(a.last_modified_time) : NaN;
      const bt = b.last_modified_time ? Date.parse(b.last_modified_time) : NaN;
      if (Number.isFinite(at) && Number.isFinite(bt) && at !== bt) return at - bt;
      const aid = BigInt(a.id), bid = BigInt(b.id);
      return aid < bid ? -1 : aid > bid ? 1 : 0;
    });
    const replacedOffers = oldestOffers.slice(0, replacementCount);
    const releasedXlm = replacedOffers.reduce((sum, offer) =>
      sum + (offer.selling.asset_type === "native" ? number(offer.amount) : 0), 0);
    const releasedRylo = replacedOffers.reduce((sum, offer) =>
      sum + (offer.selling.asset_type !== "native" ? number(offer.amount) : 0), 0);
    // A cancelled, still-open offer from the rolling 24h window no longer
    // consumes committed budget. Filled value remains in the repository total.
    const now = Date.now();
    const releasedDailyCommitmentXlm = replacedOffers.reduce((sum, offer) => {
      const modifiedAt = offer.last_modified_time ? Date.parse(offer.last_modified_time) : NaN;
      if (!Number.isFinite(modifiedAt) || modifiedAt > now || now - modifiedAt >= 24 * 60 * 60_000) return sum;
      const remainingXlm = offer.selling.asset_type === "native"
        ? number(offer.amount)
        : number(offer.amount) * number(offer.price);
      return sum + Math.max(0, remainingXlm);
    }, 0);
    const native = account.balances.find((balance) => balance.asset_type === "native");
    const trustline = account.balances.find((balance) =>
      balance.asset_code === this.options.ryloCode && balance.asset_issuer === this.options.ryloIssuer);
    const nativeBalance = number(native?.balance);
    const nativeLiabilities = number(native?.selling_liabilities);
    const minimumReserve = 0.5 * (2 + number(account.subentry_count));
    const freeXlm = nativeBalance - nativeLiabilities + releasedXlm - minimumReserve - this.options.minFreeXlm;
    // BUY orders sell/lock XLM; SELL orders sell/lock RYLO. The discretionary
    // XLM purchase buffer must never prevent a solvent RYLO seller from quoting.
    // A new SELL offer still needs an extra Stellar subentry reserve and fees.
    const effectiveDailyCommittedXlm = Math.max(0, intent.dailyCommittedXlm - releasedDailyCommitmentXlm);
    const dailyRemainingXlm = Math.max(0, this.options.dailyCapXlm - effectiveDailyCommittedXlm);
    if (dailyRemainingXlm < 0.0001) return { status: "blocked", reason: "DAILY_CAP" };
    const budget = Math.min(this.options.maxTradeXlm, dailyRemainingXlm,
      intent.action === "buy" ? Math.max(0, freeXlm) : this.options.maxTradeXlm);
    if (intent.action === "buy" && budget < 0.0000001) return { status: "blocked", reason: "FREE_RESERVE" };
    const minimum = this.options.minOrderXlm ?? 0;
    if (budget + 0.00000000001 < minimum) return { status: "blocked", reason: "MIN_ORDER_NOTIONAL" };
    const clamp01 = (value: number): number => Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 0.5;
    const confidence = clamp01(intent.confidence);
    const urgency = clamp01(intent.urgency);
    const riskTolerance = clamp01(intent.riskTolerance ?? 0.5);
    const optimism = clamp01(intent.optimism ?? 0.5);
    const patience = clamp01(intent.patience ?? 0.5);
    const scarcityExpectation = clamp01(intent.scarcityExpectation ?? 0.5);
    const trend = Math.max(-0.15, Math.min(0.15, Number.isFinite(intent.marketPriceChange) ? intent.marketPriceChange! : 0));
    // Market evidence refines the personal anchor gradually; it is NOT a verified cost basis.
    // Bound its influence to avoid a learned outlier producing runaway quoted prices.
    const learned = Number.isFinite(intent.learnedPriceAnchorXlm) && (intent.learnedPriceAnchorXlm ?? 0) > 0
      ? Math.max(intent.referencePriceXlm * 0.5, Math.min(intent.referencePriceXlm * 1.5, intent.learnedPriceAnchorXlm!))
      : intent.referencePriceXlm;
    const personalAnchor = intent.referencePriceXlm * 0.2 + learned * 0.8;
    const marketMid = intent.bestBidXlm !== null && intent.bestAskXlm !== null &&
      intent.bestBidXlm > 0 && intent.bestAskXlm > intent.bestBidXlm
      ? (intent.bestBidXlm + intent.bestAskXlm) / 2 : null;
    // A stale fixed 0.1 initial reference must not dominate the live 0.005 market.
    // This is an observation-based soft adjustment, NOT rewriting the learned
    // valuation or forcing the agent to liquidate below acquisition cost.
    const valuationAnchor = marketMid && (personalAnchor / marketMid > 2 || marketMid / personalAnchor > 2)
      ? 0.70 * marketMid + 0.30 * Math.min(marketMid * 1.5, Math.max(marketMid * 0.75, personalAnchor))
      : personalAnchor;
    // Capital allocation is a *decision*, not a shared fixed order-size target.
    // Stable preferences, recent conviction and available funds each contribute.
    // No random padding is added to make orders look human.
    const personalAllocation = Math.min(0.93, Math.max(0.07,
      0.16 + 0.30 * confidence + 0.28 * riskTolerance
      + 0.14 * optimism + 0.10 * urgency - 0.23 * patience,
    ));
    // Tiny offers cost disproportionate Stellar fees. This is a fee-efficiency
    // floor (0.0001 XLM), not the removed 2-XLM universal notional minimum.
    const economicalNotional = 0.0001;
    // Preserve the agent's allocation preference except when it would create a
    // technically valid budget but an uneconomical dust offer. In that case,
    // use only the minimum viable notional, never more than the available budget.
    const allocatedXlm = minimum + (budget - minimum) * personalAllocation;
    const targetXlm = Math.min(budget, Math.max(economicalNotional, allocatedXlm));
    if (budget + 0.00000000001 < economicalNotional || targetXlm < minimum) {
      return { status: "blocked", reason: "DUST_ORDER" };
    }

    let priceXlm: number;
    let amountRylo: number;
    let operation;
    if (intent.action === "buy") {
      // Willingness to pay varies with evidence, confidence and learned risk tolerance.
      // Market-integrity and capital controls remain hard constraints.
      const subjective = valuationAnchor * (0.87 + 0.16 * confidence + 0.14 * optimism
        + 0.08 * riskTolerance + 0.10 * (scarcityExpectation - 0.5) + 0.16 * trend);
      // Individually preferred price aggression within the actual bid/ask spread.
      // This avoids bunching every bullish agent exactly one price tick below the ask.
      // A bullish agent may quote ABOVE the current best bid, but never cross an ask:
      // controlled Stellar accounts must not match each other's orders.
      const pursuit = Math.min(0.95, Math.max(0.04, 0.08 + 0.49 * optimism
        + 0.23 * riskTolerance + 0.13 * confidence + 0.10 * urgency
        - 0.18 * patience + 0.10 * trend));
      const ask = intent.bestAskXlm;
      const bid = intent.bestBidXlm;
      if (ask !== null && ask <= 0.0000002) return { status: "blocked", reason: "INVALID_PRICE" };
      const marketMakersLimit = ask === null ? Number.POSITIVE_INFINITY : (() => {
        const baseBid = bid !== null && bid < ask ? bid : ask * 0.85;
        const withinSpread = baseBid + Math.max(0, ask - baseBid) * pursuit;
        const safetyGap = Math.max(0.0000001, ask * 0.00025);
        return Math.min(withinSpread, ask - safetyGap);
      })();
      priceXlm = Math.min(subjective, this.options.maxBuyPriceXlm, marketMakersLimit);
      if (!Number.isFinite(priceXlm) || priceXlm <= 0) return { status: "blocked", reason: "INVALID_PRICE" };
      // Round the offer price first: the submitted notional must be >= minimum
      // even after the Stellar 7-decimal amount and price conversions.
      priceXlm = Number(fixed7(priceXlm));
      if (priceXlm <= 0) return { status: "blocked", reason: "INVALID_PRICE" };
      amountRylo = Math.floor((targetXlm / priceXlm) * 10_000_000) / 10_000_000;
      if (amountRylo * priceXlm < minimum) {
        const exactMin = Math.ceil((minimum / priceXlm) * 10_000_000) / 10_000_000;
        if (exactMin * priceXlm > budget + 0.00000000001) return { status: "blocked", reason: "MIN_ORDER_NOTIONAL" };
        amountRylo = exactMin;
      }
      operation = Operation.manageBuyOffer({ selling: Asset.native(), buying: this.rylo, buyAmount: fixed7(amountRylo), price: fixed7(priceXlm) });
    } else {
      const availableRylo = number(trustline?.balance) - number(trustline?.selling_liabilities) + releasedRylo;
      if (!trustline || availableRylo < 0.0000001) return { status: "blocked", reason: "NO_RYLO" };
      // An agent can ask above its reference when conviction/prudence justify it,
      // or voluntarily accept less when liquidity needs are high. Never force a sale
      // below a presumed acquisition cost (which is unknown until fills reconcile).
      const subjective = valuationAnchor * (0.91 + 0.20 * patience
        + 0.09 * (1 - riskTolerance) + 0.06 * optimism + 0.08 * trend
        - 0.06 * urgency - 0.04 * confidence);
      const nonCrossing = intent.bestBidXlm === null ? intent.referencePriceXlm : intent.bestBidXlm + 0.0000001;
      priceXlm = Math.max(subjective, nonCrossing);
      if (!Number.isFinite(priceXlm) || priceXlm <= 0) return { status: "blocked", reason: "INVALID_PRICE" };
      priceXlm = Number(fixed7(priceXlm));
      if (priceXlm <= 0) return { status: "blocked", reason: "INVALID_PRICE" };
      amountRylo = Math.min(availableRylo, Math.floor((targetXlm / priceXlm) * 10_000_000) / 10_000_000);
      if (amountRylo * priceXlm < minimum) return { status: "blocked", reason: "MIN_ORDER_NOTIONAL" };
      operation = Operation.manageSellOffer({ selling: this.rylo, buying: Asset.native(), amount: fixed7(amountRylo), price: fixed7(priceXlm) });
    }
    if (amountRylo < 0.0000001) return { status: "blocked", reason: intent.action === "sell" ? "NO_RYLO" : "FREE_RESERVE" };
    // Stellar amounts have seven decimal places. Flooring can leave a quote
    // infinitesimally below the economic floor (especially at micro-prices).
    // Round up by at most one amount tick when the wallet and budget permit it.
    if (amountRylo * priceXlm < economicalNotional) {
      const minimumEconomicAmount = Math.ceil((economicalNotional / priceXlm) * 10_000_000) / 10_000_000;
      const availableForSide = intent.action === "sell"
        ? number(trustline?.balance) - number(trustline?.selling_liabilities) + releasedRylo
        : Number.POSITIVE_INFINITY;
      if (minimumEconomicAmount * priceXlm > budget + 0.00000000001 ||
          minimumEconomicAmount > availableForSide) {
        return { status: "blocked", reason: "DUST_ORDER" };
      }
      amountRylo = minimumEconomicAmount;
    }
    const fee = String(Math.max(Number(BASE_FEE), await withReadTimeout(server.fetchBaseFee(), "HORIZON_FEE_TIMEOUT", this.options.requestTimeoutMs)));
    if (intent.action === "sell") {
      const feeXlm = Number(fee) / 10_000_000;
      const xlmAfterExistingLiabilitiesAndReserve = nativeBalance - nativeLiabilities - minimumReserve;
      if (xlmAfterExistingLiabilitiesAndReserve < 0.5 + feeXlm) {
        return { status: "blocked", reason: "FEE_RESERVE" };
      }
    }
    let builder = new TransactionBuilder(account, { fee, networkPassphrase: Networks.PUBLIC });
    for (const offer of replacedOffers) {
      const selling = offer.selling.asset_type === "native" ? Asset.native() : this.rylo;
      const buying = offer.buying.asset_type === "native" ? Asset.native() : this.rylo;
      builder = builder.addOperation(Operation.manageSellOffer({
        selling,
        buying,
        amount: "0",
        price: offer.price && Number(offer.price) > 0 ? offer.price : "1",
        offerId: offer.id,
      }));
    }
    const transaction = builder.addOperation(operation).setTimeout(60).build();
    transaction.sign(signer);
    const submitted = await server.submitTransaction(transaction);
    return {
      status: "submitted",
      hash: submitted.hash,
      action: intent.action,
      priceXlm: Number(fixed7(priceXlm)),
      amountRylo: Number(fixed7(amountRylo)),
      maxXlm: Number(fixed7(priceXlm * amountRylo)),
    };
  }
}

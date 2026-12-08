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

type QuoteSide = "buy" | "sell";
type QuoteReservation = { id: string; side: QuoteSide; priceXlm: number; expiresAt: number };
type RationalPrice = { n: number; d: number };

const MAX_PRICE_COMPONENT = 2_147_483_647;
const gcd = (a: number, b: number): number => {
  let x = Math.abs(a), y = Math.abs(b);
  while (y !== 0) [x, y] = [y, x % y];
  return x || 1;
};

// Stellar stores offer prices as signed-32-bit rational numbers. Keeping the
// rational representation avoids the old seven-decimal quote collapse at
// micro-XLM prices while staying inside protocol limits.
function rationalPrice(value: number): RationalPrice {
  if (!Number.isFinite(value) || value <= 0) throw new Error("INVALID_PRICE");
  const denominator = Math.min(2_000_000_000, Math.floor(MAX_PRICE_COMPONENT / value));
  const numerator = Math.round(value * denominator);
  if (denominator < 1 || numerator < 1 || numerator > MAX_PRICE_COMPONENT) throw new Error("INVALID_PRICE");
  const divisor = gcd(numerator, denominator);
  return { n: numerator / divisor, d: denominator / divisor };
}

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
  /** Legacy input retained for compatibility; daily execution history is not a trade limit. */
  dailyCommittedXlm?: number;
}

export type TradeExecutionResult =
  | { status: "submitted"; hash: string; action: "buy" | "sell"; priceXlm: number; amountRylo: number; maxXlm: number }
  | { status: "blocked"; reason: "FREE_RESERVE" | "NO_RYLO" | "INVALID_PRICE" | "SIGNER_MISMATCH" | "OPEN_OFFER_CAP" | "MIN_ORDER_NOTIONAL" | "DUST_ORDER" | "FEE_RESERVE" };

const fixed7 = (value: number): string => value.toFixed(7);

// Stable per-wallet/per-offer variation: no shared random draw and no synchronized
// cancel cadence. The same agent keeps its temperament across process restarts.
const stableUnit = (value: string): number => {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) / 0x1_0000_0000;
};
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
  private readonly quoteReservations = new Map<string, QuoteReservation[]>();
  private quoteReservationSequence = 0;

  private reserveDistinctQuote(input: {
    publicKey: string; side: QuoteSide; targetXlm: number; minimumXlm: number; maximumXlm: number;
    bestBidXlm: number | null; bestAskXlm: number | null;
  }): { priceXlm: number; rational: RationalPrice; reservationId: string } | null {
    const now = Date.now();
    for (const [key, entries] of this.quoteReservations) {
      const active = entries.filter((item) => item.expiresAt > now);
      if (active.length) this.quoteReservations.set(key, active);
      else this.quoteReservations.delete(key);
    }
    const marketKey = `${input.bestBidXlm ?? "none"}|${input.bestAskXlm ?? "none"}`;
    const reservations = this.quoteReservations.get(marketKey) ?? [];
    const mid = input.bestBidXlm !== null && input.bestAskXlm !== null
      ? (input.bestBidXlm + input.bestAskXlm) / 2
      : input.bestAskXlm ?? input.bestBidXlm ?? input.targetXlm;
    const spacing = Math.max(1e-12, mid * 0.0002);
    const separation = Math.max(1e-12, mid * 0.0001);
    const crossGap = Math.max(1e-12, mid * 0.0003);
    let minimum = input.minimumXlm;
    let maximum = input.maximumXlm;
    if (input.side === "buy") {
      const lowestSell = reservations.filter((item) => item.side === "sell")
        .reduce((value, item) => Math.min(value, item.priceXlm), Number.POSITIVE_INFINITY);
      if (Number.isFinite(lowestSell)) maximum = Math.min(maximum, lowestSell - crossGap);
    } else {
      const highestBuy = reservations.filter((item) => item.side === "buy")
        .reduce((value, item) => Math.max(value, item.priceXlm), 0);
      if (highestBuy > 0) minimum = Math.max(minimum, highestBuy + crossGap);
    }
    if (minimum > maximum || maximum <= 0) return null;
    const occupied = reservations.filter((item) => item.side === input.side);
    const direction = stableUnit(input.publicKey) >= 0.5 ? 1 : -1;
    let chosen: RationalPrice | undefined;
    let chosenValue = input.targetXlm;
    // Search near the agent's own valuation first. A collision shifts the quote
    // by a small market-relative step; it never suppresses the decision/order.
    for (let index = 0; index <= 320; index += 1) {
      const offset = index === 0 ? 0 : Math.ceil(index / 2) * (index % 2 === 1 ? direction : -direction);
      const candidate = input.targetXlm + offset * spacing;
      if (candidate < minimum || candidate > maximum) continue;
      let rational: RationalPrice;
      try { rational = rationalPrice(candidate); } catch { continue; }
      const exact = rational.n / rational.d;
      if (exact < minimum || exact > maximum) continue;
      if (occupied.some((item) => Math.abs(item.priceXlm - exact) < separation * 0.5)) continue;
      chosen = rational;
      chosenValue = exact;
      break;
    }
    // Price diversity is best-effort. If the spread is exhausted, retain the
    // agent's valid quote rather than blocking its recorded decision or order.
    if (!chosen) {
      chosen = rationalPrice(Math.min(maximum, Math.max(minimum, input.targetXlm)));
      const fallbackValue = chosen.n / chosen.d;
      if (fallbackValue < minimum || fallbackValue > maximum) return null;
    }
    chosenValue = chosen.n / chosen.d;
    const reservationId = `${input.publicKey}:${++this.quoteReservationSequence}`;
    reservations.push({ id: reservationId, side: input.side, priceXlm: chosenValue, expiresAt: now + 20_000 });
    this.quoteReservations.set(marketKey, reservations);
    return { priceXlm: chosenValue, rational: chosen, reservationId };
  }

  private confirmQuoteSubmitted(reservationId: string): void {
    const expiresAt = Date.now() + 15 * 60_000;
    for (const [key, reservations] of this.quoteReservations) {
      const reservation = reservations.find((item) => item.id === reservationId);
      if (reservation) {
        reservation.expiresAt = expiresAt;
        this.quoteReservations.set(key, reservations);
        return;
      }
    }
  }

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
    /** Legacy option retained for compatibility; intentionally not enforced. */
    dailyCapXlm?: number;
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
    // The hard cap is a safety boundary, not a target to fill or a reason to
    // churn orders. Below the cap, standing offers are reviewed independently
    // according to stable wallet temperament and each offer's own age/price.
    const excess = Math.max(0, offers.length - this.options.maxOpenOffers);
    const temperament = stableUnit(publicKey);
    const reviewWindow = Math.floor(now / (30 * 60_000));
    const cancellationPropensity = 0.08 + temperament * 0.84;
    const minimumAgeMs = 20 * 60_000 + (1 - temperament) * 180 * 60_000;
    const deviationMultiple = 1.25 + (1 - temperament) * 0.55;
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
      if (!Number.isFinite(age) || age < minimumAgeMs) return false;
      const horizonPrice = Number(offer.price);
      if (!Number.isFinite(horizonPrice) || horizonPrice <= 0) return false;
      if (offer.selling.asset_type === "native") {
        const originalBuyXlm = 1 / horizonPrice;
        // Significant regime shift in either direction, not a tiny quote change.
        return originalBuyXlm > confirmedBid * deviationMultiple || originalBuyXlm < confirmedBid / deviationMultiple;
      }
      // Only stale, substantially UNDERPRICED sells in a narrow, confirmed
      // market can be retired. Do not infer fair value from a wide spread.
      return confirmedNarrowMid !== null && horizonPrice < confirmedNarrowMid / deviationMultiple;
    });
    const toRemove = new Map<string, AccountOffer>();
    for (const offer of oldestFirst.slice(0, excess)) toRemove.set(offer.id, offer);
    for (const offer of marketStale) {
      // Decisive reviewers may retire every stale order; patient agents keep
      // most orders or selectively retire only one or two.
      const offerDraw = stableUnit(publicKey + ":" + offer.id + ":" + reviewWindow);
      if (temperament >= 0.92 || offerDraw < cancellationPropensity) toRemove.set(offer.id, offer);
    }
    const cancel = [...toRemove.values()];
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
    // Reaching the offer cap does not authorize an automatic cancel-and-replace.
    // The agent's independent maintenance review may retire offers on a later
    // cycle; until then this decision is still recorded, but no new offer is sent.
    if (currentOffers.length >= this.options.maxOpenOffers) {
      return { status: "blocked", reason: "OPEN_OFFER_CAP" };
    }
    const releasedXlm = 0;
    const releasedRylo = 0;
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
    // There is deliberately no rolling daily cap. Each decision is evaluated
    // independently against live balances, per-order limits, reserves and fees.
    const budget = Math.min(this.options.maxTradeXlm,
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
      ? intent.learnedPriceAnchorXlm!
      : intent.referencePriceXlm;
    const marketMid = intent.bestBidXlm !== null && intent.bestAskXlm !== null &&
      intent.bestBidXlm > 0 && intent.bestAskXlm > intent.bestBidXlm
      ? (intent.bestBidXlm + intent.bestAskXlm) / 2 : null;
    // The old 0.1-XLM bootstrap anchor was clipping every wallet to the same
    // 1.15x market midpoint. Treat only that stale bootstrap as unlearned;
    // retain each agent's own learned valuation once it is in the market regime.
    const anchorIsStale = marketMid !== null && (learned / marketMid > 2 || marketMid / learned > 2);
    const valuationAnchor = marketMid === null
      ? learned
      : anchorIsStale
        ? marketMid
        : Math.min(marketMid * 1.5, Math.max(marketMid * 0.5, learned));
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
    let priceRational: RationalPrice;
    let quoteReservationId: string | undefined;
    let amountRylo: number;
    let operation;
    if (intent.action === "buy") {
      // Willingness to pay varies with evidence, confidence and learned risk tolerance.
      // Market-integrity and capital controls remain hard constraints.
      const subjective = valuationAnchor * (0.78 + 0.18 * confidence + 0.22 * optimism
        + 0.14 * riskTolerance + 0.10 * (scarcityExpectation - 0.5)
        - 0.10 * patience + 0.16 * trend);
      // Individually preferred price aggression within the actual bid/ask spread.
      // This avoids bunching every bullish agent exactly one price tick below the ask.
      // A bullish agent may quote ABOVE the current best bid, but never cross an ask:
      // controlled Stellar accounts must not match each other's orders.
      const agentQuoteStyle = stableUnit(intent.publicKey);
      const pursuit = Math.min(0.95, Math.max(0.04, 0.08 + 0.43 * optimism
        + 0.20 * riskTolerance + 0.11 * confidence + 0.09 * urgency
        - 0.16 * patience + 0.08 * trend + (agentQuoteStyle - 0.5) * 0.18));
      const ask = intent.bestAskXlm;
      const bid = intent.bestBidXlm;
      if (ask !== null && ask <= 0.0000002) return { status: "blocked", reason: "INVALID_PRICE" };
      const marketMakersLimit = ask === null ? Number.POSITIVE_INFINITY : (() => {
        const baseBid = bid !== null && bid < ask ? bid : ask * 0.85;
        const withinSpread = baseBid + Math.max(0, ask - baseBid) * pursuit;
        const safetyGap = Math.max(1e-12, ask * 0.0003);
        return Math.min(withinSpread, ask - safetyGap);
      })();
      const preferredPrice = Math.min(subjective, this.options.maxBuyPriceXlm, marketMakersLimit);
      if (!Number.isFinite(preferredPrice) || preferredPrice <= 0) return { status: "blocked", reason: "INVALID_PRICE" };
      const quote = this.reserveDistinctQuote({
        publicKey: intent.publicKey, side: "buy", targetXlm: preferredPrice,
        minimumXlm: Math.max(1e-12, preferredPrice * 0.97),
        maximumXlm: Math.min(this.options.maxBuyPriceXlm, marketMakersLimit),
        bestBidXlm: intent.bestBidXlm, bestAskXlm: intent.bestAskXlm,
      });
      if (!quote) return { status: "blocked", reason: "INVALID_PRICE" };
      priceXlm = quote.priceXlm;
      priceRational = quote.rational;
      quoteReservationId = quote.reservationId;
      amountRylo = Math.floor((targetXlm / priceXlm) * 10_000_000) / 10_000_000;
      if (amountRylo * priceXlm < minimum) {
        const exactMin = Math.ceil((minimum / priceXlm) * 10_000_000) / 10_000_000;
        if (exactMin * priceXlm > budget + 0.00000000001) return { status: "blocked", reason: "MIN_ORDER_NOTIONAL" };
        amountRylo = exactMin;
      }
      // Stellar offer price is BUYING / SELLING. For a BUY we sell XLM
      // and receive RYLO, so the ledger price is RYLO per XLM: reciprocal
      // of our internal XLM-per-RYLO valuation. Keep the internal field in
      // XLM/RYLO for risk checks and human-readable execution records.
      operation = Operation.manageBuyOffer({
        selling: Asset.native(), buying: this.rylo, buyAmount: fixed7(amountRylo),
        price: { n: priceRational.d, d: priceRational.n },
      });
    } else {
      const availableRylo = number(trustline?.balance) - number(trustline?.selling_liabilities) + releasedRylo;
      if (!trustline || availableRylo < 0.0000001) return { status: "blocked", reason: "NO_RYLO" };
      // An agent can ask above its reference when conviction/prudence justify it,
      // or voluntarily accept less when liquidity needs are high. Never force a sale
      // below a presumed acquisition cost (which is unknown until fills reconcile).
      const agentQuoteStyle = stableUnit(intent.publicKey);
      const subjective = valuationAnchor * (0.90 + 0.24 * patience
        + 0.12 * (1 - riskTolerance) + 0.08 * optimism + 0.08 * trend
        - 0.08 * urgency - 0.04 * confidence + (agentQuoteStyle - 0.5) * 0.08);
      const nonCrossing = intent.bestBidXlm === null
        ? intent.referencePriceXlm
        : intent.bestBidXlm + Math.max(1e-12, intent.bestBidXlm * 0.00005);
      const preferredPrice = Math.max(subjective, nonCrossing);
      if (!Number.isFinite(preferredPrice) || preferredPrice <= 0) return { status: "blocked", reason: "INVALID_PRICE" };
      const quote = this.reserveDistinctQuote({
        publicKey: intent.publicKey, side: "sell", targetXlm: preferredPrice,
        minimumXlm: Math.max(nonCrossing, preferredPrice * 0.97),
        maximumXlm: preferredPrice * 1.03,
        bestBidXlm: intent.bestBidXlm, bestAskXlm: intent.bestAskXlm,
      });
      if (!quote) return { status: "blocked", reason: "INVALID_PRICE" };
      priceXlm = quote.priceXlm;
      priceRational = quote.rational;
      quoteReservationId = quote.reservationId;
      amountRylo = Math.min(availableRylo, Math.floor((targetXlm / priceXlm) * 10_000_000) / 10_000_000);
      if (amountRylo * priceXlm < minimum) return { status: "blocked", reason: "MIN_ORDER_NOTIONAL" };
      operation = Operation.manageSellOffer({
        selling: this.rylo, buying: Asset.native(), amount: fixed7(amountRylo),
        price: { n: priceRational.n, d: priceRational.d },
      });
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
    const builder = new TransactionBuilder(account, { fee, networkPassphrase: Networks.PUBLIC });
    const transaction = builder.addOperation(operation).setTimeout(60).build();
    transaction.sign(signer);
    const submitted = await server.submitTransaction(transaction);
    // Keep successful quote reservations through the expected next market refresh
    // so concurrent agents do not immediately recreate the same price.
    if (quoteReservationId) this.confirmQuoteSubmitted(quoteReservationId);
    return {
      status: "submitted",
      hash: submitted.hash,
      action: intent.action,
      priceXlm: Number(priceXlm.toPrecision(14)),
      amountRylo: Number(fixed7(amountRylo)),
      maxXlm: Number(fixed7(priceXlm * amountRylo)),
    };
  }
}

import type { Keypair } from "@stellar/stellar-sdk";

import type { AgentRepository } from "../db/repository.js";
import type { MarketSnapshot } from "../runtime/decision-loop.js";
import type { TradeExecutionResult } from "../runtime/trade-execution.js";
import {
  GLOBAL_MAX_LOSS_XLM,
  type GlobalRiskSnapshotInput,
  type GlobalRiskState,
  type GlobalRiskStore,
} from "./risk-store.js";

interface RiskAgent {
  id: string;
  publicKey: string;
}

export interface RiskPortfolioSnapshot {
  nativeBalanceXlm: number;
  ryloBalance: number;
  openBuyCommitmentXlm: number;
  unsupportedAssets: string[];
  lastModifiedLedger: number;
}

interface CachedPortfolio extends RiskPortfolioSnapshot {
  observedAtMs: number;
  lastUpdatedAtMs: number;
}

interface HorizonTrade {
  paging_token?: string;
  base_account?: string;
  counter_account?: string;
  base_amount?: string;
  counter_amount?: string;
  base_is_seller?: boolean;
  trade_type?: string;
  ledger_close_time?: string;
}

interface HorizonLedger {
  paging_token?: string;
  sequence?: number;
  closed_at?: string;
}

interface RiskLogger {
  info(value: unknown): void;
  error(value: unknown): void;
}

export interface RiskCheckResult {
  allowed: boolean;
  status: "armed" | "tripped" | "unavailable";
  lossXlm: number | null;
  riskUtilizationXlm: number | null;
  maxLossXlm: 15;
  currentEquityXlm: number | null;
  openBuyCommitmentXlm: number | null;
  reason?: string;
}

async function mapLimit<T, R>(
  items: T[],
  concurrency: number,
  work: (item: T) => Promise<R>,
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let cursor = 0;
  const workers = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      const index = cursor++;
      if (index >= items.length) return;
      results[index] = await work(items[index]!);
    }
  });
  await Promise.all(workers);
  return results;
}

function unavailable(reason: string): RiskCheckResult {
  return {
    allowed: false,
    status: "unavailable",
    lossXlm: null,
    riskUtilizationXlm: null,
    maxLossXlm: GLOBAL_MAX_LOSS_XLM,
    currentEquityXlm: null,
    openBuyCommitmentXlm: null,
    reason,
  };
}

export class GlobalRiskController {
  private queue: Promise<void> = Promise.resolve();
  private lastMarketCheckAt = 0;
  private lastTradePollAt = 0;
  private lastEmergencySweepAt = 0;
  private lastBootstrapAttemptAt = 0;
  private lastMarkPriceXlm: number | null = null;
  private cachedState: GlobalRiskState | null = null;
  private bootstrapped = false;
  private stateDirty = false;
  private tradeCursor: string | null = null;
  private readonly portfolioCache = new Map<string, CachedPortfolio>();
  private readonly pendingBuyByWallet = new Map<string, number>();
  private readonly lastCancelAttemptAt = new Map<string, number>();

  constructor(private readonly options: {
    repository: AgentRepository;
    store: GlobalRiskStore;
    observe: () => Promise<MarketSnapshot>;
    inspectEquity: (publicKey: string) => Promise<RiskPortfolioSnapshot>;
    signerForPublicKey: (publicKey: string) => Keypair | undefined;
    cancelAllOffers: (publicKey: string, signer: Keypair) => Promise<{
      status: "noop" | "submitted" | "blocked";
      removed: number;
      reason?: string;
    }>;
    logger: RiskLogger;
    maxOrderXlm: number;
    maxPortfolioAgeMs: number;
    horizonUrl: string;
    ryloCode: string;
    ryloIssuer: string;
    refreshIntervalMs?: number;
    tradePollIntervalMs?: number;
    fetcher?: typeof fetch;
  }) {}

  private async exclusive<T>(work: () => Promise<T>): Promise<T> {
    const previous = this.queue;
    let release!: () => void;
    this.queue = new Promise<void>((resolve) => { release = resolve; });
    await previous;
    try {
      return await work();
    } finally {
      release();
    }
  }

  async observePortfolio(publicKey: string, portfolio: RiskPortfolioSnapshot | undefined): Promise<void> {
    await this.exclusive(async () => {
      if (!portfolio) {
        this.portfolioCache.delete(publicKey);
        this.stateDirty = true;
        return;
      }
      this.validatePortfolio(portfolio);
      const previous = this.portfolioCache.get(publicKey);
      if (previous && portfolio.lastModifiedLedger < previous.lastModifiedLedger) {
        throw new Error("PORTFOLIO_LEDGER_REGRESSION");
      }
      const now = Date.now();
      this.portfolioCache.set(publicKey, { ...portfolio, observedAtMs: now, lastUpdatedAtMs: now });
      this.pendingBuyByWallet.delete(publicKey);
      this.stateDirty = true;
      if (this.cachedState && this.lastMarkPriceXlm !== null &&
          this.hasCompletePortfolio(this.cachedState.walletPublicKeys)) {
        let state = await this.persistCachedSnapshot(new Date().toISOString());
        state = await this.enforcePendingBudget(state);
        if (state.status === "tripped") await this.handleGlobalTrip(state);
        else await this.handleAgentTrips(state);
      }
    });
  }

  async refresh(): Promise<RiskCheckResult> {
    return this.exclusive(() => this.refreshUnlocked(false));
  }

  async runIfAllowed(
    publicKey: string,
    action: "buy" | "sell",
    execute: () => Promise<TradeExecutionResult>,
  ): Promise<TradeExecutionResult> {
    return this.exclusive(async () => {
      const risk = await this.refreshUnlocked(false);
      if (!risk.allowed) {
        return {
          status: "blocked",
          reason: risk.status === "tripped" ? "GLOBAL_RISK_STOP" : "GLOBAL_RISK_UNAVAILABLE",
        };
      }

      const state = this.cachedState;
      if (!state || state.agentTrippedPublicKeys.includes(publicKey)) {
        if (state?.agentTrippedPublicKeys.includes(publicKey)) await this.cancelWalletOffers(publicKey);
        return { status: "blocked", reason: "AGENT_RISK_STOP" };
      }

      const pendingBuy = [...this.pendingBuyByWallet.values()].reduce((sum, value) => sum + value, 0);
      if (action === "buy") {
        const nextUtilization = state.riskUtilizationXlm + pendingBuy + this.options.maxOrderXlm;
        if (nextUtilization >= GLOBAL_MAX_LOSS_XLM - 1e-7) {
          const tripped = await this.options.store.trip("GLOBAL_RISK_BUDGET_15_XLM_EXHAUSTED");
          if (tripped) {
            this.cachedState = tripped;
            await this.handleGlobalTrip(tripped);
          }
          return { status: "blocked", reason: "GLOBAL_RISK_STOP" };
        }
        this.pendingBuyByWallet.set(
          publicKey,
          (this.pendingBuyByWallet.get(publicKey) ?? 0) + this.options.maxOrderXlm,
        );
      }

      try {
        const result = await execute();
        if (action === "buy" && result.status !== "submitted") this.releasePendingBuy(publicKey);
        return result;
      } catch (error) {
        // Keep the reserve after an ambiguous submit error until a fresh wallet
        // inspection reconciles whether the offer was accepted.
        throw error;
      }
    });
  }

  private async enforcePendingBudget(state: GlobalRiskState): Promise<GlobalRiskState> {
    const pending = [...this.pendingBuyByWallet.values()].reduce((sum, value) => sum + value, 0);
    if (state.status !== "tripped" &&
        state.riskUtilizationXlm + pending >= GLOBAL_MAX_LOSS_XLM - 1e-7) {
      const tripped = await this.options.store.trip("GLOBAL_RISK_BUDGET_15_XLM_EXHAUSTED");
      if (tripped) {
        this.cachedState = tripped;
        await this.handleGlobalTrip(tripped);
        return tripped;
      }
    }
    return state;
  }

  private releasePendingBuy(publicKey: string): void {
    const current = this.pendingBuyByWallet.get(publicKey) ?? 0;
    const next = current - this.options.maxOrderXlm;
    if (next > 1e-9) this.pendingBuyByWallet.set(publicKey, next);
    else this.pendingBuyByWallet.delete(publicKey);
  }

  private async refreshUnlocked(force: boolean): Promise<RiskCheckResult> {
    try {
      const persisted = await this.options.store.get();
      if (persisted) this.cachedState = persisted;
      if (persisted?.status === "tripped") {
        this.cachedState = persisted;
        await this.handleGlobalTrip(persisted);
        return this.toResult(persisted);
      }

      const agents = (await this.options.repository.list())
        .filter((agent) => agent.configured)
        .map((agent) => ({ id: agent.id, publicKey: agent.publicKey } satisfies RiskAgent))
        .sort((a, b) => a.publicKey.localeCompare(b.publicKey));
      if (agents.length === 0) return unavailable("NO_CONFIGURED_AGENTS");
      const walletKeys = agents.map((agent) => agent.publicKey);
      if (persisted && JSON.stringify(walletKeys) !== JSON.stringify(persisted.walletPublicKeys)) {
        const tripped = await this.options.store.trip("CONFIGURED_WALLET_SCOPE_CHANGED");
        if (tripped) {
          this.cachedState = tripped;
          await this.handleGlobalTrip(tripped);
          return this.toResult(tripped);
        }
        return unavailable("CONFIGURED_WALLET_SCOPE_CHANGED");
      }

      if (!this.bootstrapped) {
        const now = Date.now();
        if (this.lastBootstrapAttemptAt > 0 && now - this.lastBootstrapAttemptAt < 60_000) {
          return unavailable("RISK_PORTFOLIO_BOOTSTRAP_RETRY_DELAY");
        }
        this.lastBootstrapAttemptAt = now;
        await this.bootstrapPortfolio(agents);
      }

      const missing = walletKeys.filter((publicKey) => !this.portfolioCache.has(publicKey));
      if (missing.length > 0) return unavailable("PORTFOLIO_SNAPSHOT_MISSING");
      const now = Date.now();
      const stale = walletKeys.some((publicKey) =>
        now - this.portfolioCache.get(publicKey)!.lastUpdatedAtMs > this.options.maxPortfolioAgeMs);
      if (stale) return unavailable("PORTFOLIO_SNAPSHOT_STALE");

      const refreshInterval = this.options.refreshIntervalMs ?? 15_000;
      const needsMarket = force || this.lastMarkPriceXlm === null ||
        now - this.lastMarketCheckAt >= refreshInterval;
      if (needsMarket) {
        const snapshot = await this.options.observe();
        const bid = snapshot.context.bestBidXlm;
        const ask = snapshot.context.bestAskXlm;
        const mid = bid !== null && ask !== null ? (bid + ask) / 2 : 0;
        const spread = mid > 0 && bid !== null && ask !== null ? (ask - bid) / mid : Infinity;
        const observedAt = Date.parse(snapshot.observedAt);
        if (bid === null || ask === null || bid <= 0 || ask <= bid ||
            snapshot.context.bidDepthRylo < 5 || snapshot.context.askDepthRylo < 5 ||
            !Number.isFinite(spread) || spread > 0.10 ||
            !Number.isFinite(observedAt) || now - observedAt > 60_000) {
          return unavailable("MARKET_MARK_UNRELIABLE");
        }
        this.lastMarkPriceXlm = bid;
        this.lastMarketCheckAt = now;
      }

      if (this.tradeCursor !== null && now - this.lastTradePollAt >= (this.options.tradePollIntervalMs ?? 15_000)) {
        await this.pollRecentTrades();
        this.lastTradePollAt = Date.now();
      }
      if (this.stateDirty || needsMarket || !this.cachedState) {
        let state = await this.persistCachedSnapshot(new Date().toISOString());
        state = await this.enforcePendingBudget(state);
        if (state.status === "tripped") await this.handleGlobalTrip(state);
        else await this.handleAgentTrips(state);
      } else if (persisted) {
        this.cachedState = persisted;
      }

      if (!this.cachedState) return unavailable("GLOBAL_RISK_BASELINE_NOT_INITIALIZED");
      return this.toResult(this.cachedState);
    } catch (error) {
      const reason = error instanceof Error ? error.message.slice(0, 100) : "RISK_CHECK_FAILED";
      this.options.logger.error({ event: "global_risk_check_unavailable", reason });
      return unavailable(reason);
    }
  }

  private async bootstrapPortfolio(agents: RiskAgent[]): Promise<void> {
    const signerMissing = agents.find((agent) => {
      const signer = this.options.signerForPublicKey(agent.publicKey);
      return !signer || signer.publicKey() !== agent.publicKey;
    });
    if (signerMissing) throw new Error("RISK_SIGNER_MISSING_OR_MISMATCH");
    this.tradeCursor = await this.readLatestTradeCursor();
    const rows = await mapLimit(agents, 10, async (agent) => {
      const portfolio = await this.options.inspectEquity(agent.publicKey);
      this.validatePortfolio(portfolio);
      const now = Date.now();
      return [agent.publicKey, { ...portfolio, observedAtMs: now, lastUpdatedAtMs: now }] as const;
    });
    this.portfolioCache.clear();
    for (const [publicKey, portfolio] of rows) this.portfolioCache.set(publicKey, portfolio);

    const affected = await this.collectTradesSinceCursor();
    if (affected.size > 0) {
      const refreshed = await mapLimit([...affected.keys()], 10, async (publicKey) => {
        const portfolio = await this.options.inspectEquity(publicKey);
        this.validatePortfolio(portfolio);
        if (portfolio.lastModifiedLedger < affected.get(publicKey)!) {
          throw new Error("BOOTSTRAP_ACCOUNT_BEHIND_TRADE_FEED");
        }
        const now = Date.now();
        return [publicKey, { ...portfolio, observedAtMs: now, lastUpdatedAtMs: now }] as const;
      });
      for (const [publicKey, portfolio] of refreshed) this.portfolioCache.set(publicKey, portfolio);
    }
    this.bootstrapped = true;
    this.lastTradePollAt = 0;
    this.stateDirty = true;
  }

  private validatePortfolio(portfolio: RiskPortfolioSnapshot): void {
    if (!Number.isFinite(portfolio.nativeBalanceXlm) || portfolio.nativeBalanceXlm < 0 ||
        !Number.isFinite(portfolio.ryloBalance) || portfolio.ryloBalance < 0 ||
        !Number.isFinite(portfolio.openBuyCommitmentXlm) || portfolio.openBuyCommitmentXlm < 0 ||
        !Number.isInteger(portfolio.lastModifiedLedger) || portfolio.lastModifiedLedger < 1) {
      throw new Error("INVALID_AGENT_EQUITY");
    }
    if (portfolio.unsupportedAssets.length > 0) throw new Error("UNSUPPORTED_ASSET_IN_AGENT_WALLET");
  }

  private hasCompletePortfolio(walletKeys: string[]): boolean {
    return this.portfolioCache.size === walletKeys.length &&
      walletKeys.every((publicKey) => this.portfolioCache.has(publicKey));
  }

  private buildSnapshotInput(observedAt: string): GlobalRiskSnapshotInput {
    if (this.lastMarkPriceXlm === null) throw new Error("RISK_MARK_PRICE_MISSING");
    const equityByPublicKey: GlobalRiskSnapshotInput["equityByPublicKey"] = {};
    for (const [publicKey, portfolio] of this.portfolioCache) {
      this.validatePortfolio(portfolio);
      equityByPublicKey[publicKey] = {
        equityXlm: portfolio.nativeBalanceXlm + portfolio.ryloBalance * this.lastMarkPriceXlm,
        openBuyCommitmentXlm: portfolio.openBuyCommitmentXlm,
      };
    }
    return { equityByPublicKey, observedAt };
  }

  private async persistCachedSnapshot(observedAt: string): Promise<GlobalRiskState> {
    const input = this.buildSnapshotInput(observedAt);
    const state = this.cachedState
      ? await this.options.store.update(input)
      : await this.options.store.initialize(input);
    this.cachedState = state;
    this.stateDirty = false;
    this.options.logger.info({
      event: "global_risk_snapshot",
      status: state.status,
      configuredAgents: state.walletPublicKeys.length,
      currentEquityXlm: Number(state.currentEquityXlm.toFixed(7)),
      baselineEquityXlm: Number(state.baselineEquityXlm.toFixed(7)),
      grossLossXlm: Number(state.lossXlm.toFixed(7)),
      openBuyCommitmentXlm: Number(state.openBuyCommitmentXlm.toFixed(7)),
      riskUtilizationXlm: Number(state.riskUtilizationXlm.toFixed(7)),
      maxLossXlm: GLOBAL_MAX_LOSS_XLM,
      individuallyStoppedAgents: state.agentTrippedPublicKeys.length,
      observedAt: state.observedAt,
    });
    return state;
  }

  private async readLatestTradeCursor(): Promise<string> {
    const url = new URL(this.options.horizonUrl.replace(/\/$/, "") + "/trades");
    url.searchParams.set("base_asset_type", "credit_alphanum4");
    url.searchParams.set("base_asset_code", this.options.ryloCode);
    url.searchParams.set("base_asset_issuer", this.options.ryloIssuer);
    url.searchParams.set("counter_asset_type", "native");
    url.searchParams.set("trade_type", "orderbook");
    url.searchParams.set("order", "desc");
    url.searchParams.set("limit", "1");
    const response = await (this.options.fetcher ?? fetch)(url, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error("HORIZON_TRADE_CURSOR_ERROR:" + response.status);
    const body = await response.json() as { _embedded?: { records?: HorizonTrade[] } };
    return body._embedded?.records?.[0]?.paging_token ?? "now";
  }

  private async collectTradesSinceCursor(): Promise<Map<string, number>> {
    const affected = new Map<string, number>();
    const agents = new Set((await this.options.repository.list())
      .filter((agent) => agent.configured)
      .map((agent) => agent.publicKey));
    let cursor = this.tradeCursor ?? "now";
    for (let page = 0; page < 20; page += 1) {
      const records = await this.fetchTrades(cursor);
      if (records.length === 0) break;
      const ledgerByCloseTime = await this.fetchLedgerSequencesForTrades(records);
      for (const trade of records) {
        if (!trade.paging_token) throw new Error("TRADE_FEED_CURSOR_MISSING");
        const tradeTimeMs = Date.parse(trade.ledger_close_time ?? "");
        const ledger = ledgerByCloseTime.get(tradeTimeMs);
        if (!ledger) throw new Error("TRADE_LEDGER_NOT_RESOLVED");
        if (trade.base_account && agents.has(trade.base_account)) {
          affected.set(trade.base_account, Math.max(affected.get(trade.base_account) ?? 0, ledger));
        }
        if (trade.counter_account && agents.has(trade.counter_account)) {
          affected.set(trade.counter_account, Math.max(affected.get(trade.counter_account) ?? 0, ledger));
        }
      }
      cursor = records[records.length - 1]!.paging_token ?? cursor;
      this.tradeCursor = cursor;
      if (records.length < 200) break;
      if (page === 19) throw new Error("RISK_BOOTSTRAP_TRADE_BACKLOG_TOO_LARGE");
    }
    return affected;
  }

  private async fetchTrades(cursor: string): Promise<HorizonTrade[]> {
    const url = new URL(this.options.horizonUrl.replace(/\/$/, "") + "/trades");
    url.searchParams.set("base_asset_type", "credit_alphanum4");
    url.searchParams.set("base_asset_code", this.options.ryloCode);
    url.searchParams.set("base_asset_issuer", this.options.ryloIssuer);
    url.searchParams.set("counter_asset_type", "native");
    url.searchParams.set("trade_type", "orderbook");
    url.searchParams.set("order", "asc");
    url.searchParams.set("limit", "200");
    url.searchParams.set("cursor", cursor);
    const response = await (this.options.fetcher ?? fetch)(url, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error("HORIZON_TRADE_FEED_ERROR:" + response.status);
    const body = await response.json() as { _embedded?: { records?: HorizonTrade[] } };
    return body._embedded?.records ?? [];
  }

  private async pollRecentTrades(): Promise<void> {
    const cursor = this.tradeCursor;
    if (!cursor) return;
    const agents = new Set((await this.options.repository.list())
      .filter((agent) => agent.configured)
      .map((agent) => agent.publicKey));
    let currentCursor = cursor;
    for (let page = 0; page < 20; page += 1) {
      const records = await this.fetchTrades(currentCursor);
      if (records.length === 0) return;
      const ledgerByCloseTime = await this.fetchLedgerSequencesForTrades(records);
      for (const trade of records) {
        if (!trade.paging_token) throw new Error("TRADE_FEED_CURSOR_MISSING");
        const tradeTimeMs = Date.parse(trade.ledger_close_time ?? "");
        const ledger = ledgerByCloseTime.get(tradeTimeMs);
        if (!ledger) throw new Error("TRADE_LEDGER_NOT_RESOLVED");
        this.applyTrade(trade, agents, ledger);
        this.tradeCursor = trade.paging_token;
      }
      currentCursor = this.tradeCursor ?? currentCursor;
      this.stateDirty = true;
      if (records.length < 200) return;
      if (page === 19) throw new Error("RISK_TRADE_FEED_BACKLOG_TOO_LARGE");
    }
  }

  private async fetchLedgerSequencesForTrades(records: HorizonTrade[]): Promise<Map<number, number>> {
    const unresolved = new Set<number>();
    for (const trade of records) {
      const closeTime = Date.parse(trade.ledger_close_time ?? "");
      if (!Number.isFinite(closeTime)) throw new Error("TRADE_FEED_TIME_MISSING");
      unresolved.add(closeTime);
    }
    const result = new Map<number, number>();
    let cursor: string | undefined;
    for (let page = 0; page < 20 && unresolved.size > 0; page += 1) {
      const url = new URL(this.options.horizonUrl.replace(/\/$/, "") + "/ledgers");
      url.searchParams.set("order", "desc");
      url.searchParams.set("limit", "200");
      if (cursor) url.searchParams.set("cursor", cursor);
      const response = await (this.options.fetcher ?? fetch)(url, {
        headers: { accept: "application/json" },
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) throw new Error("HORIZON_LEDGER_FEED_ERROR:" + response.status);
      const body = await response.json() as { _embedded?: { records?: HorizonLedger[] } };
      const ledgers = body._embedded?.records ?? [];
      if (ledgers.length === 0) break;
      for (const ledger of ledgers) {
        const closeTime = Date.parse(ledger.closed_at ?? "");
        const sequence = Number(ledger.sequence);
        if (Number.isFinite(closeTime) && Number.isInteger(sequence) && sequence > 0 && unresolved.has(closeTime)) {
          result.set(closeTime, sequence);
          unresolved.delete(closeTime);
        }
      }
      if (unresolved.size === 0 || ledgers.length < 200) break;
      const nextCursor = ledgers[ledgers.length - 1]!.paging_token;
      if (!nextCursor) throw new Error("HORIZON_LEDGER_CURSOR_MISSING");
      cursor = nextCursor;
    }
    if (unresolved.size > 0) throw new Error("TRADE_LEDGER_NOT_RESOLVED");
    return result;
  }

  private applyTrade(trade: HorizonTrade, agents: Set<string>, tradeLedger: number): void {
    if (trade.trade_type !== "orderbook") throw new Error("TRADE_FEED_TYPE_MISMATCH");
    const baseAccount = trade.base_account;
    const counterAccount = trade.counter_account;
    const baseAmount = Number(trade.base_amount);
    const counterAmount = Number(trade.counter_amount);
    if (!baseAccount || !counterAccount || !Number.isFinite(baseAmount) ||
        !Number.isFinite(counterAmount) || baseAmount <= 0 || counterAmount <= 0) {
      throw new Error("TRADE_FEED_RECORD_INVALID");
    }
    if (typeof trade.base_is_seller !== "boolean") throw new Error("TRADE_FEED_DIRECTION_MISSING");

    const baseIsSeller = trade.base_is_seller;
    const baseSide = baseIsSeller
      ? { ryloDelta: -baseAmount, xlmDelta: counterAmount }
      : { ryloDelta: baseAmount, xlmDelta: -counterAmount };
    const counterSide = baseIsSeller
      ? { ryloDelta: baseAmount, xlmDelta: -counterAmount }
      : { ryloDelta: -baseAmount, xlmDelta: counterAmount };
    if (baseAccount === counterAccount) return;
    this.applyWalletTrade(baseAccount, baseSide, agents, !baseIsSeller ? counterAmount : 0, tradeLedger);
    this.applyWalletTrade(counterAccount, counterSide, agents, baseIsSeller ? counterAmount : 0, tradeLedger);
  }

  private applyWalletTrade(
    publicKey: string,
    delta: { ryloDelta: number; xlmDelta: number },
    agents: Set<string>,
    xlmBuyAmount: number,
    tradeLedger: number,
  ): void {
    if (!agents.has(publicKey)) return;
    const cached = this.portfolioCache.get(publicKey);
    if (!cached) throw new Error("TRADE_FEED_WALLET_SNAPSHOT_MISSING");
    // Account snapshots already include fills at or before their last-modified ledger.
    if (tradeLedger <= cached.lastModifiedLedger) return;
    const nextRylo = cached.ryloBalance + delta.ryloDelta;
    const nextXlm = cached.nativeBalanceXlm + delta.xlmDelta;
    if (nextRylo < -1e-7 || nextXlm < -1e-7) throw new Error("TRADE_FEED_BALANCE_UNDERFLOW");
    this.portfolioCache.set(publicKey, {
      ...cached,
      ryloBalance: Math.max(0, nextRylo),
      nativeBalanceXlm: Math.max(0, nextXlm),
      openBuyCommitmentXlm: Math.max(0, cached.openBuyCommitmentXlm - xlmBuyAmount),
      observedAtMs: cached.observedAtMs,
      lastUpdatedAtMs: Date.now(),
    });
  }

  private toResult(state: GlobalRiskState): RiskCheckResult {
    return {
      allowed: state.status === "armed",
      status: state.status,
      lossXlm: state.lossXlm,
      riskUtilizationXlm: state.riskUtilizationXlm,
      maxLossXlm: GLOBAL_MAX_LOSS_XLM,
      currentEquityXlm: state.currentEquityXlm,
      openBuyCommitmentXlm: state.openBuyCommitmentXlm,
      ...(state.status === "tripped" ? { reason: state.triggerReason ?? "GLOBAL_RISK_STOP" } : {}),
    };
  }

  private async handleAgentTrips(state: GlobalRiskState): Promise<void> {
    await mapLimit(state.agentTrippedPublicKeys, 5, async (publicKey) => {
      await this.cancelWalletOffers(publicKey);
      return undefined;
    });
  }

  private async handleGlobalTrip(state: GlobalRiskState): Promise<void> {
    if (Date.now() - this.lastEmergencySweepAt < 30_000) return;
    this.lastEmergencySweepAt = Date.now();
    const agents = (await this.options.repository.list()).filter((agent) => agent.configured);
    this.options.logger.error({
      event: "global_risk_kill_switch",
      reason: state.triggerReason ?? "GLOBAL_RISK_STOP",
      lossXlm: state.lossXlm,
      riskUtilizationXlm: state.riskUtilizationXlm,
      maxLossXlm: GLOBAL_MAX_LOSS_XLM,
    });
    await mapLimit(agents, 5, async (agent) => {
      await this.cancelWalletOffers(agent.publicKey);
      return undefined;
    });
  }

  private async cancelWalletOffers(publicKey: string): Promise<void> {
    const now = Date.now();
    if (now - (this.lastCancelAttemptAt.get(publicKey) ?? 0) < 30_000) return;
    this.lastCancelAttemptAt.set(publicKey, now);
    const signer = this.options.signerForPublicKey(publicKey);
    if (!signer) {
      this.options.logger.error({ event: "risk_emergency_cancel_missing_signer", publicKey });
      return;
    }
    try {
      const result = await this.options.cancelAllOffers(publicKey, signer);
      this.options.logger.info({
        event: "risk_emergency_cancel_result",
        publicKey,
        status: result.status,
        removed: result.removed,
        reason: result.reason,
      });
    } catch (error) {
      this.options.logger.error({
        event: "risk_emergency_cancel_failed",
        publicKey,
        error: error instanceof Error ? error.name : "UnknownError",
      });
    }
  }
}

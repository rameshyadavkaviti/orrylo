import type { Keypair } from "@stellar/stellar-sdk";

import type { AgentRepository } from "../db/repository.js";
import type { MarketSnapshot } from "../runtime/decision-loop.js";
import type { TradeExecutionResult } from "../runtime/trade-execution.js";
import {
  GLOBAL_MAX_LOSS_XLM,
  type GlobalRiskSnapshotInput,
  type GlobalRiskState,
  type GlobalRiskStore,
  type WalletRiskEquity,
} from "./risk-store.js";

interface RiskAgent {
  id: string;
  publicKey: string;
}

interface PortfolioEquity {
  nativeBalanceXlm: number;
  ryloBalance: number;
  openBuyCommitmentXlm: number;
  unsupportedAssets: string[];
}

interface CancelResult {
  status: "noop" | "submitted" | "blocked";
  removed: number;
  reason?: string;
}

interface RiskLogger {
  info(value: unknown): void;
  error(value: unknown): void;
}

export interface RiskCheckResult {
  allowed: boolean;
  status: "armed" | "tripped" | "unavailable";
  lossXlm: number | null;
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
    maxLossXlm: GLOBAL_MAX_LOSS_XLM,
    currentEquityXlm: null,
    openBuyCommitmentXlm: null,
    reason,
  };
}

export class GlobalRiskController {
  private queue: Promise<void> = Promise.resolve();
  private lastFullCheckAt = 0;
  private cachedState: GlobalRiskState | null = null;
  private pendingBuyCommitmentXlm = 0;
  private lastEmergencySweepAt = 0;

  constructor(private readonly options: {
    repository: AgentRepository;
    store: GlobalRiskStore;
    observe: () => Promise<MarketSnapshot>;
    inspectEquity: (publicKey: string) => Promise<PortfolioEquity>;
    signerForPublicKey: (publicKey: string) => Keypair | undefined;
    cancelAllOffers: (publicKey: string, signer: Keypair) => Promise<CancelResult>;
    logger: RiskLogger;
    maxOrderXlm: number;
    refreshIntervalMs?: number;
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
        if (state?.agentTrippedPublicKeys.includes(publicKey)) {
          await this.cancelWalletOffers(publicKey);
        }
        return { status: "blocked", reason: "AGENT_RISK_STOP" };
      }

      if (action === "buy" &&
          state.openBuyCommitmentXlm + this.pendingBuyCommitmentXlm + this.options.maxOrderXlm >
            GLOBAL_MAX_LOSS_XLM + 1e-9) {
        return { status: "blocked", reason: "GLOBAL_BUY_EXPOSURE_LIMIT" };
      }

      const result = await execute();
      if (result.status === "submitted" && action === "buy") {
        this.pendingBuyCommitmentXlm += this.options.maxOrderXlm;
      }
      return result;
    });
  }

  private async refreshUnlocked(force: boolean): Promise<RiskCheckResult> {
    try {
      const persisted = await this.options.store.get();
      if (persisted?.status === "tripped") {
        this.cachedState = persisted;
        await this.handleGlobalTrip(persisted);
        return this.toResult(persisted);
      }

      const now = Date.now();
      const refreshInterval = this.options.refreshIntervalMs ?? 10_000;
      if (!force && this.cachedState && now - this.lastFullCheckAt < refreshInterval) {
        return this.toResult(this.cachedState);
      }

      const snapshot = await this.options.observe();
      const context = snapshot.context;
      const bid = context.bestBidXlm;
      const ask = context.bestAskXlm;
      const mid = bid !== null && ask !== null ? (bid + ask) / 2 : 0;
      const spread = mid > 0 && bid !== null && ask !== null ? (ask - bid) / mid : Infinity;
      const observedAt = Date.parse(snapshot.observedAt);

      if (bid === null || ask === null || bid <= 0 || ask <= bid ||
          context.bidDepthRylo < 5 || context.askDepthRylo < 5 ||
          !Number.isFinite(spread) || spread > 0.10 ||
          !Number.isFinite(observedAt) || now - observedAt > 60_000) {
        return unavailable("MARKET_MARK_UNRELIABLE");
      }

      const agents = (await this.options.repository.list())
        .filter((agent) => agent.configured)
        .map((agent) => ({ id: agent.id, publicKey: agent.publicKey } satisfies RiskAgent))
        .sort((a, b) => a.publicKey.localeCompare(b.publicKey));
      if (agents.length === 0) return unavailable("NO_CONFIGURED_AGENTS");

      const rows = await mapLimit(agents, 12, async (agent) => {
        const portfolio = await this.options.inspectEquity(agent.publicKey);
        if (portfolio.unsupportedAssets.length > 0) {
          throw new Error("UNSUPPORTED_ASSET_IN_AGENT_WALLET");
        }
        // Value long RYLO inventory at the executable bid, not the midpoint.
        const equityXlm = portfolio.nativeBalanceXlm + portfolio.ryloBalance * bid;
        if (!Number.isFinite(equityXlm) || equityXlm < 0) {
          throw new Error("INVALID_AGENT_EQUITY");
        }
        const wallet: WalletRiskEquity = {
          equityXlm,
          openBuyCommitmentXlm: portfolio.openBuyCommitmentXlm,
        };
        return [agent.publicKey, wallet] as const;
      });

      const equityByPublicKey = Object.fromEntries(rows) as GlobalRiskSnapshotInput["equityByPublicKey"];
      const input: GlobalRiskSnapshotInput = {
        equityByPublicKey,
        observedAt: snapshot.observedAt,
      };

      let state = persisted
        ? await this.options.store.update(input)
        : await this.options.store.initialize(input);

      this.cachedState = state;
      this.lastFullCheckAt = now;
      this.pendingBuyCommitmentXlm = 0;

      if (state.status === "tripped") {
        await this.handleGlobalTrip(state);
      } else {
        await this.handleAgentTrips(state);
      }

      this.options.logger.info({
        event: "global_risk_snapshot",
        status: state.status,
        configuredAgents: state.walletPublicKeys.length,
        currentEquityXlm: Number(state.currentEquityXlm.toFixed(7)),
        baselineEquityXlm: Number(state.baselineEquityXlm.toFixed(7)),
        grossLossXlm: Number(state.lossXlm.toFixed(7)),
        maxLossXlm: GLOBAL_MAX_LOSS_XLM,
        openBuyCommitmentXlm: Number(state.openBuyCommitmentXlm.toFixed(7)),
        individuallyStoppedAgents: state.agentTrippedPublicKeys.length,
        observedAt: state.observedAt,
      });

      if (state.openBuyCommitmentXlm > GLOBAL_MAX_LOSS_XLM + 1e-9 && state.status === "armed") {
        state = (await this.options.store.trip("GLOBAL_BUY_EXPOSURE_OVER_15_XLM")) ?? state;
        this.cachedState = state;
        await this.handleGlobalTrip(state);
      }

      return this.toResult(state);
    } catch (error) {
      const reason = error instanceof Error ? error.message.slice(0, 100) : "RISK_CHECK_FAILED";
      this.options.logger.error({ event: "global_risk_check_unavailable", reason });
      return unavailable(reason);
    }
  }

  private toResult(state: GlobalRiskState): RiskCheckResult {
    return {
      allowed: state.status === "armed",
      status: state.status,
      lossXlm: state.lossXlm,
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
      maxLossXlm: GLOBAL_MAX_LOSS_XLM,
    });
    await mapLimit(agents, 5, async (agent) => {
      await this.cancelWalletOffers(agent.publicKey);
      return undefined;
    });
  }

  private async cancelWalletOffers(publicKey: string): Promise<void> {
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

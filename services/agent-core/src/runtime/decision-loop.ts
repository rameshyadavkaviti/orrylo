import type { Keypair } from "@stellar/stellar-sdk";

import { RepositoryConflict, type AgentRepository } from "../db/repository.js";
import type { AgentEvent } from "../evolution/types.js";
import type { TradeExecutionIntent, TradeExecutionResult } from "./trade-execution.js";

interface OrderBookEntry {
  price: string;
  amount: string;
}

export interface HorizonOrderBook {
  bids: OrderBookEntry[];
  asks: OrderBookEntry[];
}

export interface MarketContext extends Record<string, unknown> {
  contextTag: "rylo_xlm_market";
  priceChange: number;
  scarcity: number;
  uncertainty: number;
  stakes: number;
  rivalGain: 0;
  goalConflict: number;
  accountability: 1;
  timePressure: number;
  liquidityStress: number;
  valence: number;
  socialReliability: number;
  bestBidXlm: number | null;
  bestAskXlm: number | null;
  askDepthRylo: number;
  bidDepthRylo: number;
}

export interface MarketSnapshot {
  observedAt: string;
  context: MarketContext;
}

export interface AgentPortfolioSnapshot {
  nativeBalanceXlm: number;
  ryloBalance: number;
  hasRyloTrustline: boolean;
  openOffers: number;
  openBuyCommitmentXlm?: number;
  unsupportedAssets?: string[];
  lastModifiedLedger?: number;
  lastModifiedTimeMs?: number;
}

interface LoggerLike {
  info(value: unknown): void;
  error(value: unknown): void;
}

const clamp = (value: number, minimum = 0, maximum = 1): number => Math.min(maximum, Math.max(minimum, value));
const finite = (value: string | undefined): number | undefined => {
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : undefined;
};
const depth = (entries: OrderBookEntry[]): number => entries.reduce((sum, entry) => sum + (finite(entry.amount) ?? 0), 0);

async function withTimeout<T>(promise: Promise<T>, timeoutMs: number, operation: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      promise,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          const error = new Error(operation);
          error.name = "OperationTimeoutError";
          reject(error);
        }, timeoutMs);
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export function marketContextFromOrderBook(
  orderBook: HorizonOrderBook,
  referencePriceXlm: number,
  previousMidXlm?: number,
): MarketContext {
  const bestBidXlm = finite(orderBook.bids[0]?.price) ?? null;
  const bestAskXlm = finite(orderBook.asks[0]?.price) ?? null;
  const midXlm = bestBidXlm !== null && bestAskXlm !== null
    ? (bestBidXlm + bestAskXlm) / 2
    : bestAskXlm ?? bestBidXlm ?? referencePriceXlm;
  const priceChange = previousMidXlm && previousMidXlm > 0 ? clamp((midXlm - previousMidXlm) / previousMidXlm, -1, 1) : 0;
  const askDepthRylo = depth(orderBook.asks);
  const bidDepthRylo = depth(orderBook.bids);
  const missingSides = Number(bestBidXlm === null) + Number(bestAskXlm === null);
  const spread = bestBidXlm !== null && bestAskXlm !== null && midXlm > 0 ? (bestAskXlm - bestBidXlm) / midXlm : 1;
  const uncertainty = clamp(0.2 + missingSides * 0.4 + clamp(spread) * 0.4);
  const scarcity = clamp(1 - askDepthRylo / 5_000);
  const deviation = clamp(Math.abs(midXlm - referencePriceXlm) / referencePriceXlm);
  const liquidityStress = clamp(missingSides * 0.45 + Number(askDepthRylo < 100) * 0.25 + Number(bidDepthRylo < 100) * 0.25);

  return {
    contextTag: "rylo_xlm_market",
    priceChange,
    scarcity,
    uncertainty,
    stakes: clamp(0.25 + deviation * 0.5 + liquidityStress * 0.25),
    rivalGain: 0,
    goalConflict: clamp(0.2 + uncertainty * 0.55 + liquidityStress * 0.25),
    accountability: 1,
    timePressure: clamp(Math.abs(priceChange) * 2),
    liquidityStress,
    valence: clamp((referencePriceXlm - midXlm) / referencePriceXlm, -1, 1),
    socialReliability: 0.5,
    bestBidXlm,
    bestAskXlm,
    askDepthRylo,
    bidDepthRylo,
  };
}

export class HorizonMarketObserver {
  private previousMidXlm?: number;

  constructor(private readonly options: {
    horizonUrl: string;
    ryloCode: string;
    ryloIssuer: string;
    referencePriceXlm: number;
    fetcher?: typeof fetch;
  }) {}

  async observe(): Promise<MarketSnapshot> {
    const params = new URLSearchParams({
      selling_asset_type: "credit_alphanum4",
      selling_asset_code: this.options.ryloCode,
      selling_asset_issuer: this.options.ryloIssuer,
      buying_asset_type: "native",
    });
    const response = await (this.options.fetcher ?? fetch)(`${this.options.horizonUrl}/order_book?${params}`, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`HorizonOrderBookError:${response.status}`);
    const body = await response.json() as Partial<HorizonOrderBook>;
    const orderBook: HorizonOrderBook = {
      bids: Array.isArray(body.bids) ? body.bids : [],
      asks: Array.isArray(body.asks) ? body.asks : [],
    };
    const context = marketContextFromOrderBook(orderBook, this.options.referencePriceXlm, this.previousMidXlm);
    const currentMid = context.bestBidXlm !== null && context.bestAskXlm !== null
      ? (context.bestBidXlm + context.bestAskXlm) / 2
      : context.bestAskXlm ?? context.bestBidXlm ?? this.options.referencePriceXlm;
    this.previousMidXlm = currentMid;
    return { observedAt: new Date().toISOString(), context };
  }
}

export class DecisionRunner {
  constructor(private readonly options: {
    repository: AgentRepository;
    observe: () => Promise<MarketSnapshot>;
    logger: LoggerLike;
    inspectPortfolio?: (publicKey: string) => Promise<AgentPortfolioSnapshot>;
    onPortfolioSnapshot?: (publicKey: string, portfolio: AgentPortfolioSnapshot | undefined) => Promise<void>;
    signerForPublicKey?: (publicKey: string) => Keypair | undefined;
    executeTrade?: (intent: TradeExecutionIntent, signer: Keypair) => Promise<TradeExecutionResult>;
    maintainOffers?: (publicKey: string, signer: Keypair) => Promise<{ status: "noop" | "submitted" | "blocked"; removed: number; reason?: string }>;
    executionEnabled?: boolean;
    referencePriceXlm?: number;
    portfolioInspectionTimeoutMs?: number;
  }) {}

  async run(): Promise<{ decided: number; failed: number; actions: Record<string, number>; submitted: number; blocked: number }> {
    const snapshot = await this.options.observe();
    const agents = (await this.options.repository.list()).filter((agent) => agent.configured);
    const actions: Record<string, number> = {};
    let decided = 0;
    let failed = 0;
    let submitted = 0;
    let blocked = 0;
    let cleaned = 0;
    const blockReasons: Record<string, number> = {};
    const decisionRecords: Array<{ agentId: string; alias: string; eventId: string; sequence: number; revision: number; actionTendency: string; deliberated: boolean; duplicate: boolean; decisionCompleteness: "complete" | "legacy_partial"; decisionSchemaVersion?: number }> = [];
    // Process a small bounded batch concurrently. A sequential 12-second
    // portfolio timeout multiplied by 90 agents would exceed the five-minute
    // decision cadence and cause entire cycles to be skipped.
    const pending = [...agents];
    const worker = async () => {
      while (pending.length > 0) {
        const agent = pending.shift()!;
        try {
        // Offer maintenance must not stop the cognitive loop if Horizon or signing fails.
        if (this.options.executionEnabled && this.options.maintainOffers) {
          const agentSigner = this.options.signerForPublicKey?.(agent.publicKey);
          if (agentSigner) {
            try {
              const maintenance = await this.options.maintainOffers(agent.publicKey, agentSigner);
              if (maintenance.status === "submitted") {
                cleaned += maintenance.removed;
                this.options.logger.info({ event: "offer_cleanup_submitted", agentId: agent.id, removed: maintenance.removed });
              } else if (maintenance.status === "blocked") {
                this.options.logger.info({ event: "offer_cleanup_blocked", agentId: agent.id, reason: maintenance.reason });
              }
            } catch (error) {
              this.options.logger.error({ event: "offer_cleanup_failed", agentId: agent.id, error: error instanceof Error ? error.name : "UnknownError" });
            }
          }
        }
        let portfolio: AgentPortfolioSnapshot | undefined;
        if (this.options.inspectPortfolio) {
          try {
            portfolio = await withTimeout(
              this.options.inspectPortfolio(agent.publicKey),
              this.options.portfolioInspectionTimeoutMs ?? 12_000,
              "PORTFOLIO_INSPECTION_TIMEOUT",
            );
          } catch (error) {
            // Portfolio data enriches appraisal but is not a prerequisite for a
            // cognitive episode. A stalled Horizon read must not wedge the loop.
            this.options.logger.error({
              event: "portfolio_inspection_unavailable",
              agentId: agent.id,
              error: error instanceof Error ? error.name : "UnknownError",
            });
          }
        }
        if (this.options.onPortfolioSnapshot) {
          try {
            await this.options.onPortfolioSnapshot(agent.publicKey, portfolio);
          } catch (error) {
            this.options.logger.error({
              event: "risk_portfolio_snapshot_update_failed",
              agentId: agent.id,
              error: error instanceof Error ? error.name : "UnknownError",
            });
            try {
              await this.options.onPortfolioSnapshot(agent.publicKey, undefined);
            } catch {
              // Risk execution gate will fail closed if the portfolio cache is incomplete.
            }
          }
        }
        const episode: AgentEvent = {
          eventId: `market:${snapshot.observedAt}:${agent.id}`,
          type: "market_observation",
          sequence: agent.revision + 1,
          occurredAt: snapshot.observedAt,
          source: "horizon_mainnet",
          context: {
            ...snapshot.context,
            marketPriceXlm: snapshot.context.bestBidXlm !== null && snapshot.context.bestAskXlm !== null
              ? (snapshot.context.bestBidXlm + snapshot.context.bestAskXlm) / 2
              : snapshot.context.bestAskXlm ?? snapshot.context.bestBidXlm ?? this.options.referencePriceXlm ?? 0.1,
            ...(portfolio ? {
              nativeBalanceXlm: portfolio.nativeBalanceXlm,
              ryloBalance: portfolio.ryloBalance,
              hasRyloTrustline: portfolio.hasRyloTrustline ? 1 : 0,
              ownership: clamp(portfolio.ryloBalance / 100),
              feeBurden: clamp(0.00001 / Math.max(0.00001, portfolio.nativeBalanceXlm)),
              openOffers: portfolio.openOffers,
            } : {}),
          },
        };
        let receipt;
        try {
          receipt = await this.options.repository.applyEvolution(agent.id, episode);
        } catch (error) {
          if (!(error instanceof RepositoryConflict) || error.code !== "SEQUENCE_CONFLICT") throw error;
          // Rolling deployments may overlap briefly; retry with the latest persisted revision.
          const latest = await this.options.repository.get(agent.id);
          if (!latest) throw error;
          receipt = await this.options.repository.applyEvolution(agent.id, { ...episode, sequence: latest.revision + 1 });
        }
        decided += 1;
        actions[receipt.actionTendency] = (actions[receipt.actionTendency] ?? 0) + 1;
        // Collect only after applyEvolution has committed the durable episode.
        // One batched log avoids Railway's per-deployment message rate limit.
        decisionRecords.push({ agentId: agent.id, alias: agent.alias, eventId: receipt.eventId, sequence: receipt.sequence, revision: receipt.revision, actionTendency: receipt.actionTendency, deliberated: receipt.deliberated, duplicate: receipt.duplicate, decisionCompleteness: receipt.decision ? "complete" : "legacy_partial", ...(receipt.decision ? { decisionSchemaVersion: receipt.decision.schemaVersion } : {}) });
        // BUY remains a cognitive action but must never be submitted as a new on-chain offer.
        if ((receipt.actionTendency === "buy" || receipt.actionTendency === "sell") && this.options.executionEnabled) {
          try {
          const signer = this.options.signerForPublicKey?.(agent.publicKey);
          if (!signer || !this.options.executeTrade) throw new Error("TRADE_SIGNER_NOT_FOUND");
          const execution = await this.options.executeTrade({
            action: receipt.actionTendency,
            publicKey: agent.publicKey,
            bestAskXlm: snapshot.context.bestAskXlm,
            bestBidXlm: snapshot.context.bestBidXlm,
            referencePriceXlm: this.options.referencePriceXlm ?? 0.1,
            learnedPriceAnchorXlm: agent.valuationSummary?.learnedPriceAnchorXlm,
            riskTolerance: agent.valuationSummary?.riskTolerance,
            optimism: agent.valuationSummary?.optimism,
            patience: agent.valuationSummary?.patience,
            scarcityExpectation: agent.valuationSummary?.scarcityExpectation,
            autonomy: agent.valuationSummary?.autonomy,
            fairness: agent.valuationSummary?.fairness,
            prudence: agent.valuationSummary?.prudence,
            novelty: agent.valuationSummary?.novelty,
            opportunityCostConcern: agent.valuationSummary?.opportunityCostConcern,
            ownershipAttachment: agent.valuationSummary?.ownershipAttachment,
            aspirationGapSensitivity: agent.valuationSummary?.aspirationGapSensitivity,
            regretSensitivity: agent.valuationSummary?.regretSensitivity,
            explorationTendency: agent.valuationSummary?.explorationTendency,
            acquisitionDrive: agent.valuationSummary?.acquisitionDrive,
            lossSensitivity: agent.valuationSummary?.lossSensitivity,
            marketPriceChange: snapshot.context.priceChange,
            confidence: agent.cognitiveSummary.confidence,
            urgency: agent.cognitiveSummary.urgency,
          }, signer);
          if (execution.status === "submitted") {
            submitted += 1;
            this.options.logger.info({
              event: "trade_execution_submitted", agentId: agent.id,
              action: execution.action, priceXlm: execution.priceXlm,
              maxXlm: execution.maxXlm, transactionHash: execution.hash,
            });
            await this.options.repository.recordExecution(agent.id, {
              transactionHash: execution.hash,
              kind: "trade",
              action: execution.action,
              amountRylo: execution.amountRylo,
              priceXlm: execution.priceXlm,
              maxXlm: execution.maxXlm,
              createdAt: new Date().toISOString(),
            });
            const latest = await this.options.repository.get(agent.id);
            if (latest) await this.options.repository.applyEvolution(agent.id, {
              eventId: `trade-result:${execution.hash}`,
              type: "decision_outcome",
              sequence: latest.revision + 1,
              occurredAt: new Date().toISOString(),
              source: "stellar_mainnet",
              context: { contextTag: "rylo_trade_execution", uncertainty: 0.1, stakes: clamp(execution.maxXlm / 0.5), transactionHash: execution.hash },
              outcome: { reward: 0, action: execution.action },
            });
          } else {
            blocked += 1;
            blockReasons[execution.reason] = (blockReasons[execution.reason] ?? 0) + 1;
            this.options.logger.info({ event: "trade_execution_blocked", agentId: agent.id, reason: execution.reason });
          }
          } catch (error) {
            const message = error instanceof Error
              ? error.message.replace(/\b[SG][A-Z2-7]{55}\b/g, "[REDACTED_KEY]").slice(0, 180)
              : "UnknownError";
            const response = error && typeof error === "object"
              ? (error as { response?: { status?: number; data?: { extras?: { result_codes?: { transaction?: string; operations?: string[] } } } } }).response
              : undefined;
            const resultCodes = response?.data?.extras?.result_codes;
            this.options.logger.error({
              event: "trade_execution_failed",
              agentId: agent.id,
              action: receipt.actionTendency,
              nativeBalanceXlm: portfolio?.nativeBalanceXlm,
              ryloBalance: portfolio?.ryloBalance,
              openOffers: portfolio?.openOffers,
              bestBidXlm: snapshot.context.bestBidXlm,
              bestAskXlm: snapshot.context.bestAskXlm,
              error: error instanceof Error ? error.name : "UnknownError",
              httpStatus: response?.status,
              transactionCode: resultCodes?.transaction,
              operationCodes: resultCodes?.operations,
              detail: message,
            });
          }
        }
        } catch (error) {
          failed += 1;
          this.options.logger.error({ event: "agent_decision_failed", agentId: agent.id, error: error instanceof Error ? error.name : "UnknownError", code: error instanceof RepositoryConflict ? error.code : undefined });
        }
      }
    };
    const concurrency = Math.min(5, agents.length);
    await Promise.all(Array.from({ length: concurrency }, () => worker()));
    // Keep each JSON line comfortably below Railway's per-entry size limit.
    // A cycle of 90 agents becomes eight small batches, not one oversized event.
    const auditBatchSize = 12;
    const auditBatchCount = Math.max(1, Math.ceil(decisionRecords.length / auditBatchSize));
    for (let offset = 0; offset < decisionRecords.length; offset += auditBatchSize) {
      const decisions = decisionRecords.slice(offset, offset + auditBatchSize);
      this.options.logger.info({
        event: "agent_decisions_recorded",
        observedAt: snapshot.observedAt,
        batchIndex: Math.floor(offset / auditBatchSize) + 1,
        batchCount: auditBatchCount,
        count: decisions.length,
        cycleCount: decisionRecords.length,
        decisionsJson: JSON.stringify(decisions),
      });
    }
    if (decisionRecords.length === 0) {
      this.options.logger.info({
        event: "agent_decisions_recorded",
        observedAt: snapshot.observedAt,
        batchIndex: 1,
        batchCount: 1,
        count: 0,
        cycleCount: 0,
        decisionsJson: "[]",
      });
    }
    this.options.logger.info({
      event: "decision_cycle_completed",
      observedAt: snapshot.observedAt,
      configured: agents.length,
      decided,
      failed,
      actions,
      execution: { enabled: Boolean(this.options.executionEnabled), submitted, blocked, reasons: blockReasons, cleaned },
      market: {
        bestBidXlm: snapshot.context.bestBidXlm,
        bestAskXlm: snapshot.context.bestAskXlm,
        askDepthRylo: snapshot.context.askDepthRylo,
        bidDepthRylo: snapshot.context.bidDepthRylo,
      },
    });
    return { decided, failed, actions, submitted, blocked };
  }
}

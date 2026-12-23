import { Horizon } from "@stellar/stellar-sdk";

import type { AppConfig } from "../config.js";
import type { AgentRepository } from "../db/repository.js";
import { reconcileEnrollment } from "../enrollment/reconcile.js";
import { EnrollmentLoop } from "./evolution-loop.js";
import { DecisionRunner, HorizonMarketObserver } from "./decision-loop.js";
import { ClaimableBalanceRunner, HorizonClaimableBalanceObserver, signerForPublicKey, StellarClaimExecutor } from "./claimable-loop.js";
import { StellarTradeExecutor } from "./trade-execution.js";
import { GlobalRiskController } from "../risk/risk-controller.js";
import type { GlobalRiskStore } from "../risk/risk-store.js";

interface ServerLike {
  listen(options?: { host: string; port: number }): Promise<unknown>;
  close(): Promise<unknown>;
}

interface LoggerLike {
  info(value: unknown): void;
  error(value: unknown): void;
}

export interface RuntimeHandle { stop(): Promise<void> }

export async function startRuntime(options: {
  config: AppConfig;
  repository: AgentRepository;
  env: Record<string, string | undefined>;
  server: ServerLike;
  logger: LoggerLike;
  riskStore?: GlobalRiskStore;
}): Promise<RuntimeHandle> {
  const { config, repository, env, server, logger } = options;
  await server.listen({ host: config.host, port: config.port });
  let migrated = false;
  const reconcile = async () => {
    if (!migrated) {
      await repository.migrate();
      migrated = true;
    }
    const result = await reconcileEnrollment(env, config, repository);
    logger.info({ event: "enrollment_reconciled", enrolled: result.enrolled, configured: result.configured, invalid: result.invalid, issueCodes: result.issueCodes });
  };
  const loop = new EnrollmentLoop(config.reconcileIntervalMs, reconcile, (error) => {
    logger.error({ event: "enrollment_reconcile_failed", error: error instanceof Error ? error.name : "UnknownError" });
  });
  await loop.tick().catch((error) => {
    logger.error({ event: "initialization_failed", error: error instanceof Error ? error.name : "UnknownError" });
  });
  loop.start();

  const marketObserver = new HorizonMarketObserver({
    horizonUrl: config.horizonUrl,
    ryloCode: config.ryloCode,
    ryloIssuer: config.ryloIssuer,
    referencePriceXlm: config.referencePriceXlm,
  });
  const horizon = new Horizon.Server(config.horizonUrl);
  const signer = (publicKey: string) => signerForPublicKey(env, config.agentEnvPrefix, publicKey);
  const tradeExecutor = new StellarTradeExecutor({
    server: horizon as never,
    ryloCode: config.ryloCode,
    ryloIssuer: config.ryloIssuer,
    maxTradeXlm: config.executionMaxTradeXlm,
    minOrderXlm: config.executionMinOrderXlm,
    minFreeXlm: config.executionMinFreeXlm,
    maxBuyPriceXlm: config.executionMaxBuyPriceXlm,
    maxOpenOffers: config.executionMaxOpenOffers,
  });
  const riskController = config.executionEnabled && options.riskStore
    ? new GlobalRiskController({
        repository,
        store: options.riskStore,
        observe: () => marketObserver.observe(),
        inspectEquity: (publicKey) => tradeExecutor.inspectEquity(publicKey),
        signerForPublicKey: signer,
        cancelAllOffers: (publicKey, keypair) => tradeExecutor.cancelAllOffers(publicKey, keypair),
        logger,
        maxOrderXlm: config.executionMaxTradeXlm,
        maxPortfolioAgeMs: config.decisionIntervalMs + 60_000,
        horizonUrl: config.horizonUrl,
        ryloCode: config.ryloCode,
        ryloIssuer: config.ryloIssuer,
        refreshIntervalMs: 15_000,
      })
    : undefined;

  // A persistent baseline is captured before the first live trade. If the
  // market mark, wallet set, database, or any wallet balance cannot be verified,
  // the execution gate stays closed while cognitive episodes may continue.
  if (config.executionEnabled && !config.paused) {
    if (!riskController) {
      logger.error({ event: "global_risk_controller_missing", executionBlocked: true });
    } else {
      const initialRisk = await riskController.refresh();
      logger.info({
        event: "global_risk_initial_check",
        status: initialRisk.status,
        allowed: initialRisk.allowed,
        lossXlm: initialRisk.lossXlm,
        riskUtilizationXlm: initialRisk.riskUtilizationXlm,
        maxLossXlm: initialRisk.maxLossXlm,
        reason: initialRisk.reason,
      });
    }
  }

  const riskLoop = riskController
    ? new EnrollmentLoop(15_000, async () => {
        await riskController.refresh();
      }, (error) => {
        logger.error({ event: "global_risk_monitor_failed", error: error instanceof Error ? error.name : "UnknownError" });
      })
    : undefined;
  if (riskLoop && !config.paused) riskLoop.start();

  const decisionRunner = new DecisionRunner({
    repository,
    observe: () => marketObserver.observe(),
    logger,
    inspectPortfolio: (publicKey) => tradeExecutor.inspectEquity(publicKey),
    onPortfolioSnapshot: (publicKey, portfolio) => riskController
      ? riskController.observePortfolio(publicKey, portfolio ? {
          nativeBalanceXlm: portfolio.nativeBalanceXlm,
          ryloBalance: portfolio.ryloBalance,
          openBuyCommitmentXlm: portfolio.openBuyCommitmentXlm ?? 0,
          unsupportedAssets: portfolio.unsupportedAssets ?? [],
          lastModifiedLedger: portfolio.lastModifiedLedger ?? 0,
          lastModifiedTimeMs: portfolio.lastModifiedTimeMs ?? 0,
        } : undefined)
      : Promise.resolve(),

    signerForPublicKey: signer,
    executeTrade: (intent, keypair) => riskController
      ? riskController.runIfAllowed(intent.publicKey, intent.action, () => tradeExecutor.execute(intent, keypair))
      : Promise.resolve({ status: "blocked", reason: "GLOBAL_RISK_UNAVAILABLE" } as const),
    executionEnabled: config.executionEnabled,
    referencePriceXlm: config.referencePriceXlm,
  });
  const claimObserver = new HorizonClaimableBalanceObserver({
    horizonUrl: config.horizonUrl,
    ryloCode: config.ryloCode,
    ryloIssuer: config.ryloIssuer,
  });
  const claimExecutor = new StellarClaimExecutor({
    server: horizon as never,
    ryloCode: config.ryloCode,
    ryloIssuer: config.ryloIssuer,
  });
  const claimRunner = new ClaimableBalanceRunner({
    repository,
    observe: (publicKeys) => claimObserver.observe(publicKeys),
    inspect: (publicKey) => claimExecutor.inspect(publicKey),
    signerForPublicKey: signer,
    execute: (gift, keypair) => claimExecutor.execute(gift, keypair),
    executionEnabled: config.claimExecutionEnabled,
    logger,
  });
  // Claimable-balance discovery is an auxiliary workflow. It must never sit
  // in front of the agents' decision cycle: Horizon pagination or a claim
  // transaction can be slow, while market decisions must keep their cadence.
  const claimableLoop = new EnrollmentLoop(config.decisionIntervalMs, async () => {
    await claimRunner.run();
  }, (error) => {
    logger.error({ event: "claimable_cycle_failed", error: error instanceof Error ? error.name : "UnknownError" });
  });
  if (config.claimableObservationEnabled && !config.paused) {
    claimableLoop.start();
    void claimableLoop.tick().catch((error) => {
      logger.error({ event: "initial_claimable_cycle_failed", error: error instanceof Error ? error.name : "UnknownError" });
    });
  }

  // The core decision loop has no dependency on claimable-balance reads.
  const decisionLoop = new EnrollmentLoop(config.decisionIntervalMs, () => decisionRunner.run().then(() => undefined), (error) => {
    logger.error({ event: "decision_cycle_failed", error: error instanceof Error ? error.name : "UnknownError" });
  });
  if (config.decisionEnabled && !config.paused) {
    await decisionLoop.tick().catch((error) => {
      logger.error({ event: "initial_decision_failed", error: error instanceof Error ? error.name : "UnknownError" });
    });
    decisionLoop.start();
  }

  // Independent observer: maintenance sampling must not alter the cognitive
  // observer's temporal market-change signal.
  const maintenanceObserver = new HorizonMarketObserver({
    horizonUrl: config.horizonUrl,
    ryloCode: config.ryloCode,
    ryloIssuer: config.ryloIssuer,
    referencePriceXlm: config.referencePriceXlm,
  });
  let lastMaintenanceMid: number | null = null;
  let stableMarketSamples = 0;
  // Maintenance never forces a new trade. It only cancels aged, implausible
  // offers after independent, consistent market observations.
  let maintenanceCursor = 0;
  const maintenanceLoop = new EnrollmentLoop(30_000, async () => {
    if (riskController && !(await riskController.refresh()).allowed) return;
    const accounts = (await repository.list()).filter((agent) => agent.configured);
    if (accounts.length === 0) return;
    let market: { bestBidXlm: number; bestAskXlm: number } | undefined;
    try {
      const observed = (await maintenanceObserver.observe()).context;
      const bid = observed.bestBidXlm;
      const ask = observed.bestAskXlm;
      const reliableBid = bid !== null && ask !== null && bid > 0 && ask > bid &&
        observed.bidDepthRylo >= 5 && observed.askDepthRylo >= 5;
      if (reliableBid && bid !== null && ask !== null) {
        stableMarketSamples = lastMaintenanceMid !== null &&
          Math.abs(bid / lastMaintenanceMid - 1) <= 0.03
          ? Math.min(stableMarketSamples + 1, 100) : 1;
        lastMaintenanceMid = bid;
        if (stableMarketSamples >= 3) market = { bestBidXlm: bid, bestAskXlm: ask };
      } else {
        stableMarketSamples = 0;
        lastMaintenanceMid = null;
      }
    } catch (error) {
      stableMarketSamples = 0;
      lastMaintenanceMid = null;
      logger.error({ event: "market_maintenance_observation_failed",
        error: error instanceof Error ? error.name : "UnknownError" });
    }
    const count = Math.min(4, accounts.length);
    const batch = Array.from({ length: count }, (_, i) => accounts[(maintenanceCursor + i) % accounts.length]!);
    maintenanceCursor = (maintenanceCursor + count) % accounts.length;
    await Promise.all(batch.map(async (agent) => {
      try {
        const keypair = signer(agent.publicKey);
        if (!keypair) {
          logger.error({ event: "offer_cleanup_signer_missing", agentId: agent.id });
          return;
        }
        const result = await tradeExecutor.maintain(agent.publicKey, keypair, Date.now(), market);
        if (result.status === "submitted") logger.info({ event: "offer_cleanup_submitted", agentId: agent.id, removed: result.removed });
        else if (result.status === "blocked") logger.error({ event: "offer_cleanup_blocked", agentId: agent.id, reason: result.reason });
      } catch (error) {
        logger.error({ event: "offer_cleanup_failed", agentId: agent.id, error: error instanceof Error ? error.name : "UnknownError" });
      }
    }));
  }, (error) => logger.error({ event: "offer_cleanup_cycle_failed", error: error instanceof Error ? error.name : "UnknownError" }));
  if (config.executionEnabled && !config.paused && riskController) {
    maintenanceLoop.start();
    void maintenanceLoop.tick().catch((error) =>
      logger.error({ event: "offer_cleanup_initial_failed", error: error instanceof Error ? error.name : "UnknownError" }));
  }

  let stopped = false;
  return {
    async stop() {
      if (stopped) return;
      stopped = true;
      loop.stop();
      decisionLoop.stop();
      claimableLoop.stop();
      maintenanceLoop.stop();
      riskLoop?.stop();
      await server.close();
      await repository.close();
      await options.riskStore?.close();
    },
  };
}

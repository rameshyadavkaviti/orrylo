import assert from "node:assert/strict";
import test from "node:test";
import { Keypair } from "@stellar/stellar-sdk";

import type { AgentRepository } from "../src/db/repository.js";
import type { MarketSnapshot } from "../src/runtime/decision-loop.js";
import { GlobalRiskController } from "../src/risk/risk-controller.js";
import {
  GLOBAL_MAX_LOSS_XLM,
  InMemoryGlobalRiskStore,
  type GlobalRiskSnapshotInput,
} from "../src/risk/risk-store.js";

const keyA = Keypair.random();
const keyB = Keypair.random();
const walletA = keyA.publicKey();
const walletB = keyB.publicKey();

function input(a: number, b: number, observedAt = new Date().toISOString()): GlobalRiskSnapshotInput {
  return {
    observedAt,
    equityByPublicKey: {
      [walletA]: { equityXlm: a, openBuyCommitmentXlm: 0 },
      [walletB]: { equityXlm: b, openBuyCommitmentXlm: 0 },
    },
  };
}

function snapshot(): MarketSnapshot {
  return {
    observedAt: new Date().toISOString(),
    context: {
      bestBidXlm: 0.099,
      bestAskXlm: 0.101,
      bidDepthRylo: 100,
      askDepthRylo: 100,
    } as MarketSnapshot["context"],
  };
}

function repository(publicKeys = [walletA, walletB]): AgentRepository {
  return {
    list: async () => publicKeys.map((publicKey, index) => ({
      id: "agent-" + index,
      publicKey,
      configured: true,
    })) as never,
  } as unknown as AgentRepository;
}

function emptyTradeFetcher(): typeof fetch {
  return async () => new Response(JSON.stringify({ _embedded: { records: [] } }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

function controllerOptions(overrides: Partial<ConstructorParameters<typeof GlobalRiskController>[0]> = {}) {
  const keys = new Map([[walletA, keyA], [walletB, keyB]]);
  return {
    repository: repository(),
    store: new InMemoryGlobalRiskStore(),
    observe: async () => snapshot(),
    inspectEquity: async (publicKey: string) => ({
      nativeBalanceXlm: publicKey === walletA ? 100 : 200,
      ryloBalance: 0,
      openBuyCommitmentXlm: 0,
      unsupportedAssets: [],
      lastModifiedLedger: 1,
    }),
    signerForPublicKey: (publicKey: string) => keys.get(publicKey),
    cancelAllOffers: async () => ({ status: "submitted" as const, removed: 1 }),
    logger: { info() {}, error() {} },
    maxOrderXlm: 0.1,
    maxPortfolioAgeMs: 60_000,
    horizonUrl: "https://horizon.test",
    ryloCode: "RYLO",
    ryloIssuer: walletA,
    refreshIntervalMs: 0,
    tradePollIntervalMs: 0,
    fetcher: emptyTradeFetcher(),
    ...overrides,
  };
}

test("global risk allocates the 15 XLM gross-loss budget proportionally and latches at the limit", async () => {
  const store = new InMemoryGlobalRiskStore();
  const baseline = await store.initialize(input(100, 200));
  assert.equal(GLOBAL_MAX_LOSS_XLM, 15);
  assert.equal(baseline.agentLossLimitsXlm[walletA], 5);
  assert.equal(baseline.agentLossLimitsXlm[walletB], 10);

  const first = await store.update(input(94, 200));
  assert.equal(first.lossXlm, 6);
  assert.deepEqual(first.agentTrippedPublicKeys, [walletA]);
  assert.equal(first.status, "armed");

  const tripped = await store.update(input(90, 195));
  assert.equal(tripped.lossXlm, 15);
  assert.equal(tripped.status, "tripped");

  const recovered = await store.update(input(100, 200));
  assert.equal(recovered.status, "tripped");
  assert.equal(recovered.lossXlm, 15);
});

test("changing the configured wallet set trips the global circuit breaker", async () => {
  const store = new InMemoryGlobalRiskStore();
  await store.initialize(input(100, 200));
  const changed: GlobalRiskSnapshotInput = {
    observedAt: new Date().toISOString(),
    equityByPublicKey: {
      [walletA]: { equityXlm: 100, openBuyCommitmentXlm: 0 },
      [walletB + "X"]: { equityXlm: 200, openBuyCommitmentXlm: 0 },
    },
  };
  const state = await store.update(changed);
  assert.equal(state.status, "tripped");
  assert.equal(state.triggerReason, "CONFIGURED_WALLET_SCOPE_CHANGED");
});

test("controller stops all agents at 15 XLM gross loss and attempts emergency offer cancellation", async () => {
  const options = controllerOptions();
  let equity: Record<string, number> = { [walletA]: 100, [walletB]: 200 };
  const cancelled: string[] = [];
  const controller = new GlobalRiskController({
    ...options,
    inspectEquity: async (publicKey: string) => ({
      nativeBalanceXlm: equity[publicKey]!,
      ryloBalance: 0,
      openBuyCommitmentXlm: 0,
      unsupportedAssets: [],
      lastModifiedLedger: 1,
      lastModifiedTimeMs: Date.now() - 10_000,
    }),
    cancelAllOffers: async (publicKey: string) => {
      cancelled.push(publicKey);
      return { status: "submitted", removed: 1 };
    },
  });

  assert.equal((await controller.refresh()).allowed, true);
  await controller.observePortfolio(walletA, {
    nativeBalanceXlm: 90, ryloBalance: 0, openBuyCommitmentXlm: 0, unsupportedAssets: [], lastModifiedLedger: 2, lastModifiedTimeMs: Date.now(),
  });
  await controller.observePortfolio(walletB, {
    nativeBalanceXlm: 185, ryloBalance: 0, openBuyCommitmentXlm: 0, unsupportedAssets: [], lastModifiedLedger: 2, lastModifiedTimeMs: Date.now(),
  });

  const risk = await controller.refresh();
  assert.equal(risk.status, "tripped");
  assert.equal(risk.lossXlm, 25);
  assert.ok(cancelled.includes(walletA) && cancelled.includes(walletB));

  const result = await controller.runIfAllowed(walletA, "buy", async () => ({
    status: "submitted",
    hash: "a".repeat(64),
    action: "buy",
    priceXlm: 0.1,
    amountRylo: 1,
    maxXlm: 0.1,
  }));
  assert.deepEqual(result, { status: "blocked", reason: "GLOBAL_RISK_STOP" });
});

test("agent-specific proportional loss budget stops only the affected agent", async () => {
  const options = controllerOptions();
  const cancelled: string[] = [];
  const controller = new GlobalRiskController({
    ...options,
    cancelAllOffers: async (publicKey: string) => {
      cancelled.push(publicKey);
      return { status: "submitted", removed: 1 };
    },
  });

  assert.equal((await controller.refresh()).allowed, true);
  await controller.observePortfolio(walletA, {
    nativeBalanceXlm: 94, ryloBalance: 0, openBuyCommitmentXlm: 0, unsupportedAssets: [], lastModifiedLedger: 2, lastModifiedTimeMs: Date.now(),
  });
  const risk = await controller.refresh();
  assert.equal(risk.status, "armed");
  assert.equal(risk.lossXlm, 6);
  assert.ok(cancelled.includes(walletA));

  const blocked = await controller.runIfAllowed(walletA, "sell", async () => {
    throw new Error("must not execute");
  });
  assert.deepEqual(blocked, { status: "blocked", reason: "AGENT_RISK_STOP" });

  const allowed = await controller.runIfAllowed(walletB, "sell", async () => ({
    status: "submitted",
    hash: "b".repeat(64),
    action: "sell",
    priceXlm: 0.1,
    amountRylo: 1,
    maxXlm: 0.1,
  }));
  assert.equal(allowed.status, "submitted");
});

test("aggregate open BUY commitment consumes the global risk budget", async () => {
  const options = controllerOptions({
    inspectEquity: async (publicKey: string) => ({
      nativeBalanceXlm: publicKey === walletA ? 100 : 200,
      ryloBalance: 0,
      openBuyCommitmentXlm: publicKey === walletA ? 4.99 : 9.96,
      unsupportedAssets: [],
      lastModifiedLedger: 1,
      lastModifiedTimeMs: Date.now() - 10_000,
    }),
  });
  const controller = new GlobalRiskController(options as ConstructorParameters<typeof GlobalRiskController>[0]);

  assert.equal((await controller.refresh()).allowed, true);
  const result = await controller.runIfAllowed(walletA, "buy", async () => ({
    status: "submitted",
    hash: "c".repeat(64),
    action: "buy",
    priceXlm: 0.1,
    amountRylo: 1,
    maxXlm: 0.1,
  }));
  assert.deepEqual(result, { status: "blocked", reason: "GLOBAL_RISK_STOP" });
});

test("baseline trips immediately when existing BUY commitments exhaust the system budget", async () => {
  const store = new InMemoryGlobalRiskStore();
  const state = await store.initialize({
    observedAt: new Date().toISOString(),
    equityByPublicKey: {
      [walletA]: { equityXlm: 100, openBuyCommitmentXlm: 10 },
      [walletB]: { equityXlm: 200, openBuyCommitmentXlm: 5 },
    },
  });
  assert.equal(state.status, "tripped");
  assert.equal(state.riskUtilizationXlm, 15);
  assert.equal(state.triggerReason, "GLOBAL_RISK_BUDGET_15_XLM_EXHAUSTED");
});

test("zero-equity agents are stopped at baseline", async () => {
  const store = new InMemoryGlobalRiskStore();
  const state = await store.initialize({
    observedAt: new Date().toISOString(),
    equityByPublicKey: {
      [walletA]: { equityXlm: 0, openBuyCommitmentXlm: 0 },
      [walletB]: { equityXlm: 200, openBuyCommitmentXlm: 0 },
    },
  });
  assert.equal(state.agentLossLimitsXlm[walletA], 0);
  assert.deepEqual(state.agentTrippedPublicKeys, [walletA]);
  assert.equal(state.status, "armed");
});

test("global trade feed reconciles fills into cached wallet balances", async () => {
  let calls = 0;
  const fetcher: typeof fetch = async (input) => {
    const url = new URL(String(input));
    if (url.pathname.endsWith("/ledgers")) {
      return new Response(JSON.stringify({ _embedded: { records: [{
        paging_token: "2",
        sequence: 2,
        closed_at: "2026-12-23T00:00:00Z",
      }] } }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    calls += 1;
    const records = calls === 4 ? [{
      paging_token: "trade-cursor-1",
      trade_type: "orderbook",
      base_account: walletA,
      counter_account: walletB,
      base_amount: "10",
      counter_amount: "1",
      base_is_seller: true,
      ledger_close_time: "2026-12-23T00:00:00Z",
    }] : [];
    return new Response(JSON.stringify({ _embedded: { records } }), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  };
  const store = new InMemoryGlobalRiskStore();
  const controller = new GlobalRiskController({
    ...controllerOptions(),
    store,
    inspectEquity: async (publicKey: string) => ({
      nativeBalanceXlm: publicKey === walletA ? 100 : 200,
      ryloBalance: publicKey === walletA ? 100 : 0,
      openBuyCommitmentXlm: 0,
      unsupportedAssets: [],
      lastModifiedLedger: 1,
      lastModifiedTimeMs: Date.now() - 10_000,
    }),
    fetcher,
  });

  const baseline = await controller.refresh();
  assert.equal(baseline.allowed, true);
  await controller.refresh();
  const state = await store.get();
  assert.ok(state);
  assert.ok(Math.abs(state.lossXlm - 0.01) < 1e-6);
});

test("unreliable market valuation fails closed", async () => {
  const options = controllerOptions({
    observe: async () => ({
      observedAt: new Date().toISOString(),
      context: {
        bestBidXlm: 0.09,
        bestAskXlm: 0.12,
        bidDepthRylo: 1,
        askDepthRylo: 1,
      } as MarketSnapshot["context"],
    }),
  });
  const result = await new GlobalRiskController(options as ConstructorParameters<typeof GlobalRiskController>[0]).refresh();
  assert.equal(result.allowed, false);
  assert.equal(result.status, "unavailable");
  assert.equal(result.reason, "MARKET_MARK_UNRELIABLE");
});

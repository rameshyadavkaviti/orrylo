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

const walletA = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
const walletB = "GBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBBB";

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
  const store = new InMemoryGlobalRiskStore();
  const keys = [Keypair.random(), Keypair.random()];
  const signers = new Map([[walletA, keys[0]!], [walletB, keys[1]!]]);
  let equity: Record<string, number> = { [walletA]: 100, [walletB]: 200 };
  const cancelled: string[] = [];
  const controller = new GlobalRiskController({
    repository: repository(),
    store,
    observe: async () => snapshot(),
    inspectEquity: async (publicKey) => ({
      nativeBalanceXlm: equity[publicKey]!,
      ryloBalance: 0,
      openBuyCommitmentXlm: 0,
      unsupportedAssets: [],
    }),
    signerForPublicKey: (publicKey) => signers.get(publicKey),
    cancelAllOffers: async (publicKey) => {
      cancelled.push(publicKey);
      return { status: "submitted", removed: 1 };
    },
    logger: { info() {}, error() {} },
    maxOrderXlm: 0.1,
    refreshIntervalMs: 0,
  });

  assert.equal((await controller.refresh()).allowed, true);
  equity = { [walletA]: 90, [walletB]: 185 };
  const risk = await controller.refresh();
  assert.equal(risk.status, "tripped");
  assert.equal(risk.lossXlm, 25);
  assert.deepEqual(cancelled.sort(), [walletA, walletB].sort());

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
  const store = new InMemoryGlobalRiskStore();
  let equity: Record<string, number> = { [walletA]: 100, [walletB]: 200 };
  const cancelled: string[] = [];
  const signers = new Map([[walletA, Keypair.random()], [walletB, Keypair.random()]]);
  const controller = new GlobalRiskController({
    repository: repository(),
    store,
    observe: async () => snapshot(),
    inspectEquity: async (publicKey) => ({
      nativeBalanceXlm: equity[publicKey]!,
      ryloBalance: 0,
      openBuyCommitmentXlm: 0,
      unsupportedAssets: [],
    }),
    signerForPublicKey: (publicKey) => signers.get(publicKey),
    cancelAllOffers: async (publicKey) => {
      cancelled.push(publicKey);
      return { status: "submitted", removed: 1 };
    },
    logger: { info() {}, error() {} },
    maxOrderXlm: 0.1,
    refreshIntervalMs: 0,
  });

  assert.equal((await controller.refresh()).allowed, true);
  equity = { [walletA]: 94, [walletB]: 200 };
  const risk = await controller.refresh();
  assert.equal(risk.status, "armed");
  assert.equal(risk.lossXlm, 6);
  assert.deepEqual(cancelled, [walletA]);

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

test("aggregate open BUY commitment is capped at 15 XLM", async () => {
  const store = new InMemoryGlobalRiskStore();
  const controller = new GlobalRiskController({
    repository: repository(),
    store,
    observe: async () => snapshot(),
    inspectEquity: async (publicKey) => ({
      nativeBalanceXlm: publicKey === walletA ? 100 : 200,
      ryloBalance: 0,
      openBuyCommitmentXlm: publicKey === walletA ? 14.95 : 0,
      unsupportedAssets: [],
    }),
    signerForPublicKey: () => undefined,
    cancelAllOffers: async () => ({ status: "noop", removed: 0 }),
    logger: { info() {}, error() {} },
    maxOrderXlm: 0.1,
    refreshIntervalMs: 0,
  });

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

test("unreliable market valuation fails closed", async () => {
  const controller = new GlobalRiskController({
    repository: repository(),
    store: new InMemoryGlobalRiskStore(),
    observe: async () => ({
      observedAt: new Date().toISOString(),
      context: {
        bestBidXlm: 0.09,
        bestAskXlm: 0.12,
        bidDepthRylo: 1,
        askDepthRylo: 1,
      } as MarketSnapshot["context"],
    }),
    inspectEquity: async () => ({
      nativeBalanceXlm: 100,
      ryloBalance: 1,
      openBuyCommitmentXlm: 0,
      unsupportedAssets: [],
    }),
    signerForPublicKey: () => undefined,
    cancelAllOffers: async () => ({ status: "noop", removed: 0 }),
    logger: { info() {}, error() {} },
    maxOrderXlm: 0.1,
  });
  const result = await controller.refresh();
  assert.equal(result.allowed, false);
  assert.equal(result.status, "unavailable");
  assert.equal(result.reason, "MARKET_MARK_UNRELIABLE");
});

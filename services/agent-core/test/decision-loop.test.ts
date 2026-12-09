import assert from "node:assert/strict";
import test from "node:test";
import { Keypair } from "@stellar/stellar-sdk";

import { InMemoryAgentRepository } from "../src/db/repository.js";
import { createInitialState } from "../src/evolution/evolve.js";
import { deriveCognitiveSeed } from "../src/identity/derive-seed.js";
import { DecisionRunner, marketContextFromOrderBook } from "../src/runtime/decision-loop.js";

test("maps a sparse one-sided RYLO book to bounded uncertain context", () => {
  const context = marketContextFromOrderBook({ bids: [], asks: [{ price: "0.1000000", amount: "5000.0000000" }] }, 0.1);
  assert.equal(context.contextTag, "rylo_xlm_market");
  for (const key of ["scarcity", "uncertainty", "stakes", "goalConflict", "accountability", "liquidityStress"] as const) {
    assert.equal(typeof context[key], "number");
    assert.ok(context[key] >= 0 && context[key] <= 1);
  }
  assert.ok(context.uncertainty >= 0.75);
  assert.equal(context.rivalGain, 0);
});

test("one market observation creates one independent decision episode per configured agent", async () => {
  const repository = new InMemoryAgentRepository();
  await repository.migrate();
  for (const alias of ["A", "B"]) {
    const publicKey = Keypair.random().publicKey();
    const seed = deriveCognitiveSeed("master-key-material-that-is-long-enough", publicKey, 1);
    await repository.enroll({ alias, publicKey, seed, state: createInitialState(seed) });
  }
  const logs: unknown[] = [];
  const runner = new DecisionRunner({
    repository,
    observe: async () => ({
      observedAt: "2026-11-21T12:00:00.000Z",
      context: marketContextFromOrderBook({ bids: [], asks: [{ price: "0.1", amount: "5000" }] }, 0.1),
    }),
    logger: { info(value: unknown) { logs.push(value); }, error(value: unknown) { logs.push(value); } },
  });
  const result = await runner.run();
  assert.equal(result.decided, 2);
  assert.equal((await repository.metrics()).episodes, 2);
  const normalizedLogs = logs.map((entry) => typeof entry === "string" ? JSON.parse(entry) as Record<string, unknown> : entry);
  const decisionLogs = normalizedLogs.filter((entry) => (entry as { event?: string }).event === "agent_decisions_recorded") as Array<{ count: number; decisionsJson: string }>;
  const loggedDecisions = JSON.parse(decisionLogs[0]!.decisionsJson) as Array<Record<string, unknown>>;
  assert.equal(decisionLogs.length, 1, "a cycle emits one batched decision audit record");
  assert.equal(decisionLogs[0]!.count, 2);
  assert.deepEqual(new Set(loggedDecisions.map((entry) => entry.alias)), new Set(["A", "B"]));
  assert.ok(loggedDecisions.every((entry) => typeof entry.eventId === "string" && typeof entry.actionTendency === "string" && entry.decisionCompleteness === "complete" && entry.decisionSchemaVersion === 1));
  assert.equal(/\\bS[A-Z2-7]{55}\\b/.test(JSON.stringify(logs)), false, "decision logs must never contain a Stellar secret seed");
});

test("persists the complete cognitive decision record, not only its receipt", async () => {
  const repository = new InMemoryAgentRepository();
  await repository.migrate();
  const publicKey = Keypair.random().publicKey();
  const seed = deriveCognitiveSeed("master-key-material-that-is-long-enough", publicKey, 1);
  const agent = await repository.enroll({ alias: "COMPLETE_RECORD", publicKey, seed, state: createInitialState(seed) });
  const receipt = await repository.applyEvolution(agent.id, {
    eventId: "complete-decision-record:1",
    type: "market_observation",
    sequence: 1,
    occurredAt: "2026-12-09T12:00:00.000Z",
    source: "test",
    context: {
      contextTag: "rylo_xlm_market",
      priceChange: 0.12,
      scarcity: 0.7,
      uncertainty: 0.55,
      stakes: 0.6,
      goalConflict: 0.5,
      accountability: 1,
      liquidityStress: 0.1,
      marketPriceXlm: 0.0000024,
    },
  });
  const decision = receipt.decision;
  assert.ok(decision, "new episodes must include a complete decision payload");
  assert.equal(decision.schemaVersion, 1);
  assert.ok(decision.trace.stages.includes("memory_retrieval"));
  assert.ok(decision.trace.stages.includes("deliberation_gate"));
  assert.ok(typeof decision.trace.deterministicDraw === "number");
  assert.ok(typeof decision.trace.deliberationProbability === "number");
  assert.ok(typeof decision.actionDistribution.buy === "number");
  assert.ok(typeof decision.actionDistribution.sell === "number");
  const probabilityTotal = Object.values(decision.actionDistribution).reduce((sum, value) => sum + (value ?? 0), 0);
  assert.ok(Math.abs(probabilityTotal - 1) < 0.00001);
  assert.ok("state" in decision.deltas && "learnedPriors" in decision.deltas && "identity" in decision.deltas);
  assert.ok(typeof decision.metrics.behavioralEntropy === "number");
  assert.ok(typeof decision.metrics.effectiveLearningRate === "number");
  assert.ok(Array.isArray(decision.retrievedMemoryIds));
});

test("processes configured agents with bounded concurrency while recording every episode", async () => {
  const repository = new InMemoryAgentRepository();
  await repository.migrate();
  for (let i = 0; i < 25; i += 1) {
    const publicKey = Keypair.random().publicKey();
    const seed = deriveCognitiveSeed("master-key-material-that-is-long-enough", publicKey, 1);
    await repository.enroll({ alias: "BATCH_" + i, publicKey, seed, state: createInitialState(seed) });
  }
  let active = 0;
  let maximumActive = 0;
  const logs: unknown[] = [];
  const runner = new DecisionRunner({
    repository,
    observe: async () => ({
      observedAt: "2026-12-08T22:00:00.000Z",
      context: marketContextFromOrderBook({ bids: [], asks: [{ price: "0.0000024", amount: "5000" }] }, 0.0000024),
    }),
    logger: { info(value: unknown) { logs.push(value); }, error() {} },
    inspectPortfolio: async () => {
      active += 1;
      maximumActive = Math.max(maximumActive, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
      return { nativeBalanceXlm: 20, ryloBalance: 10, hasRyloTrustline: true, openOffers: 0 };
    },
  });
  const result = await runner.run();
  assert.equal(result.decided, 25);
  assert.equal(result.failed, 0);
  assert.ok(maximumActive > 1);
  assert.ok(maximumActive <= 5);
  assert.equal((await repository.metrics()).episodes, 25);
  const batches = logs.map((entry) => typeof entry === "string" ? JSON.parse(entry) as Record<string, unknown> : entry)
    .filter((entry) => (entry as { event?: string }).event === "agent_decisions_recorded") as Array<{ batchCount: number; count: number; cycleCount: number; decisionsJson: string }>;
  assert.equal(batches.length, 3, "25 agents are split into three bounded audit batches");
  assert.ok(batches.every((batch, index) => batch.batchCount === 3 && batch.cycleCount === 25 && batch.count <= 12 && (JSON.parse(batch.decisionsJson) as unknown[]).length === batch.count));
  assert.equal(batches.reduce((sum, batch) => sum + batch.count, 0), 25);
});

test("a stalled portfolio read times out without wedging the decision cycle", async () => {
  const repository = new InMemoryAgentRepository();
  await repository.migrate();
  const publicKey = Keypair.random().publicKey();
  const seed = deriveCognitiveSeed("master-key-material-that-is-long-enough", publicKey, 1);
  await repository.enroll({ alias: "TIMEOUT_TEST", publicKey, seed, state: createInitialState(seed) });
  const errors: string[] = [];
  const runner = new DecisionRunner({
    repository,
    observe: async () => ({
      observedAt: "2026-11-24T12:00:00Z",
      context: marketContextFromOrderBook({ bids: [], asks: [{ price: "0.1", amount: "5000" }] }, 0.1),
    }),
    logger: { info() {}, error(value: unknown) { errors.push(String((value as { event?: string }).event)); } },
    inspectPortfolio: async () => new Promise(() => undefined),
    portfolioInspectionTimeoutMs: 5,
  });
  const result = await runner.run();
  assert.equal(result.decided, 1);
  assert.equal(result.failed, 0);
  assert.ok(errors.includes("portfolio_inspection_unavailable"));
  assert.equal((await repository.metrics()).episodes, 1);
});

test("failed offer maintenance never stops independent cognitive decisions", async () => {
  const repository = new InMemoryAgentRepository();
  await repository.migrate();
  const publicKey = Keypair.random().publicKey();
  const seed = deriveCognitiveSeed("master-key-material-that-is-long-enough", publicKey, 1);
  await repository.enroll({ alias: "TEST", publicKey, seed, state: createInitialState(seed) });
  const errorCodes: string[] = [];
  const runner = new DecisionRunner({
    repository,
    observe: async () => ({ observedAt: "2026-11-24T12:00:00Z",
      context: marketContextFromOrderBook({ bids: [], asks: [{ price: "0.1", amount: "5000" }] }, 0.1) }),
    logger: { info() {}, error(value: unknown) { errorCodes.push(String((value as {event?:string}).event)); } },
    executionEnabled: true,
    signerForPublicKey: () => Keypair.random(),
    maintainOffers: async () => { throw new Error("Horizon temporarily unavailable"); },
  });
  const result = await runner.run();
  assert.equal(result.decided, 1);
  assert.equal(result.failed, 0);
  assert.equal((await repository.metrics()).episodes, 1);
  assert.ok(errorCodes.includes("offer_cleanup_failed"));
});


test("individual pricing preferences originate in each persistent agent profile",async()=>{
  const repository=new InMemoryAgentRepository();
  await repository.migrate();
  const keys=[Keypair.random().publicKey(),Keypair.random().publicKey()];
  for (const [i,publicKey] of keys.entries()){
    const seed=deriveCognitiveSeed("master-key-material-that-is-long-enough",publicKey,1);
    await repository.enroll({alias:"AGENT_"+i,publicKey,seed,state:createInitialState(seed)});
  }
  const profiles=await repository.list();
  const a=profiles[0]!.valuationSummary!;
  const b=profiles[1]!.valuationSummary!;
  assert.ok(a.optimism!==undefined && b.optimism!==undefined);
  assert.ok(a.patience!==undefined && b.patience!==undefined);
  assert.notDeepEqual([a.optimism,a.patience],[b.optimism,b.patience]);
});


test("enabled BUY and SELL decisions both reach bounded offer execution", async () => {
  let nextAction = 0;
  const actions = ["buy", "sell"] as const;
  class ControlledDecisionRepository extends InMemoryAgentRepository {
    override async applyEvolution(...args: Parameters<InMemoryAgentRepository["applyEvolution"]>): ReturnType<InMemoryAgentRepository["applyEvolution"]> {
      const receipt = await super.applyEvolution(...args);
      return { ...receipt, actionTendency: actions[nextAction++ % actions.length]! };
    }
  }
  const repository = new ControlledDecisionRepository();
  await repository.migrate();
  for (const alias of ["BUY_TEST", "SELL_TEST"]) {
    const publicKey = Keypair.random().publicKey();
    const seed = deriveCognitiveSeed("master-key-material-that-is-long-enough", publicKey, 1);
    await repository.enroll({ alias, publicKey, seed, state: createInitialState(seed) });
  }
  const executed: string[] = [];
  const result = await new DecisionRunner({
    repository,
    observe: async () => ({
      observedAt: "2026-11-26T20:00:00.000Z",
      context: marketContextFromOrderBook({
        bids: [{ price: "0.0054", amount: "5000" }],
        asks: [{ price: "0.0055", amount: "5000" }],
      }, 0.1),
    }),
    logger: { info() {}, error() {} },
    executionEnabled: true,
    signerForPublicKey: () => Keypair.random(),
    executeTrade: async (intent) => {
      executed.push(intent.action);
      return { status: "blocked", reason: "FREE_RESERVE" };
    },
  }).run();
  assert.equal(result.decided, 2);
  assert.equal(result.failed, 0);
  assert.deepEqual(executed, ["buy", "sell"]);
  assert.equal((await repository.metrics()).episodes, 2);
});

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
  const decisionLogs = logs.filter((entry) => (entry as { event?: string }).event === "agent_decisions_recorded") as Array<{ count: number; decisions: Array<Record<string, unknown>> }>;
  assert.equal(decisionLogs.length, 1, "a cycle emits one batched decision audit record");
  assert.equal(decisionLogs[0]!.count, 2);
  assert.deepEqual(new Set(decisionLogs[0]!.decisions.map((entry) => entry.alias)), new Set(["A", "B"]));
  assert.ok(decisionLogs[0]!.decisions.every((entry) => typeof entry.eventId === "string" && typeof entry.actionTendency === "string"));
  assert.equal(JSON.stringify(logs).includes("S"), false);
});

test("processes configured agents with bounded concurrency while recording every episode", async () => {
  const repository = new InMemoryAgentRepository();
  await repository.migrate();
  for (let i = 0; i < 12; i += 1) {
    const publicKey = Keypair.random().publicKey();
    const seed = deriveCognitiveSeed("master-key-material-that-is-long-enough", publicKey, 1);
    await repository.enroll({ alias: "BATCH_" + i, publicKey, seed, state: createInitialState(seed) });
  }
  let active = 0;
  let maximumActive = 0;
  const runner = new DecisionRunner({
    repository,
    observe: async () => ({
      observedAt: "2026-12-08T22:00:00.000Z",
      context: marketContextFromOrderBook({ bids: [], asks: [{ price: "0.0000024", amount: "5000" }] }, 0.0000024),
    }),
    logger: { info() {}, error() {} },
    inspectPortfolio: async () => {
      active += 1;
      maximumActive = Math.max(maximumActive, active);
      await new Promise((resolve) => setTimeout(resolve, 5));
      active -= 1;
      return { nativeBalanceXlm: 20, ryloBalance: 10, hasRyloTrustline: true, openOffers: 0 };
    },
  });
  const result = await runner.run();
  assert.equal(result.decided, 12);
  assert.equal(result.failed, 0);
  assert.ok(maximumActive > 1);
  assert.ok(maximumActive <= 5);
  assert.equal((await repository.metrics()).episodes, 12);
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

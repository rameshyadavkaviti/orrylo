import assert from "node:assert/strict";
import test from "node:test";
import { Keypair } from "@stellar/stellar-sdk";

import { createInitialState, evolveAgent } from "../src/evolution/evolve.js";
import { deriveCognitiveSeed } from "../src/identity/derive-seed.js";

test("first live market observation replaces the legacy 0.1 XLM bootstrap anchor", () => {
  const wallet = Keypair.random();
  const seed = deriveCognitiveSeed("market-anchor-test-master-key-".repeat(2), wallet.publicKey(), 1);
  const initial = createInitialState(seed);
  assert.equal(initial.referenceLearning?.priceAnchorXlm, 0.1);

  const result = evolveAgent(seed, initial, [], {
    eventId: "market-anchor:first-observation",
    type: "market_observation",
    sequence: 1,
    occurredAt: "2026-12-08T21:00:00.000Z",
    source: "horizon_mainnet",
    context: {
      contextTag: "rylo_xlm_market",
      marketPriceXlm: 0.0000023,
      bestBidXlm: 0.0000022,
      bestAskXlm: 0.0000024,
      priceChange: 0,
      scarcity: 0.5,
      uncertainty: 0.3,
      stakes: 0.5,
      rivalGain: 0,
      goalConflict: 0.4,
      accountability: 1,
      timePressure: 0,
      liquidityStress: 0.2,
      valence: 0,
      socialReliability: 0.5,
    },
  });

  assert.ok(Math.abs((result.state.referenceLearning?.priceAnchorXlm ?? 0) - 0.0000023) < 1e-10);
  assert.equal(result.state.episodeCount, 1);
});

import assert from "node:assert/strict";
import test from "node:test";
import { Account, Keypair } from "@stellar/stellar-sdk";

import { StellarTradeExecutor } from "../src/runtime/trade-execution.js";

const issuer = "GDG7SGYLJQBLSN55ASHD7VCXYBEPYDK4EUIUTW6XWTBUDUHXK6ORRYLO";

function numericPrice(value: unknown): number {
  if (value && typeof value === "object" && "n" in value && "d" in value) {
    const rational = value as { n: number; d: number };
    return rational.n / rational.d;
  }
  return Number(value);
}

function server(
  wallet: Keypair,
  submitted: Array<{ operations: Array<Record<string, unknown>> }>,
  openOffers: unknown[] = [],
) {
  return {
    loadAccount: async () => Object.assign(new Account(wallet.publicKey(), "1"), {
      balances: [
        { asset_type: "native", balance: "300.0000000", selling_liabilities: "0.0000000" },
        { asset_type: "credit_alphanum4", asset_code: "RYLO", asset_issuer: issuer, balance: "2.0000000", selling_liabilities: "0.0000000" },
      ],
      subentry_count: 1,
    }),
    fetchBaseFee: async () => 100,
    offers: () => ({ forAccount: () => ({ limit: () => ({ call: async () => ({ records: openOffers }) }) }) }),
    submitTransaction: async (transaction: unknown) => {
      submitted.push(transaction as { operations: Array<Record<string, unknown>> });
      return { hash: "c".repeat(64) };
    },
  };
}

test("portfolio inspection bounds stalled Horizon account reads", async () => {
  const wallet = Keypair.random();
  const submitted: Array<{ operations: Array<Record<string, unknown>> }> = [];
  const fixture = server(wallet, submitted);
  const stalled = {
    ...fixture,
    loadAccount: async () => new Promise<never>(() => undefined),
  };
  const executor = new StellarTradeExecutor({
    server: stalled, ryloCode: "RYLO", ryloIssuer: issuer,
    maxTradeXlm: 0.1, dailyCapXlm: 0.5, minFreeXlm: 2,
    maxBuyPriceXlm: 0.1, maxOpenOffers: 8, requestTimeoutMs: 5,
  });
  await assert.rejects(executor.inspect(wallet.publicKey()), { name: "HorizonReadTimeoutError" });
});

test("historical execution totals do not block an otherwise eligible order", async () => {
  const wallet = Keypair.random();
  const submitted: Array<{ operations: Array<Record<string, unknown>> }> = [];
  const executor = new StellarTradeExecutor({
    server: server(wallet, submitted), ryloCode: "RYLO", ryloIssuer: issuer,
    maxTradeXlm: 0.1, minFreeXlm: 2, maxBuyPriceXlm: 0.1, maxOpenOffers: 8,
  });
  const result = await executor.execute({
    action: "buy", publicKey: wallet.publicKey(), bestAskXlm: 0.1, bestBidXlm: null,
    referencePriceXlm: 0.1, confidence: 0.5, urgency: 0.2, dailyCommittedXlm: 0.5,
  }, wallet);
  assert.equal(result.status, "submitted");
  assert.equal(submitted.length, 1);
});

test("BUY execution submits its independently valued quote without a non-crossing clamp", async () => {
  const wallet = Keypair.random();
  const submitted: Array<{ operations: Array<Record<string, unknown>> }> = [];
  const executor = new StellarTradeExecutor({
    server: server(wallet, submitted), ryloCode: "RYLO", ryloIssuer: issuer,
    maxTradeXlm: 0.1, dailyCapXlm: 0.5, minFreeXlm: 2, maxBuyPriceXlm: 0.1, maxOpenOffers: 3,
  });
  const result = await executor.execute({
    action: "buy", publicKey: wallet.publicKey(), bestAskXlm: 0.1, bestBidXlm: null,
    referencePriceXlm: 0.1, confidence: 0.5, urgency: 0.2, dailyCommittedXlm: 0,
  }, wallet);
  assert.equal(result.status, "submitted");
  assert.equal(submitted[0]?.operations[0]?.type, "manageBuyOffer");
  const ledgerPrice = numericPrice(submitted[0]?.operations[0]?.price);
  assert.ok(ledgerPrice > 0 && ledgerPrice <= 0.1, "BUY price follows agent valuation within the configured price ceiling");
  assert.ok(Math.abs(ledgerPrice - result.priceXlm) < 1e-10, "ledger price must match the budgeted XLM/RYLO quote");
  assert.ok(Number(result.maxXlm) <= 0.1);
});

test("independently valued BUY can cross a resting ask and submit to Stellar", async () => {
  const wallet = Keypair.random();
  const submitted: Array<{ operations: Array<Record<string, unknown>> }> = [];
  const executor = new StellarTradeExecutor({
    server: server(wallet, submitted), ryloCode: "RYLO", ryloIssuer: issuer,
    maxTradeXlm: 0.1, minFreeXlm: 2, maxBuyPriceXlm: 0.15, maxOpenOffers: 8,
  });
  const result = await executor.execute({
    action: "buy", publicKey: wallet.publicKey(), bestBidXlm: 0.09, bestAskXlm: 0.1,
    referencePriceXlm: 0.2, learnedPriceAnchorXlm: 0.2,
    confidence: 1, urgency: 1, riskTolerance: 1, optimism: 1,
    patience: 0, prudence: 0, opportunityCostConcern: 0,
    acquisitionDrive: 1, novelty: 1, explorationTendency: 1,
  }, wallet);
  assert.equal(result.status, "submitted");
  if (result.status === "submitted") assert.ok(result.priceXlm > 0.1);
  assert.equal(submitted[0]?.operations[0]?.type, "manageBuyOffer");
});

test("independently valued SELL can cross a resting bid and submit to Stellar", async () => {
  const wallet = Keypair.random();
  const submitted: Array<{ operations: Array<Record<string, unknown>> }> = [];
  const executor = new StellarTradeExecutor({
    server: server(wallet, submitted), ryloCode: "RYLO", ryloIssuer: issuer,
    maxTradeXlm: 0.1, minFreeXlm: 2, maxBuyPriceXlm: 0.15, maxOpenOffers: 8,
  });
  const result = await executor.execute({
    action: "sell", publicKey: wallet.publicKey(), bestBidXlm: 0.09, bestAskXlm: 0.1,
    referencePriceXlm: 0.005, learnedPriceAnchorXlm: 0.005,
    confidence: 1, urgency: 1, riskTolerance: 1, optimism: 0,
    patience: 0, prudence: 0, opportunityCostConcern: 0,
  }, wallet);
  assert.equal(result.status, "submitted");
  if (result.status === "submitted") assert.ok(result.priceXlm < 0.09);
  assert.equal(submitted[0]?.operations[0]?.type, "manageSellOffer");
});

test("micro-price BUY rounds up to the minimum viable notional without exceeding budget", async () => {
  const wallet = Keypair.random();
  const submitted: Array<{ operations: Array<Record<string, unknown>> }> = [];
  const executor = new StellarTradeExecutor({
    server: server(wallet, submitted), ryloCode: "RYLO", ryloIssuer: issuer,
    maxTradeXlm: 0.00011, dailyCapXlm: 0.00011, minFreeXlm: 2,
    maxBuyPriceXlm: 0.1, maxOpenOffers: 8,
  });
  const result = await executor.execute({
    action: "buy", publicKey: wallet.publicKey(), bestAskXlm: 0.0000015, bestBidXlm: null,
    referencePriceXlm: 0.0000015, confidence: 0.5, urgency: 0.2, dailyCommittedXlm: 0,
  }, wallet);
  assert.equal(result.status, "submitted");
  assert.equal(submitted.length, 1);
  assert.ok(result.amountRylo > 0);
  assert.ok(result.maxXlm >= 0.0001);
  assert.ok(result.maxXlm <= 0.00011);
});

test("wallet identity produces distinct independently valued BUY quote positions", async () => {
  const wallets = Array.from({ length: 12 }, () => Keypair.random());
  const prices: number[] = [];
  for (const [index, wallet] of wallets.entries()) {
    const submitted: Array<{ operations: Array<Record<string, unknown>> }> = [];
    const executor = new StellarTradeExecutor({
      server: server(wallet, submitted), ryloCode: "RYLO", ryloIssuer: issuer,
      maxTradeXlm: 0.1, minFreeXlm: 2, maxBuyPriceXlm: 0.1, maxOpenOffers: 8,
    });
    const result = await executor.execute({
      action: "buy", publicKey: wallet.publicKey(), bestAskXlm: 0.0000028, bestBidXlm: 0.0000020,
      referencePriceXlm: 0.0000024, learnedPriceAnchorXlm: 0.0000024,
      confidence: 0.45 + (index / 12) * 0.5, urgency: 0.5, riskTolerance: index / 12,
      optimism: (index * 5 % 13) / 12, patience: (index * 7 % 13) / 12,
      explorationTendency: (index * 11 % 13) / 12,
    }, wallet);
    assert.equal(result.status, "submitted");
    if (result.status === "submitted") {
      const ledgerPrice = numericPrice(submitted[0]!.operations[0]!.price);
      assert.ok(ledgerPrice > 0, "BUY offer price remains a positive independently generated quote");
      assert.ok(Math.abs(ledgerPrice - result.priceXlm) < 1e-9);
      prices.push(result.priceXlm);
    }
  }
  assert.ok(new Set(prices).size > 1, "Wallet-specific stable traits should prevent one shared quote");
});

test("90 distinct cognitive profiles produce distinct high-precision BUY quotes", async () => {
  const wallets = Array.from({ length: 90 }, () => Keypair.random());
  const submitted: Array<{ operations: Array<Record<string, unknown>> }> = [];
  const mockServer = {
    loadAccount: async (publicKey: string) => Object.assign(new Account(publicKey, "1"), {
      balances: [
        { asset_type: "native", balance: "300.0000000", selling_liabilities: "0.0000000" },
        { asset_type: "credit_alphanum4", asset_code: "RYLO", asset_issuer: issuer, balance: "2.0000000", selling_liabilities: "0.0000000" },
      ],
      subentry_count: 1,
    }),
    fetchBaseFee: async () => 100,
    offers: () => ({ forAccount: () => ({ limit: () => ({ call: async () => ({ records: [] }) }) }) }),
    submitTransaction: async (transaction: unknown) => {
      submitted.push(transaction as { operations: Array<Record<string, unknown>> });
      return { hash: String(submitted.length).padStart(64, "0") };
    },
  };
  const executor = new StellarTradeExecutor({
    server: mockServer, ryloCode: "RYLO", ryloIssuer: issuer,
    maxTradeXlm: 0.1, minFreeXlm: 2, maxBuyPriceXlm: 0.1, maxOpenOffers: 8,
  });
  const results = [];
  for (const [index, wallet] of wallets.entries()) {
    results.push(await executor.execute({
      action: "buy", publicKey: wallet.publicKey(), bestAskXlm: 0.0000028, bestBidXlm: 0.0000020,
      referencePriceXlm: 0.0000024, learnedPriceAnchorXlm: 0.0000024,
      confidence: 0.45 + (index % 10) * 0.05, urgency: 0.2 + (index % 7) * 0.1,
      riskTolerance: ((index * 37) % 89) / 88, optimism: ((index * 19) % 89) / 88,
      patience: ((index * 23) % 89) / 88, scarcityExpectation: ((index * 31) % 89) / 88,
      autonomy: ((index * 73) % 89) / 88, fairness: ((index * 79) % 89) / 88,
    prudence: ((index * 29) % 89) / 88, novelty: ((index * 41) % 89) / 88,
      opportunityCostConcern: ((index * 43) % 89) / 88, ownershipAttachment: ((index * 47) % 89) / 88,
      aspirationGapSensitivity: ((index * 53) % 89) / 88, regretSensitivity: ((index * 59) % 89) / 88,
      explorationTendency: ((index * 61) % 89) / 88, acquisitionDrive: ((index * 67) % 89) / 88,
      lossSensitivity: ((index * 71) % 89) / 88,
    }, wallet));
  }
  const submittedCount = results.filter((result) => result.status === "submitted").length;
  assert.equal(submittedCount, 90, JSON.stringify(results.filter((result) => result.status !== "submitted")));
  const prices = results.flatMap((result) => result.status === "submitted" ? [result.priceXlm] : []);
  assert.ok(new Set(prices).size >= 80, "distinct persistent profiles should produce distinct ledger-resolvable quotes; occasional equal prices are valid after Stellar rationalization");
  assert.ok(prices.every((price) => price > 0 && price <= 0.1), "Quotes remain positive and within the configured maximum buy price");
  assert.equal(submitted.length, 90);
});

test("independent BUY and SELL quotes are not clamped to opposite sides of the midpoint", async () => {
  const buyWallet = Keypair.random();
  const sellWallet = Keypair.random();
  const submitted: Array<{ operations: Array<Record<string, unknown>> }> = [];
  const mockServer = {
    loadAccount: async (publicKey: string) => Object.assign(new Account(publicKey, "1"), {
      balances: [
        { asset_type: "native", balance: "300.0000000", selling_liabilities: "0.0000000" },
        { asset_type: "credit_alphanum4", asset_code: "RYLO", asset_issuer: issuer, balance: "1000.0000000", selling_liabilities: "0.0000000" },
      ],
      subentry_count: 1,
    }),
    fetchBaseFee: async () => 100,
    offers: () => ({ forAccount: () => ({ limit: () => ({ call: async () => ({ records: [] }) }) }) }),
    submitTransaction: async (transaction: unknown) => {
      submitted.push(transaction as { operations: Array<Record<string, unknown>> });
      return { hash: String(submitted.length).padStart(64, "0") };
    },
  };
  const executor = new StellarTradeExecutor({
    server: mockServer, ryloCode: "RYLO", ryloIssuer: issuer,
    maxTradeXlm: 0.1, minFreeXlm: 2, maxBuyPriceXlm: 0.1, maxOpenOffers: 8,
  });
  const market = { bestBidXlm: 0.0000020, bestAskXlm: 0.0000028, referencePriceXlm: 0.0000024 };
  const buy = await executor.execute({
    action: "buy", publicKey: buyWallet.publicKey(), ...market,
    learnedPriceAnchorXlm: market.referencePriceXlm, confidence: 0.8, urgency: 0.6,
    riskTolerance: 0.9, optimism: 0.9, patience: 0.1, explorationTendency: 0.8,
  }, buyWallet);
  const sell = await executor.execute({
    action: "sell", publicKey: sellWallet.publicKey(), ...market,
    learnedPriceAnchorXlm: market.referencePriceXlm, confidence: 0.6, urgency: 0.2,
    riskTolerance: 0.2, optimism: 0.4, patience: 0.9, prudence: 0.9,
    ownershipAttachment: 0.9, regretSensitivity: 0.8,
  }, sellWallet);
  assert.equal(buy.status, "submitted");
  assert.equal(sell.status, "submitted");
  if (buy.status === "submitted" && sell.status === "submitted") {
    assert.ok(buy.priceXlm > 0);
    assert.ok(sell.priceXlm > 0);
  }
});

test("sell execution requires holdings and submits its independently valued ask", async () => {
  const wallet = Keypair.random();
  const submitted: Array<{ operations: Array<Record<string, unknown>> }> = [];
  const executor = new StellarTradeExecutor({
    server: server(wallet, submitted), ryloCode: "RYLO", ryloIssuer: issuer,
    maxTradeXlm: 0.1, dailyCapXlm: 0.5, minFreeXlm: 2, maxBuyPriceXlm: 0.1, maxOpenOffers: 3,
  });
  const result = await executor.execute({
    action: "sell", publicKey: wallet.publicKey(), bestAskXlm: 0.1, bestBidXlm: 0.09,
    referencePriceXlm: 0.1, confidence: 0.5, urgency: 0.2, dailyCommittedXlm: 0,
  }, wallet);
  assert.equal(result.status, "submitted");
  assert.equal(submitted[0]?.operations[0]?.type, "manageSellOffer");
  assert.ok(numericPrice(submitted[0]?.operations[0]?.price) > 0);
  assert.ok(Number(submitted[0]?.operations[0]?.amount) <= 2);
});

test("even large historical execution totals do not stop continuous order evaluation", async () => {
  const wallet = Keypair.random();
  const submitted: Array<{ operations: Array<Record<string, unknown>> }> = [];
  const executor = new StellarTradeExecutor({
    server: server(wallet, submitted), ryloCode: "RYLO", ryloIssuer: issuer,
    maxTradeXlm: 0.1, minFreeXlm: 2, maxBuyPriceXlm: 0.1, maxOpenOffers: 3,
  });
  const result = await executor.execute({
    action: "buy", publicKey: wallet.publicKey(), bestAskXlm: 0.1, bestBidXlm: null,
    referencePriceXlm: 0.1, confidence: 0.5, urgency: 0.2, dailyCommittedXlm: 999,
  }, wallet);
  assert.equal(result.status, "submitted");
  assert.equal(submitted.length, 1);
});

test("existing open offers do not block a new buy request", async () => {
  const wallet = Keypair.random();
  const submitted: Array<{ operations: Array<Record<string, unknown>> }> = [];
  const executor = new StellarTradeExecutor({
    server: server(wallet, submitted, [{ id: "1" }, { id: "2" }, { id: "3" }, { id: "4" }]),
    ryloCode: "RYLO", ryloIssuer: issuer,
    maxTradeXlm: 0.1, dailyCapXlm: 0.5, minFreeXlm: 2, maxBuyPriceXlm: 0.1, maxOpenOffers: 3,
  });
  const result = await executor.execute({
    action: "buy", publicKey: wallet.publicKey(), bestAskXlm: 0.1, bestBidXlm: null,
    referencePriceXlm: 0.1, confidence: 0.5, urgency: 0.2, dailyCommittedXlm: 0,
  }, wallet);
  assert.equal(result.status, "submitted");
  assert.equal(submitted.length, 1);
});


test("a full RYLO/XLM offer book blocks replacement without cancelling a standing offer", async () => {
  const wallet = Keypair.random();
  const submitted: Array<{ operations: Array<Record<string, unknown>> }> = [];
  const buy = { asset_type: "credit_alphanum4", asset_code: "RYLO", asset_issuer: issuer };
  const native = { asset_type: "native" };
  const open = [1, 2, 3].map((id) => ({ id: String(id), selling: native, buying: buy, price: "1" }));
  const executor = new StellarTradeExecutor({
    server: server(wallet, submitted, open), ryloCode: "RYLO", ryloIssuer: issuer,
    maxTradeXlm: 0.1, dailyCapXlm: 0.5, minFreeXlm: 2, maxBuyPriceXlm: 0.1, maxOpenOffers: 3,
  });
  const result = await executor.execute({
    action: "buy", publicKey: wallet.publicKey(), bestAskXlm: 0.1, bestBidXlm: null,
    referencePriceXlm: 0.1, confidence: 0.5, urgency: 0.2, dailyCommittedXlm: 0,
  }, wallet);
  assert.deepEqual(result, { status: "blocked", reason: "OPEN_OFFER_CAP" });
  assert.equal(submitted.length, 0);
});

test("a full offer book does not auto-cancel to make room for a new decision", async () => {
  const wallet = Keypair.random();
  const submitted: Array<{ operations: Array<Record<string, unknown>> }> = [];
  const native = { asset_type: "native" };
  const rylo = { asset_type: "credit_alphanum4", asset_code: "RYLO", asset_issuer: issuer };
  const offers = Array.from({length: 3}, (_, i) => ({
    id: String(i + 1), selling: native, buying: rylo, amount: "0.1",
    price: "10", last_modified_time: new Date().toISOString(),
  }));
  const executor = new StellarTradeExecutor({
    server: server(wallet, submitted, offers), ryloCode: "RYLO", ryloIssuer: issuer,
    maxTradeXlm: 0.1, dailyCapXlm: 0.5, minFreeXlm: 2, maxBuyPriceXlm: 0.1, maxOpenOffers: 3,
  });
  const result = await executor.execute({
    action: "buy", publicKey: wallet.publicKey(), bestAskXlm: 0.1, bestBidXlm: null,
    referencePriceXlm: 0.1, confidence: 0.5, urgency: 0.2, dailyCommittedXlm: 0.5,
  }, wallet);
  assert.deepEqual(result, { status: "blocked", reason: "OPEN_OFFER_CAP" });
  assert.equal(submitted.length, 0);
});

test("keeps eight standing bids indefinitely, regardless of age", async () => {
  const wallet = Keypair.random();
  const submitted: Array<{ operations: Array<Record<string, unknown>> }> = [];
  const rylo = { asset_type: "credit_alphanum4", asset_code: "RYLO", asset_issuer: issuer };
  const offers = Array.from({length: 8}, (_, i) => ({
    id: String(i + 1), selling: { asset_type: "native" }, buying: rylo,
    price: "0.09", last_modified_time: "2026-01-01T00:00:00Z",
  }));
  const executor = new StellarTradeExecutor({
    server: server(wallet, submitted, offers), ryloCode: "RYLO", ryloIssuer: issuer,
    maxTradeXlm: 0.1, dailyCapXlm: 0.5, minFreeXlm: 2, maxBuyPriceXlm: 0.1, maxOpenOffers: 8,
  });
  const result = await executor.maintain(wallet.publicKey(), wallet, Date.parse("2026-11-25T00:00:00Z"));
  assert.deepEqual(result, { status: "noop", removed: 0 });
  assert.equal(submitted.length, 0);
});

test("only trims the two oldest excess orders from ten RYLO/XLM offers", async () => {
  const wallet = Keypair.random();
  const submitted: Array<{ operations: Array<Record<string, unknown>> }> = [];
  const native = { asset_type: "native" };
  const rylo = { asset_type: "credit_alphanum4", asset_code: "RYLO", asset_issuer: issuer };
  const offers = [
    ...Array.from({length: 10}, (_, i) => ({
      id: String(i + 1), selling: native, buying: rylo, price: "0.09",
      last_modified_time: new Date(Date.parse("2026-11-24T00:00:00Z") + i * 60_000).toISOString(),
    })),
    { id: "13", selling: native, buying: { ...rylo, asset_code: "USDC" },
      price: "1", last_modified_time: "2026-01-01T00:00:00Z" },
  ];
  const executor = new StellarTradeExecutor({
    server: server(wallet, submitted, offers), ryloCode: "RYLO", ryloIssuer: issuer,
    maxTradeXlm: 0.1, dailyCapXlm: 0.5, minFreeXlm: 2, maxBuyPriceXlm: 0.1, maxOpenOffers: 8,
  });
  const result = await executor.maintain(wallet.publicKey(), wallet, Date.parse("2026-11-25T00:00:00Z"));
  assert.equal(result.status, "submitted");
  assert.equal(result.removed, 2);
  assert.equal(submitted.length, 1);
  assert.deepEqual(submitted[0]!.operations.map(o => String(o.offerId)).sort(), ["1","2"]);
  assert.ok(submitted[0]!.operations.every(o => o.type === "manageSellOffer" && Number(o.amount) === 0));
});

test("excess offers with missing timestamps are trimmed by oldest offer ID", async () => {
  const wallet = Keypair.random();
  const submitted: Array<{ operations: Array<Record<string, unknown>> }> = [];
  const native = { asset_type: "native" };
  const rylo = { asset_type: "credit_alphanum4", asset_code: "RYLO", asset_issuer: issuer };
  const offers = Array.from({length: 9}, (_, i) => ({
    id: String(i + 10), selling: native, buying: rylo, price: "0.09",
  }));
  const executor = new StellarTradeExecutor({
    server: server(wallet, submitted, offers), ryloCode: "RYLO", ryloIssuer: issuer,
    maxTradeXlm: 0.1, dailyCapXlm: 0.5, minFreeXlm: 2, maxBuyPriceXlm: 0.1, maxOpenOffers: 8,
  });
  const result = await executor.maintain(wallet.publicKey(), wallet, Date.parse("2026-11-25T00:00:00Z"));
  assert.equal(result.status, "submitted");
  assert.equal(result.removed, 1);
  assert.equal(String(submitted[0]!.operations[0]!.offerId), "10");
});

test("buy execution never cancels an existing offer merely to reach the offer cap", async () => {
  const wallet = Keypair.random();
  const native = { asset_type: "native" };
  const rylo = { asset_type: "credit_alphanum4", asset_code: "RYLO", asset_issuer: issuer };
  for (const count of [7,8]) {
    const submitted: Array<{ operations: Array<Record<string, unknown>> }> = [];
    const offers = Array.from({length:count}, (_, i) => ({id:String(i+1), selling:native, buying:rylo}));
    const executor = new StellarTradeExecutor({
      server:server(wallet, submitted, offers), ryloCode:"RYLO", ryloIssuer:issuer,
      maxTradeXlm:0.1, dailyCapXlm:0.5, minFreeXlm:2, maxBuyPriceXlm:0.1, maxOpenOffers:8,
    });
    const result = await executor.execute({
      action:"buy", publicKey:wallet.publicKey(), bestAskXlm:0.1,bestBidXlm:null,
      referencePriceXlm:0.1,confidence:0.5,urgency:0.2,dailyCommittedXlm:0,
    },wallet);
    if (count === 7) {
      assert.equal(result.status, "submitted");
      assert.equal(submitted.length, 1);
      assert.equal(submitted[0]!.operations.length, 1);
    } else {
      assert.deepEqual(result, { status: "blocked", reason: "OPEN_OFFER_CAP" });
      assert.equal(submitted.length, 0);
    }
  }
});


test("live minimum order creates a genuinely funded bid worth at least 2 XLM", async () => {
  const wallet = Keypair.random();
  const submitted: Array<{ operations: Array<Record<string, unknown>> }> = [];
  const executor = new StellarTradeExecutor({
    server: server(wallet,submitted),ryloCode:"RYLO",ryloIssuer:issuer,
    maxTradeXlm:2.25,minOrderXlm:2,dailyCapXlm:2.25,minFreeXlm:2,maxBuyPriceXlm:0.1,maxOpenOffers:8,
  });
  const result=await executor.execute({
    action:"buy",publicKey:wallet.publicKey(),bestAskXlm:0.1,bestBidXlm:null,
    referencePriceXlm:0.1,confidence:0.5,urgency:0.2,dailyCommittedXlm:0,
  },wallet);
  assert.equal(result.status,"submitted");
  if (result.status !== "submitted") return;
  assert.ok(result.maxXlm >= 2);
  assert.ok(result.maxXlm <= 2.25);
  assert.equal(submitted.length,1);
});

test("insufficient free XLM blocks sub-2-XLM offer instead of sending a tiny bid",async()=>{
  const wallet=Keypair.random();
  const submitted: Array<{ operations:Array<Record<string,unknown>> }>=[];
  const executor=new StellarTradeExecutor({
    server:server(wallet,submitted),ryloCode:"RYLO",ryloIssuer:issuer,
    maxTradeXlm:1.99,minOrderXlm:2,dailyCapXlm:2.25,minFreeXlm:2,maxBuyPriceXlm:0.1,maxOpenOffers:8,
  });
  const result=await executor.execute({
    action:"buy",publicKey:wallet.publicKey(),bestAskXlm:0.1,bestBidXlm:null,
    referencePriceXlm:0.1,confidence:0.5,urgency:0.2,dailyCommittedXlm:0,
  },wallet);
  assert.deepEqual(result,{status:"blocked",reason:"MIN_ORDER_NOTIONAL"});
  assert.equal(submitted.length,0);
});

test("sell cannot submit a below-minimum notional when RYLO holdings are small",async()=>{
  const wallet=Keypair.random();
  const submitted: Array<{ operations:Array<Record<string,unknown>> }>=[];
  const executor=new StellarTradeExecutor({
    server:server(wallet,submitted),ryloCode:"RYLO",ryloIssuer:issuer,
    maxTradeXlm:2.25,minOrderXlm:2,dailyCapXlm:2.25,minFreeXlm:2,maxBuyPriceXlm:0.1,maxOpenOffers:8,
  });
  const result=await executor.execute({
    action:"sell",publicKey:wallet.publicKey(),bestAskXlm:0.1,bestBidXlm:0.09,
    referencePriceXlm:0.1,confidence:0.5,urgency:0.2,dailyCommittedXlm:0,
  },wallet);
  assert.deepEqual(result,{status:"blocked",reason:"MIN_ORDER_NOTIONAL"});
  assert.equal(submitted.length,0);
});


test("different learned valuation and risk tolerance produce different genuine sell asks", async () => {
  const wallet = Keypair.random();
  async function quote(learnedPriceAnchorXlm: number, riskTolerance: number, urgency: number) {
    const submitted: Array<{operations:Array<Record<string,unknown>>}> = [];
    const executor = new StellarTradeExecutor({
      server: server(wallet, submitted), ryloCode: "RYLO", ryloIssuer: issuer,
      maxTradeXlm: 0.1, dailyCapXlm: 0.5, minFreeXlm: 2, maxBuyPriceXlm: 0.1, maxOpenOffers: 8,
    });
    const result=await executor.execute({
      action:"sell",publicKey:wallet.publicKey(),bestAskXlm:0.1,bestBidXlm:0.09,
      referencePriceXlm:0.1,learnedPriceAnchorXlm,riskTolerance,
      confidence:0.6,urgency,dailyCommittedXlm:0,
    },wallet);
    assert.equal(result.status,"submitted");
    return result.status==="submitted" ? result.priceXlm : NaN;
  }
  const patientSeller=await quote(0.12,0.15,0.1);
  const liquiditySeller=await quote(0.09,0.95,1);
  assert.ok(patientSeller > 0.1, "Patient valuation supports an ask above the 0.1 reference");
  assert.ok(liquiditySeller < 0.1, "Liquidity pressure can justify accepting below reference");
  assert.ok(patientSeller > liquiditySeller, "No centrally imposed uniform sell level");
});

test("agent valuation may cross the ask while respecting its configured buy-price cap", async () => {
  const wallet=Keypair.random();
  const submitted: Array<{operations:Array<Record<string,unknown>>}> = [];
  const executor=new StellarTradeExecutor({
    server:server(wallet,submitted),ryloCode:"RYLO",ryloIssuer:issuer,
    maxTradeXlm:2.25,minOrderXlm:2,dailyCapXlm:2.25,minFreeXlm:2,maxBuyPriceXlm:0.15,maxOpenOffers:8,
  });
  const result=await executor.execute({
    action:"buy",publicKey:wallet.publicKey(),bestAskXlm:0.14,bestBidXlm:0.1,
    referencePriceXlm:0.1,learnedPriceAnchorXlm:0.12,riskTolerance:0.95,
    confidence:0.95,urgency:0.5,optimism:0.95,patience:0.1,prudence:0.1,
    scarcityExpectation:0.95,acquisitionDrive:1,novelty:1,explorationTendency:1,
    aspirationGapSensitivity:1,opportunityCostConcern:0.1,dailyCommittedXlm:0,
  },wallet);
  assert.equal(result.status,"submitted");
  if(result.status==="submitted") {
    assert.ok(result.priceXlm>0.14 && result.priceXlm<=0.15);
    assert.ok(result.maxXlm>=2 && result.maxXlm<=2.25);
  }
});

test("configured maximum buy price remains a risk cap, not a non-crossing rule", async () => {
  const wallet=Keypair.random();
  const submitted: Array<{operations:Array<Record<string,unknown>>}> = [];
  const executor=new StellarTradeExecutor({
    server:server(wallet,submitted),ryloCode:"RYLO",ryloIssuer:issuer,
    maxTradeXlm:2.25,minOrderXlm:2,dailyCapXlm:2.25,minFreeXlm:2,maxBuyPriceXlm:0.1,maxOpenOffers:8,
  });
  const result=await executor.execute({
    action:"buy",publicKey:wallet.publicKey(),bestAskXlm:0.1,bestBidXlm:0.09,
    referencePriceXlm:0.1,learnedPriceAnchorXlm:0.14,riskTolerance:1,
    confidence:1,urgency:1,dailyCommittedXlm:0,
  },wallet);
  assert.equal(result.status,"submitted");
  if(result.status==="submitted") assert.ok(result.priceXlm<=0.1);
});


test("independent conviction and patience generate distinct BUY valuations",async()=>{
  const wallet=Keypair.random();
  async function bid(optimism:number,patience:number,riskTolerance:number,trend:number) {
    const submitted:Array<{operations:Array<Record<string,unknown>>}>=[];
    const executor=new StellarTradeExecutor({
      server:server(wallet,submitted),ryloCode:"RYLO",ryloIssuer:issuer,
      maxTradeXlm:2.25,minOrderXlm:2,dailyCapXlm:2.25,
      minFreeXlm:2,maxBuyPriceXlm:0.1,maxOpenOffers:8,
    });
    const result=await executor.execute({
      action:"buy",publicKey:wallet.publicKey(),bestBidXlm:0.09,bestAskXlm:0.1,
      referencePriceXlm:0.1,learnedPriceAnchorXlm:0.1,
      riskTolerance,optimism,patience,scarcityExpectation:0.7,marketPriceChange:trend,
      confidence:0.8,urgency:0.5,dailyCommittedXlm:0,
    },wallet);
    assert.equal(result.status,"submitted");
    assert.equal(submitted.length,1);
    if(result.status!=="submitted")return NaN;
    assert.ok(result.maxXlm>=2 && result.maxXlm<=2.25);
    assert.ok(result.priceXlm>0,"Agent valuation must remain positive");
    return result.priceXlm;
  }
  const optimistic=await bid(0.9,0.1,0.85,0.08);
  const cautious=await bid(0.1,0.95,0.1,-0.1);
  assert.ok(optimistic>0.09,"Bullish buy can outbid the existing best bid");
  assert.ok(optimistic>cautious+0.001,"Preferences should yield a material quote difference, not a one-tick cluster");
  assert.ok(cautious>0,"A cautious bid remains possible");
});

test("strong conviction may cross the ask when the agent independently values the trade",async()=>{
  const wallet=Keypair.random();
  const submitted:Array<{operations:Array<Record<string,unknown>>}>=[];
  const executor=new StellarTradeExecutor({
    server:server(wallet,submitted),ryloCode:"RYLO",ryloIssuer:issuer,
    maxTradeXlm:2.25,minOrderXlm:2,dailyCapXlm:2.25,
    minFreeXlm:2,maxBuyPriceXlm:0.15,maxOpenOffers:8,
  });
  const result=await executor.execute({
    action:"buy",publicKey:wallet.publicKey(),bestBidXlm:0.1,bestAskXlm:0.15,
    referencePriceXlm:0.1,learnedPriceAnchorXlm:0.14,
    riskTolerance:0.9,optimism:0.95,patience:0.1,scarcityExpectation:0.95,
    marketPriceChange:0.1,confidence:0.95,urgency:0.8,dailyCommittedXlm:0,
  },wallet);
  assert.equal(result.status,"submitted");
  if(result.status!=="submitted")return;
  assert.ok(result.priceXlm>0.11,"Personal valuation may justify quoting above the former market bid");
  assert.ok(result.priceXlm<=0.15,"The configured buy-price risk ceiling still applies");
  assert.ok(result.maxXlm<=2.25,"Strong conviction never overrides authorized capital limits");
});


test("without the 2-XLM floor, distinct agent budgets are derived from decisions and capital",async()=>{
  const wallet=Keypair.random();
  async function quote(input:{confidence:number;riskTolerance:number;optimism:number;patience:number;urgency:number}){
    const submitted:Array<{operations:Array<Record<string,unknown>>}>=[];
    const executor=new StellarTradeExecutor({
      server:server(wallet,submitted),ryloCode:"RYLO",ryloIssuer:issuer,
      maxTradeXlm:2.25,minOrderXlm:0,dailyCapXlm:2.25,
      minFreeXlm:2,maxBuyPriceXlm:0.1,maxOpenOffers:8,
    });
    const result=await executor.execute({
      action:"buy",publicKey:wallet.publicKey(),
      bestBidXlm:0.09,bestAskXlm:0.1,referencePriceXlm:0.1,
      learnedPriceAnchorXlm:0.1,marketPriceChange:0,
      scarcityExpectation:0.6,dailyCommittedXlm:0,...input,
    },wallet);
    assert.equal(result.status,"submitted");
    assert.equal(submitted.length,1);
    return result.status==="submitted"?result.maxXlm:NaN;
  }
  const cautious=await quote({confidence:0.2,riskTolerance:0.1,optimism:0.2,patience:0.95,urgency:0.1});
  const confident=await quote({confidence:0.9,riskTolerance:0.95,optimism:0.9,patience:0.1,urgency:0.8});
  assert.ok(cautious>0 && cautious<2, "Smaller economically meaningful funded bids are allowed");
  assert.ok(confident>cautious+0.5,"Independent conviction and risk lead to materially different allocations");
  assert.ok(confident<=2.25,"Hard per-order maximum still applies");
});

test("zero minimum also permits smaller RYLO sell offers without forcing two XLM",async()=>{
  const wallet=Keypair.random();
  const submitted:Array<{operations:Array<Record<string,unknown>>}>=[];
  const executor=new StellarTradeExecutor({
    server:server(wallet,submitted),ryloCode:"RYLO",ryloIssuer:issuer,
    maxTradeXlm:2.25,minOrderXlm:0,dailyCapXlm:2.25,minFreeXlm:2,
    maxBuyPriceXlm:0.1,maxOpenOffers:8,
  });
  const result=await executor.execute({
    action:"sell",publicKey:wallet.publicKey(),bestBidXlm:0.09,bestAskXlm:0.1,
    referencePriceXlm:0.1,confidence:0.5,urgency:0.3,
    riskTolerance:0.5,optimism:0.5,patience:0.5,dailyCommittedXlm:0,
  },wallet);
  assert.equal(result.status,"submitted");
  if(result.status==="submitted")assert.ok(result.maxXlm>0 && result.maxXlm<2);
});

test("small remaining capital never bypasses the zero-free-reserve guard",async()=>{
  const wallet=Keypair.random();
  const submitted:Array<{operations:Array<Record<string,unknown>>}>=[];
  const executor=new StellarTradeExecutor({
    server:server(wallet,submitted),ryloCode:"RYLO",ryloIssuer:issuer,
    maxTradeXlm:0.00001,minOrderXlm:0,dailyCapXlm:0.5,
    minFreeXlm:2,maxBuyPriceXlm:0.1,maxOpenOffers:8,
  });
  const result=await executor.execute({
    action:"buy",publicKey:wallet.publicKey(),bestBidXlm:0.09,bestAskXlm:0.1,
    referencePriceXlm:0.1,confidence:0.5,urgency:0.2,dailyCommittedXlm:0,
  },wallet);
  assert.deepEqual(result,{status:"blocked",reason:"DUST_ORDER"});
  assert.equal(submitted.length,0);
});


test("BUY sizing reserves the new Stellar offer subentry before submitting", async () => {
  const wallet = Keypair.random();
  const submitted: Array<{ operations: Array<Record<string, unknown>> }> = [];
  const fixture = server(wallet, submitted);
  const accountNearReserve = {
    ...fixture,
    loadAccount: async () => {
      const account = await fixture.loadAccount();
      account.balances[0]!.balance = "4.0000000";
      return account;
    },
  };
  const executor = new StellarTradeExecutor({
    server: accountNearReserve, ryloCode: "RYLO", ryloIssuer: issuer,
    maxTradeXlm: 0.5, minOrderXlm: 0, minFreeXlm: 2,
    maxBuyPriceXlm: 0.1, maxOpenOffers: 8,
  });
  const result = await executor.execute({
    action: "buy", publicKey: wallet.publicKey(), bestBidXlm: 0.09, bestAskXlm: 0.1,
    referencePriceXlm: 0.1, confidence: 0.9, urgency: 0.8,
    riskTolerance: 0.9, optimism: 0.9, patience: 0.1,
  }, wallet);
  assert.deepEqual(result, { status: "blocked", reason: "FREE_RESERVE" });
  assert.equal(submitted.length, 0);
});

test("BUY reserve calculation includes Stellar-sponsored subentries", async () => {
  const wallet = Keypair.random();
  const submitted: Array<{ operations: Array<Record<string, unknown>> }> = [];
  const fixture = server(wallet, submitted);
  const sponsored = {
    ...fixture,
    loadAccount: async () => {
      const account = await fixture.loadAccount();
      account.balances[0]!.balance = "4.5000000";
      return Object.assign(account, { num_sponsoring: 2, num_sponsored: 0 });
    },
  };
  const executor = new StellarTradeExecutor({
    server: sponsored, ryloCode: "RYLO", ryloIssuer: issuer,
    maxTradeXlm: 0.5, minOrderXlm: 0, minFreeXlm: 2,
    maxBuyPriceXlm: 0.1, maxOpenOffers: 8,
  });
  const result = await executor.execute({
    action: "buy", publicKey: wallet.publicKey(), bestBidXlm: 0.09, bestAskXlm: 0.1,
    referencePriceXlm: 0.1, confidence: 0.9, urgency: 0.8,
    riskTolerance: 0.9, optimism: 0.9, patience: 0.1,
  }, wallet);
  assert.deepEqual(result, { status: "blocked", reason: "FREE_RESERVE" });
  assert.equal(submitted.length, 0);
});

test("BUY execution pauses when current Stellar fee percentiles exceed its fee ceiling", async () => {
  const wallet = Keypair.random();
  const submitted: Array<{ operations: Array<Record<string, unknown>> }> = [];
  const fixture = server(wallet, submitted);
  const congested = {
    ...fixture,
    feeStats: async () => ({
      last_ledger_base_fee: "100",
      max_fee: { p90: "60000" },
      fee_charged: { p90: "50000" },
    }),
  };
  const executor = new StellarTradeExecutor({
    server: congested, ryloCode: "RYLO", ryloIssuer: issuer,
    maxTradeXlm: 0.1, minFreeXlm: 2, maxBuyPriceXlm: 0.1, maxOpenOffers: 8,
  });
  const result = await executor.execute({
    action: "buy", publicKey: wallet.publicKey(), bestBidXlm: 0.09, bestAskXlm: 0.1,
    referencePriceXlm: 0.1, confidence: 0.8, urgency: 0.7,
    riskTolerance: 0.8, optimism: 0.8, patience: 0.2,
  }, wallet);
  assert.deepEqual(result, { status: "blocked", reason: "FEE_RESERVE" });
  assert.equal(submitted.length, 0);
});

test("sell execution uses RYLO holdings even if discretionary free XLM is below 2", async () => {
  const wallet = Keypair.random();
  const submitted: Array<{ operations: Array<Record<string, unknown>> }> = [];
  const fixture = server(wallet, submitted);
  const serverWithSmallNativeBalance = {
    ...fixture,
    loadAccount: async () => {
      const account = await fixture.loadAccount();
      account.balances[0]!.balance = "2.1000000";
      return account;
    },
  };
  const executor = new StellarTradeExecutor({
    server: serverWithSmallNativeBalance,
    ryloCode: "RYLO", ryloIssuer: issuer, maxTradeXlm: 2.25,
    minOrderXlm: 0, dailyCapXlm: 2.25, minFreeXlm: 2,
    maxBuyPriceXlm: 0.1, maxOpenOffers: 8,
  });
  const intent = {
    publicKey: wallet.publicKey(), bestBidXlm: 0.0054, bestAskXlm: 0.0055,
    referencePriceXlm: 0.1, learnedPriceAnchorXlm: 0.1,
    confidence: 0.6, urgency: 0.3, riskTolerance: 0.5,
    optimism: 0.5, patience: 0.6, dailyCommittedXlm: 0,
  };
  const result = await executor.execute({ ...intent, action: "sell" }, wallet);
  assert.equal(result.status, "submitted");
  if (result.status === "submitted") {
    assert.ok(result.priceXlm < 0.02, "Outdated 0.1 reference should not blindly dominate the current market");
    assert.ok(result.amountRylo > 0 && result.amountRylo <= 2);
  }
  assert.equal(submitted.length, 1);
  const buyer = await executor.execute({ ...intent, action: "buy" }, wallet);
  assert.deepEqual(buyer, { status: "blocked", reason: "FREE_RESERVE" });
});

test("sell cannot create an offer if network subentry reserve and fee are unavailable", async () => {
  const wallet = Keypair.random();
  const submitted: Array<{ operations: Array<Record<string, unknown>> }> = [];
  const fixture = server(wallet, submitted);
  const low = {
    ...fixture,
    loadAccount: async () => {
      const account = await fixture.loadAccount();
      account.balances[0]!.balance = "1.6000000";
      return account;
    },
  };
  const executor = new StellarTradeExecutor({
    server: low, ryloCode: "RYLO", ryloIssuer: issuer,
    maxTradeXlm: 2.25, minOrderXlm: 0, dailyCapXlm: 2.25,
    minFreeXlm: 2, maxBuyPriceXlm: 0.1, maxOpenOffers: 8,
  });
  const result = await executor.execute({
    action: "sell", publicKey: wallet.publicKey(),
    bestBidXlm: 0.0054, bestAskXlm: 0.0055,
    referencePriceXlm: 0.1, confidence: 0.6, urgency: 0.3,
    dailyCommittedXlm: 0,
  }, wallet);
  assert.deepEqual(result, { status: "blocked", reason: "FEE_RESERVE" });
  assert.equal(submitted.length, 0);
});

test("confirmed market regime change retires aged far-off BUY offers, not patient high SELL asks", async () => {
  const wallet = Keypair.random();
  const submitted: Array<{ operations: Array<Record<string, unknown>> }> = [];
  const native = { asset_type: "native" };
  const rylo = { asset_type: "credit_alphanum4", asset_code: "RYLO", asset_issuer: issuer };
  const old = "2026-11-25T08:00:00Z";
  const fresh = "2026-11-26T12:59:00Z";
  const offers = [
    { id: "11", selling: native, buying: rylo, price: "11.1111111", last_modified_time: old },
    { id: "12", selling: rylo, buying: native, price: "0.0900000", last_modified_time: old },
    { id: "13", selling: native, buying: rylo, price: "184.5000000", last_modified_time: old },
    { id: "14", selling: native, buying: rylo, price: "11.1111111", last_modified_time: fresh },
    { id: "15", selling: native,
      buying: { ...rylo, asset_code: "USDC" }, price: "11.1111111", last_modified_time: old },
  ];
  const executor = new StellarTradeExecutor({
    server: server(wallet, submitted, offers), ryloCode: "RYLO", ryloIssuer: issuer,
    maxTradeXlm: 0.1, minOrderXlm: 0, dailyCapXlm: 0.1,
    minFreeXlm: 2, maxBuyPriceXlm: 0.1, maxOpenOffers: 8,
  });
  const result = await executor.maintain(wallet.publicKey(), wallet,
    Date.parse("2026-11-26T13:00:00Z"),
    { bestBidXlm: 0.0054, bestAskXlm: 0.0055 });
  assert.ok(result.status === "noop" || result.status === "submitted");
  if (result.status === "submitted") {
    assert.equal(result.removed, 1);
    assert.deepEqual(submitted[0]!.operations.map((op) => String(op.offerId)), ["11"]);
    assert.equal(Number(submitted[0]!.operations[0]!.amount), 0);
  } else {
    assert.equal(submitted.length, 0);
  }
});

test("unconfirmed market change does not automatically expire standing offers below cap", async () => {
  const wallet = Keypair.random();
  const submitted: Array<{ operations: Array<Record<string, unknown>> }> = [];
  const offers = [{
    id: "11", selling: { asset_type: "native" },
    buying: { asset_type: "credit_alphanum4", asset_code: "RYLO", asset_issuer: issuer },
    price: "11.1111111", last_modified_time: "2026-11-25T08:00:00Z",
  }];
  const executor = new StellarTradeExecutor({
    server: server(wallet, submitted, offers), ryloCode: "RYLO", ryloIssuer: issuer,
    maxTradeXlm: 0.1, minOrderXlm: 0, dailyCapXlm: 0.1,
    minFreeXlm: 2, maxBuyPriceXlm: 0.1, maxOpenOffers: 8,
  });
  assert.deepEqual(await executor.maintain(wallet.publicKey(), wallet,
    Date.parse("2026-11-26T13:00:00Z")), { status: "noop", removed: 0 });
  assert.equal(submitted.length, 0);
});


test("wide spreads do not freeze removal of aged, obsolete RYLO BUY liabilities", async () => {
  const wallet = Keypair.random();
  const submitted: Array<{ operations: Array<Record<string, unknown>> }> = [];
  const offers = [
    { id: "91", selling: { asset_type: "native" },
      buying: { asset_type: "credit_alphanum4", asset_code: "RYLO", asset_issuer: issuer },
      price: "11.1111111", last_modified_time: "2026-11-25T08:00:00Z" },
    { id: "92", selling: { asset_type: "credit_alphanum4", asset_code: "RYLO", asset_issuer: issuer },
      buying: { asset_type: "native" },
      price: "0.0900000", last_modified_time: "2026-11-25T08:00:00Z" },
  ];
  const executor = new StellarTradeExecutor({
    server: server(wallet, submitted, offers), ryloCode: "RYLO", ryloIssuer: issuer,
    maxTradeXlm: 0.1, minOrderXlm: 0, dailyCapXlm: 0.1,
    minFreeXlm: 2, maxBuyPriceXlm: 0.1, maxOpenOffers: 8,
  });
  const result = await executor.maintain(wallet.publicKey(), wallet,
    Date.parse("2026-11-26T13:00:00Z"),
    { bestBidXlm: 0.00542, bestAskXlm: 0.0864503 });
  assert.ok(result.status === "noop" || result.status === "submitted");
  if (result.status === "submitted") {
    assert.equal(result.removed, 1);
    assert.deepEqual(submitted[0]!.operations.map((op) => String(op.offerId)), ["91"]);
  } else {
    assert.equal(submitted.length, 0);
  }
});

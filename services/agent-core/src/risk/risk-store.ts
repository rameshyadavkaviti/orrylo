import { Pool } from "pg";

export const GLOBAL_MAX_LOSS_XLM = 15;

export interface WalletRiskEquity {
  equityXlm: number;
  openBuyCommitmentXlm: number;
}

export interface GlobalRiskSnapshotInput {
  equityByPublicKey: Record<string, WalletRiskEquity>;
  observedAt: string;
}

export interface GlobalRiskState {
  version: 1;
  baselineEquityXlm: number;
  currentEquityXlm: number;
  lossXlm: number;
  riskUtilizationXlm: number;
  maxLossXlm: 15;
  status: "armed" | "tripped";
  walletPublicKeys: string[];
  agentBaselines: Record<string, number>;
  agentCurrentEquityXlm: Record<string, number>;
  agentLossXlm: Record<string, number>;
  agentRiskUtilizationXlm: Record<string, number>;
  agentLossLimitsXlm: Record<string, number>;
  agentTrippedPublicKeys: string[];
  openBuyCommitmentXlm: number;
  observedAt: string;
  triggeredAt: string | null;
  triggerReason: string | null;
}

export interface GlobalRiskStore {
  get(): Promise<GlobalRiskState | null>;
  initialize(input: GlobalRiskSnapshotInput): Promise<GlobalRiskState>;
  update(input: GlobalRiskSnapshotInput): Promise<GlobalRiskState>;
  trip(reason: string): Promise<GlobalRiskState | null>;
  close(): Promise<void>;
}

function sortedKeys(input: Record<string, WalletRiskEquity>): string[] {
  return Object.keys(input).sort();
}

function assertSnapshot(input: GlobalRiskSnapshotInput): void {
  if (!Number.isFinite(Date.parse(input.observedAt))) throw new Error("INVALID_RISK_OBSERVATION_TIME");
  const keys = sortedKeys(input.equityByPublicKey);
  if (keys.length === 0) throw new Error("NO_CONFIGURED_RISK_WALLETS");
  for (const key of keys) {
    const row = input.equityByPublicKey[key]!;
    if (!Number.isFinite(row.equityXlm) || row.equityXlm < 0 ||
        !Number.isFinite(row.openBuyCommitmentXlm) || row.openBuyCommitmentXlm < 0) {
      throw new Error("INVALID_WALLET_EQUITY");
    }
  }
}

function createBaseline(input: GlobalRiskSnapshotInput): GlobalRiskState {
  assertSnapshot(input);
  const walletPublicKeys = sortedKeys(input.equityByPublicKey);
  const agentBaselines: Record<string, number> = {};
  const agentCurrentEquityXlm: Record<string, number> = {};
  const agentLossXlm: Record<string, number> = {};
  const agentRiskUtilizationXlm: Record<string, number> = {};
  const agentLossLimitsXlm: Record<string, number> = {};
  let baselineEquityXlm = 0;
  let openBuyCommitmentXlm = 0;

  for (const publicKey of walletPublicKeys) {
    const row = input.equityByPublicKey[publicKey]!;
    baselineEquityXlm += row.equityXlm;
    openBuyCommitmentXlm += row.openBuyCommitmentXlm;
    agentBaselines[publicKey] = row.equityXlm;
    agentCurrentEquityXlm[publicKey] = row.equityXlm;
    agentLossXlm[publicKey] = 0;
    agentRiskUtilizationXlm[publicKey] = row.openBuyCommitmentXlm;
  }
  if (!(baselineEquityXlm > 0)) throw new Error("ZERO_BASELINE_EQUITY");

  const agentTrippedPublicKeys: string[] = [];
  for (const publicKey of walletPublicKeys) {
    agentLossLimitsXlm[publicKey] = GLOBAL_MAX_LOSS_XLM *
      (agentBaselines[publicKey]! / baselineEquityXlm);
    if (agentLossLimitsXlm[publicKey]! <= 0 ||
        agentRiskUtilizationXlm[publicKey]! >= agentLossLimitsXlm[publicKey]! - 1e-7) {
      agentTrippedPublicKeys.push(publicKey);
    }
  }
  const tripped = openBuyCommitmentXlm >= GLOBAL_MAX_LOSS_XLM - 1e-7;

  return {
    version: 1,
    baselineEquityXlm,
    currentEquityXlm: baselineEquityXlm,
    lossXlm: 0,
    riskUtilizationXlm: openBuyCommitmentXlm,
    maxLossXlm: GLOBAL_MAX_LOSS_XLM,
    status: tripped ? "tripped" : "armed",
    walletPublicKeys,
    agentBaselines,
    agentCurrentEquityXlm,
    agentLossXlm,
    agentRiskUtilizationXlm,
    agentLossLimitsXlm,
    agentTrippedPublicKeys,
    openBuyCommitmentXlm,
    observedAt: input.observedAt,
    triggeredAt: tripped ? input.observedAt : null,
    triggerReason: tripped ? "GLOBAL_RISK_BUDGET_15_XLM_EXHAUSTED" : null,
  };
}

function applySnapshot(state: GlobalRiskState, input: GlobalRiskSnapshotInput): GlobalRiskState {
  assertSnapshot(input);
  const walletPublicKeys = sortedKeys(input.equityByPublicKey);
  if (JSON.stringify(walletPublicKeys) !== JSON.stringify(state.walletPublicKeys)) {
    return {
      ...state,
      status: "tripped",
      triggerReason: state.triggerReason ?? "CONFIGURED_WALLET_SCOPE_CHANGED",
      triggeredAt: state.triggeredAt ?? input.observedAt,
      observedAt: input.observedAt,
    };
  }

  const agentCurrentEquityXlm: Record<string, number> = {};
  const agentLossXlm: Record<string, number> = {};
  const agentRiskUtilizationXlm: Record<string, number> = {};
  const agentTripped = new Set(state.agentTrippedPublicKeys);
  let currentEquityXlm = 0;
  let grossLossXlm = 0;
  let openBuyCommitmentXlm = 0;

  for (const publicKey of walletPublicKeys) {
    const row = input.equityByPublicKey[publicKey]!;
    const baseline = state.agentBaselines[publicKey];
    if (baseline === undefined) throw new Error("RISK_BASELINE_WALLET_MISSING");
    const loss = Math.max(0, baseline - row.equityXlm);
    const lossLimit = state.agentLossLimitsXlm[publicKey] ?? 0;
    const agentRiskUtilization = loss + row.openBuyCommitmentXlm;
    agentCurrentEquityXlm[publicKey] = row.equityXlm;
    agentLossXlm[publicKey] = loss;
    agentRiskUtilizationXlm[publicKey] = agentRiskUtilization;
    currentEquityXlm += row.equityXlm;
    grossLossXlm += loss;
    openBuyCommitmentXlm += row.openBuyCommitmentXlm;
    if (lossLimit <= 0 || agentRiskUtilization >= lossLimit - 1e-7) agentTripped.add(publicKey);
  }

  const riskUtilizationXlm = grossLossXlm + openBuyCommitmentXlm;
  const globalLossReached = riskUtilizationXlm >= GLOBAL_MAX_LOSS_XLM - 1e-7;
  const status = state.status === "tripped" || globalLossReached ? "tripped" : "armed";
  return {
    ...state,
    currentEquityXlm,
    lossXlm: state.status === "tripped" ? Math.max(state.lossXlm, grossLossXlm) : grossLossXlm,
    riskUtilizationXlm,
    status,
    agentCurrentEquityXlm,
    agentLossXlm,
    agentRiskUtilizationXlm,
    agentTrippedPublicKeys: [...agentTripped].sort(),
    openBuyCommitmentXlm,
    observedAt: input.observedAt,
    triggeredAt: status === "tripped" ? state.triggeredAt ?? input.observedAt : null,
    triggerReason: state.triggerReason ?? (globalLossReached ? "GLOBAL_RISK_BUDGET_15_XLM_EXHAUSTED" : null),
  };
}

function parseState(value: unknown): GlobalRiskState {
  const parsed = typeof value === "string" ? JSON.parse(value) as GlobalRiskState : value as GlobalRiskState;
  if (!parsed || parsed.version !== 1 || parsed.maxLossXlm !== GLOBAL_MAX_LOSS_XLM ||
      !Array.isArray(parsed.walletPublicKeys) ||
      (parsed.status !== "armed" && parsed.status !== "tripped")) {
    throw new Error("INVALID_PERSISTED_GLOBAL_RISK_STATE");
  }
  return parsed;
}

export class PostgresGlobalRiskStore implements GlobalRiskStore {
  private readonly pool: Pool;

  constructor(databaseUrl: string) {
    this.pool = new Pool({ connectionString: databaseUrl, max: 3, connectionTimeoutMillis: 5_000 });
  }

  async get(): Promise<GlobalRiskState | null> {
    const result = await this.pool.query<{ value: unknown }>(
      "SELECT value FROM system_status WHERE key='global_risk'",
    );
    return result.rows[0] ? parseState(result.rows[0].value) : null;
  }

  async initialize(input: GlobalRiskSnapshotInput): Promise<GlobalRiskState> {
    const candidate = createBaseline(input);
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended('orrylo_global_risk', 0))");
      const existing = await client.query<{ value: unknown }>(
        "SELECT value FROM system_status WHERE key='global_risk' FOR UPDATE",
      );
      if (existing.rows[0]) {
        await client.query("COMMIT");
        return parseState(existing.rows[0].value);
      }
      await client.query(
        "INSERT INTO system_status(key,value) VALUES('global_risk',$1)",
        [candidate],
      );
      await client.query("COMMIT");
      return candidate;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async update(input: GlobalRiskSnapshotInput): Promise<GlobalRiskState> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended('orrylo_global_risk', 0))");
      const existing = await client.query<{ value: unknown }>(
        "SELECT value FROM system_status WHERE key='global_risk' FOR UPDATE",
      );
      if (!existing.rows[0]) throw new Error("GLOBAL_RISK_BASELINE_NOT_INITIALIZED");
      const next = applySnapshot(parseState(existing.rows[0].value), input);
      await client.query(
        "UPDATE system_status SET value=$1,updated_at=now() WHERE key='global_risk'",
        [next],
      );
      await client.query("COMMIT");
      return next;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async trip(reason: string): Promise<GlobalRiskState | null> {
    const client = await this.pool.connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtextextended('orrylo_global_risk', 0))");
      const existing = await client.query<{ value: unknown }>(
        "SELECT value FROM system_status WHERE key='global_risk' FOR UPDATE",
      );
      if (!existing.rows[0]) {
        await client.query("COMMIT");
        return null;
      }
      const state = parseState(existing.rows[0].value);
      const next: GlobalRiskState = {
        ...state,
        status: "tripped",
        triggerReason: state.triggerReason ?? reason,
        triggeredAt: state.triggeredAt ?? new Date().toISOString(),
      };
      await client.query(
        "UPDATE system_status SET value=$1,updated_at=now() WHERE key='global_risk'",
        [next],
      );
      await client.query("COMMIT");
      return next;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  }

  async close(): Promise<void> {
    await this.pool.end();
  }
}

export class InMemoryGlobalRiskStore implements GlobalRiskStore {
  private state: GlobalRiskState | null = null;

  async get(): Promise<GlobalRiskState | null> {
    return this.state ? structuredClone(this.state) : null;
  }

  async initialize(input: GlobalRiskSnapshotInput): Promise<GlobalRiskState> {
    this.state ??= createBaseline(input);
    return structuredClone(this.state);
  }

  async update(input: GlobalRiskSnapshotInput): Promise<GlobalRiskState> {
    if (!this.state) throw new Error("GLOBAL_RISK_BASELINE_NOT_INITIALIZED");
    this.state = applySnapshot(this.state, input);
    return structuredClone(this.state);
  }

  async trip(reason: string): Promise<GlobalRiskState | null> {
    if (!this.state) return null;
    this.state = {
      ...this.state,
      status: "tripped",
      triggerReason: this.state.triggerReason ?? reason,
      triggeredAt: this.state.triggeredAt ?? new Date().toISOString(),
    };
    return structuredClone(this.state);
  }

  async close(): Promise<void> {}
}

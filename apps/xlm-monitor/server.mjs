import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { createHash, timingSafeEqual } from "node:crypto";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import pg from "pg";

const { Pool } = pg;
const root = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 3000);
const databaseUrl = process.env.DATABASE_URL;
const username = process.env.MONITOR_USERNAME;
const password = process.env.MONITOR_PASSWORD;
const horizonUrl = (process.env.ORRYLO_HORIZON_URL || "https://horizon.stellar.org").replace(/\/$/, "");
const cacheTtlMs = 45_000;
const timeoutMs = 8_000;
const stroops = 10_000_000n;
const validKey = /^G[A-Z2-7]{55}$/;
const validAmount = /^\d+(?:\.\d{1,7})?$/;

if (!databaseUrl || !username || !password || password.length < 24) {
  console.error("XLM_MONITOR_CONFIG_MISSING");
  process.exit(1);
}

const pool = new Pool({
  connectionString: databaseUrl,
  max: 1,
  connectionTimeoutMillis: 5_000,
  idleTimeoutMillis: 20_000,
  options: "-c default_transaction_read_only=on -c statement_timeout=8000"
});
pool.on("error", (error) => console.error("XLM_MONITOR_DB_IDLE_ERROR", error.name));

const digest = (value) => createHash("sha256").update(value).digest();
const expectedAuth = digest(username + "\0" + password);
function isAuthorized(req) {
  const header = req.headers.authorization || "";
  if (!header.startsWith("Basic ")) return false;
  let decoded;
  try { decoded = Buffer.from(header.slice(6), "base64").toString("utf8"); }
  catch { return false; }
  const split = decoded.indexOf(":");
  if (split < 0) return false;
  const received = digest(decoded.slice(0, split) + "\0" + decoded.slice(split + 1));
  return timingSafeEqual(expectedAuth, received);
}

function headers(type) {
  return {
    "Content-Type": type,
    "Cache-Control": "no-store, no-cache, must-revalidate, max-age=0",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    "Content-Security-Policy": "default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"
  };
}
function send(res, status, body, type = "application/json; charset=utf-8") {
  res.writeHead(status, headers(type));
  res.end(type.startsWith("application/json") ? JSON.stringify(body) : body);
}
function toStroops(value) {
  if (typeof value !== "string" || !validAmount.test(value)) throw new Error("INVALID_XLM_BALANCE");
  const [whole, fraction = ""] = value.split(".");
  return BigInt(whole) * stroops + BigInt(fraction.padEnd(7, "0"));
}
function fromStroops(value) {
  const whole = value / stroops;
  const fraction = (value % stroops).toString().padStart(7, "0").replace(/0+$/, "");
  return fraction ? whole.toString() + "." + fraction : whole.toString();
}

async function readAccount(publicKey) {
  if (!validKey.test(publicKey)) return { ok: false };
  try {
    const response = await fetch(horizonUrl + "/accounts/" + encodeURIComponent(publicKey), {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(timeoutMs)
    });
    if (!response.ok) return { ok: false };
    const account = await response.json();
    if (!Array.isArray(account?.balances)) return { ok: false };
    const native = account.balances.find((balance) => balance.asset_type === "native");
    if (!native) return { ok: false };
    return { ok: true, units: toStroops(native.balance) };
  } catch {
    return { ok: false };
  }
}

let cache = { expiresAt: 0, value: null, pending: null };
async function getAggregate() {
  if (cache.value && Date.now() < cache.expiresAt) return cache.value;
  if (cache.pending) return cache.pending;
  cache.pending = (async () => {
    const result = await pool.query(
      "SELECT DISTINCT public_key FROM agents WHERE public_key IS NOT NULL AND public_key <> '' ORDER BY public_key"
    );
    const keys = result.rows.map((row) => row.public_key);
    if (keys.length === 0) {
      return {
        status: "no_accounts",
        totalXlm: null,
        verifiedAccounts: 0,
        totalAccounts: 0,
        checkedAt: new Date().toISOString()
      };
    }

    let cursor = 0;
    let totalUnits = 0n;
    let verifiedAccounts = 0;
    const workers = Array.from({ length: Math.min(6, keys.length) }, async () => {
      while (cursor < keys.length) {
        const index = cursor++;
        const account = await readAccount(keys[index]);
        if (account.ok) {
          totalUnits += account.units;
          verifiedAccounts++;
        }
      }
    });
    await Promise.all(workers);

    const complete = verifiedAccounts === keys.length;
    return {
      status: complete ? "complete" : verifiedAccounts > 0 ? "partial" : "unavailable",
      totalXlm: verifiedAccounts > 0 ? fromStroops(totalUnits) : null,
      verifiedAccounts,
      totalAccounts: keys.length,
      checkedAt: new Date().toISOString()
    };
  })();

  try {
    const value = await cache.pending;
    cache.value = value;
    cache.expiresAt = Date.now() + (value.status === "complete" ? cacheTtlMs : 15_000);
    return value;
  } finally {
    cache.pending = null;
  }
}

const indexHtml = join(root, "index.html");
const appScript = join(root, "app.js");
const styleSheet = join(root, "style.css");
createServer(async (req, res) => {
  try {
    const url = new URL(req.url || "/", "http://localhost");
    if (url.pathname === "/healthz") return send(res, 200, { ok: true, service: "orrylo-xlm-monitor" });
    if (req.method !== "GET" && req.method !== "HEAD") return send(res, 405, { error: "METHOD_NOT_ALLOWED" });

    if (!isAuthorized(req)) {
      res.writeHead(401, {
        ...headers("application/json; charset=utf-8"),
        "WWW-Authenticate": 'Basic realm="ORRYLO XLM Monitor", charset="UTF-8"'
      });
      return res.end(JSON.stringify({ error: "AUTH_REQUIRED" }));
    }

    if (url.pathname === "/api/total") {
      const data = await getAggregate();
      return send(res, data.status === "no_accounts" ? 503 : 200, data);
    }
    if (url.pathname !== "/" && url.pathname !== "/app.js" && url.pathname !== "/style.css") return send(res, 404, { error: "NOT_FOUND" });
    const isScript = url.pathname === "/app.js";
    const isStyle = url.pathname === "/style.css";
    const content = await readFile(isScript ? appScript : isStyle ? styleSheet : indexHtml);
    res.writeHead(200, headers(isScript ? "text/javascript; charset=utf-8" : isStyle ? "text/css; charset=utf-8" : "text/html; charset=utf-8"));
    return res.end(req.method === "HEAD" ? "" : content);
  } catch (error) {
    console.error("XLM_MONITOR_REQUEST_ERROR", error instanceof Error ? error.name : "UnknownError");
    if (!res.headersSent) return send(res, 503, { error: "DATA_UNAVAILABLE" });
    res.end();
  }
}).listen(port, "0.0.0.0", () => console.log("ORRYLO_XLM_MONITOR_READY port=" + port));

pool.query("SELECT count(DISTINCT public_key)::int AS wallets FROM agents WHERE public_key IS NOT NULL AND public_key <> ''")
  .then((result) => console.log("XLM_MONITOR_DB_READY wallets=" + result.rows[0].wallets))
  .catch((error) => {
    console.error("XLM_MONITOR_DB_CHECK_FAILED", error instanceof Error ? error.name : "UnknownError");
    process.exit(1);
  });

process.on("SIGTERM", async () => {
  await pool.end();
  process.exit(0);
});

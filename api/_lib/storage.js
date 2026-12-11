import fs from "node:fs";
import path from "node:path";
import { DEFAULT_CONFIG } from "./defaultConfig.js";

const CONFIG_KEY = "alliance_discord_dashboard:config:v1";
const LOCAL_DB_PATH = path.resolve(process.cwd(), ".data", "alliance-config.json");

let memoryStore = null;

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function getRedisCredentials() {
  const upstashUrl = process.env.UPSTASH_REDIS_REST_URL;
  const upstashToken = process.env.UPSTASH_REDIS_REST_TOKEN;
  if (upstashUrl && upstashToken) {
    return { provider: "upstash", url: upstashUrl.replace(/\/+$/, ""), token: upstashToken };
  }
  const kvUrl = process.env.KV_REST_API_URL;
  const kvToken = process.env.KV_REST_API_TOKEN;
  if (kvUrl && kvToken) {
    return { provider: "kv", url: kvUrl.replace(/\/+$/, ""), token: kvToken };
  }
  return null;
}

export function getStorageMode() {
  const creds = getRedisCredentials();
  return creds ? creds.provider : "local";
}

export function mergeWithDefaults(raw) {
  const base = clone(DEFAULT_CONFIG);
  if (!raw || typeof raw !== "object") return base;

  const mergedAuth = {
    ...base.auth,
    ...(raw.auth && typeof raw.auth === "object" ? raw.auth : {})
  };
  if (mergedAuth.passwordHash && mergedAuth.password) {
    delete mergedAuth.password;
  }

  return {
    ...base,
    ...raw,
    auth: mergedAuth,
    webhooks: { ...base.webhooks, ...(raw.webhooks || {}) },
    sections: { ...base.sections, ...(raw.sections || {}) },
    channels: Array.isArray(raw.channels) ? raw.channels : base.channels,
    allianceHeart: {
      ...base.allianceHeart,
      ...(raw.allianceHeart || {}),
      pool: Array.isArray(raw.allianceHeart?.pool) ? raw.allianceHeart.pool : base.allianceHeart.pool,
      winners: Array.isArray(raw.allianceHeart?.winners) ? raw.allianceHeart.winners : base.allianceHeart.winners
    },
    gollionMessages: Array.isArray(raw.gollionMessages) ? raw.gollionMessages : base.gollionMessages,
    weeklyMessages: Array.isArray(raw.weeklyMessages) ? raw.weeklyMessages : base.weeklyMessages,
    sentLog: raw.sentLog && typeof raw.sentLog === "object" ? raw.sentLog : {}
  };
}

export function sanitizeConfigForClient(config) {
  const safe = clone(config);
  const username = safe.auth?.username || "admin";
  const hasCustomPassword = Boolean(safe.auth?.passwordHash);
  safe.auth = {
    username,
    isDefaultCredentials: username === "admin" && !hasCustomPassword
  };
  return safe;
}

async function redisFetch(creds, commandArray) {
  const res = await fetch(creds.url, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${creds.token}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(commandArray)
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new Error(`Redis REST error (${res.status}): ${text || res.statusText}`);
  }
  return res.json();
}

export async function loadConfig() {
  const creds = getRedisCredentials();
  if (creds) {
    const data = await redisFetch(creds, ["GET", CONFIG_KEY]);
    if (!data || data.result === null || data.result === undefined) {
      const initial = clone(DEFAULT_CONFIG);
      await saveConfig(initial);
      return initial;
    }
    const parsed = typeof data.result === "string" ? JSON.parse(data.result) : data.result;
    return mergeWithDefaults(parsed);
  }

  // Local / preview fallback (file-backed if writable, else memory)
  try {
    if (fs.existsSync(LOCAL_DB_PATH)) {
      const raw = fs.readFileSync(LOCAL_DB_PATH, "utf8");
      const parsed = JSON.parse(raw);
      memoryStore = mergeWithDefaults(parsed);
      return clone(memoryStore);
    }
  } catch {
    // ignore read error
  }

  if (!memoryStore) {
    memoryStore = clone(DEFAULT_CONFIG);
    await saveConfig(memoryStore);
  }
  return clone(memoryStore);
}

export async function saveConfig(nextConfig) {
  const normalized = mergeWithDefaults(nextConfig);
  const creds = getRedisCredentials();
  if (creds) {
    await redisFetch(creds, ["SET", CONFIG_KEY, JSON.stringify(normalized)]);
    return normalized;
  }

  memoryStore = clone(normalized);
  try {
    const dir = path.dirname(LOCAL_DB_PATH);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(LOCAL_DB_PATH, JSON.stringify(normalized, null, 2), "utf8");
  } catch {
    // Vercel serverless filesystem is read-only when Redis isn't set; memoryStore remains active
  }
  return clone(normalized);
}

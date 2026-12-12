import crypto from "node:crypto";

const EPHEMERAL_FALLBACK = crypto.randomBytes(32).toString("hex");

function getSigningSecret() {
  return (
    process.env.AUTH_SECRET ||
    process.env.UPSTASH_REDIS_REST_TOKEN ||
    process.env.KV_REST_API_TOKEN ||
    EPHEMERAL_FALLBACK
  );
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(String(password), salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(candidate, authRecord) {
  if (!authRecord || typeof candidate !== "string") return false;

  if (typeof authRecord.passwordHash === "string" && authRecord.passwordHash.startsWith("scrypt$")) {
    const parts = authRecord.passwordHash.split("$");
    if (parts.length !== 3) return false;
    const [, salt, storedHex] = parts;
    const candidateBuf = crypto.scryptSync(candidate, salt, 64);
    const storedBuf = Buffer.from(storedHex, "hex");
    if (candidateBuf.length !== storedBuf.length) return false;
    return crypto.timingSafeEqual(candidateBuf, storedBuf);
  }

  if (typeof authRecord.password === "string") {
    const a = crypto.createHash("sha256").update(candidate).digest();
    const b = crypto.createHash("sha256").update(authRecord.password).digest();
    return crypto.timingSafeEqual(a, b);
  }

  return false;
}

export function signSessionToken(username, ttlMs = 7 * 24 * 60 * 60 * 1000) {
  const payload = {
    u: String(username),
    exp: Date.now() + ttlMs
  };
  const encoded = Buffer.from(JSON.stringify(payload), "utf8").toString("base64url");
  const sig = crypto.createHmac("sha256", getSigningSecret()).update(encoded).digest("base64url");
  return `${encoded}.${sig}`;
}

export function verifySessionToken(token) {
  if (!token || typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [encoded, sig] = parts;
  const expectedSig = crypto.createHmac("sha256", getSigningSecret()).update(encoded).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return null;
  }
  try {
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    if (!payload || typeof payload.u !== "string" || typeof payload.exp !== "number") return null;
    if (Date.now() > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

export function extractBearerToken(req) {
  const header = req.headers?.authorization || req.headers?.Authorization || "";
  if (typeof header !== "string") return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

export function isRequestAuthorized(req, config) {
  const token = extractBearerToken(req);
  const payload = verifySessionToken(token);
  if (!payload) return null;
  const currentUsername = config?.auth?.username || "admin";
  if (payload.u !== currentUsername) return null;
  return payload;
}

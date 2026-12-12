import crypto from "node:crypto";

const EPHEMERAL_FALLBACK = crypto.randomBytes(32).toString("hex");
export const SESSION_COOKIE_NAME = "valhalla_session";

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

export function generateSessionId() {
  return crypto.randomBytes(24).toString("hex");
}

export function signSessionToken(
  { sid, uid, username, role },
  ttlMs = 7 * 24 * 60 * 60 * 1000
) {
  const payload = {
    sid: String(sid || generateSessionId()),
    uid: String(uid || "admin"),
    u: String(username),
    role: role === "admin" ? "admin" : "member",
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

export function parseCookies(req) {
  const header = req.headers?.cookie || "";
  const map = {};
  if (!header || typeof header !== "string") return map;
  for (const part of header.split(";")) {
    const eqIdx = part.indexOf("=");
    if (eqIdx === -1) continue;
    const key = part.slice(0, eqIdx).trim();
    const val = part.slice(eqIdx + 1).trim();
    if (key) {
      try {
        map[key] = decodeURIComponent(val);
      } catch {
        map[key] = val;
      }
    }
  }
  return map;
}

export function isHttpsRequest(req) {
  const proto = String(req.headers?.["x-forwarded-proto"] || "").toLowerCase();
  if (proto.includes("https")) return true;
  if (req.secure) return true;
  return false;
}

export function appendSetCookieHeader(res, cookieStr) {
  const existing = res.getHeader?.("Set-Cookie");
  if (!existing) {
    res.setHeader("Set-Cookie", cookieStr);
  } else if (Array.isArray(existing)) {
    res.setHeader("Set-Cookie", [...existing, cookieStr]);
  } else {
    res.setHeader("Set-Cookie", [String(existing), cookieStr]);
  }
}

export function setSessionCookie(req, res, token, rememberMe = false) {
  const https = isHttpsRequest(req);
  const attrs = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    "Path=/",
    "HttpOnly"
  ];
  if (rememberMe) {
    attrs.push(`Max-Age=${30 * 24 * 60 * 60}`);
  }
  if (https) {
    attrs.push("Secure", "SameSite=None", "Partitioned");
  } else {
    attrs.push("SameSite=Lax");
  }
  appendSetCookieHeader(res, attrs.join("; "));
}

export function clearSessionCookie(req, res) {
  const https = isHttpsRequest(req);
  const attrs = [
    `${SESSION_COOKIE_NAME}=`,
    "Path=/",
    "HttpOnly",
    "Max-Age=0"
  ];
  if (https) {
    attrs.push("Secure", "SameSite=None", "Partitioned");
  } else {
    attrs.push("SameSite=Lax");
  }
  appendSetCookieHeader(res, attrs.join("; "));
}

export function extractAuthToken(req) {
  const header = req.headers?.authorization || req.headers?.Authorization || "";
  if (typeof header === "string") {
    const match = header.match(/^Bearer\s+(.+)$/i);
    if (match && match[1].trim()) {
      return { token: match[1].trim(), source: "bearer" };
    }
  }
  const cookies = parseCookies(req);
  if (cookies[SESSION_COOKIE_NAME]) {
    return { token: cookies[SESSION_COOKIE_NAME], source: "cookie" };
  }
  return { token: null, source: null };
}

export function isMutationOriginSafe(req) {
  const origin = req.headers?.origin;
  if (!origin) return true;
  const host = req.headers?.["x-forwarded-host"] || req.headers?.host;
  if (!host) return true;
  try {
    const originHost = new URL(origin).host;
    return originHost === host || req.headers?.["x-requested-with"] === "XMLHttpRequest";
  } catch {
    return false;
  }
}

export function findUserByIdentifier(config, identifier) {
  const clean = String(identifier || "").trim().toLowerCase();
  if (!clean) return null;
  const users = Array.isArray(config?.users) ? config.users : [];
  return (
    users.find(
      (u) =>
        u &&
        u.enabled !== false &&
        (String(u.username || "").trim().toLowerCase() === clean ||
          String(u.email || "").trim().toLowerCase() === clean)
    ) || null
  );
}

export function isRequestAuthorized(req, config) {
  const { token, source } = extractAuthToken(req);
  if (!token) return null;

  if (source === "cookie" && ["POST", "PUT", "PATCH", "DELETE"].includes(req.method || "")) {
    if (!isMutationOriginSafe(req)) return null;
  }

  const payload = verifySessionToken(token);
  if (!payload) return null;

  const users = Array.isArray(config?.users) ? config.users : [];
  const matchedUser = users.find(
    (u) =>
      u &&
      u.enabled !== false &&
      (u.id === payload.uid || u.username === payload.u)
  );
  if (!matchedUser) return null;

  return {
    payload,
    user: matchedUser,
    source
  };
}

export function generateResetCode() {
  const num = crypto.randomInt(100000, 999999);
  return String(num);
}

export function hashResetCode(code, userId) {
  return crypto
    .createHmac("sha256", getSigningSecret())
    .update(`${userId}:${String(code || "").trim()}`)
    .digest("hex");
}

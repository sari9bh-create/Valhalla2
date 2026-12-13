import crypto from "node:crypto";
import {
  clearSessionCookie,
  findUserByIdentifier,
  generateResetCode,
  generateSessionId,
  hashPassword,
  hashResetCode,
  isRequestAuthorized,
  setSessionCookie,
  signSessionToken,
  verifyPassword
} from "./_lib/auth.js";
import { DEFAULT_CONFIG } from "./_lib/defaultConfig.js";
import {
  dispatchMessageToChannels,
  isValidDiscordWebhookUrl,
  resolveEffectiveCardImages,
  sendDiscordEmbed,
  sendPasswordResetEmail
} from "./_lib/discord.js";
import { computeNextSendAt, drawRandomHeartWinner } from "./_lib/scheduler.js";
import {
  deleteResetRecord,
  deleteSessionRecord,
  getCronPing,
  getResetRecord,
  getStorageMode,
  loadConfig,
  mergeWithDefaults,
  sanitizeConfigForClient,
  saveConfig,
  saveResetRecord,
  saveSessionRecord
} from "./_lib/storage.js";
import { formatTrilingualDiscordBody, hasCompleteTranslations, translateTitleAndText } from "./_lib/translator.js";

function sendJson(res, status, payload) {
  if (typeof res.status === "function" && typeof res.json === "function") {
    return res.status(status).json(payload);
  }
  res.statusCode = status;
  res.setHeader("Content-Type", "application/json; charset=utf-8");
  res.end(JSON.stringify(payload));
}

async function readBody(req) {
  if (req.body && typeof req.body === "object") return req.body;
  if (typeof req.body === "string") {
    try {
      return JSON.parse(req.body);
    } catch {
      return {};
    }
  }
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
  }
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

function protectAdminDefaultImagesForMember(existingConfig, incomingConfig) {
  const safe = { ...incomingConfig };

  // Protect section default images
  const nextSections = {};
  const existingSections = existingConfig.sections || {};
  const incSections = incomingConfig.sections || {};
  for (const key of new Set([...Object.keys(existingSections), ...Object.keys(incSections)])) {
    const oldSec = existingSections[key] || {};
    const newSec = incSections[key] || oldSec;
    nextSections[key] = {
      ...newSec,
      defaultThumbnail: oldSec.defaultThumbnail || "",
      defaultImage: oldSec.defaultImage || "",
      defaultImagesConfirmed: Boolean(oldSec.defaultImagesConfirmed)
    };
  }
  safe.sections = nextSections;

  // Protect message default images
  const protectList = (oldList, newList) => {
    const oldById = new Map((oldList || []).map((m) => [m.id, m]));
    return (newList || []).map((m) => {
      const prev = oldById.get(m.id);
      if (!prev) {
        return {
          ...m,
          defaultThumbnail: "",
          defaultImage: "",
          defaultImagesConfirmed: false
        };
      }
      return {
        ...m,
        defaultThumbnail: prev.defaultThumbnail || "",
        defaultImage: prev.defaultImage || "",
        defaultImagesConfirmed: Boolean(prev.defaultImagesConfirmed)
      };
    });
  };

  safe.weeklyMessages = protectList(existingConfig.weeklyMessages, incomingConfig.weeklyMessages);
  safe.gollionMessages = protectList(existingConfig.gollionMessages, incomingConfig.gollionMessages);

  const oldHeart = existingConfig.allianceHeart || {};
  const newHeart = incomingConfig.allianceHeart || {};
  safe.allianceHeart = {
    ...newHeart,
    defaultThumbnail: oldHeart.defaultThumbnail || "",
    defaultImage: oldHeart.defaultImage || "",
    defaultImagesConfirmed: Boolean(oldHeart.defaultImagesConfirmed)
  };

  return safe;
}

async function ensureMessagesTranslatedAndScheduled(config) {
  const now = new Date();
  const deadlineMs = Date.now() + 2500;
  let remainingTranslations = 2;

  const normalizeItem = (msg, isGollion) => {
    const item = { ...msg };
    if (item.channel === "events" || item.channel === "turbo" || String(item.taskName || "").includes("الزعيم مجموعة")) {
      item.taskType = "individual";
    }
    delete item.offset;
    item.nextSendAt = computeNextSendAt(item, config, now, isGollion) || item.nextSendAt || null;
    return item;
  };

  const processList = async (list, isGollion) => {
    const out = [];
    for (const msg of list || []) {
      const item = normalizeItem(msg, isGollion);
      const complete = hasCompleteTranslations(item);
      const shouldTranslateNow =
        Boolean(item.needsTranslation) &&
        remainingTranslations > 0 &&
        Date.now() < deadlineMs;

      if (shouldTranslateNow) {
        remainingTranslations -= 1;
        try {
          const tr = await translateTitleAndText({
            title: item.taskName,
            text: item.text,
            sourceLang: item.sourceLang
          });
          item.sourceLang = tr.sourceLang;
          item.translations = tr.translations;
          if (hasCompleteTranslations(item)) {
            delete item.needsTranslation;
          }
        } catch {
          // Stop further external translation attempts on this save request if rate-limited/unreachable
          remainingTranslations = 0;
        }
      } else if (complete) {
        delete item.needsTranslation;
      }
      out.push(item);
    }
    return out;
  };

  const weeklyMessages = await processList(config.weeklyMessages, false);
  const gollionMessages = await processList(config.gollionMessages, true);
  return { ...config, weeklyMessages, gollionMessages };
}

export default async function handler(req, res) {
  try {
    const config = await loadConfig();
    const storageMode = getStorageMode();

    if (req.method === "GET") {
      const auth = isRequestAuthorized(req, config);
      if (!auth) {
        const isSessionCheck = String(req.url || "").includes("sessionCheck=1");
        if (isSessionCheck) {
          return sendJson(res, 200, { ok: true, authenticated: false });
        }
        return sendJson(res, 401, { ok: false, error: "يرجى تسجيل الدخول للوصول إلى لوحة التحكم." });
      }
      const token = signSessionToken(
        { sid: auth.payload.sid, uid: auth.user.id, username: auth.user.username, role: auth.user.role },
        30 * 24 * 60 * 60 * 1000
      );
      const cronPing = await getCronPing();
      const cronSecretEnabled = Boolean(String(process.env.CRON_SECRET || "").trim());
      return sendJson(res, 200, {
        ok: true,
        token,
        storageMode,
        cronPing,
        cronSecretEnabled,
        config: sanitizeConfigForClient(config, auth.user)
      });
    }

    if (req.method !== "POST" && req.method !== "PUT") {
      return sendJson(res, 405, { ok: false, error: "طريقة الطلب غير مدعومة." });
    }

    const body = await readBody(req);
    const action = body?.action || "save_config";

    if (action === "login") {
      const identifier = String(body?.identifier || body?.username || "").trim();
      const password = String(body?.password || "");
      const rememberMe = Boolean(body?.rememberMe);

      if (!identifier || !password) {
        return sendJson(res, 400, { ok: false, error: "أدخل اسم المستخدم أو البريد الإلكتروني وكلمة المرور." });
      }

      const matchedUser = findUserByIdentifier(config, identifier);
      if (!matchedUser || !verifyPassword(password, matchedUser)) {
        return sendJson(res, 401, { ok: false, error: "بيانات تسجيل الدخول غير صحيحة." });
      }

      const sid = generateSessionId();
      const ttlMs = rememberMe ? 30 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000;
      const token = signSessionToken(
        { sid, uid: matchedUser.id, username: matchedUser.username, role: matchedUser.role },
        ttlMs
      );

      await saveSessionRecord(
        sid,
        { uid: matchedUser.id, role: matchedUser.role, rememberMe },
        Math.floor(ttlMs / 1000)
      );

      if (rememberMe) {
        setSessionCookie(req, res, token, true);
      } else {
        clearSessionCookie(req, res);
      }

      const cronPing = await getCronPing();
      const cronSecretEnabled = Boolean(String(process.env.CRON_SECRET || "").trim());
      return sendJson(res, 200, {
        ok: true,
        token,
        rememberMe,
        storageMode,
        cronPing,
        cronSecretEnabled,
        config: sanitizeConfigForClient(config, matchedUser)
      });
    }

    if (action === "logout") {
      const auth = isRequestAuthorized(req, config);
      if (auth?.payload?.sid) {
        await deleteSessionRecord(auth.payload.sid);
      }
      clearSessionCookie(req, res);
      return sendJson(res, 200, { ok: true });
    }

    if (action === "request_password_reset") {
      const email = String(body?.email || "").trim().toLowerCase();
      if (!email || !email.includes("@")) {
        return sendJson(res, 400, { ok: false, error: "يرجى إدخال بريد إلكتروني صالح." });
      }
      const user = (config.users || []).find(
        (u) => u && u.enabled !== false && String(u.email || "").trim().toLowerCase() === email
      );
      if (!user) {
        return sendJson(res, 404, {
          ok: false,
          error: "لم يتم العثور على حساب مرتبط بهذا البريد الإلكتروني."
        });
      }

      const code = generateResetCode();
      const codeHash = hashResetCode(code, user.id);
      await saveResetRecord(user.id, { codeHash, attempts: 0 }, 900);

      const emailRes = await sendPasswordResetEmail({
        toEmail: user.email,
        toName: user.name,
        username: user.username,
        code
      });

      if (!emailRes.ok) {
        return sendJson(res, 400, { ok: false, error: emailRes.error });
      }

      return sendJson(res, 200, {
        ok: true,
        message: "تم إرسال رمز التحقق واسم المستخدم إلى بريدك الإلكتروني."
      });
    }

    if (action === "confirm_password_reset") {
      const email = String(body?.email || "").trim().toLowerCase();
      const code = String(body?.code || "").trim();
      const newPassword = String(body?.newPassword || "");

      if (!email || !code || newPassword.length < 3) {
        return sendJson(res, 400, { ok: false, error: "أدخل البريد الإلكتروني ورمز التحقق وكلمة مرور جديدة (3 أحرف على الأقل)." });
      }

      const user = (config.users || []).find(
        (u) => u && u.enabled !== false && String(u.email || "").trim().toLowerCase() === email
      );
      if (!user) {
        return sendJson(res, 404, { ok: false, error: "الحساب غير موجود." });
      }

      const resetRec = await getResetRecord(user.id);
      if (!resetRec || !resetRec.codeHash) {
        return sendJson(res, 400, { ok: false, error: "انتهت صلاحية رمز التحقق أو لم يتم طلبه." });
      }
      if ((resetRec.attempts || 0) >= 5) {
        await deleteResetRecord(user.id);
        return sendJson(res, 429, { ok: false, error: "تم تجاوز عدد المحاولات. اطلب رمزاً جديداً." });
      }

      const candidateHash = hashResetCode(code, user.id);
      const a = Buffer.from(candidateHash, "hex");
      const b = Buffer.from(resetRec.codeHash, "hex");
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        await saveResetRecord(user.id, { ...resetRec, attempts: (resetRec.attempts || 0) + 1 }, 900);
        return sendJson(res, 400, { ok: false, error: "رمز التحقق غير صحيح." });
      }

      const nextUsers = (config.users || []).map((u) =>
        u.id === user.id
          ? { ...u, passwordHash: hashPassword(newPassword), updatedAt: new Date().toISOString() }
          : u
      );
      await saveConfig({ ...config, users: nextUsers });
      await deleteResetRecord(user.id);

      return sendJson(res, 200, {
        ok: true,
        message: "تمت إعادة تعيين كلمة المرور بنجاح. يمكنك تسجيل الدخول الآن."
      });
    }

    // Authenticated endpoints below
    const auth = isRequestAuthorized(req, config);
    if (!auth) {
      return sendJson(res, 401, { ok: false, error: "انتهت الجلسة أو غير مصرح بها. يرجى تسجيل الدخول مجدداً." });
    }
    const currentUser = auth.user;
    const isAdmin = currentUser.role === "admin";

    if (action === "translate") {
      const title = String(body?.title || "");
      const text = String(body?.text || "");
      const sourceLang = body?.sourceLang;
      const result = await translateTitleAndText({ title, text, sourceLang });
      return sendJson(res, 200, { ok: true, ...result });
    }

    if (action === "update_credentials" || action === "update_profile") {
      const currentPassword = String(body?.currentPassword || "");
      const newUsername = String(body?.newUsername || currentUser.username).trim();
      const newEmail = String(body?.newEmail || currentUser.email || "").trim();
      const newName = String(body?.newName || currentUser.name || "").trim();
      const newPassword = String(body?.newPassword || "");

      if (!verifyPassword(currentPassword, currentUser)) {
        return sendJson(res, 403, { ok: false, error: "كلمة المرور الحالية غير صحيحة." });
      }
      if (newUsername.length < 2) {
        return sendJson(res, 400, { ok: false, error: "اسم المستخدم يجب أن يكون حرفين على الأقل." });
      }
      if (!newEmail || !newEmail.includes("@")) {
        return sendJson(res, 400, { ok: false, error: "يرجى إدخال بريد إلكتروني صالح." });
      }
      if (newPassword && newPassword.length < 3) {
        return sendJson(res, 400, { ok: false, error: "كلمة المرور الجديدة يجب أن تكون 3 أحرف على الأقل." });
      }

      // Check uniqueness across other users
      const conflict = (config.users || []).find(
        (u) =>
          u.id !== currentUser.id &&
          (String(u.username || "").toLowerCase() === newUsername.toLowerCase() ||
            String(u.email || "").toLowerCase() === newEmail.toLowerCase())
      );
      if (conflict) {
        return sendJson(res, 409, { ok: false, error: "اسم المستخدم أو البريد الإلكتروني مستخدم بالفعل لحساب آخر." });
      }

      const nextUsers = (config.users || []).map((u) => {
        if (u.id !== currentUser.id) return u;
        const updatedUser = {
          ...u,
          name: newName || newUsername,
          username: newUsername,
          email: newEmail,
          updatedAt: new Date().toISOString()
        };
        if (newPassword) {
          updatedUser.passwordHash = hashPassword(newPassword);
          delete updatedUser.password;
        }
        return updatedUser;
      });

      const saved = await saveConfig({ ...config, users: nextUsers });
      const updatedSelf = saved.users.find((u) => u.id === currentUser.id);
      const token = signSessionToken({
        sid: auth.payload.sid,
        uid: updatedSelf.id,
        username: updatedSelf.username,
        role: updatedSelf.role
      });

      return sendJson(res, 200, {
        ok: true,
        token,
        storageMode,
        config: sanitizeConfigForClient(saved, updatedSelf)
      });
    }

    // Admin-only User Management
    if (action === "create_user") {
      if (!isAdmin) {
        return sendJson(res, 403, { ok: false, error: "صلاحية إنشاء الحسابات مخصصة للـ Admin فقط." });
      }
      const name = String(body?.name || "").trim();
      const username = String(body?.username || "").trim();
      const email = String(body?.email || "").trim().toLowerCase();
      const password = String(body?.password || "");

      if (!name || username.length < 2 || !email.includes("@") || password.length < 3) {
        return sendJson(res, 400, {
          ok: false,
          error: "يرجى إدخال الاسم، اسم المستخدم، البريد الإلكتروني، وكلمة مرور (3 أحرف على الأقل)."
        });
      }

      const conflict = (config.users || []).find(
        (u) =>
          String(u.username || "").toLowerCase() === username.toLowerCase() ||
          String(u.email || "").toLowerCase() === email
      );
      if (conflict) {
        return sendJson(res, 409, { ok: false, error: "اسم المستخدم أو البريد الإلكتروني مسجل مسبقاً." });
      }

      const newUser = {
        id: `usr_${Date.now()}`,
        role: "member",
        name,
        username,
        email,
        passwordHash: hashPassword(password),
        enabled: true,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };

      const saved = await saveConfig({
        ...config,
        users: [...(config.users || []), newUser]
      });
      return sendJson(res, 200, {
        ok: true,
        storageMode,
        config: sanitizeConfigForClient(saved, currentUser)
      });
    }

    if (action === "update_user") {
      if (!isAdmin) {
        return sendJson(res, 403, { ok: false, error: "صلاحية تعديل الأعضاء مخصصة للـ Admin فقط." });
      }
      const targetId = String(body?.userId || "");
      const target = (config.users || []).find((u) => u.id === targetId);
      if (!target) {
        return sendJson(res, 404, { ok: false, error: "المستخدم غير موجود." });
      }

      const name = body?.name !== undefined ? String(body.name).trim() : target.name;
      const username = body?.username !== undefined ? String(body.username).trim() : target.username;
      const email = body?.email !== undefined ? String(body.email).trim().toLowerCase() : target.email;
      const enabled = target.role === "admin" ? true : body?.enabled !== undefined ? Boolean(body.enabled) : target.enabled;
      const password = String(body?.password || "");

      if (!name || username.length < 2 || !email.includes("@")) {
        return sendJson(res, 400, { ok: false, error: "بيانات المستخدم غير مكتملة." });
      }
      if (password && password.length < 3) {
        return sendJson(res, 400, { ok: false, error: "كلمة المرور يجب أن تكون 3 أحرف على الأقل." });
      }

      const conflict = (config.users || []).find(
        (u) =>
          u.id !== targetId &&
          (String(u.username || "").toLowerCase() === username.toLowerCase() ||
            String(u.email || "").toLowerCase() === email)
      );
      if (conflict) {
        return sendJson(res, 409, { ok: false, error: "اسم المستخدم أو البريد الإلكتروني مستخدم لحساب آخر." });
      }

      const nextUsers = (config.users || []).map((u) => {
        if (u.id !== targetId) return u;
        const nextU = {
          ...u,
          name,
          username,
          email,
          enabled,
          updatedAt: new Date().toISOString()
        };
        if (password) {
          nextU.passwordHash = hashPassword(password);
          delete nextU.password;
        }
        return nextU;
      });

      const saved = await saveConfig({ ...config, users: nextUsers });
      return sendJson(res, 200, {
        ok: true,
        storageMode,
        config: sanitizeConfigForClient(saved, currentUser)
      });
    }

    if (action === "delete_user") {
      if (!isAdmin) {
        return sendJson(res, 403, { ok: false, error: "صلاحية حذف الأعضاء مخصصة للـ Admin فقط." });
      }
      const targetId = String(body?.userId || "");
      const target = (config.users || []).find((u) => u.id === targetId);
      if (!target) {
        return sendJson(res, 404, { ok: false, error: "المستخدم غير موجود." });
      }
      if (target.role === "admin" || target.id === currentUser.id) {
        return sendJson(res, 403, { ok: false, error: "حساب الـ Admin محمي ولا يمكن حذفه." });
      }
      const saved = await saveConfig({
        ...config,
        users: (config.users || []).filter((u) => u.id !== targetId)
      });
      return sendJson(res, 200, {
        ok: true,
        storageMode,
        config: sanitizeConfigForClient(saved, currentUser)
      });
    }

    if (action === "save_config") {
      let incoming = body?.config;
      if (!incoming || typeof incoming !== "object") {
        return sendJson(res, 400, { ok: false, error: "بيانات الإعدادات غير صالحة." });
      }

      if (Array.isArray(incoming.channels)) {
        for (const ch of incoming.channels) {
          if (ch?.webhook && String(ch.webhook).trim()) {
            const check = isValidDiscordWebhookUrl(String(ch.webhook).trim());
            if (!check.valid) {
              return sendJson(res, 400, {
                ok: false,
                error: `خطأ في قناة "${ch.name || ch.id}": ${check.reason}`
              });
            }
          }
        }
      }

      // Enforce RBAC: members cannot touch users, auth, or Admin-confirmed base/default card images
      if (!isAdmin) {
        incoming = protectAdminDefaultImagesForMember(config, incoming);
      }

      const candidate = mergeWithDefaults({
        ...config,
        ...incoming,
        auth: config.auth,
        users: config.users,
        sentLog: config.sentLog
      });

      const hydrated = await ensureMessagesTranslatedAndScheduled(candidate);
      const saved = await saveConfig(hydrated);
      return sendJson(res, 200, {
        ok: true,
        storageMode,
        config: sanitizeConfigForClient(saved, currentUser)
      });
    }

    if (action === "reset_defaults") {
      if (!isAdmin) {
        return sendJson(res, 403, { ok: false, error: "استعادة الإعدادات الافتراضية متاحة للـ Admin فقط." });
      }
      const resetConfig = mergeWithDefaults({
        ...DEFAULT_CONFIG,
        auth: config.auth,
        users: config.users
      });
      const saved = await saveConfig(resetConfig);
      return sendJson(res, 200, {
        ok: true,
        storageMode,
        config: sanitizeConfigForClient(saved, currentUser)
      });
    }

    if (action === "test_send") {
      const {
        sectionId,
        taskId,
        title,
        messageTitle,
        text,
        translations,
        color,
        thumbnail,
        image,
        defaultThumbnail,
        defaultImage,
        webhookUrl,
        footerText
      } = body || {};

      if (webhookUrl) {
        const formattedBody = translations
          ? formatTrilingualDiscordBody({ title: messageTitle || title, text, translations })
          : text || "تم إرسال هذه الرسالة التجريبية بنجاح من لوحة إدارة تنبيهات Valhalla.";

        const resDiscord = await sendDiscordEmbed({
          webhookUrl,
          title: title || "اختبار اتصال Discord — Valhalla",
          description: formattedBody,
          color: color ?? 0x5865F2,
          thumbnail: thumbnail || defaultThumbnail || "",
          image: image || defaultImage || "",
          footerText: footerText || "اختبار قناة Discord"
        });
        return sendJson(res, resDiscord.ok ? 200 : 400, {
          ok: resDiscord.ok,
          error: resDiscord.error,
          results: [resDiscord]
        });
      }

      if (!sectionId || !text) {
        return sendJson(res, 400, { ok: false, error: "يرجى تحديد القسم ونص الرسالة للاختبار." });
      }

      let resolvedTr = translations;
      if (!hasCompleteTranslations({ translations: resolvedTr })) {
        try {
          const tr = await translateTitleAndText({ title: messageTitle || title, text });
          resolvedTr = tr.translations;
        } catch {
          resolvedTr = translations || null;
        }
      }

      const dispatchRes = await dispatchMessageToChannels(config, {
        sectionId,
        taskId: taskId || "",
        title,
        messageTitle,
        text,
        translations: resolvedTr,
        color,
        thumbnail,
        image,
        defaultThumbnail,
        defaultImage,
        footerText
      });

      return sendJson(res, dispatchRes.ok ? 200 : 400, {
        ok: dispatchRes.ok,
        error: dispatchRes.error,
        results: dispatchRes.results
      });
    }

    if (action === "draw_heart") {
      const sendToDiscord = Boolean(body?.sendToDiscord);
      const heart = config.allianceHeart || {};
      const pool = Array.isArray(heart.pool) ? heart.pool : [];
      if (pool.length === 0) {
        return sendJson(res, 400, { ok: false, error: "قائمة أسماء قرعة قلب التحالف فارغة حالياً." });
      }

      const { winner, remainingPool } = drawRandomHeartWinner(pool);
      const heartSection = config.sections?.heart || DEFAULT_CONFIG.sections.heart;

      const baseTr = heart.translations || DEFAULT_CONFIG.allianceHeart.translations;
      const renderedTranslations = {
        ar: {
          title: baseTr.ar?.title || heartSection.title,
          text: String(baseTr.ar?.text || heart.winTemplate || "").replace(/\{name\}/g, winner)
        },
        en: {
          title: baseTr.en?.title || "❤️ Alliance Heart",
          text: String(baseTr.en?.text || heart.winTemplate || "").replace(/\{name\}/g, winner)
        },
        ru: {
          title: baseTr.ru?.title || "❤️ Сердце альянса",
          text: String(baseTr.ru?.text || heart.winTemplate || "").replace(/\{name\}/g, winner)
        }
      };

      const effectiveImgs = resolveEffectiveCardImages(heart, heartSection);
      let sentToDiscordOk = false;
      let discordError = null;

      if (sendToDiscord) {
        const dispatchRes = await dispatchMessageToChannels(config, {
          sectionId: "heart",
          title: heartSection.title || heartSection.name,
          messageTitle: heartSection.title || heartSection.name,
          text: renderedTranslations.ar.text,
          translations: renderedTranslations,
          color: heartSection.color ?? 0xFF4D6D,
          thumbnail: effectiveImgs.thumbnail,
          image: effectiveImgs.image,
          footerText: "قرعة قلب التحالف"
        });
        sentToDiscordOk = dispatchRes.ok;
        if (!dispatchRes.ok) {
          discordError = dispatchRes.error || "فشل إرسال نتيجة القرعة إلى Discord.";
        }
      }

      const winnerRecord = {
        id: `hw_${Date.now()}`,
        name: winner,
        drawnAt: new Date().toISOString(),
        cycleIndex: null,
        manual: true,
        sentToDiscord: sentToDiscordOk
      };

      const nextConfig = {
        ...config,
        allianceHeart: {
          ...heart,
          pool: remainingPool,
          winners: [winnerRecord, ...(Array.isArray(heart.winners) ? heart.winners : [])].slice(0, 100),
          emptyCycleStartedAt: remainingPool.length === 0 ? new Date().toISOString() : null
        }
      };

      const saved = await saveConfig(nextConfig);
      return sendJson(res, 200, {
        ok: true,
        winner: winnerRecord,
        sentToDiscord: sentToDiscordOk,
        discordError,
        storageMode,
        config: sanitizeConfigForClient(saved, currentUser)
      });
    }

    return sendJson(res, 400, { ok: false, error: `إجراء غير معروف: ${action}` });
  } catch (err) {
    return sendJson(res, 500, {
      ok: false,
      error: `خطأ في الخادم: ${err instanceof Error ? err.message : String(err)}`
    });
  }
}

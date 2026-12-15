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
  sendHeartEmptyAlertToChannel,
  sendPasswordResetEmail
} from "./_lib/discord.js";
import {
  computeNextSendAt,
  drawRandomHeartWinner,
  enforcePoolWinnerLockOnSave,
  recordHeartDrawTransition,
  resolveHeartEmptyAlertTranslations,
  resolveHeartWinTranslations
} from "./_lib/scheduler.js";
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
import {
  appendAuditLogEntry,
  canChooseMemberStyle,
  canCreateSection,
  canInviteUsers,
  canManageSection,
  canManageSupervisors,
  evaluateSectionDeletePermission,
  hasDuplicateMemberName,
  hasFullAccess,
  isPrimaryAdmin,
  isRedHatIdentity,
  isSecondaryAdmin,
  isSiteAdmin,
  normalizeAssignedSections,
  normalizeBadgeDisplay,
  normalizeMemberRank,
  normalizeNameColor,
  normalizePermissions,
  resolveTranslationApiKey,
  summarizeConfigChanges
} from "./_lib/rbac.js";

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

function enforceMemberSectionRbac(existingConfig, incomingConfig, currentUser) {
  const full = hasFullAccess(currentUser);
  const primaryAdmin = isPrimaryAdmin(currentUser);
  const existingSections = existingConfig.sections || {};
  const incSections = incomingConfig.sections || {};

  // Build nextSections preserving existing authorization and createdBy
  const nextSections = {};
  for (const key of Object.keys(incSections)) {
    const oldSec = existingSections[key];
    const newSec = incSections[key];
    if (!oldSec) {
      // Newly created section
      nextSections[key] = {
        ...newSec,
        id: key,
        createdBy: primaryAdmin ? "admin" : currentUser.id,
        translationApiKey: typeof newSec.translationApiKey === "string" ? newSec.translationApiKey : "",
        defaultThumbnail: primaryAdmin ? newSec.defaultThumbnail || "" : "",
        defaultImage: primaryAdmin ? newSec.defaultImage || "" : "",
        defaultImagesConfirmed: primaryAdmin ? Boolean(newSec.defaultImagesConfirmed) : false
      };
      continue;
    }

    if (!full && !canManageSection(currentUser, oldSec, key)) {
      // Unauthorized user cannot edit this section at all
      nextSections[key] = { ...oldSec };
      continue;
    }

    nextSections[key] = {
      ...oldSec,
      ...newSec,
      id: key,
      createdBy: oldSec.createdBy || "admin",
      translationApiKey:
        typeof newSec.translationApiKey === "string"
          ? newSec.translationApiKey
          : oldSec.translationApiKey || "",
      defaultThumbnail: primaryAdmin ? newSec.defaultThumbnail ?? oldSec.defaultThumbnail ?? "" : oldSec.defaultThumbnail || "",
      defaultImage: primaryAdmin ? newSec.defaultImage ?? oldSec.defaultImage ?? "" : oldSec.defaultImage || "",
      defaultImagesConfirmed: primaryAdmin
        ? Boolean(newSec.defaultImagesConfirmed)
        : Boolean(oldSec.defaultImagesConfirmed)
    };
  }

  const canManageTargetSection = (secId) => {
    if (full) return true;
    const secObj = nextSections[secId] || existingSections[secId];
    return canManageSection(currentUser, secObj, secId);
  };

  // Protect messages in unauthorized sections & protect Admin default images for non-primary-admin
  const protectMessageList = (oldList, newList) => {
    const oldArr = Array.isArray(oldList) ? oldList : [];
    const newArr = Array.isArray(newList) ? newList : [];
    const oldById = new Map(oldArr.map((m) => [m.id, m]));

    if (full && primaryAdmin) {
      return newArr;
    }

    const result = [];
    const seenIds = new Set();

    // Keep all old messages in sections this user CANNOT manage untouched
    for (const oldMsg of oldArr) {
      if (!canManageTargetSection(oldMsg.channel)) {
        result.push(oldMsg);
        seenIds.add(oldMsg.id);
      }
    }

    // Accept changes/additions only for sections this user CAN manage
    for (const m of newArr) {
      if (!m || !m.id || seenIds.has(m.id)) continue;
      const prev = oldById.get(m.id);
      const targetChannel = m.channel;
      if (!canManageTargetSection(targetChannel)) {
        continue;
      }
      if (prev && !canManageTargetSection(prev.channel)) {
        continue;
      }
      seenIds.add(m.id);
      if (!primaryAdmin) {
        result.push({
          ...m,
          defaultThumbnail: prev?.defaultThumbnail || "",
          defaultImage: prev?.defaultImage || "",
          defaultImagesConfirmed: Boolean(prev?.defaultImagesConfirmed)
        });
      } else {
        result.push(m);
      }
    }

    return result;
  };

  // Protect channels in unauthorized sections & support optional standalone channels (sectionId === "")
  const oldChannels = Array.isArray(existingConfig.channels) ? existingConfig.channels : [];
  const newChannels = Array.isArray(incomingConfig.channels) ? incomingConfig.channels : [];
  const normalizeCh = (ch, fallbackOwner) =>
    !ch?.sectionId
      ? { ...ch, sectionId: "", taskId: "", createdBy: ch.createdBy || fallbackOwner }
      : { ...ch, createdBy: ch.createdBy || fallbackOwner };

  let nextChannels;
  if (full) {
    nextChannels = newChannels.map((ch) => normalizeCh(ch, primaryAdmin ? "admin" : currentUser.id));
  } else {
    const canManageOldCh = (ch) =>
      !ch?.sectionId
        ? Boolean(ch?.createdBy) && ch.createdBy === currentUser.id
        : canManageTargetSection(ch.sectionId);
    const canManageNewCh = (ch) =>
      !ch?.sectionId
        ? !ch?.createdBy || ch.createdBy === currentUser.id
        : canManageTargetSection(ch.sectionId);

    nextChannels = [
      ...oldChannels.filter((ch) => !canManageOldCh(ch)),
      ...newChannels
        .filter((ch) => canManageNewCh(ch))
        .map((ch) => normalizeCh(ch, currentUser.id))
    ];
  }

  // Protect allianceHeart & enforce winner re-add lock until pool empties
  const siteAdmin = isSiteAdmin(currentUser);
  const oldHeart = existingConfig.allianceHeart || {};
  const newHeart = incomingConfig.allianceHeart || oldHeart;
  let nextHeart;
  if (!canManageTargetSection("heart")) {
    nextHeart = oldHeart;
  } else {
    const oldPool = Array.isArray(oldHeart.pool) ? oldHeart.pool : [];
    const oldCycleWinners = Array.isArray(oldHeart.cycleWinners) ? oldHeart.cycleWinners : [];
    const incomingResetByAdmin =
      (siteAdmin || full) &&
      Array.isArray(newHeart.winners) &&
      newHeart.winners.length === 0 &&
      Array.isArray(newHeart.cycleWinners) &&
      newHeart.cycleWinners.length === 0;

    const lockedPool = incomingResetByAdmin
      ? Array.isArray(newHeart.pool)
        ? newHeart.pool
        : []
      : enforcePoolWinnerLockOnSave(newHeart.pool, oldPool, oldCycleWinners);

    const nextCycleWinners =
      incomingResetByAdmin || lockedPool.length === 0 ? [] : oldCycleWinners;

    nextHeart = {
      ...newHeart,
      pool: lockedPool,
      winners: siteAdmin || full ? newHeart.winners : oldHeart.winners || [],
      cycleWinners: nextCycleWinners,
      emptyAlertChannelId:
        siteAdmin || full ? newHeart.emptyAlertChannelId ?? "" : oldHeart.emptyAlertChannelId || "",
      defaultThumbnail: primaryAdmin ? newHeart.defaultThumbnail ?? oldHeart.defaultThumbnail ?? "" : oldHeart.defaultThumbnail || "",
      defaultImage: primaryAdmin ? newHeart.defaultImage ?? oldHeart.defaultImage ?? "" : oldHeart.defaultImage || "",
      defaultImagesConfirmed: primaryAdmin
        ? Boolean(newHeart.defaultImagesConfirmed)
        : Boolean(oldHeart.defaultImagesConfirmed)
    };
  }

  const canChangeAnchor =
    full || canManageTargetSection("gollion") || canManageTargetSection("heart");

  return {
    ...incomingConfig,
    siteTranslationApiKey: siteAdmin
      ? typeof incomingConfig.siteTranslationApiKey === "string"
        ? incomingConfig.siteTranslationApiKey.trim()
        : existingConfig.siteTranslationApiKey || ""
      : existingConfig.siteTranslationApiKey || "",
    gollionAnchorDate: canChangeAnchor
      ? incomingConfig.gollionAnchorDate || existingConfig.gollionAnchorDate
      : existingConfig.gollionAnchorDate,
    sections: nextSections,
    channels: nextChannels,
    weeklyMessages: protectMessageList(existingConfig.weeklyMessages, incomingConfig.weeklyMessages),
    gollionMessages: protectMessageList(existingConfig.gollionMessages, incomingConfig.gollionMessages),
    allianceHeart: nextHeart,
    auditLog: existingConfig.auditLog || [],
    siteSnapshot: existingConfig.siteSnapshot || null
  };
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
          const apiKey = resolveTranslationApiKey(config, item.channel);
          const tr = await translateTitleAndText({
            title: item.taskName,
            text: item.text,
            sourceLang: item.sourceLang,
            apiKey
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

  let nextHeart = config.allianceHeart;
  if (nextHeart && (nextHeart.needsTranslation || nextHeart.emptyAlertNeedsTranslation) && Date.now() < deadlineMs) {
    const heartApiKey = resolveTranslationApiKey(config, "heart");
    const heartTitle = config.sections?.heart?.title || config.sections?.heart?.name || "❤️ قلب التحالف";
    if (nextHeart.needsTranslation && nextHeart.winTemplate) {
      try {
        const tr = await translateTitleAndText({
          title: heartTitle,
          text: nextHeart.winTemplate,
          sourceLang: nextHeart.sourceLang,
          apiKey: heartApiKey
        });
        nextHeart = {
          ...nextHeart,
          sourceLang: tr.sourceLang,
          translations: tr.translations,
          needsTranslation: false
        };
      } catch {
        // ignore rate limit and retry on next save/draw
      }
    }
    if (nextHeart.emptyAlertNeedsTranslation && nextHeart.emptyAlertTemplate && Date.now() < deadlineMs) {
      try {
        const trAlert = await translateTitleAndText({
          title: nextHeart.emptyAlertTitle || "⚠️ تنبيه انتهاء أسماء قرعة «قلب التحالف»",
          text: nextHeart.emptyAlertTemplate,
          sourceLang: nextHeart.emptyAlertSourceLang,
          apiKey: heartApiKey
        });
        nextHeart = {
          ...nextHeart,
          emptyAlertSourceLang: trAlert.sourceLang,
          emptyAlertTranslations: trAlert.translations,
          emptyAlertNeedsTranslation: false
        };
      } catch {
        // ignore rate limit and retry on next save/draw
      }
    }
  }

  return { ...config, weeklyMessages, gollionMessages, allianceHeart: nextHeart };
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

      const updatedWithLoginAudit = await saveConfig({
        ...config,
        auditLog: appendAuditLogEntry(config.auditLog, {
          actor: matchedUser,
          action: "login",
          details: `تسجيل دخول ناجح (${matchedUser.role === "admin" ? "المدير الأساسي" : matchedUser.role === "secondary_admin" ? "الأدمن الثاني" : "مشرف/عضو"})`
        })
      });

      const cronPing = await getCronPing();
      const cronSecretEnabled = Boolean(String(process.env.CRON_SECRET || "").trim());
      return sendJson(res, 200, {
        ok: true,
        token,
        rememberMe,
        storageMode,
        cronPing,
        cronSecretEnabled,
        config: sanitizeConfigForClient(updatedWithLoginAudit, matchedUser)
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
    const isAdmin = isPrimaryAdmin(currentUser);
    const isSiteAdm = isSiteAdmin(currentUser);
    const hasFull = hasFullAccess(currentUser);
    const canStyleMembers = canChooseMemberStyle(currentUser);

    if (action === "translate") {
      const title = String(body?.title || "");
      const text = String(body?.text || "");
      const sourceLang = body?.sourceLang;
      const sectionId = String(body?.sectionId || "");
      const apiKey = resolveTranslationApiKey(config, sectionId);
      const result = await translateTitleAndText({ title, text, sourceLang, apiKey });
      return sendJson(res, 200, { ok: true, ...result });
    }

    if (action === "update_credentials" || action === "update_profile") {
      const currentPassword = String(body?.currentPassword || "");
      const newUsername = String(body?.newUsername || currentUser.username).trim();
      const newEmail =
        body?.newEmail !== undefined
          ? String(body.newEmail || "").trim().toLowerCase()
          : String(currentUser.email || "").trim().toLowerCase();
      const newName = String(body?.newName || currentUser.name || "").trim();
      const newTitle =
        canStyleMembers && body?.newTitle !== undefined
          ? String(body.newTitle).trim()
          : currentUser.title || "";
      const newTitleColor =
        canStyleMembers && body?.newTitleColor !== undefined
          ? normalizeNameColor(body.newTitleColor)
          : normalizeNameColor(currentUser.titleColor);
      const newNameColor =
        canStyleMembers && body?.newNameColor !== undefined
          ? normalizeNameColor(body.newNameColor)
          : normalizeNameColor(currentUser.nameColor);
      const newAvatar =
        body?.newAvatar !== undefined ? String(body.newAvatar).trim() : currentUser.avatar || "";
      const newRank =
        currentUser.role === "admin"
          ? "shield"
          : canStyleMembers && body?.newRank !== undefined
          ? normalizeMemberRank(body.newRank, currentUser.role, currentUser.permissions, currentUser.assignedSections)
          : normalizeMemberRank(currentUser.rank, currentUser.role, currentUser.permissions, currentUser.assignedSections);
      const newPassword = String(body?.newPassword || "");

      if (!verifyPassword(currentPassword, currentUser)) {
        return sendJson(res, 403, { ok: false, error: "كلمة المرور الحالية غير صحيحة." });
      }
      if (!newName) {
        return sendJson(res, 400, { ok: false, error: "يرجى إدخال الاسم الظاهر." });
      }
      if (newUsername.length < 2) {
        return sendJson(res, 400, { ok: false, error: "اسم المستخدم يجب أن يكون حرفين على الأقل." });
      }
      if (newEmail && !newEmail.includes("@")) {
        return sendJson(res, 400, { ok: false, error: "يرجى إدخال بريد إلكتروني صالح أو تركه فارغاً." });
      }
      if (newPassword && newPassword.length < 3) {
        return sendJson(res, 400, { ok: false, error: "كلمة المرور الجديدة يجب أن تكون 3 أحرف على الأقل." });
      }
      if (newAvatar.length > 350_000) {
        return sendJson(res, 400, { ok: false, error: "حجم الصورة الرمزية كبير جداً." });
      }

      if (hasDuplicateMemberName(config.users, newName, currentUser.id)) {
        return sendJson(res, 409, {
          ok: false,
          error: "هذا الاسم مستخدم بالفعل لعضو آخر؛ يجب أن يتميز كل عضو باسم مختلف."
        });
      }

      const conflict = (config.users || []).find(
        (u) =>
          u.id !== currentUser.id &&
          (String(u.username || "").toLowerCase() === newUsername.toLowerCase() ||
            (newEmail !== "" && String(u.email || "").toLowerCase() === newEmail))
      );
      if (conflict) {
        return sendJson(res, 409, { ok: false, error: "اسم المستخدم أو البريد الإلكتروني مستخدم بالفعل لحساب آخر." });
      }

      const nextUsers = (config.users || []).map((u) => {
        if (u.id !== currentUser.id) return u;
        const updatedUser = {
          ...u,
          name: newName,
          title: newTitle,
          titleColor: newTitleColor,
          nameColor: newNameColor,
          avatar: newAvatar,
          rank: newRank,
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

      const saved = await saveConfig({
        ...config,
        users: nextUsers,
        auditLog: appendAuditLogEntry(config.auditLog, {
          actor: currentUser,
          action: "update_profile",
          details: `تحديث الملف الشخصي (${newName}${newPassword ? " + تغيير كلمة المرور" : ""})`
        })
      });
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

    // Create Member / Invite (Primary Admin, Full Access, or Supervisor with canInviteUsers)
    if (action === "create_user") {
      if (!canInviteUsers(currentUser)) {
        return sendJson(res, 403, { ok: false, error: "ليس لديك صلاحية دعوة أو إنشاء أعضاء جدد." });
      }
      const name = String(body?.name || "").trim();
      const title = canStyleMembers && body?.title !== undefined ? String(body.title).trim() : "";
      const titleColor = canStyleMembers ? normalizeNameColor(body?.titleColor) : "";
      const username = String(body?.username || "").trim();
      const email = String(body?.email || "").trim().toLowerCase();
      const password = String(body?.password || "");
      const avatar = String(body?.avatar || "").trim();

      if (!name || username.length < 2 || password.length < 3) {
        return sendJson(res, 400, {
          ok: false,
          error: "يرجى إدخال الاسم، اسم المستخدم، وكلمة مرور (3 أحرف على الأقل)."
        });
      }
      if (email && !email.includes("@")) {
        return sendJson(res, 400, {
          ok: false,
          error: "البريد الإلكتروني غير صالح (أو اتركه فارغاً)."
        });
      }
      if (avatar.length > 350_000) {
        return sendJson(res, 400, { ok: false, error: "حجم الصورة الرمزية كبير جداً." });
      }
      if (hasDuplicateMemberName(config.users, name)) {
        return sendJson(res, 409, {
          ok: false,
          error: "هذا الاسم مستخدم بالفعل لعضو آخر؛ يجب أن يتميز كل عضو باسم فريد."
        });
      }

      const conflict = (config.users || []).find(
        (u) =>
          String(u.username || "").toLowerCase() === username.toLowerCase() ||
          (email !== "" && String(u.email || "").toLowerCase() === email)
      );
      if (conflict) {
        return sendJson(res, 409, { ok: false, error: "اسم المستخدم أو البريد الإلكتروني مسجل مسبقاً." });
      }

      // CRITICAL ZERO-PERMISSION INVITE RULE:
      // Any member invited/created by a non-site-admin supervisor starts with ZERO sections and ZERO permissions
      // until explicitly granted access by Primary Admin or Secondary Admin!
      const requestedRole =
        isAdmin && body?.role === "secondary_admin"
          ? "secondary_admin"
          : isRedHatIdentity({ name, username })
          ? "secondary_admin"
          : "member";
      const grantedSections = isSiteAdm ? normalizeAssignedSections(body?.assignedSections) : [];
      const grantedPermissions = isSiteAdm
        ? normalizePermissions(body?.permissions, requestedRole)
        : normalizePermissions({}, "member");
      const rank = canStyleMembers
        ? normalizeMemberRank(body?.rank, requestedRole, grantedPermissions, grantedSections)
        : normalizeMemberRank(undefined, requestedRole, grantedPermissions, grantedSections);
      const nameColor = canStyleMembers ? normalizeNameColor(body?.nameColor) : "";
      const badgeDisplay = canStyleMembers
        ? normalizeBadgeDisplay(body?.badgeDisplay)
        : normalizeBadgeDisplay();

      const newUser = {
        id: `usr_${Date.now()}`,
        role: requestedRole,
        name,
        title,
        titleColor,
        username,
        email,
        avatar,
        nameColor,
        badgeDisplay,
        rank,
        assignedSections: grantedSections,
        permissions: grantedPermissions,
        passwordHash: hashPassword(password),
        enabled: true,
        invitedBy: currentUser.id,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      };

      const saved = await saveConfig({
        ...config,
        users: [...(config.users || []), newUser],
        auditLog: appendAuditLogEntry(config.auditLog, {
          actor: currentUser,
          action: "create_user",
          details: `إنشاء حساب «${name}» (@${username}) — الرتبة: ${requestedRole}`
        })
      });
      return sendJson(res, 200, {
        ok: true,
        storageMode,
        config: sanitizeConfigForClient(saved, currentUser)
      });
    }

    if (action === "update_user") {
      const canManageUsers = isSiteAdm || hasFull || canManageSupervisors(currentUser);
      if (!canManageUsers) {
        return sendJson(res, 403, { ok: false, error: "ليس لديك صلاحية تعديل الأعضاء والمشرفين." });
      }
      const targetId = String(body?.userId || "");
      const target = (config.users || []).find((u) => u.id === targetId);
      if (!target) {
        return sendJson(res, 404, { ok: false, error: "المستخدم غير موجود." });
      }
      if (target.role === "admin") {
        return sendJson(res, 403, { ok: false, error: "حساب الـ Admin الأساسي محمي ولا يمكن تعديله من هنا." });
      }
      if (isSecondaryAdmin(target) && !isAdmin && target.id !== currentUser.id) {
        return sendJson(res, 403, { ok: false, error: "حساب الأدمن الثاني محمي ولا يمكن للمشرفين تعديله." });
      }

      const name = body?.name !== undefined ? String(body.name).trim() : target.name;
      const title =
        canStyleMembers && body?.title !== undefined
          ? String(body.title).trim()
          : target.title || "";
      const username = body?.username !== undefined ? String(body.username).trim() : target.username;
      const email =
        body?.email !== undefined ? String(body.email).trim().toLowerCase() : target.email || "";
      const avatar = body?.avatar !== undefined ? String(body.avatar).trim() : target.avatar || "";
      const enabled =
        isSecondaryAdmin(target) && !isAdmin
          ? target.enabled
          : body?.enabled !== undefined
          ? Boolean(body.enabled)
          : target.enabled;
      const password = String(body?.password || "");

      if (!name || username.length < 2) {
        return sendJson(res, 400, { ok: false, error: "بيانات المستخدم غير مكتملة." });
      }
      if (email && !email.includes("@")) {
        return sendJson(res, 400, { ok: false, error: "يرجى إدخال بريد إلكتروني صالح أو تركه فارغاً." });
      }
      if (password && password.length < 3) {
        return sendJson(res, 400, { ok: false, error: "كلمة المرور يجب أن تكون 3 أحرف على الأقل." });
      }
      if (avatar.length > 350_000) {
        return sendJson(res, 400, { ok: false, error: "حجم الصورة الرمزية كبير جداً." });
      }
      if (hasDuplicateMemberName(config.users, name, targetId)) {
        return sendJson(res, 409, {
          ok: false,
          error: "هذا الاسم مستخدم بالفعل لعضو آخر؛ يجب أن يتميز كل عضو باسم مختلف."
        });
      }

      const conflict = (config.users || []).find(
        (u) =>
          u.id !== targetId &&
          (String(u.username || "").toLowerCase() === username.toLowerCase() ||
            (email !== "" && String(u.email || "").toLowerCase() === email))
      );
      if (conflict) {
        return sendJson(res, 409, { ok: false, error: "اسم المستخدم أو البريد الإلكتروني مستخدم لحساب آخر." });
      }

      let nextRole = target.role === "secondary_admin" ? "secondary_admin" : "member";
      let secondaryAdminOptOut = Boolean(target.secondaryAdminOptOut);
      if (isAdmin && (body?.role === "secondary_admin" || body?.role === "member")) {
        nextRole = body.role;
        secondaryAdminOptOut = body.role === "member";
      }

      const nextAssignedSections =
        body?.assignedSections !== undefined
          ? normalizeAssignedSections(body.assignedSections)
          : normalizeAssignedSections(target.assignedSections);

      // Only Primary Admin, Secondary Admin, or Full-Access manager can toggle fullAccess / canManageSupervisors / canInviteUsers / canRunCheck
      const nextPermissions =
        body?.permissions !== undefined && (isSiteAdm || hasFull)
          ? normalizePermissions(body.permissions, nextRole)
          : normalizePermissions(target.permissions, nextRole);
      const nextRank =
        body?.rank !== undefined && canStyleMembers
          ? normalizeMemberRank(body.rank, nextRole, nextPermissions, nextAssignedSections)
          : normalizeMemberRank(target.rank, nextRole, nextPermissions, nextAssignedSections);
      const nextNameColor =
        body?.nameColor !== undefined && canStyleMembers
          ? normalizeNameColor(body.nameColor)
          : normalizeNameColor(target.nameColor);
      const nextTitleColor =
        body?.titleColor !== undefined && canStyleMembers
          ? normalizeNameColor(body.titleColor)
          : normalizeNameColor(target.titleColor);
      const nextBadgeDisplay =
        body?.badgeDisplay !== undefined && canStyleMembers
          ? normalizeBadgeDisplay(body.badgeDisplay)
          : normalizeBadgeDisplay(target.badgeDisplay);

      const nextUsers = (config.users || []).map((u) => {
        if (u.id !== targetId) return u;
        const nextU = {
          ...u,
          role: nextRole,
          secondaryAdminOptOut,
          name,
          title,
          titleColor: nextTitleColor,
          username,
          email,
          avatar,
          nameColor: nextNameColor,
          badgeDisplay: nextBadgeDisplay,
          rank: nextRank,
          assignedSections: nextAssignedSections,
          permissions: nextPermissions,
          enabled,
          updatedAt: new Date().toISOString()
        };
        if (password) {
          nextU.passwordHash = hashPassword(password);
          delete nextU.password;
        }
        return nextU;
      });

      const saved = await saveConfig({
        ...config,
        users: nextUsers,
        auditLog: appendAuditLogEntry(config.auditLog, {
          actor: currentUser,
          action: "update_user",
          details: `تعديل بيانات/صلاحيات «${name}» (@${username})${nextAssignedSections.length > 0 ? ` · أقسام: ${nextAssignedSections.length}` : ""}`
        })
      });
      return sendJson(res, 200, {
        ok: true,
        storageMode,
        config: sanitizeConfigForClient(saved, currentUser)
      });
    }

    if (action === "delete_user") {
      if (!isSiteAdm && !hasFull) {
        return sendJson(res, 403, { ok: false, error: "صلاحية حذف الأعضاء مخصصة للمدير أو ذوي الصلاحيات الكاملة فقط." });
      }
      const targetId = String(body?.userId || "");
      const target = (config.users || []).find((u) => u.id === targetId);
      if (!target) {
        return sendJson(res, 404, { ok: false, error: "المستخدم غير موجود." });
      }
      if (target.role === "admin" || target.id === currentUser.id) {
        return sendJson(res, 403, { ok: false, error: "حساب الـ Admin الأساسي محمي ولا يمكن حذفه." });
      }
      if (isSecondaryAdmin(target) && !isAdmin) {
        return sendJson(res, 403, { ok: false, error: "حساب الأدمن الثاني محمي ولا يمكن حذفه." });
      }
      const saved = await saveConfig({
        ...config,
        users: (config.users || []).filter((u) => u.id !== targetId),
        auditLog: appendAuditLogEntry(config.auditLog, {
          actor: currentUser,
          action: "delete_user",
          details: `حذف حساب العضو «${target.name}» (@${target.username})`
        })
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

      // Check section deletions strictly before accepting config
      const existingSectionKeys = Object.keys(config.sections || {});
      const incomingSectionsObj = incoming.sections && typeof incoming.sections === "object" ? incoming.sections : config.sections;
      const deletedSectionIds = existingSectionKeys.filter((k) => !(k in incomingSectionsObj));

      for (const delId of deletedSectionIds) {
        const verdict = evaluateSectionDeletePermission(currentUser, config.sections[delId], config);
        if (!verdict.allowed) {
          return sendJson(res, 403, {
            ok: false,
            error: verdict.reason || "لا تملك صلاحية حذف هذا القسم."
          });
        }
      }

      const newlyAddedKeys = Object.keys(incomingSectionsObj).filter(
        (k) => !(k in (config.sections || {}))
      );
      if (newlyAddedKeys.length > 0 && !canCreateSection(currentUser)) {
        return sendJson(res, 403, {
          ok: false,
          error: "لا تملك صلاحية إنشاء أقسام جديدة حالياً؛ بانتظار منحك الصلاحية من المدير (Admin)."
        });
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

      incoming = enforceMemberSectionRbac(config, incoming, currentUser);

      // Cascade delete any messages, channels, and user section assignments for approved deleted sections
      let nextUsers = [...(config.users || [])];
      if (deletedSectionIds.length > 0) {
        const deletedSet = new Set(deletedSectionIds);
        incoming.weeklyMessages = (incoming.weeklyMessages || []).filter((m) => !deletedSet.has(m.channel));
        incoming.gollionMessages = (incoming.gollionMessages || []).filter((m) => !deletedSet.has(m.channel));
        incoming.channels = (incoming.channels || []).filter((ch) => !deletedSet.has(ch.sectionId));
        nextUsers = nextUsers.map((u) => ({
          ...u,
          assignedSections: normalizeAssignedSections(u.assignedSections).filter((sid) => !deletedSet.has(sid))
        }));
      }

      // Auto-register any newly created section into creator's assignedSections if not fullAccess
      const newlyCreatedSectionIds = Object.keys(incoming.sections || {}).filter(
        (k) => !(k in (config.sections || {}))
      );
      if (newlyCreatedSectionIds.length > 0 && !hasFull) {
        nextUsers = nextUsers.map((u) =>
          u.id === currentUser.id
            ? {
                ...u,
                assignedSections: normalizeAssignedSections([
                  ...(u.assignedSections || []),
                  ...newlyCreatedSectionIds
                ])
              }
            : u
        );
      }

      const candidate = mergeWithDefaults({
        ...config,
        ...incoming,
        auth: config.auth,
        users: nextUsers,
        sentLog: config.sentLog
      });

      const hydrated = await ensureMessagesTranslatedAndScheduled(candidate);
      const changeSummary = summarizeConfigChanges(config, hydrated);
      const saved = await saveConfig({
        ...hydrated,
        auditLog: appendAuditLogEntry(config.auditLog, {
          actor: currentUser,
          action: "save_config",
          details: changeSummary
        }),
        siteSnapshot: config.siteSnapshot || null
      });
      const refreshedCurrent = saved.users.find((u) => u.id === currentUser.id) || currentUser;
      return sendJson(res, 200, {
        ok: true,
        storageMode,
        config: sanitizeConfigForClient(saved, refreshedCurrent)
      });
    }

    if (action === "save_site_snapshot") {
      if (!isAdmin) {
        return sendJson(res, 403, { ok: false, error: "هذا الإجراء مخصص للـ Admin الأساسي فقط." });
      }
      const snapshotPayload = {
        savedAt: new Date().toISOString(),
        savedBy: currentUser.name || currentUser.username,
        data: {
          siteTranslationApiKey: config.siteTranslationApiKey || "",
          gollionAnchorDate: config.gollionAnchorDate,
          webhooks: config.webhooks,
          sections: config.sections,
          channels: config.channels,
          allianceHeart: config.allianceHeart,
          gollionMessages: config.gollionMessages,
          weeklyMessages: config.weeklyMessages,
          users: (config.users || []).filter((u) => u.role !== "admin")
        }
      };
      const saved = await saveConfig({
        ...config,
        siteSnapshot: snapshotPayload,
        auditLog: appendAuditLogEntry(config.auditLog, {
          actor: currentUser,
          action: "save_site_snapshot",
          details: "حفظ لقطة احتياطية سرية للوضع الحالي للموقع"
        })
      });
      return sendJson(res, 200, {
        ok: true,
        storageMode,
        config: sanitizeConfigForClient(saved, currentUser)
      });
    }

    if (action === "restore_site_snapshot") {
      if (!isAdmin) {
        return sendJson(res, 403, { ok: false, error: "استعادة بيانات الموقع متاحة للـ Admin الأساسي فقط." });
      }
      const snap = config.siteSnapshot?.data;
      const primaryAdminRecords = (config.users || []).filter((u) => u.role === "admin");
      const restoredBase = snap
        ? {
            ...config,
            siteTranslationApiKey: snap.siteTranslationApiKey ?? config.siteTranslationApiKey,
            gollionAnchorDate: snap.gollionAnchorDate || DEFAULT_CONFIG.gollionAnchorDate,
            webhooks: snap.webhooks || DEFAULT_CONFIG.webhooks,
            sections: snap.sections || DEFAULT_CONFIG.sections,
            channels: snap.channels || DEFAULT_CONFIG.channels,
            allianceHeart: snap.allianceHeart || DEFAULT_CONFIG.allianceHeart,
            gollionMessages: snap.gollionMessages || DEFAULT_CONFIG.gollionMessages,
            weeklyMessages: snap.weeklyMessages || DEFAULT_CONFIG.weeklyMessages,
            users: [
              ...primaryAdminRecords,
              ...(Array.isArray(snap.users) ? snap.users.filter((u) => u.role !== "admin") : [])
            ]
          }
        : {
            ...DEFAULT_CONFIG,
            auth: config.auth,
            users: config.users,
            siteSnapshot: config.siteSnapshot || null
          };

      const saved = await saveConfig(
        mergeWithDefaults({
          ...restoredBase,
          auditLog: appendAuditLogEntry(config.auditLog, {
            actor: currentUser,
            action: "restore_site_snapshot",
            details: snap
              ? `استعادة بيانات الموقع كما هي من لقطة (${config.siteSnapshot.savedAt})`
              : "استعادة بيانات الموقع الأساسية كما هي"
          }),
          siteSnapshot: config.siteSnapshot || null
        })
      );
      return sendJson(res, 200, {
        ok: true,
        storageMode,
        config: sanitizeConfigForClient(saved, currentUser)
      });
    }

    if (action === "clear_audit_log") {
      if (!isAdmin) {
        return sendJson(res, 403, { ok: false, error: "هذا السجل مخصص للـ Admin الأساسي فقط." });
      }
      const saved = await saveConfig({
        ...config,
        auditLog: appendAuditLogEntry([], {
          actor: currentUser,
          action: "clear_audit_log",
          details: "تصفير السجل الخفي للنشاطات"
        })
      });
      return sendJson(res, 200, {
        ok: true,
        storageMode,
        config: sanitizeConfigForClient(saved, currentUser)
      });
    }

    if (action === "reset_defaults") {
      if (!isAdmin) {
        return sendJson(res, 403, { ok: false, error: "استعادة الإعدادات الافتراضية متاحة للـ Admin الأساسي فقط." });
      }
      const resetConfig = mergeWithDefaults({
        ...DEFAULT_CONFIG,
        auth: config.auth,
        users: config.users,
        siteSnapshot: config.siteSnapshot || null,
        auditLog: appendAuditLogEntry(config.auditLog, {
          actor: currentUser,
          action: "reset_defaults",
          details: "استعادة الإعدادات الافتراضية للنظام"
        })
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
          const apiKey = resolveTranslationApiKey(config, sectionId);
          const tr = await translateTitleAndText({ title: messageTitle || title, text, apiKey });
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

    if (action === "test_heart_empty_alert") {
      if (!isSiteAdm && !hasFull) {
        return sendJson(res, 403, { ok: false, error: "هذا الاختبار متاح للأدمن أو ذوي الصلاحيات الكاملة فقط." });
      }
      let heart = config.allianceHeart || {};
      const heartSection = config.sections?.heart || DEFAULT_CONFIG.sections.heart;
      if (heart.emptyAlertNeedsTranslation && heart.emptyAlertTemplate) {
        try {
          const apiKey = resolveTranslationApiKey(config, "heart");
          const tr = await translateTitleAndText({
            title: heart.emptyAlertTitle || "⚠️ تنبيه انتهاء أسماء قرعة «قلب التحالف»",
            text: heart.emptyAlertTemplate,
            sourceLang: heart.emptyAlertSourceLang,
            apiKey
          });
          heart = {
            ...heart,
            emptyAlertSourceLang: tr.sourceLang,
            emptyAlertTranslations: tr.translations,
            emptyAlertNeedsTranslation: false
          };
        } catch {
          // fallback to current text
        }
      }
      const alertTranslations = resolveHeartEmptyAlertTranslations(heart);
      const heartImgs = resolveEffectiveCardImages(heart, heartSection);
      const resAlert = await sendHeartEmptyAlertToChannel(config, {
        heart,
        heartSection,
        heartImgs,
        alertTranslations
      });
      return sendJson(res, resAlert.ok ? 200 : 400, {
        ok: resAlert.ok,
        error: resAlert.error,
        channelName: resAlert.channelName || null
      });
    }

    if (action === "draw_heart") {
      const sendToDiscord = Boolean(body?.sendToDiscord);
      let heart = config.allianceHeart || {};
      const pool = Array.isArray(heart.pool) ? heart.pool : [];
      if (pool.length === 0) {
        return sendJson(res, 400, { ok: false, error: "قائمة أسماء قرعة قلب التحالف فارغة حالياً." });
      }

      const { winner } = drawRandomHeartWinner(pool);
      const heartSection = config.sections?.heart || DEFAULT_CONFIG.sections.heart;

      if (heart.needsTranslation && heart.winTemplate) {
        try {
          const apiKey = resolveTranslationApiKey(config, "heart");
          const tr = await translateTitleAndText({
            title: heartSection.title || heartSection.name,
            text: heart.winTemplate,
            sourceLang: heart.sourceLang,
            apiKey
          });
          heart = {
            ...heart,
            sourceLang: tr.sourceLang,
            translations: tr.translations,
            needsTranslation: false
          };
        } catch {
          // fallback to winTemplate text cleanly
        }
      }

      const renderedTranslations = resolveHeartWinTranslations(heart, heartSection, winner);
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

      const now = new Date();
      const winnerRecord = {
        id: `hw_${Date.now()}`,
        name: winner,
        drawnAt: now.toISOString(),
        cycleIndex: null,
        manual: true,
        sentToDiscord: sentToDiscordOk
      };

      let nextHeart = recordHeartDrawTransition(heart, winner, winnerRecord, now);

      // If all raffle pool names are now exhausted, immediately send empty-pool alert ONLY to selected emptyAlertChannelId
      let emptyAlertSent = false;
      let emptyAlertError = null;
      if (nextHeart.pool.length === 0 && sendToDiscord && String(nextHeart.emptyAlertChannelId || "").trim()) {
        if (nextHeart.emptyAlertNeedsTranslation && nextHeart.emptyAlertTemplate) {
          try {
            const apiKey = resolveTranslationApiKey(config, "heart");
            const trAlert = await translateTitleAndText({
              title: nextHeart.emptyAlertTitle || "⚠️ تنبيه انتهاء أسماء قرعة «قلب التحالف»",
              text: nextHeart.emptyAlertTemplate,
              sourceLang: nextHeart.emptyAlertSourceLang,
              apiKey
            });
            nextHeart = {
              ...nextHeart,
              emptyAlertSourceLang: trAlert.sourceLang,
              emptyAlertTranslations: trAlert.translations,
              emptyAlertNeedsTranslation: false
            };
          } catch {
            // fallback cleanly
          }
        }
        const alertTr = resolveHeartEmptyAlertTranslations(nextHeart);
        const resAlert = await sendHeartEmptyAlertToChannel(config, {
          heart: nextHeart,
          heartSection,
          heartImgs: effectiveImgs,
          alertTranslations: alertTr
        });
        emptyAlertSent = Boolean(resAlert.ok);
        if (resAlert.ok) {
          nextHeart = { ...nextHeart, lastEmptyAlertAt: now.toISOString() };
        } else if (!resAlert.skipped) {
          emptyAlertError = resAlert.error || null;
        }
      }

      const nextConfig = {
        ...config,
        allianceHeart: nextHeart,
        auditLog: appendAuditLogEntry(config.auditLog, {
          actor: currentUser,
          action: "draw_heart",
          details: `سحب قلب التحالف — الفائز: ${winner}${sendToDiscord ? " (أُرسل لـ Discord)" : ""}${nextHeart.pool.length === 0 ? " · انتهت أسماء القائمة" : ""}`
        })
      };

      const saved = await saveConfig(nextConfig);
      return sendJson(res, 200, {
        ok: true,
        winner: winnerRecord,
        sentToDiscord: sentToDiscordOk,
        discordError,
        emptyAlertSent,
        emptyAlertError,
        poolRemaining: nextHeart.pool.length,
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

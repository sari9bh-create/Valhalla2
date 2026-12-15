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
  buildSectionDiscordFooter,
  dispatchMessageToChannels,
  isValidDiscordWebhookUrl,
  resolveEffectiveCardImages,
  sendDiscordEmbed,
  sendHeartEmptyAlertToChannel,
  sendPasswordResetEmail,
  sendReviewRequiredDiscordAlert
} from "./_lib/discord.js";
import {
  collectPendingReviewItems,
  computeNextSendAt,
  drawRandomHeartWinner,
  enforcePoolWinnerLockOnSave,
  evaluateReviewAlertDispatch,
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
import {
  formatTrilingualDiscordBody,
  hasCompleteTranslations,
  resolveSectionTranslations,
  translateTitleAndText
} from "./_lib/translator.js";
import {
  appendAuditLogEntry,
  canChooseMemberStyle,
  canCreateSection,
  canInviteUsers,
  canManageSection,
  canManageSupervisors,
  canReviewSections,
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

function normalizeTrShape(tr) {
  return {
    ar: { title: String(tr?.ar?.title || "").trim(), text: String(tr?.ar?.text || "").trim() },
    en: { title: String(tr?.en?.title || "").trim(), text: String(tr?.en?.text || "").trim() },
    ru: { title: String(tr?.ru?.title || "").trim(), text: String(tr?.ru?.text || "").trim() }
  };
}

function didTrChange(a, b) {
  const na = normalizeTrShape(a);
  const nb = normalizeTrShape(b);
  return (
    na.ar.title !== nb.ar.title ||
    na.ar.text !== nb.ar.text ||
    na.en.title !== nb.en.title ||
    na.en.text !== nb.en.text ||
    na.ru.title !== nb.ru.title ||
    na.ru.text !== nb.ru.text
  );
}

function countPendingReviewTotal(cfg) {
  let count = 0;
  for (const m of cfg?.weeklyMessages || []) {
    if (m?.reviewStatus === "pending_review") count += 1;
  }
  for (const m of cfg?.gollionMessages || []) {
    if (m?.reviewStatus === "pending_review") count += 1;
  }
  if (cfg?.allianceHeart?.winReviewStatus === "pending_review") count += 1;
  if (cfg?.allianceHeart?.emptyAlertReviewStatus === "pending_review") count += 1;
  return count;
}

function enforceMemberSectionRbac(existingConfig, incomingConfig, currentUser) {
  const full = hasFullAccess(currentUser);
  const primaryAdmin = isPrimaryAdmin(currentUser);
  const existingSections = existingConfig.sections || {};
  const incSections = incomingConfig.sections || {};
  const nowIso = new Date().toISOString();
  const editorName = currentUser.name || currentUser.username || "مشرف";
  const pendingReviewItems = [];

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
        autoTranslate: newSec.autoTranslate !== false,
        needsTranslation: newSec.autoTranslate !== false && Boolean(newSec.needsTranslation ?? true),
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

    const secTitleChanged =
      String(newSec.name || "") !== String(oldSec.name || "") ||
      String(newSec.title || "") !== String(oldSec.title || "");
    const secAuto = newSec.autoTranslate !== undefined ? newSec.autoTranslate !== false : oldSec.autoTranslate !== false;

    nextSections[key] = {
      ...oldSec,
      ...newSec,
      id: key,
      createdBy: oldSec.createdBy || "admin",
      autoTranslate: secAuto,
      needsTranslation: secAuto ? Boolean(newSec.needsTranslation || secTitleChanged) : false,
      translations:
        newSec.translations && typeof newSec.translations === "object"
          ? newSec.translations
          : oldSec.translations,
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

  // Protect messages in unauthorized sections, protect Admin default images, and route ALL text/title/translation edits to Pending Review
  const protectMessageList = (oldList, newList, isGollion = false) => {
    const oldArr = Array.isArray(oldList) ? oldList : [];
    const newArr = Array.isArray(newList) ? newList : [];
    const oldById = new Map(oldArr.map((m) => [m.id, m]));

    const result = [];
    const seenIds = new Set();

    // Keep all old messages in sections this user CANNOT manage untouched
    if (!full) {
      for (const oldMsg of oldArr) {
        if (!canManageTargetSection(oldMsg.channel)) {
          result.push(oldMsg);
          seenIds.add(oldMsg.id);
        }
      }
    }

    for (const m of newArr) {
      if (!m || !m.id || seenIds.has(m.id)) continue;
      const prev = oldById.get(m.id);
      const targetChannel = m.channel || (isGollion ? "gollion" : "");
      if (!full) {
        if (!canManageTargetSection(targetChannel)) continue;
        if (prev && !canManageTargetSection(prev.channel)) continue;
      }
      seenIds.add(m.id);

      const safeDefaultImages = primaryAdmin
        ? {
            defaultThumbnail: m.defaultThumbnail ?? prev?.defaultThumbnail ?? "",
            defaultImage: m.defaultImage ?? prev?.defaultImage ?? "",
            defaultImagesConfirmed: Boolean(m.defaultImagesConfirmed)
          }
        : {
            defaultThumbnail: prev?.defaultThumbnail || "",
            defaultImage: prev?.defaultImage || "",
            defaultImagesConfirmed: Boolean(prev?.defaultImagesConfirmed)
          };

      const mAutoTranslate =
        m.autoTranslate !== undefined
          ? m.autoTranslate !== false
          : prev?.autoTranslate !== false;

      if (!prev) {
        const draftEdit = {
          taskName: String(m.taskName || ""),
          text: String(m.text || ""),
          sourceLang: m.sourceLang || "ar",
          autoTranslate: mAutoTranslate,
          needsTranslation: mAutoTranslate && (Boolean(m.needsTranslation) || !hasCompleteTranslations(m)),
          translations: normalizeTrShape(m.translations),
          editedBy: currentUser.id,
          editedByName: editorName,
          editedAt: nowIso
        };
        pendingReviewItems.push({
          itemType: isGollion ? "gollion" : "weekly",
          messageId: m.id,
          sectionId: targetChannel,
          sectionName: nextSections[targetChannel]?.name || existingSections[targetChannel]?.name || targetChannel,
          taskName: String(m.taskName || ""),
          editedBy: currentUser.id,
          editedByName: editorName,
          editedAt: nowIso
        });
        result.push({
          ...m,
          ...safeDefaultImages,
          autoTranslate: mAutoTranslate,
          reviewStatus: "pending_review",
          pendingInitialReview: true,
          pendingEdit: draftEdit
        });
        continue;
      }

      const incomingMatchesLive =
        String(m.taskName || "") === String(prev.taskName || "") &&
        String(m.text || "") === String(prev.text || "") &&
        !didTrChange(m.translations, prev.translations);

      const incomingMatchesPending =
        prev.reviewStatus === "pending_review" &&
        prev.pendingEdit &&
        String(m.taskName || "") === String(prev.pendingEdit.taskName || "") &&
        String(m.text || "") === String(prev.pendingEdit.text || "") &&
        !didTrChange(m.translations, prev.pendingEdit.translations);

      if (incomingMatchesLive || incomingMatchesPending) {
        result.push({
          ...m,
          ...safeDefaultImages,
          taskName: prev.taskName,
          text: prev.text,
          sourceLang: prev.sourceLang,
          translations: prev.translations,
          needsTranslation: Boolean(prev.needsTranslation),
          autoTranslate: mAutoTranslate,
          reviewStatus: prev.reviewStatus || "approved",
          pendingInitialReview: Boolean(prev.pendingInitialReview),
          pendingEdit: prev.pendingEdit || null,
          reviewedBy: prev.reviewedBy || "",
          reviewedByName: prev.reviewedByName || "",
          reviewedAt: prev.reviewedAt || "",
          reviewNote: prev.reviewNote || ""
        });
        continue;
      }

      // Text, title, or manual translations changed -> route to Pending Review while preserving approved live text!
      const coreTextOrTitleChanged =
        String(m.taskName || "") !== String(prev.taskName || "") ||
        String(m.text || "") !== String(prev.text || "");
      const draftTranslations =
        coreTextOrTitleChanged && mAutoTranslate
          ? normalizeTrShape(prev.pendingEdit?.translations || prev.translations)
          : normalizeTrShape(m.translations);

      const draftEdit = {
        taskName: String(m.taskName || ""),
        text: String(m.text || ""),
        sourceLang: m.sourceLang || prev.sourceLang || "ar",
        autoTranslate: mAutoTranslate,
        needsTranslation:
          mAutoTranslate &&
          (coreTextOrTitleChanged || Boolean(m.needsTranslation) || !hasCompleteTranslations(m)),
        translations: coreTextOrTitleChanged && mAutoTranslate ? normalizeTrShape(m.translations) : draftTranslations,
        editedBy: currentUser.id,
        editedByName: editorName,
        editedAt: nowIso
      };

      pendingReviewItems.push({
        itemType: isGollion ? "gollion" : "weekly",
        messageId: prev.id,
        sectionId: targetChannel,
        sectionName: nextSections[targetChannel]?.name || existingSections[targetChannel]?.name || targetChannel,
        taskName: String(m.taskName || prev.taskName || ""),
        editedBy: currentUser.id,
        editedByName: editorName,
        editedAt: nowIso
      });

      result.push({
        ...m,
        ...safeDefaultImages,
        taskName: prev.pendingInitialReview ? String(m.taskName || "") : prev.taskName,
        text: prev.pendingInitialReview ? String(m.text || "") : prev.text,
        sourceLang: prev.sourceLang,
        translations: prev.translations,
        needsTranslation: Boolean(prev.needsTranslation),
        autoTranslate: mAutoTranslate,
        reviewStatus: "pending_review",
        pendingInitialReview: Boolean(prev.pendingInitialReview),
        pendingEdit: draftEdit,
        reviewedBy: prev.reviewedBy || "",
        reviewedByName: prev.reviewedByName || "",
        reviewedAt: prev.reviewedAt || "",
        reviewNote: prev.reviewNote || ""
      });
    }

    return result;
  };

  // Protect channels in unauthorized sections & support optional standalone channels (sectionId === "")
  const oldChannels = Array.isArray(existingConfig.channels) ? existingConfig.channels : [];
  const oldChannelsById = new Map(oldChannels.map((c) => [c.id, c]));
  const newChannels = Array.isArray(incomingConfig.channels) ? incomingConfig.channels : [];
  const normalizeCh = (ch, fallbackOwner) => {
    const prevCh = oldChannelsById.get(ch?.id);
    const autoTr = ch?.autoTranslate !== undefined ? ch.autoTranslate !== false : prevCh?.autoTranslate !== false;
    const chName = String(ch?.name || "");
    const nameChanged = Boolean(prevCh) && chName.trim() !== String(prevCh.name || "").trim();
    const trShape = normalizeTrShape(ch?.translations || (!nameChanged ? prevCh?.translations : null));
    const needsTr =
      autoTr &&
      (Boolean(ch?.needsTranslation) || nameChanged || !hasCompleteTranslations({ translations: trShape }));
    return {
      ...ch,
      sectionId: ch?.sectionId || "",
      taskId: ch?.sectionId ? ch.taskId || "" : "",
      createdBy: ch?.createdBy || prevCh?.createdBy || fallbackOwner,
      autoTranslate: autoTr,
      sourceLang: ch?.sourceLang || prevCh?.sourceLang || "ar",
      translations: trShape,
      needsTranslation: needsTr
    };
  };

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

  // Protect allianceHeart, enforce winner re-add lock until pool empties, and route template edits to review
  const siteAdmin = isSiteAdmin(currentUser);
  const canReview = canReviewSections(currentUser);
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

    const winAuto =
      newHeart.winAutoTranslate !== undefined
        ? newHeart.winAutoTranslate !== false
        : oldHeart.winAutoTranslate !== false;
    const winMatchesLive =
      String(newHeart.winTemplate ?? oldHeart.winTemplate ?? "") === String(oldHeart.winTemplate || "") &&
      !didTrChange(newHeart.translations, oldHeart.translations);
    const winMatchesPending =
      oldHeart.winReviewStatus === "pending_review" &&
      oldHeart.winPendingEdit &&
      String(newHeart.winTemplate || "") === String(oldHeart.winPendingEdit.text || "") &&
      !didTrChange(newHeart.translations, oldHeart.winPendingEdit.translations);

    let winFields = {
      winTemplate: oldHeart.winTemplate,
      sourceLang: oldHeart.sourceLang,
      translations: oldHeart.translations,
      needsTranslation: Boolean(oldHeart.needsTranslation),
      winAutoTranslate: winAuto,
      winReviewStatus: oldHeart.winReviewStatus || "approved",
      winPendingEdit: oldHeart.winPendingEdit || null,
      winReviewedByName: oldHeart.winReviewedByName || "",
      winReviewedAt: oldHeart.winReviewedAt || "",
      winReviewNote: oldHeart.winReviewNote || ""
    };
    if (!winMatchesLive && !winMatchesPending) {
      winFields.winReviewStatus = "pending_review";
      winFields.winPendingEdit = {
        taskName: nextSections.heart?.title || nextSections.heart?.name || "❤️ قلب التحالف",
        text: String(newHeart.winTemplate || ""),
        sourceLang: newHeart.sourceLang || oldHeart.sourceLang || "ar",
        autoTranslate: winAuto,
        needsTranslation: winAuto,
        translations: normalizeTrShape(newHeart.translations),
        editedBy: currentUser.id,
        editedByName: editorName,
        editedAt: nowIso
      };
      pendingReviewItems.push({
        itemType: "heart_win",
        messageId: "heart_win",
        sectionId: "heart",
        sectionName: nextSections.heart?.name || "قلب التحالف",
        taskName: "رسالة إعلان الفائز — قلب التحالف",
        editedBy: currentUser.id,
        editedByName: editorName,
        editedAt: nowIso
      });
    }

    const emptyAuto =
      newHeart.emptyAlertAutoTranslate !== undefined
        ? newHeart.emptyAlertAutoTranslate !== false
        : oldHeart.emptyAlertAutoTranslate !== false;
    const emptyMatchesLive =
      String(newHeart.emptyAlertTitle ?? oldHeart.emptyAlertTitle ?? "") ===
        String(oldHeart.emptyAlertTitle || "") &&
      String(newHeart.emptyAlertTemplate ?? oldHeart.emptyAlertTemplate ?? "") ===
        String(oldHeart.emptyAlertTemplate || "") &&
      !didTrChange(newHeart.emptyAlertTranslations, oldHeart.emptyAlertTranslations);
    const emptyMatchesPending =
      oldHeart.emptyAlertReviewStatus === "pending_review" &&
      oldHeart.emptyAlertPendingEdit &&
      String(newHeart.emptyAlertTitle || "") === String(oldHeart.emptyAlertPendingEdit.taskName || "") &&
      String(newHeart.emptyAlertTemplate || "") === String(oldHeart.emptyAlertPendingEdit.text || "") &&
      !didTrChange(newHeart.emptyAlertTranslations, oldHeart.emptyAlertPendingEdit.translations);

    let emptyFields = {
      emptyAlertTitle: oldHeart.emptyAlertTitle,
      emptyAlertTemplate: oldHeart.emptyAlertTemplate,
      emptyAlertSourceLang: oldHeart.emptyAlertSourceLang,
      emptyAlertTranslations: oldHeart.emptyAlertTranslations,
      emptyAlertNeedsTranslation: Boolean(oldHeart.emptyAlertNeedsTranslation),
      emptyAlertAutoTranslate: emptyAuto,
      emptyAlertReviewStatus: oldHeart.emptyAlertReviewStatus || "approved",
      emptyAlertPendingEdit: oldHeart.emptyAlertPendingEdit || null,
      emptyAlertReviewedByName: oldHeart.emptyAlertReviewedByName || "",
      emptyAlertReviewedAt: oldHeart.emptyAlertReviewedAt || "",
      emptyAlertReviewNote: oldHeart.emptyAlertReviewNote || ""
    };
    if (!emptyMatchesLive && !emptyMatchesPending) {
      emptyFields.emptyAlertReviewStatus = "pending_review";
      emptyFields.emptyAlertPendingEdit = {
        taskName: String(newHeart.emptyAlertTitle || oldHeart.emptyAlertTitle || ""),
        text: String(newHeart.emptyAlertTemplate || ""),
        sourceLang: newHeart.emptyAlertSourceLang || oldHeart.emptyAlertSourceLang || "ar",
        autoTranslate: emptyAuto,
        needsTranslation: emptyAuto,
        translations: normalizeTrShape(newHeart.emptyAlertTranslations),
        editedBy: currentUser.id,
        editedByName: editorName,
        editedAt: nowIso
      };
      pendingReviewItems.push({
        itemType: "heart_empty",
        messageId: "heart_empty",
        sectionId: "heart",
        sectionName: nextSections.heart?.name || "قلب التحالف",
        taskName: "رسالة تنبيه انتهاء أسماء القرعة",
        editedBy: currentUser.id,
        editedByName: editorName,
        editedAt: nowIso
      });
    }

    nextHeart = {
      ...newHeart,
      ...winFields,
      ...emptyFields,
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

  const nextWeekly = protectMessageList(existingConfig.weeklyMessages, incomingConfig.weeklyMessages, false);
  const nextGollion = protectMessageList(existingConfig.gollionMessages, incomingConfig.gollionMessages, true);

  return {
    config: {
      ...incomingConfig,
      siteTranslationApiKey: siteAdmin
        ? typeof incomingConfig.siteTranslationApiKey === "string"
          ? incomingConfig.siteTranslationApiKey.trim()
          : existingConfig.siteTranslationApiKey || ""
        : existingConfig.siteTranslationApiKey || "",
      reviewAlertChannelId:
        siteAdmin || canReview
          ? typeof incomingConfig.reviewAlertChannelId === "string"
            ? incomingConfig.reviewAlertChannelId.trim()
            : existingConfig.reviewAlertChannelId || ""
          : existingConfig.reviewAlertChannelId || "",
      reviewAlerts: existingConfig.reviewAlerts || [],
      gollionAnchorDate: canChangeAnchor
        ? incomingConfig.gollionAnchorDate || existingConfig.gollionAnchorDate
        : existingConfig.gollionAnchorDate,
      sections: nextSections,
      channels: nextChannels,
      weeklyMessages: nextWeekly,
      gollionMessages: nextGollion,
      allianceHeart: nextHeart,
      auditLog: existingConfig.auditLog || [],
      siteSnapshot: existingConfig.siteSnapshot || null
    },
    pendingReviewItems
  };
}

async function ensureMessagesTranslatedAndScheduled(config) {
  const now = new Date();
  const deadlineMs = Date.now() + 2800;
  let remainingTranslations = 4;

  // Auto-translate sections whose autoTranslate is enabled and marked needsTranslation
  const nextSections = { ...(config.sections || {}) };
  for (const [secId, sec] of Object.entries(nextSections)) {
    if (!sec) continue;
    if (sec.autoTranslate === false) {
      nextSections[secId] = { ...sec, needsTranslation: false };
      continue;
    }
    if (sec.needsTranslation && remainingTranslations > 0 && Date.now() < deadlineMs) {
      remainingTranslations -= 1;
      try {
        const apiKey = resolveTranslationApiKey(config, secId);
        const tr = await translateTitleAndText({
          title: sec.title || sec.name,
          text: sec.name || sec.title,
          sourceLang: sec.sourceLang,
          apiKey
        });
        nextSections[secId] = {
          ...sec,
          sourceLang: tr.sourceLang,
          translations: tr.translations,
          needsTranslation: false
        };
      } catch {
        remainingTranslations = 0;
      }
    }
  }

  // Auto-translate channel names whose autoTranslate is enabled and marked needsTranslation
  const nextChannels = [];
  for (const ch of config.channels || []) {
    if (!ch) continue;
    if (ch.autoTranslate === false) {
      nextChannels.push({ ...ch, needsTranslation: false });
      continue;
    }
    if (ch.needsTranslation && ch.name && remainingTranslations > 0 && Date.now() < deadlineMs) {
      remainingTranslations -= 1;
      try {
        const apiKey = resolveTranslationApiKey(config, ch.sectionId || "");
        const tr = await translateTitleAndText({
          title: ch.name,
          text: ch.name,
          sourceLang: ch.sourceLang,
          apiKey
        });
        nextChannels.push({
          ...ch,
          sourceLang: tr.sourceLang,
          translations: tr.translations,
          needsTranslation: false
        });
      } catch {
        remainingTranslations = 0;
        nextChannels.push(ch);
      }
    } else {
      nextChannels.push(ch);
    }
  }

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
      if (item.autoTranslate === false) {
        delete item.needsTranslation;
      } else {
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
            remainingTranslations = 0;
          }
        } else if (complete) {
          delete item.needsTranslation;
        }
      }

      // Also translate pendingEdit draft when autoTranslate !== false so reviewer sees all 3 languages
      if (item.pendingEdit && item.pendingEdit.autoTranslate !== false) {
        const pendingNeed =
          Boolean(item.pendingEdit.needsTranslation) || !hasCompleteTranslations(item.pendingEdit);
        if (pendingNeed && remainingTranslations > 0 && Date.now() < deadlineMs) {
          remainingTranslations -= 1;
          try {
            const apiKey = resolveTranslationApiKey(config, item.channel);
            const tr = await translateTitleAndText({
              title: item.pendingEdit.taskName,
              text: item.pendingEdit.text,
              sourceLang: item.pendingEdit.sourceLang,
              apiKey
            });
            item.pendingEdit = {
              ...item.pendingEdit,
              sourceLang: tr.sourceLang,
              translations: tr.translations,
              needsTranslation: false
            };
          } catch {
            remainingTranslations = 0;
          }
        } else if (hasCompleteTranslations(item.pendingEdit)) {
          item.pendingEdit = { ...item.pendingEdit, needsTranslation: false };
        }
      }

      out.push(item);
    }
    return out;
  };

  const weeklyMessages = await processList(config.weeklyMessages, false);
  const gollionMessages = await processList(config.gollionMessages, true);

  let nextHeart = config.allianceHeart;
  if (nextHeart && Date.now() < deadlineMs) {
    const heartApiKey = resolveTranslationApiKey(config, "heart");
    const heartTitle = nextSections?.heart?.title || nextSections?.heart?.name || "❤️ قلب التحالف";
    if (nextHeart.winAutoTranslate !== false && nextHeart.needsTranslation && nextHeart.winTemplate) {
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
        // ignore rate limit
      }
    }
    if (
      nextHeart.winPendingEdit &&
      nextHeart.winPendingEdit.autoTranslate !== false &&
      nextHeart.winPendingEdit.needsTranslation &&
      nextHeart.winPendingEdit.text &&
      Date.now() < deadlineMs
    ) {
      try {
        const trP = await translateTitleAndText({
          title: nextHeart.winPendingEdit.taskName || heartTitle,
          text: nextHeart.winPendingEdit.text,
          sourceLang: nextHeart.winPendingEdit.sourceLang,
          apiKey: heartApiKey
        });
        nextHeart = {
          ...nextHeart,
          winPendingEdit: {
            ...nextHeart.winPendingEdit,
            sourceLang: trP.sourceLang,
            translations: trP.translations,
            needsTranslation: false
          }
        };
      } catch {
        // ignore
      }
    }

    if (
      nextHeart.emptyAlertAutoTranslate !== false &&
      nextHeart.emptyAlertNeedsTranslation &&
      nextHeart.emptyAlertTemplate &&
      Date.now() < deadlineMs
    ) {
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
        // ignore rate limit
      }
    }
    if (
      nextHeart.emptyAlertPendingEdit &&
      nextHeart.emptyAlertPendingEdit.autoTranslate !== false &&
      nextHeart.emptyAlertPendingEdit.needsTranslation &&
      nextHeart.emptyAlertPendingEdit.text &&
      Date.now() < deadlineMs
    ) {
      try {
        const trAP = await translateTitleAndText({
          title: nextHeart.emptyAlertPendingEdit.taskName || "⚠️ تنبيه انتهاء أسماء قرعة «قلب التحالف»",
          text: nextHeart.emptyAlertPendingEdit.text,
          sourceLang: nextHeart.emptyAlertPendingEdit.sourceLang,
          apiKey: heartApiKey
        });
        nextHeart = {
          ...nextHeart,
          emptyAlertPendingEdit: {
            ...nextHeart.emptyAlertPendingEdit,
            sourceLang: trAP.sourceLang,
            translations: trAP.translations,
            needsTranslation: false
          }
        };
      } catch {
        // ignore
      }
    }
  }

  return { ...config, sections: nextSections, channels: nextChannels, weeklyMessages, gollionMessages, allianceHeart: nextHeart };
}

let reviewDispatchInFlight = false;
async function maybeDispatchPendingReviewAlert(config) {
  if (reviewDispatchInFlight) return config;
  const now = new Date();
  const verdict = evaluateReviewAlertDispatch(config, now);
  if (verdict.shouldResetState) {
    return saveConfig({
      ...config,
      reviewDispatchState: {
        firstPendingEventAt: null,
        lastPendingEventAt: null,
        lastDiscordAlertAt: null
      }
    });
  }
  if (!verdict.due) return config;

  reviewDispatchInFlight = true;
  try {
    const resAlert = await sendReviewRequiredDiscordAlert(config, {
      pendingItems: verdict.pendingItems,
      reason: verdict.reason
    });
    if (resAlert?.ok) {
      const prevState = config.reviewDispatchState || {};
      return await saveConfig({
        ...config,
        reviewDispatchState: {
          firstPendingEventAt: prevState.firstPendingEventAt || now.toISOString(),
          lastPendingEventAt: prevState.lastPendingEventAt || now.toISOString(),
          lastDiscordAlertAt: now.toISOString()
        }
      });
    }
  } catch {
    // Non-fatal if optional review Discord webhook fails
  } finally {
    reviewDispatchInFlight = false;
  }
  return config;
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
      const activeConfig = await maybeDispatchPendingReviewAlert(config);
      if (String(req.url || "").includes("reviewSummary=1")) {
        const canReview = canReviewSections(auth.user);
        const alerts = canReview && Array.isArray(activeConfig.reviewAlerts) ? activeConfig.reviewAlerts : [];
        const unreadAlerts = alerts.filter((a) => a && a.status === "unread");
        return sendJson(res, 200, {
          ok: true,
          canReview,
          pendingReviewCount: canReview ? countPendingReviewTotal(activeConfig) : 0,
          unreadAlertsCount: unreadAlerts.length,
          latestAlerts: unreadAlerts.slice(0, 8)
        });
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
        config: sanitizeConfigForClient(activeConfig, auth.user)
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
      try {
        const result = await translateTitleAndText({ title, text, sourceLang, apiKey });
        return sendJson(res, 200, { ok: true, ...result });
      } catch {
        return sendJson(res, 200, {
          ok: false,
          error: "تعذر الوصول إلى خدمة الترجمة التلقائية حالياً؛ يمكنك إضافة مفتاح Gemini أو تعديل النصوص يدوياً."
        });
      }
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

      const rbacOutcome = enforceMemberSectionRbac(config, incoming, currentUser);
      incoming = rbacOutcome.config;
      const pendingReviewItems = rbacOutcome.pendingReviewItems || [];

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

      let nextReviewAlerts = Array.isArray(config.reviewAlerts) ? [...config.reviewAlerts] : [];
      if (pendingReviewItems.length > 0) {
        const newAlerts = pendingReviewItems.map((item, idx) => ({
          id: `rva_${Date.now()}_${idx}`,
          itemType: item.itemType,
          messageId: item.messageId,
          sectionId: item.sectionId,
          sectionName: item.sectionName,
          taskName: item.taskName,
          editedBy: item.editedBy,
          editedByName: item.editedByName,
          editedAt: item.editedAt,
          status: "unread"
        }));
        const replacedKeys = new Set(newAlerts.map((a) => `${a.itemType}:${a.messageId}`));
        nextReviewAlerts = [
          ...newAlerts,
          ...nextReviewAlerts.filter((a) => !(a.status === "unread" && replacedKeys.has(`${a.itemType}:${a.messageId}`)))
        ].slice(0, 100);
      }

      const candidate = mergeWithDefaults({
        ...config,
        ...incoming,
        auth: config.auth,
        users: nextUsers,
        reviewAlerts: nextReviewAlerts,
        sentLog: config.sentLog
      });

      const hydrated = await ensureMessagesTranslatedAndScheduled(candidate);
      const remainingPendingAfterSave = collectPendingReviewItems(hydrated);
      const prevDispatchState = config.reviewDispatchState || {};
      const dispatchNowIso = new Date().toISOString();
      let nextReviewDispatchState;
      if (pendingReviewItems.length > 0) {
        nextReviewDispatchState = {
          firstPendingEventAt: prevDispatchState.firstPendingEventAt || dispatchNowIso,
          lastPendingEventAt: dispatchNowIso,
          lastDiscordAlertAt: prevDispatchState.lastDiscordAlertAt || null
        };
      } else if (remainingPendingAfterSave.length === 0) {
        nextReviewDispatchState = {
          firstPendingEventAt: null,
          lastPendingEventAt: null,
          lastDiscordAlertAt: null
        };
      } else {
        nextReviewDispatchState = {
          firstPendingEventAt: prevDispatchState.firstPendingEventAt || dispatchNowIso,
          lastPendingEventAt: prevDispatchState.lastPendingEventAt || dispatchNowIso,
          lastDiscordAlertAt: prevDispatchState.lastDiscordAlertAt || null
        };
      }

      const changeSummary = summarizeConfigChanges(config, hydrated);
      const saved = await saveConfig({
        ...hydrated,
        reviewDispatchState: nextReviewDispatchState,
        auditLog: appendAuditLogEntry(config.auditLog, {
          actor: currentUser,
          action: "save_config",
          details:
            pendingReviewItems.length > 0
              ? `${changeSummary} (إرسال ${pendingReviewItems.length} تعديل للمراجعة)`
              : changeSummary
        }),
        siteSnapshot: config.siteSnapshot || null
      });

      const refreshedCurrent = saved.users.find((u) => u.id === currentUser.id) || currentUser;
      return sendJson(res, 200, {
        ok: true,
        reviewSubmittedCount: pendingReviewItems.length,
        storageMode,
        config: sanitizeConfigForClient(saved, refreshedCurrent)
      });
    }

    if (action === "sections_hub_save_section") {
      const sectionId = String(body?.sectionId || "").trim();
      const oldSec = config.sections?.[sectionId];
      if (!sectionId || !oldSec) {
        return sendJson(res, 404, { ok: false, error: "القسم غير موجود." });
      }
      if (!isSiteAdm && !hasFull && !canReviewSections(currentUser) && !canManageSection(currentUser, oldSec, sectionId)) {
        return sendJson(res, 403, { ok: false, error: "ليس لديك صلاحية تعديل أسماء هذا القسم." });
      }

      const nextName = String(body?.name ?? oldSec.name ?? "").trim();
      const nextTitle = String(body?.title ?? oldSec.title ?? nextName).trim();
      if (!nextName || !nextTitle) {
        return sendJson(res, 400, { ok: false, error: "يرجى إدخال اسم القسم وعنوانه." });
      }

      const autoTranslate = body?.autoTranslate !== undefined ? Boolean(body.autoTranslate) : oldSec.autoTranslate !== false;
      let nextSourceLang = ["ar", "en", "ru"].includes(body?.sourceLang) ? body.sourceLang : oldSec.sourceLang || "ar";
      let nextTranslations = normalizeTrShape(body?.translations || oldSec.translations);

      if (autoTranslate && (body?.translateNow || !nextTranslations.en?.title || !nextTranslations.ru?.title || !nextTranslations.ar?.title || nextName !== oldSec.name || nextTitle !== oldSec.title)) {
        try {
          const apiKey = resolveTranslationApiKey(config, sectionId);
          const tr = await translateTitleAndText({
            title: nextTitle,
            text: nextName,
            sourceLang: nextSourceLang,
            apiKey
          });
          nextSourceLang = tr.sourceLang;
          nextTranslations = tr.translations;
        } catch {
          // preserve current translations cleanly on rate limit
        }
      }

      // Strictly text-only update: NEVER touch color, icon, enabled, or images
      const updatedSection = {
        ...oldSec,
        name: nextName,
        title: nextTitle,
        autoTranslate,
        sourceLang: nextSourceLang,
        needsTranslation: false,
        translations: nextTranslations
      };

      const saved = await saveConfig({
        ...config,
        sections: {
          ...(config.sections || {}),
          [sectionId]: updatedSection
        },
        auditLog: appendAuditLogEntry(config.auditLog, {
          actor: currentUser,
          action: "sections_hub_save_section",
          details: `تعديل أسماء وترجمات القسم «${nextName}» من إدارة الأقسام (${autoTranslate ? "تلقائي" : "يدوي"})`
        })
      });

      return sendJson(res, 200, {
        ok: true,
        storageMode,
        config: sanitizeConfigForClient(saved, currentUser)
      });
    }

    if (action === "review_message") {
      if (!canReviewSections(currentUser)) {
        return sendJson(res, 403, {
          ok: false,
          error: "صلاحية اعتماد ومراجعة الرسائل مخصصة لمسؤول إدارة الأقسام أو المدير فقط."
        });
      }
      const itemType = String(body?.itemType || "");
      const itemId = String(body?.itemId || "");
      const decision = String(body?.decision || "approve");
      const reviewNote = String(body?.reviewNote || "").trim();
      const nowIso = new Date().toISOString();
      const reviewerName = currentUser.name || currentUser.username || "مسؤول المراجعة";

      const resolveDraftPayload = async (fallbackObj, sectionId) => {
        const draftTaskName = String(body?.taskName ?? fallbackObj?.taskName ?? "").trim();
        const draftText = String(body?.text ?? fallbackObj?.text ?? "").trim();
        const autoTr =
          body?.autoTranslate !== undefined
            ? Boolean(body.autoTranslate)
            : fallbackObj?.autoTranslate !== false;
        let srcLang = ["ar", "en", "ru"].includes(body?.sourceLang)
          ? body.sourceLang
          : fallbackObj?.sourceLang || "ar";
        let tr = normalizeTrShape(body?.translations || fallbackObj?.translations);

        if (autoTr && (decision === "translate_only" || !hasCompleteTranslations({ translations: tr }))) {
          try {
            const apiKey = resolveTranslationApiKey(config, sectionId);
            const resTr = await translateTitleAndText({
              title: draftTaskName,
              text: draftText,
              sourceLang: srcLang,
              apiKey
            });
            srcLang = resTr.sourceLang;
            tr = resTr.translations;
          } catch {
            // keep provided translations
          }
        }
        return { taskName: draftTaskName, text: draftText, autoTranslate: autoTr, sourceLang: srcLang, translations: tr };
      };

      const markAlertResolved = (alerts) =>
        (Array.isArray(alerts) ? alerts : []).map((a) =>
          a && a.messageId === itemId && (!itemType || a.itemType === itemType)
            ? { ...a, status: "resolved", resolvedAt: nowIso, resolvedByName: reviewerName }
            : a
        );

      if (itemType === "weekly" || itemType === "gollion") {
        const listKey = itemType === "gollion" ? "gollionMessages" : "weeklyMessages";
        const list = Array.isArray(config[listKey]) ? config[listKey] : [];
        const target = list.find((m) => m && m.id === itemId);
        if (!target) {
          return sendJson(res, 404, { ok: false, error: "الرسالة غير موجودة." });
        }
        const sourceDraft = target.pendingEdit || target;

        if (decision === "translate_only") {
          const resolved = await resolveDraftPayload(sourceDraft, target.channel);
          const nextList = list.map((m) => {
            if (m.id !== itemId) return m;
            if (m.pendingEdit) {
              return {
                ...m,
                pendingEdit: {
                  ...m.pendingEdit,
                  taskName: resolved.taskName,
                  text: resolved.text,
                  sourceLang: resolved.sourceLang,
                  autoTranslate: resolved.autoTranslate,
                  translations: resolved.translations,
                  needsTranslation: false
                }
              };
            }
            return {
              ...m,
              taskName: resolved.taskName,
              text: resolved.text,
              sourceLang: resolved.sourceLang,
              autoTranslate: resolved.autoTranslate,
              translations: resolved.translations,
              needsTranslation: false
            };
          });
          const saved = await saveConfig({ ...config, [listKey]: nextList });
          return sendJson(res, 200, {
            ok: true,
            storageMode,
            config: sanitizeConfigForClient(saved, currentUser)
          });
        }

        let nextList;
        let auditDesc = "";
        if (decision === "reject") {
          nextList = list.map((m) =>
            m.id === itemId
              ? {
                  ...m,
                  reviewStatus: "rejected",
                  pendingEdit: null,
                  reviewedBy: currentUser.id,
                  reviewedByName: reviewerName,
                  reviewedAt: nowIso,
                  reviewNote
                }
              : m
          );
          auditDesc = `رفض تعديل الرسالة «${target.taskName}»${reviewNote ? ` — السبب: ${reviewNote}` : ""}`;
        } else {
          const resolved = await resolveDraftPayload(sourceDraft, target.channel);
          nextList = list.map((m) =>
            m.id === itemId
              ? {
                  ...m,
                  taskName: resolved.taskName || m.taskName,
                  text: resolved.text || m.text,
                  sourceLang: resolved.sourceLang,
                  autoTranslate: resolved.autoTranslate,
                  translations: resolved.translations,
                  needsTranslation: false,
                  pendingInitialReview: false,
                  pendingEdit: null,
                  reviewStatus: "reviewed",
                  reviewedBy: currentUser.id,
                  reviewedByName: reviewerName,
                  reviewedAt: nowIso,
                  reviewNote
                }
              : m
          );
          auditDesc = `اعتماد ومراجعة الرسالة «${resolved.taskName || target.taskName}» (تمت المراجعة)`;
        }

        const nextCfgBeforeSave = {
          ...config,
          [listKey]: nextList,
          reviewAlerts: markAlertResolved(config.reviewAlerts),
          auditLog: appendAuditLogEntry(config.auditLog, {
            actor: currentUser,
            action: decision === "reject" ? "reject_message_review" : "approve_message_review",
            details: auditDesc
          })
        };
        if (collectPendingReviewItems(nextCfgBeforeSave).length === 0) {
          nextCfgBeforeSave.reviewDispatchState = {
            firstPendingEventAt: null,
            lastPendingEventAt: null,
            lastDiscordAlertAt: null
          };
        }
        const saved = await saveConfig(nextCfgBeforeSave);
        return sendJson(res, 200, {
          ok: true,
          storageMode,
          config: sanitizeConfigForClient(saved, currentUser)
        });
      }

      if (itemType === "heart_win" || itemType === "heart_empty") {
        const heart = config.allianceHeart || {};
        const isWin = itemType === "heart_win";
        const sourceDraft = isWin
          ? heart.winPendingEdit || {
              taskName: config.sections?.heart?.title || "❤️ قلب التحالف",
              text: heart.winTemplate,
              sourceLang: heart.sourceLang,
              autoTranslate: heart.winAutoTranslate !== false,
              translations: heart.translations
            }
          : heart.emptyAlertPendingEdit || {
              taskName: heart.emptyAlertTitle,
              text: heart.emptyAlertTemplate,
              sourceLang: heart.emptyAlertSourceLang,
              autoTranslate: heart.emptyAlertAutoTranslate !== false,
              translations: heart.emptyAlertTranslations
            };

        if (decision === "translate_only") {
          const resolved = await resolveDraftPayload(sourceDraft, "heart");
          const nextHeart = { ...heart };
          if (isWin) {
            if (heart.winPendingEdit) {
              nextHeart.winPendingEdit = {
                ...heart.winPendingEdit,
                ...resolved,
                needsTranslation: false
              };
            } else {
              nextHeart.winTemplate = resolved.text;
              nextHeart.sourceLang = resolved.sourceLang;
              nextHeart.winAutoTranslate = resolved.autoTranslate;
              nextHeart.translations = resolved.translations;
            }
          } else if (heart.emptyAlertPendingEdit) {
            nextHeart.emptyAlertPendingEdit = {
              ...heart.emptyAlertPendingEdit,
              ...resolved,
              needsTranslation: false
            };
          } else {
            nextHeart.emptyAlertTitle = resolved.taskName;
            nextHeart.emptyAlertTemplate = resolved.text;
            nextHeart.emptyAlertSourceLang = resolved.sourceLang;
            nextHeart.emptyAlertAutoTranslate = resolved.autoTranslate;
            nextHeart.emptyAlertTranslations = resolved.translations;
          }
          const saved = await saveConfig({ ...config, allianceHeart: nextHeart });
          return sendJson(res, 200, {
            ok: true,
            storageMode,
            config: sanitizeConfigForClient(saved, currentUser)
          });
        }

        const nextHeart = { ...heart };
        let auditDesc = "";
        if (decision === "reject") {
          if (isWin) {
            nextHeart.winReviewStatus = "rejected";
            nextHeart.winPendingEdit = null;
            nextHeart.winReviewedByName = reviewerName;
            nextHeart.winReviewedAt = nowIso;
            nextHeart.winReviewNote = reviewNote;
            auditDesc = "رفض تعديل رسالة فائز قلب التحالف";
          } else {
            nextHeart.emptyAlertReviewStatus = "rejected";
            nextHeart.emptyAlertPendingEdit = null;
            nextHeart.emptyAlertReviewedByName = reviewerName;
            nextHeart.emptyAlertReviewedAt = nowIso;
            nextHeart.emptyAlertReviewNote = reviewNote;
            auditDesc = "رفض تعديل رسالة تنبيه انتهاء أسماء قلب التحالف";
          }
        } else {
          const resolved = await resolveDraftPayload(sourceDraft, "heart");
          if (isWin) {
            nextHeart.winTemplate = resolved.text || heart.winTemplate;
            nextHeart.sourceLang = resolved.sourceLang;
            nextHeart.winAutoTranslate = resolved.autoTranslate;
            nextHeart.translations = resolved.translations;
            nextHeart.needsTranslation = false;
            nextHeart.winPendingEdit = null;
            nextHeart.winReviewStatus = "reviewed";
            nextHeart.winReviewedByName = reviewerName;
            nextHeart.winReviewedAt = nowIso;
            nextHeart.winReviewNote = reviewNote;
            auditDesc = "اعتماد ومراجعة رسالة فائز قلب التحالف";
          } else {
            nextHeart.emptyAlertTitle = resolved.taskName || heart.emptyAlertTitle;
            nextHeart.emptyAlertTemplate = resolved.text || heart.emptyAlertTemplate;
            nextHeart.emptyAlertSourceLang = resolved.sourceLang;
            nextHeart.emptyAlertAutoTranslate = resolved.autoTranslate;
            nextHeart.emptyAlertTranslations = resolved.translations;
            nextHeart.emptyAlertNeedsTranslation = false;
            nextHeart.emptyAlertPendingEdit = null;
            nextHeart.emptyAlertReviewStatus = "reviewed";
            nextHeart.emptyAlertReviewedByName = reviewerName;
            nextHeart.emptyAlertReviewedAt = nowIso;
            nextHeart.emptyAlertReviewNote = reviewNote;
            auditDesc = "اعتماد ومراجعة رسالة تنبيه انتهاء أسماء قلب التحالف";
          }
        }

        const nextCfgBeforeSave = {
          ...config,
          allianceHeart: nextHeart,
          reviewAlerts: markAlertResolved(config.reviewAlerts),
          auditLog: appendAuditLogEntry(config.auditLog, {
            actor: currentUser,
            action: decision === "reject" ? "reject_message_review" : "approve_message_review",
            details: auditDesc
          })
        };
        if (collectPendingReviewItems(nextCfgBeforeSave).length === 0) {
          nextCfgBeforeSave.reviewDispatchState = {
            firstPendingEventAt: null,
            lastPendingEventAt: null,
            lastDiscordAlertAt: null
          };
        }
        const saved = await saveConfig(nextCfgBeforeSave);
        return sendJson(res, 200, {
          ok: true,
          storageMode,
          config: sanitizeConfigForClient(saved, currentUser)
        });
      }

      return sendJson(res, 400, { ok: false, error: "نوع الرسالة غير صالح للمراجعة." });
    }

    if (action === "dismiss_review_alerts") {
      if (!canReviewSections(currentUser)) {
        return sendJson(res, 403, { ok: false, error: "غير مصرح." });
      }
      const alertId = String(body?.alertId || "").trim();
      const nowIso = new Date().toISOString();
      const reviewerName = currentUser.name || currentUser.username || "";
      const nextAlerts = (Array.isArray(config.reviewAlerts) ? config.reviewAlerts : []).map((a) => {
        if (!a) return a;
        if (!alertId || a.id === alertId) {
          return { ...a, status: "resolved", resolvedAt: a.resolvedAt || nowIso, resolvedByName: a.resolvedByName || reviewerName };
        }
        return a;
      });
      const saved = await saveConfig({ ...config, reviewAlerts: nextAlerts });
      return sendJson(res, 200, {
        ok: true,
        storageMode,
        config: sanitizeConfigForClient(saved, currentUser)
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
        const secTr = sectionId ? resolveSectionTranslations(config.sections?.[sectionId]) : null;
        const formattedBody = translations
          ? formatTrilingualDiscordBody({
              title: messageTitle || title,
              text,
              translations,
              sectionTranslations: secTr
            })
          : text || "تم إرسال هذه الرسالة التجريبية بنجاح من لوحة إدارة تنبيهات Valhalla.";

        const resDiscord = await sendDiscordEmbed({
          webhookUrl,
          title: title || "اختبار اتصال Discord — Valhalla",
          description: formattedBody,
          color: color ?? 0x5865F2,
          thumbnail: thumbnail || defaultThumbnail || "",
          image: image || defaultImage || "",
          footerText: footerText || (sectionId ? buildSectionDiscordFooter(config, sectionId) : "valhalla")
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
          footerText: buildSectionDiscordFooter(config, "heart")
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

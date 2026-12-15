import fs from "node:fs";
import path from "node:path";
import { DEFAULT_CONFIG, DEFAULT_USERS } from "./defaultConfig.js";
import { DEFAULT_CHANNEL_TRANSLATIONS, DEFAULT_SECTION_TRANSLATIONS } from "./defaultTranslations.js";
import {
  canInviteUsers,
  canManageSection,
  canManageSupervisors,
  canReviewSections,
  hasFullAccess,
  isPrimaryAdmin,
  isRedHatIdentity,
  isSiteAdmin,
  normalizeAssignedSections,
  normalizeBadgeDisplay,
  normalizeMemberRank,
  normalizeNameColor,
  normalizePermissions,
  resolveTranslationApiKey
} from "./rbac.js";
import { RIYADH_OFFSET_MS } from "./scheduler.js";

const CONFIG_KEY = "alliance_discord_dashboard:config:v1";
const CRON_PING_KEY = "alliance_discord_dashboard:cron_ping:v1";
const SESSION_PREFIX = "alliance_discord_dashboard:session:";
const RESET_PREFIX = "alliance_discord_dashboard:reset:";
const LOCAL_DB_PATH = path.resolve(process.cwd(), ".data", "alliance-config.json");
const LOCAL_CRON_PING_PATH = path.resolve(process.cwd(), ".data", "cron-ping.json");

let memoryStore = null;
let memoryCronPing = null;
const memorySessions = new Map();
const memoryResets = new Map();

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

function convertLegacyOffsetToSchedule(anchorDateStr, offsetMinutes) {
  const anchor = new Date(`${anchorDateStr || "2026-12-09"}T06:00:00+03:00`);
  const baseMs = Number.isNaN(anchor.getTime())
    ? new Date("2026-12-09T06:00:00+03:00").getTime()
    : anchor.getTime();
  const offset = Math.max(0, Number(offsetMinutes) || 0);
  const targetRiyadh = new Date(baseMs + offset * 60000 + RIYADH_OFFSET_MS);
  const hh = String(targetRiyadh.getUTCHours()).padStart(2, "0");
  const mm = String(targetRiyadh.getUTCMinutes()).padStart(2, "0");
  const startDay = Math.floor((baseMs + RIYADH_OFFSET_MS) / 86400000);
  const targetDay = Math.floor(targetRiyadh.getTime() / 86400000);
  const cycleDay = targetDay - startDay >= 1 ? 2 : 1;
  return { cycleDay, time: `${hh}:${mm}` };
}

function normalizePendingEdit(rawEdit) {
  if (!rawEdit || typeof rawEdit !== "object") return null;
  const tr = rawEdit.translations && typeof rawEdit.translations === "object" ? rawEdit.translations : {};
  const lang = ["ar", "en", "ru"].includes(rawEdit.sourceLang) ? rawEdit.sourceLang : "ar";
  return {
    taskName: String(rawEdit.taskName || ""),
    text: String(rawEdit.text || ""),
    sourceLang: lang,
    autoTranslate: rawEdit.autoTranslate !== false,
    needsTranslation: Boolean(rawEdit.needsTranslation),
    translations: {
      ar: { title: String(tr.ar?.title || ""), text: String(tr.ar?.text || "") },
      en: { title: String(tr.en?.title || ""), text: String(tr.en?.text || "") },
      ru: { title: String(tr.ru?.title || ""), text: String(tr.ru?.text || "") }
    },
    editedBy: String(rawEdit.editedBy || ""),
    editedByName: String(rawEdit.editedByName || ""),
    editedAt: String(rawEdit.editedAt || "")
  };
}

function migrateMessage(rawMsg, defaultMsg, sectionColor, anchorDateStr, isGollion = false) {
  const msg = { ...(defaultMsg || {}), ...(rawMsg || {}) };

  if (isGollion) {
    if ((!Array.isArray(msg.times) || msg.times.length === 0) && rawMsg?.offset !== undefined) {
      const converted = convertLegacyOffsetToSchedule(anchorDateStr, rawMsg.offset);
      msg.cycleDay = converted.cycleDay;
      msg.times = [converted.time];
    }
    if (!Array.isArray(msg.times) || msg.times.length === 0) {
      msg.times = defaultMsg?.times || ["21:00"];
    }
    msg.cycleDay = msg.cycleDay === 2 ? 2 : 1;
  } else {
    msg.days = Array.isArray(msg.days) && msg.days.length > 0 ? msg.days : defaultMsg?.days || [1];
    msg.times = Array.isArray(msg.times) && msg.times.length > 0 ? msg.times : defaultMsg?.times || ["09:00"];
  }

  // Strictly remove deprecated Minute Offset field
  delete msg.offset;

  msg.color = typeof msg.color === "number" ? msg.color : defaultMsg?.color ?? sectionColor ?? 0x5865F2;
  msg.thumbnail = typeof msg.thumbnail === "string" ? msg.thumbnail : "";
  msg.image = typeof msg.image === "string" ? msg.image : "";
  msg.defaultThumbnail = typeof msg.defaultThumbnail === "string" ? msg.defaultThumbnail : "";
  msg.defaultImage = typeof msg.defaultImage === "string" ? msg.defaultImage : "";
  msg.defaultImagesConfirmed = Boolean(msg.defaultImagesConfirmed);

  if (msg.channel === "events" || msg.channel === "turbo" || String(msg.taskName || "").includes("الزعيم مجموعة")) {
    msg.taskType = "individual";
  }

  const baseTitle = msg.taskName || defaultMsg?.taskName || "";
  const baseBody = msg.text || defaultMsg?.text || "";
  const rawTr = rawMsg?.translations;
  const defTr = defaultMsg?.translations;
  const sample = `${baseTitle}\n${baseBody}`;
  const detectedLang =
    msg.sourceLang ||
    (/[\u0600-\u06FF]/.test(sample) ? "ar" : /[\u0400-\u04FF]/.test(sample) ? "ru" : "en");

  msg.sourceLang = detectedLang;
  msg.autoTranslate =
    rawMsg?.autoTranslate !== undefined ? rawMsg.autoTranslate !== false : defaultMsg?.autoTranslate !== false;
  msg.reviewStatus = ["approved", "reviewed", "pending_review", "rejected"].includes(rawMsg?.reviewStatus)
    ? rawMsg.reviewStatus
    : defaultMsg?.reviewStatus || "approved";
  msg.pendingEdit = normalizePendingEdit(rawMsg?.pendingEdit);
  msg.reviewedBy = typeof rawMsg?.reviewedBy === "string" ? rawMsg.reviewedBy : "";
  msg.reviewedByName = typeof rawMsg?.reviewedByName === "string" ? rawMsg.reviewedByName : "";
  msg.reviewedAt = typeof rawMsg?.reviewedAt === "string" ? rawMsg.reviewedAt : "";
  msg.reviewNote = typeof rawMsg?.reviewNote === "string" ? rawMsg.reviewNote : "";

  msg.translations = {
    ar: {
      title: rawTr?.ar?.title || defTr?.ar?.title || (detectedLang === "ar" ? baseTitle : ""),
      text: rawTr?.ar?.text || defTr?.ar?.text || (detectedLang === "ar" ? baseBody : "")
    },
    en: {
      title: rawTr?.en?.title || defTr?.en?.title || (detectedLang === "en" ? baseTitle : ""),
      text: rawTr?.en?.text || defTr?.en?.text || (detectedLang === "en" ? baseBody : "")
    },
    ru: {
      title: rawTr?.ru?.title || defTr?.ru?.title || (detectedLang === "ru" ? baseTitle : ""),
      text: rawTr?.ru?.text || defTr?.ru?.text || (detectedLang === "ru" ? baseBody : "")
    }
  };

  return msg;
}

export function mergeWithDefaults(raw) {
  const base = clone(DEFAULT_CONFIG);
  if (!raw || typeof raw !== "object") return base;

  const anchorDateStr =
    raw.gollionAnchorDate ||
    (typeof raw.gollionStart === "string" && raw.gollionStart.slice(0, 10)) ||
    base.gollionAnchorDate;

  // Migrate auth + users cleanly
  const mergedAuth = {
    ...base.auth,
    ...(raw.auth && typeof raw.auth === "object" ? raw.auth : {})
  };
  if (mergedAuth.passwordHash && mergedAuth.password) {
    delete mergedAuth.password;
  }

  let users = Array.isArray(raw.users) && raw.users.length > 0 ? clone(raw.users) : clone(DEFAULT_USERS);
  let adminUser = users.find((u) => u && u.role === "admin");
  if (!adminUser) {
    adminUser = clone(DEFAULT_USERS[0]);
    users.unshift(adminUser);
  }
  // Keep admin credentials synced with any legacy auth object if users didn't already store passwordHash
  if (!adminUser.passwordHash && mergedAuth.passwordHash) {
    adminUser.passwordHash = mergedAuth.passwordHash;
    delete adminUser.password;
  }
  if (mergedAuth.username && !raw.users) {
    adminUser.username = mergedAuth.username;
  }
  if (mergedAuth.email && !raw.users) {
    adminUser.email = mergedAuth.email;
  }
  users = users.map((u) => {
    let targetRole = u.role === "admin" ? "admin" : u.role === "secondary_admin" ? "secondary_admin" : "member";
    if (targetRole === "member" && isRedHatIdentity(u) && !u.secondaryAdminOptOut) {
      targetRole = "secondary_admin";
    }
    const cleanSections = normalizeAssignedSections(u.assignedSections);
    const cleanPerms = normalizePermissions(u.permissions, targetRole);
    const cleanUser = {
      ...u,
      role: targetRole,
      title: typeof u.title === "string" ? u.title : targetRole === "admin" ? "القائد الأعلى" : "",
      titleColor: normalizeNameColor(u.titleColor),
      avatar: typeof u.avatar === "string" ? u.avatar : "",
      nameColor: normalizeNameColor(u.nameColor),
      badgeDisplay: normalizeBadgeDisplay(u.badgeDisplay),
      rank: normalizeMemberRank(u.rank, targetRole, cleanPerms, cleanSections),
      assignedSections: cleanSections,
      permissions: cleanPerms
    };
    if (cleanUser.passwordHash && cleanUser.password) {
      delete cleanUser.password;
    }
    return cleanUser;
  });

  // Merge sections (preserve deletions explicitly if raw.sections was provided, while ensuring defaults exist if missing)
  const mergedSections = {};
  const rawSections = raw.sections && typeof raw.sections === "object" ? raw.sections : null;
  const sectionKeys = rawSections
    ? Object.keys(rawSections)
    : Object.keys(base.sections);
  for (const key of sectionKeys) {
    const defSec = base.sections[key] || {};
    const curSec = (rawSections && rawSections[key]) || {};
    const secTitle = curSec.title || curSec.name || defSec.title || defSec.name || "";
    const secName = curSec.name || curSec.title || defSec.name || defSec.title || "";
    const secDefTr = defSec.translations || DEFAULT_SECTION_TRANSLATIONS[key] || null;
    const rawSecTr = curSec.translations || {};
    const secSrcLang = ["ar", "en", "ru"].includes(curSec.sourceLang)
      ? curSec.sourceLang
      : /[\u0600-\u06FF]/.test(secTitle)
      ? "ar"
      : /[\u0400-\u04FF]/.test(secTitle)
      ? "ru"
      : "en";

    mergedSections[key] = {
      ...defSec,
      ...curSec,
      id: curSec.id || defSec.id || key,
      createdBy: curSec.createdBy || defSec.createdBy || "admin",
      autoTranslate:
        curSec.autoTranslate !== undefined ? curSec.autoTranslate !== false : defSec.autoTranslate !== false,
      sourceLang: secSrcLang,
      needsTranslation: Boolean(curSec.needsTranslation),
      translations: {
        ar: {
          title: rawSecTr?.ar?.title || secDefTr?.ar?.title || (secSrcLang === "ar" ? secTitle : ""),
          text: rawSecTr?.ar?.text || secDefTr?.ar?.text || (secSrcLang === "ar" ? secName : "")
        },
        en: {
          title: rawSecTr?.en?.title || secDefTr?.en?.title || (secSrcLang === "en" ? secTitle : ""),
          text: rawSecTr?.en?.text || secDefTr?.en?.text || (secSrcLang === "en" ? secName : "")
        },
        ru: {
          title: rawSecTr?.ru?.title || secDefTr?.ru?.title || (secSrcLang === "ru" ? secTitle : ""),
          text: rawSecTr?.ru?.text || secDefTr?.ru?.text || (secSrcLang === "ru" ? secName : "")
        }
      },
      translationApiKey:
        typeof curSec.translationApiKey === "string"
          ? curSec.translationApiKey
          : defSec.translationApiKey || "",
      defaultThumbnail:
        typeof curSec.defaultThumbnail === "string"
          ? curSec.defaultThumbnail
          : defSec.defaultThumbnail || "",
      defaultImage:
        typeof curSec.defaultImage === "string"
          ? curSec.defaultImage
          : defSec.defaultImage || "",
      defaultImagesConfirmed: Boolean(curSec.defaultImagesConfirmed)
    };
  }

  // Merge heart without offsetFromGollionStart
  const rawHeart = raw.allianceHeart && typeof raw.allianceHeart === "object" ? raw.allianceHeart : {};
  let heartCycleDay = rawHeart.cycleDay === 2 ? 2 : 1;
  let heartDrawTime = rawHeart.drawTime || base.allianceHeart.drawTime;
  if (!rawHeart.drawTime && rawHeart.offsetFromGollionStart !== undefined) {
    const conv = convertLegacyOffsetToSchedule(anchorDateStr, rawHeart.offsetFromGollionStart);
    heartCycleDay = conv.cycleDay;
    heartDrawTime = conv.time;
  }
  const mergedHeart = {
    ...base.allianceHeart,
    ...rawHeart,
    cycleDay: heartCycleDay,
    drawTime: heartDrawTime,
    emptyAlertChannelId:
      typeof rawHeart.emptyAlertChannelId === "string"
        ? rawHeart.emptyAlertChannelId.trim()
        : base.allianceHeart.emptyAlertChannelId,
    pool: Array.isArray(rawHeart.pool) ? rawHeart.pool : base.allianceHeart.pool,
    winners: Array.isArray(rawHeart.winners) ? rawHeart.winners : base.allianceHeart.winners,
    cycleWinners: Array.isArray(rawHeart.cycleWinners)
      ? rawHeart.cycleWinners.map((x) => String(x || "").trim()).filter(Boolean)
      : [],
    defaultThumbnail: typeof rawHeart.defaultThumbnail === "string" ? rawHeart.defaultThumbnail : "",
    defaultImage: typeof rawHeart.defaultImage === "string" ? rawHeart.defaultImage : "",
    defaultImagesConfirmed: Boolean(rawHeart.defaultImagesConfirmed),
    winTemplate:
      typeof rawHeart.winTemplate === "string"
        ? rawHeart.winTemplate
        : base.allianceHeart.winTemplate,
    winAutoTranslate: rawHeart.winAutoTranslate !== false,
    winReviewStatus: ["approved", "reviewed", "pending_review", "rejected"].includes(rawHeart.winReviewStatus)
      ? rawHeart.winReviewStatus
      : "approved",
    winPendingEdit: normalizePendingEdit(rawHeart.winPendingEdit),
    winReviewedByName: typeof rawHeart.winReviewedByName === "string" ? rawHeart.winReviewedByName : "",
    winReviewedAt: typeof rawHeart.winReviewedAt === "string" ? rawHeart.winReviewedAt : "",
    winReviewNote: typeof rawHeart.winReviewNote === "string" ? rawHeart.winReviewNote : "",
    sourceLang: rawHeart.sourceLang || base.allianceHeart.sourceLang || "ar",
    needsTranslation: Boolean(rawHeart.needsTranslation),
    translations: rawHeart.translations || base.allianceHeart.translations,
    emptyAlertTitle:
      typeof rawHeart.emptyAlertTitle === "string"
        ? rawHeart.emptyAlertTitle
        : base.allianceHeart.emptyAlertTitle,
    emptyAlertTemplate:
      typeof rawHeart.emptyAlertTemplate === "string"
        ? rawHeart.emptyAlertTemplate
        : base.allianceHeart.emptyAlertTemplate,
    emptyAlertAutoTranslate: rawHeart.emptyAlertAutoTranslate !== false,
    emptyAlertReviewStatus: ["approved", "reviewed", "pending_review", "rejected"].includes(
      rawHeart.emptyAlertReviewStatus
    )
      ? rawHeart.emptyAlertReviewStatus
      : "approved",
    emptyAlertPendingEdit: normalizePendingEdit(rawHeart.emptyAlertPendingEdit),
    emptyAlertReviewedByName:
      typeof rawHeart.emptyAlertReviewedByName === "string" ? rawHeart.emptyAlertReviewedByName : "",
    emptyAlertReviewedAt:
      typeof rawHeart.emptyAlertReviewedAt === "string" ? rawHeart.emptyAlertReviewedAt : "",
    emptyAlertReviewNote:
      typeof rawHeart.emptyAlertReviewNote === "string" ? rawHeart.emptyAlertReviewNote : "",
    emptyAlertSourceLang: rawHeart.emptyAlertSourceLang || base.allianceHeart.emptyAlertSourceLang || "ar",
    emptyAlertNeedsTranslation: Boolean(rawHeart.emptyAlertNeedsTranslation),
    emptyAlertTranslations:
      rawHeart.emptyAlertTranslations || base.allianceHeart.emptyAlertTranslations
  };
  if (mergedHeart.pool.length === 0 && mergedHeart.cycleWinners.length > 0) {
    mergedHeart.cycleWinners = [];
  }
  delete mergedHeart.offsetFromGollionStart;

  const defaultGollionById = Object.fromEntries(base.gollionMessages.map((m) => [m.id, m]));
  const rawGollion = Array.isArray(raw.gollionMessages) ? raw.gollionMessages : base.gollionMessages;
  const gollionMessages = rawGollion.map((m) =>
    migrateMessage(m, defaultGollionById[m.id], mergedSections.gollion?.color, anchorDateStr, true)
  );

  const defaultWeeklyById = Object.fromEntries(base.weeklyMessages.map((m) => [m.id, m]));
  const rawWeekly = Array.isArray(raw.weeklyMessages) ? raw.weeklyMessages : base.weeklyMessages;
  const weeklyMessages = rawWeekly.map((m) =>
    migrateMessage(m, defaultWeeklyById[m.id], mergedSections[m.channel]?.color, anchorDateStr, false)
  );

  const rawChannels = Array.isArray(raw.channels) ? raw.channels : base.channels;
  const normalizedChannels = rawChannels
    .filter((ch) => ch && typeof ch === "object")
    .map((ch) => {
      const defCh = (base.channels || []).find((c) => c.id === ch.id);
      const defChTr = DEFAULT_CHANNEL_TRANSLATIONS[ch.id] || defCh?.translations || null;
      const autoTr = ch.autoTranslate !== false;
      const incomingTr = ch.translations && typeof ch.translations === "object" ? ch.translations : null;
      const nameChangedFromDefault =
        defCh && typeof ch.name === "string" && ch.name.trim() && ch.name.trim() !== defCh.name.trim();
      const translations =
        incomingTr && (incomingTr.ar?.text || incomingTr.en?.text || incomingTr.ru?.text)
          ? {
              ar: { title: incomingTr.ar?.title || ch.name || "", text: incomingTr.ar?.text || ch.name || "" },
              en: { title: incomingTr.en?.title || "", text: incomingTr.en?.text || "" },
              ru: { title: incomingTr.ru?.title || "", text: incomingTr.ru?.text || "" }
            }
          : !nameChangedFromDefault && defChTr
          ? clone(defChTr)
          : undefined;
      return {
        ...ch,
        autoTranslate: autoTr,
        sourceLang: ["ar", "en", "ru"].includes(ch.sourceLang) ? ch.sourceLang : "ar",
        needsTranslation:
          typeof ch.needsTranslation === "boolean"
            ? ch.needsTranslation
            : autoTr && (!translations || !translations.en?.text || !translations.ru?.text),
        ...(translations ? { translations } : {})
      };
    });

  const rawDispatchState =
    raw.reviewDispatchState && typeof raw.reviewDispatchState === "object" ? raw.reviewDispatchState : {};
  const reviewDispatchState = {
    firstPendingEventAt:
      typeof rawDispatchState.firstPendingEventAt === "string" ? rawDispatchState.firstPendingEventAt : null,
    lastPendingEventAt:
      typeof rawDispatchState.lastPendingEventAt === "string" ? rawDispatchState.lastPendingEventAt : null,
    lastDiscordAlertAt:
      typeof rawDispatchState.lastDiscordAlertAt === "string" ? rawDispatchState.lastDiscordAlertAt : null
  };

  const merged = {
    ...base,
    ...raw,
    siteName: "إدارة تنبيهات Valhalla",
    siteTranslationApiKey:
      typeof raw.siteTranslationApiKey === "string" ? raw.siteTranslationApiKey : "",
    auth: {
      username: adminUser.username,
      email: adminUser.email,
      name: adminUser.name,
      ...(adminUser.passwordHash ? { passwordHash: adminUser.passwordHash } : { password: adminUser.password })
    },
    users,
    gollionAnchorDate: anchorDateStr,
    webhooks: { ...base.webhooks, ...(raw.webhooks || {}) },
    sections: mergedSections,
    channels: normalizedChannels,
    allianceHeart: mergedHeart,
    gollionMessages,
    weeklyMessages,
    sentLog: raw.sentLog && typeof raw.sentLog === "object" ? raw.sentLog : {},
    reviewAlertChannelId:
      typeof raw.reviewAlertChannelId === "string" ? raw.reviewAlertChannelId.trim() : "",
    reviewAlerts: Array.isArray(raw.reviewAlerts) ? raw.reviewAlerts.slice(0, 100) : [],
    reviewDispatchState,
    auditLog: Array.isArray(raw.auditLog) ? raw.auditLog.slice(0, 250) : [],
    siteSnapshot: raw.siteSnapshot && typeof raw.siteSnapshot === "object" ? raw.siteSnapshot : null
  };

  // Strictly remove legacy gollionStart ISO timestamp
  delete merged.gollionStart;
  return merged;
}

export function sanitizeUserPublic(u, viewer = null) {
  if (!u) return null;
  const targetRole =
    u.role === "admin" ? "admin" : u.role === "secondary_admin" ? "secondary_admin" : "member";
  const isSelf = Boolean(viewer && viewer.id === u.id);
  const viewerIsPrimaryAdmin = isPrimaryAdmin(viewer);
  const viewerCanManageUsers =
    isSiteAdmin(viewer) ||
    hasFullAccess(viewer) ||
    canInviteUsers(viewer) ||
    canManageSupervisors(viewer);

  // Strict privacy & stealth rules:
  // 1) Primary Admin details are hidden from anyone else (and Primary Admin rows are omitted completely in sanitizeConfigForClient).
  // 2) ALL emails are hidden from supervisors/members (only Primary Admin or the user's own profile sees email).
  const hideAdminRowDetails = targetRole === "admin" && !viewerIsPrimaryAdmin;
  const hideUsername =
    hideAdminRowDetails || (!isSelf && !viewerIsPrimaryAdmin && !viewerCanManageUsers);
  const hideEmail = !isSelf && !viewerIsPrimaryAdmin;

  const normSections = normalizeAssignedSections(u.assignedSections);
  const normPerms = normalizePermissions(u.permissions, targetRole);
  const resolvedRank = normalizeMemberRank(u.rank, targetRole, normPerms, normSections);

  return {
    id: u.id,
    role: targetRole,
    name: u.name || u.username,
    title: typeof u.title === "string" ? u.title : targetRole === "admin" ? "القائد الأعلى" : "",
    titleColor: normalizeNameColor(u.titleColor),
    username: hideUsername ? "" : u.username || "",
    email: hideEmail || hideAdminRowDetails ? "" : u.email || "",
    avatar: typeof u.avatar === "string" ? u.avatar : "",
    nameColor: normalizeNameColor(u.nameColor),
    badgeDisplay: normalizeBadgeDisplay(u.badgeDisplay),
    rank: resolvedRank,
    assignedSections: hideAdminRowDetails ? [] : normSections,
    permissions: hideAdminRowDetails
      ? {
          fullAccess: false,
          canInviteUsers: false,
          canManageSupervisors: false,
          canRunCheck: false,
          canManageSectionsReview: false
        }
      : normPerms,
    enabled: u.enabled !== false,
    createdAt: u.createdAt || null,
    updatedAt: u.updatedAt || null
  };
}

/**
 * @param {any} config
 * @param {any} [currentUser]
 */
export function sanitizeConfigForClient(config, currentUser = null) {
  const safe = clone(config);
  const viewerIsPrimary = isPrimaryAdmin(currentUser);
  const viewerIsSiteAdmin = isSiteAdmin(currentUser);

  // Never expose passwords or hashes to any client
  delete safe.auth;

  // Global translation key: visible/editable by Primary Admin & Secondary Admin; fallback availability visible to all supervisors
  safe.hasGlobalTranslationKey = Boolean(resolveTranslationApiKey(config, ""));
  if (!viewerIsSiteAdmin) {
    safe.siteTranslationApiKey = "";
  }

  // Per-section translation API key: visible only to Admin, fullAccess, or assigned section supervisors
  const nextSections = {};
  for (const [secId, sec] of Object.entries(safe.sections || {})) {
    const canManage = canManageSection(currentUser, sec, secId);
    const hasCustomKey = Boolean(String(sec?.translationApiKey || "").trim());
    nextSections[secId] = {
      ...sec,
      hasTranslationApiKey: hasCustomKey,
      translationApiKey: canManage ? sec?.translationApiKey || "" : ""
    };
  }
  safe.sections = nextSections;

  // Review alerts: only visible to section review officers (or admins / fullAccess)
  safe.reviewAlerts =
    canReviewSections(currentUser) && Array.isArray(config.reviewAlerts) ? config.reviewAlerts : [];

  // STEALTH PRIMARY ADMIN GUARANTEE:
  // Any non-primary-admin viewer (including Secondary Admin "Redhat" & all supervisors)
  // NEVER sees the Primary Admin user in the members directory!
  const rawUsers = Array.isArray(safe.users) ? safe.users : [];
  const visibleUsers = viewerIsPrimary ? rawUsers : rawUsers.filter((u) => u && u.role !== "admin");
  safe.users = visibleUsers.map((u) => sanitizeUserPublic(u, currentUser));

  // STEALTH LOG & SNAPSHOT GUARANTEE:
  // Only Primary Admin sees auditLog and siteSnapshotMeta!
  delete safe.siteSnapshot;
  if (viewerIsPrimary) {
    safe.auditLog = Array.isArray(config.auditLog) ? config.auditLog : [];
    safe.siteSnapshotMeta = config.siteSnapshot
      ? {
          savedAt: config.siteSnapshot.savedAt || null,
          savedBy: config.siteSnapshot.savedBy || ""
        }
      : null;
  } else {
    delete safe.auditLog;
    delete safe.siteSnapshotMeta;
  }

  const adminRecord = (config.users || []).find((u) => u.role === "admin");
  const isDefaultAdminCreds =
    Boolean(adminRecord) && adminRecord.username === "admin" && !adminRecord.passwordHash;

  return {
    ...safe,
    currentUser: sanitizeUserPublic(currentUser, currentUser),
    auth: {
      username: currentUser?.username || "",
      isDefaultCredentials: viewerIsPrimary ? isDefaultAdminCreds : false
    }
  };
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
    // Serverless FS may be read-only when Redis isn't configured
  }
  return clone(normalized);
}

export async function saveSessionRecord(sid, data, ttlSeconds = 30 * 24 * 60 * 60) {
  const creds = getRedisCredentials();
  if (creds) {
    await redisFetch(creds, ["SET", `${SESSION_PREFIX}${sid}`, JSON.stringify(data), "EX", String(ttlSeconds)]);
    return;
  }
  memorySessions.set(sid, { data, expiresAt: Date.now() + ttlSeconds * 1000 });
}

export async function getSessionRecord(sid) {
  if (!sid) return null;
  const creds = getRedisCredentials();
  if (creds) {
    const res = await redisFetch(creds, ["GET", `${SESSION_PREFIX}${sid}`]);
    if (!res || !res.result) return null;
    return typeof res.result === "string" ? JSON.parse(res.result) : res.result;
  }
  const entry = memorySessions.get(sid);
  if (!entry || Date.now() > entry.expiresAt) {
    memorySessions.delete(sid);
    return null;
  }
  return entry.data;
}

export async function deleteSessionRecord(sid) {
  if (!sid) return;
  const creds = getRedisCredentials();
  if (creds) {
    await redisFetch(creds, ["DEL", `${SESSION_PREFIX}${sid}`]);
    return;
  }
  memorySessions.delete(sid);
}

export async function saveResetRecord(userId, record, ttlSeconds = 900) {
  const creds = getRedisCredentials();
  if (creds) {
    await redisFetch(creds, ["SET", `${RESET_PREFIX}${userId}`, JSON.stringify(record), "EX", String(ttlSeconds)]);
    return;
  }
  memoryResets.set(userId, { record, expiresAt: Date.now() + ttlSeconds * 1000 });
}

export async function getResetRecord(userId) {
  if (!userId) return null;
  const creds = getRedisCredentials();
  if (creds) {
    const res = await redisFetch(creds, ["GET", `${RESET_PREFIX}${userId}`]);
    if (!res || !res.result) return null;
    return typeof res.result === "string" ? JSON.parse(res.result) : res.result;
  }
  const entry = memoryResets.get(userId);
  if (!entry || Date.now() > entry.expiresAt) {
    memoryResets.delete(userId);
    return null;
  }
  return entry.record;
}

export async function deleteResetRecord(userId) {
  if (!userId) return;
  const creds = getRedisCredentials();
  if (creds) {
    await redisFetch(creds, ["DEL", `${RESET_PREFIX}${userId}`]);
    return;
  }
  memoryResets.delete(userId);
}

export async function getCronPing() {
  try {
    const creds = getRedisCredentials();
    if (creds) {
      const res = await redisFetch(creds, ["GET", CRON_PING_KEY]);
      if (!res || !res.result) return null;
      return typeof res.result === "string" ? JSON.parse(res.result) : res.result;
    }
    if (fs.existsSync(LOCAL_CRON_PING_PATH)) {
      const raw = fs.readFileSync(LOCAL_CRON_PING_PATH, "utf8");
      memoryCronPing = JSON.parse(raw);
      return clone(memoryCronPing);
    }
    return memoryCronPing ? clone(memoryCronPing) : null;
  } catch {
    return null;
  }
}

export async function saveCronPing(ping) {
  try {
    const normalized = ping && typeof ping === "object" ? ping : null;
    if (!normalized) return null;
    const creds = getRedisCredentials();
    if (creds) {
      await redisFetch(creds, ["SET", CRON_PING_KEY, JSON.stringify(normalized)]);
      return normalized;
    }
    memoryCronPing = clone(normalized);
    try {
      const dir = path.dirname(LOCAL_CRON_PING_PATH);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
      fs.writeFileSync(LOCAL_CRON_PING_PATH, JSON.stringify(normalized, null, 2), "utf8");
    } catch {
      // ignore read-only fs
    }
    return clone(memoryCronPing);
  } catch {
    return null;
  }
}

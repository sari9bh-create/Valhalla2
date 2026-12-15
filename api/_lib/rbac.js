export const DEFAULT_USER_PERMISSIONS = {
  fullAccess: false,
  canInviteUsers: false,
  canManageSupervisors: false,
  canRunCheck: false,
  canManageSectionsReview: false
};

export const DEFAULT_BADGE_DISPLAY = {
  showRankIcon: true,
  showTitle: true,
  showColoredCard: true,
  showSectionIcons: true,
  showSectionNames: true
};

export function isPrimaryAdmin(user) {
  return Boolean(user && user.role === "admin");
}

export function isSecondaryAdmin(user) {
  return Boolean(user && user.role === "secondary_admin");
}

export function isSiteAdmin(user) {
  return isPrimaryAdmin(user) || isSecondaryAdmin(user);
}

export function normalizePermissions(rawPermissions, role = "member") {
  if (role === "admin" || role === "secondary_admin") {
    return {
      fullAccess: true,
      canInviteUsers: true,
      canManageSupervisors: true,
      canRunCheck: true,
      canManageSectionsReview: true
    };
  }
  const p = rawPermissions && typeof rawPermissions === "object" ? rawPermissions : {};
  return {
    fullAccess: Boolean(p.fullAccess),
    canInviteUsers: Boolean(p.canInviteUsers),
    canManageSupervisors: Boolean(p.canManageSupervisors),
    canRunCheck: Boolean(p.canRunCheck),
    canManageSectionsReview: Boolean(p.canManageSectionsReview)
  };
}

export function normalizeBadgeDisplay(rawDisplay) {
  const d = rawDisplay && typeof rawDisplay === "object" ? rawDisplay : {};
  return {
    showRankIcon: d.showRankIcon !== false,
    showTitle: d.showTitle !== false,
    showColoredCard: d.showColoredCard !== false,
    showSectionIcons: d.showSectionIcons !== false,
    showSectionNames: d.showSectionNames !== false
  };
}

export function normalizeNameColor(rawColor) {
  const clean = String(rawColor || "").trim().toUpperCase();
  return /^#[0-9A-F]{6}$/.test(clean) ? clean : "";
}

export function normalizeAssignedSections(rawSections) {
  if (!Array.isArray(rawSections)) return [];
  const seen = new Set();
  const out = [];
  for (const s of rawSections) {
    const clean = String(s || "").trim();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

export function hasFullAccess(user) {
  if (!user || user.enabled === false) return false;
  if (isSiteAdmin(user)) return true;
  return Boolean(user.permissions?.fullAccess);
}

export function canInviteUsers(user) {
  if (!user || user.enabled === false) return false;
  if (hasFullAccess(user)) return true;
  return Boolean(user.permissions?.canInviteUsers);
}

export function canManageSupervisors(user) {
  if (!user || user.enabled === false) return false;
  if (hasFullAccess(user)) return true;
  return Boolean(user.permissions?.canManageSupervisors);
}

export function canChooseMemberStyle(user) {
  if (!user || user.enabled === false) return false;
  return isSiteAdmin(user) || hasFullAccess(user) || canManageSupervisors(user);
}

export function canEditMemberTitle(user) {
  return canChooseMemberStyle(user);
}

export function canRunCheck(user) {
  if (!user || user.enabled === false) return false;
  if (isSiteAdmin(user)) return true;
  const isSupervisorUser =
    hasFullAccess(user) ||
    canManageSupervisors(user) ||
    normalizeAssignedSections(user.assignedSections).length > 0;
  return isSupervisorUser && Boolean(user.permissions?.canRunCheck);
}

export function canReviewSections(user) {
  if (!user || user.enabled === false) return false;
  if (hasFullAccess(user)) return true;
  return Boolean(user.permissions?.canManageSectionsReview);
}

export function canViewMembersDirectory(user) {
  return Boolean(user && user.enabled !== false);
}

export function canManageSection(user, section, sectionId = "") {
  if (!user || user.enabled === false) return false;
  if (hasFullAccess(user)) return true;
  const targetId = String(sectionId || section?.id || "").trim();
  if (!targetId) return false;
  if (section?.createdBy && section.createdBy === user.id) return true;
  const assigned = normalizeAssignedSections(user.assignedSections);
  return assigned.includes(targetId);
}

export function canCreateSection(user) {
  if (!user || user.enabled === false) return false;
  if (hasFullAccess(user) || canManageSupervisors(user)) return true;
  return normalizeAssignedSections(user.assignedSections).length > 0;
}

export function countMessagesInSection(config, sectionId) {
  const sid = String(sectionId || "").trim();
  if (!sid || !config) return 0;
  if (sid === "gollion") {
    return (Array.isArray(config.gollionMessages) ? config.gollionMessages : []).filter(
      (m) => !m.channel || m.channel === "gollion"
    ).length;
  }
  const weeklyCount = (Array.isArray(config.weeklyMessages) ? config.weeklyMessages : []).filter(
    (m) => m.channel === sid
  ).length;
  const gollionCount = (Array.isArray(config.gollionMessages) ? config.gollionMessages : []).filter(
    (m) => m.channel === sid
  ).length;
  return weeklyCount + gollionCount;
}

/**
 * Strict section deletion rules:
 * - Primary Admin & Secondary Admin can delete sections (wait: Primary Admin sections are protected from regular members; Secondary Admin controls the site).
 * - Sections containing any messages cannot be deleted by regular members/supervisors.
 * - Sections created by Admin ("admin") cannot be deleted by regular members/supervisors.
 * - Empty sections created by a member can be deleted by that creator.
 */
export function evaluateSectionDeletePermission(user, section, config) {
  if (!user || user.enabled === false) {
    return { allowed: false, reason: "الحساب غير مصرح له." };
  }
  if (!section) {
    return { allowed: false, reason: "القسم غير موجود." };
  }

  const msgCount = countMessagesInSection(config, section.id);
  const creator = String(section.createdBy || "admin");

  if (isPrimaryAdmin(user)) {
    return { allowed: true, reason: null };
  }

  if (isSecondaryAdmin(user) && creator !== "admin") {
    return { allowed: true, reason: null };
  }

  if (creator === "admin") {
    return {
      allowed: false,
      reason: "الأقسام التي أنشأها المدير الأساسي محمية ولا يمكن حذفها."
    };
  }

  if (msgCount > 0) {
    return {
      allowed: false,
      reason: "لا يمكن حذف قسم يحتوي على رسائل إلا من قبل المدير فقط."
    };
  }

  if (creator !== user.id) {
    return {
      allowed: false,
      reason: "يمكنك فقط حذف الأقسام الفارغة التي قمت بإنشائها بنفسك."
    };
  }

  return { allowed: true, reason: null };
}

export function hasDuplicateMemberName(users, candidateName, excludeUserId = "") {
  const clean = String(candidateName || "").trim().toLowerCase();
  if (!clean) return false;
  return (Array.isArray(users) ? users : []).some(
    (u) => u && u.id !== excludeUserId && String(u.name || "").trim().toLowerCase() === clean
  );
}

export function resolveTranslationApiKey(config, sectionId = "") {
  const secKey =
    sectionId && config?.sections?.[sectionId]?.translationApiKey
      ? String(config.sections[sectionId].translationApiKey).trim()
      : "";
  if (secKey) return secKey;

  const siteKey = config?.siteTranslationApiKey
    ? String(config.siteTranslationApiKey).trim()
    : "";
  if (siteKey) return siteKey;

  const envKey = process.env.GEMINI_API_KEY ? String(process.env.GEMINI_API_KEY).trim() : "";
  return envKey;
}

export const VALID_MEMBER_RANKS = [
  "shield",
  "shield_check",
  "shield_plus",
  "shield_half",
  "crown",
  "castle",
  "key",
  "flag",
  "star",
  "sparkles",
  "sparkle",
  "sun",
  "moon",
  "gem",
  "diamond",
  "award",
  "medal",
  "trophy",
  "swords",
  "sword",
  "axe",
  "flame",
  "zap",
  "crosshair",
  "flower",
  "rose",
  "heart",
  "feather",
  "leaf",
  "snowflake",
  "bird",
  "rocket"
];

export function normalizeMemberRank(rawRank, role = "member", permissions = null, assignedSections = []) {
  if (role === "admin") return "shield";
  const clean = String(rawRank || "").trim().toLowerCase();
  if (VALID_MEMBER_RANKS.includes(clean)) return clean;
  if (role === "secondary_admin") return "crown";
  const perms = normalizePermissions(permissions, "member");
  const secCount = normalizeAssignedSections(assignedSections).length;
  if (perms.fullAccess) return "crown";
  if (perms.canManageSupervisors || perms.canInviteUsers || perms.canManageSectionsReview || secCount >= 3) return "star";
  if (secCount >= 1) return "flower";
  return "award";
}

export function getMemberPrivilegeMeta(user) {
  if (!user) {
    return {
      score: 0,
      tier: "restricted",
      colorHex: "#64748B",
      titleColorHex: "#64748B",
      rank: "award"
    };
  }
  const customColor = normalizeNameColor(user.nameColor);
  const customTitleColor = normalizeNameColor(user.titleColor);

  if (user.role === "admin") {
    const colorHex = customColor || "#F59E0B";
    return {
      score: 1000,
      tier: "founder",
      colorHex,
      titleColorHex: customTitleColor || colorHex,
      rank: "shield"
    };
  }
  if (user.role === "secondary_admin") {
    const rank = normalizeMemberRank(user.rank, "secondary_admin", user.permissions, user.assignedSections);
    const colorHex = customColor || "#F59E0B";
    return {
      score: 800,
      tier: "secondary_admin",
      colorHex,
      titleColorHex: customTitleColor || colorHex,
      rank
    };
  }

  const perms = normalizePermissions(user.permissions, user.role);
  const secCount = normalizeAssignedSections(user.assignedSections).length;
  const rank = normalizeMemberRank(user.rank, "member", perms, user.assignedSections);
  let score = secCount * 10;
  if (perms.fullAccess) score += 200;
  if (perms.canManageSupervisors) score += 80;
  if (perms.canManageSectionsReview) score += 60;
  if (perms.canInviteUsers) score += 40;
  if (perms.canRunCheck) score += 20;

  if (perms.fullAccess) {
    const colorHex = customColor || "#A855F7";
    return { score, tier: "full_admin", colorHex, titleColorHex: customTitleColor || colorHex, rank };
  }
  if (perms.canManageSupervisors || perms.canInviteUsers || perms.canManageSectionsReview || secCount >= 3) {
    const colorHex = customColor || "#10B981";
    return { score, tier: "senior_supervisor", colorHex, titleColorHex: customTitleColor || colorHex, rank };
  }
  if (secCount >= 1) {
    const colorHex = customColor || "#38BDF8";
    return { score, tier: "supervisor", colorHex, titleColorHex: customTitleColor || colorHex, rank };
  }
  const colorHex = customColor || "#94A3B8";
  return { score: 0, tier: "pending", colorHex, titleColorHex: customTitleColor || colorHex, rank };
}

export function isRedHatIdentity(user) {
  if (!user || user.role === "admin") return false;
  const uname = String(user.username || "").trim().toLowerCase().replace(/\s+/g, "");
  const dname = String(user.name || "").trim().toLowerCase().replace(/\s+/g, "");
  return uname === "redhat" || dname === "redhat";
}

export function formatRiyadhAuditTime(date = new Date()) {
  try {
    const d = date instanceof Date ? date : new Date(date);
    return new Intl.DateTimeFormat("en-GB", {
      timeZone: "Asia/Riyadh",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: true
    }).format(d);
  } catch {
    return new Date().toISOString();
  }
}

export function appendAuditLogEntry(existingLog, { actor, action, details = "" }) {
  const now = new Date();
  const entry = {
    id: `aud_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    at: now.toISOString(),
    riyadhTime: formatRiyadhAuditTime(now),
    actorId: actor?.id || "system",
    actorName: actor?.name || actor?.username || "النظام",
    actorUsername: actor?.username || "",
    actorRole: actor?.role || "member",
    action: String(action || "event"),
    details: String(details || "").slice(0, 500)
  };
  const arr = Array.isArray(existingLog) ? existingLog : [];
  return [entry, ...arr].slice(0, 250);
}

export function summarizeConfigChanges(prevConfig, nextConfig) {
  if (!prevConfig || !nextConfig) return "حفظ إعدادات الموقع";
  const parts = [];

  const prevSecs = prevConfig.sections || {};
  const nextSecs = nextConfig.sections || {};
  const addedSecs = Object.keys(nextSecs).filter((k) => !(k in prevSecs));
  const deletedSecs = Object.keys(prevSecs).filter((k) => !(k in nextSecs));
  const modifiedSecs = Object.keys(nextSecs).filter((k) => {
    if (!(k in prevSecs)) return false;
    const a = prevSecs[k];
    const b = nextSecs[k];
    return (
      a.name !== b.name ||
      a.title !== b.title ||
      a.color !== b.color ||
      a.icon !== b.icon ||
      Boolean(a.enabled) !== Boolean(b.enabled) ||
      (a.translationApiKey || "") !== (b.translationApiKey || "") ||
      (a.thumbnail || "") !== (b.thumbnail || "") ||
      (a.image || "") !== (b.image || "")
    );
  });

  if (addedSecs.length) parts.push(`إضافة قسم (${addedSecs.map((k) => nextSecs[k]?.name || k).join("، ")})`);
  if (deletedSecs.length) parts.push(`حذف قسم (${deletedSecs.map((k) => prevSecs[k]?.name || k).join("، ")})`);
  if (modifiedSecs.length) parts.push(`تعديل قسم (${modifiedSecs.map((k) => nextSecs[k]?.name || k).join("، ")})`);

  const prevW = Array.isArray(prevConfig.weeklyMessages) ? prevConfig.weeklyMessages : [];
  const nextW = Array.isArray(nextConfig.weeklyMessages) ? nextConfig.weeklyMessages : [];
  const prevG = Array.isArray(prevConfig.gollionMessages) ? prevConfig.gollionMessages : [];
  const nextG = Array.isArray(nextConfig.gollionMessages) ? nextConfig.gollionMessages : [];
  const allPrevMsgs = new Map([...prevW, ...prevG].map((m) => [m.id, m]));
  const allNextMsgs = new Map([...nextW, ...nextG].map((m) => [m.id, m]));

  const addedMsgs = [...allNextMsgs.values()].filter((m) => !allPrevMsgs.has(m.id));
  const deletedMsgs = [...allPrevMsgs.values()].filter((m) => !allNextMsgs.has(m.id));
  const editedMsgs = [...allNextMsgs.values()].filter((m) => {
    const oldM = allPrevMsgs.get(m.id);
    if (!oldM) return false;
    return (
      oldM.taskName !== m.taskName ||
      oldM.text !== m.text ||
      Boolean(oldM.enabled) !== Boolean(m.enabled) ||
      oldM.color !== m.color ||
      JSON.stringify(oldM.times) !== JSON.stringify(m.times) ||
      JSON.stringify(oldM.days) !== JSON.stringify(m.days)
    );
  });

  if (addedMsgs.length) parts.push(`إضافة رسالة (${addedMsgs.map((m) => m.taskName).slice(0, 3).join("، ")})`);
  if (deletedMsgs.length) parts.push(`حذف رسالة (${deletedMsgs.map((m) => m.taskName).slice(0, 3).join("، ")})`);
  if (editedMsgs.length) parts.push(`تعديل رسالة (${editedMsgs.map((m) => m.taskName).slice(0, 3).join("، ")})`);

  const prevCh = Array.isArray(prevConfig.channels) ? prevConfig.channels : [];
  const nextCh = Array.isArray(nextConfig.channels) ? nextConfig.channels : [];
  if (JSON.stringify(prevCh) !== JSON.stringify(nextCh)) {
    parts.push("تحديث قنوات ديسكورد / الويب هوك");
  }

  if ((prevConfig.siteTranslationApiKey || "") !== (nextConfig.siteTranslationApiKey || "")) {
    parts.push("تغيير مفتاح الترجمة الأساسي للموقع");
  }

  if (JSON.stringify(prevConfig.allianceHeart) !== JSON.stringify(nextConfig.allianceHeart)) {
    parts.push("تعديل بيانات قرعة قلب التحالف");
  }

  return parts.length > 0 ? parts.join(" · ") : "تحديث إعدادات في لوحة التحكم";
}

export const DEFAULT_USER_PERMISSIONS = {
  fullAccess: false,
  canInviteUsers: false,
  canManageSupervisors: false
};

export function normalizePermissions(rawPermissions, role = "member") {
  if (role === "admin") {
    return {
      fullAccess: true,
      canInviteUsers: true,
      canManageSupervisors: true
    };
  }
  const p = rawPermissions && typeof rawPermissions === "object" ? rawPermissions : {};
  return {
    fullAccess: Boolean(p.fullAccess),
    canInviteUsers: Boolean(p.canInviteUsers),
    canManageSupervisors: Boolean(p.canManageSupervisors)
  };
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

export function isPrimaryAdmin(user) {
  return Boolean(user && user.role === "admin");
}

export function hasFullAccess(user) {
  if (!user || user.enabled === false) return false;
  if (isPrimaryAdmin(user)) return true;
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
 * - Sections containing any messages can ONLY be deleted by primary admin.
 * - Sections created by admin (or built-in defaults) CANNOT be deleted by anyone except primary admin.
 * - Sections created by a member (createdBy === user.id) can be deleted by that creator ONLY when empty of messages, and can always be deleted by primary admin.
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

  if (creator === "admin") {
    return {
      allowed: false,
      reason: "الأقسام التي أنشأها المدير (Admin) محمية ولا يمكن لأي عضو حذفها."
    };
  }

  if (msgCount > 0) {
    return {
      allowed: false,
      reason: "لا يمكن حذف قسم يحتوي على رسائل إلا من قبل المدير (Admin) فقط."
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
  const perms = normalizePermissions(permissions, "member");
  const secCount = normalizeAssignedSections(assignedSections).length;
  if (perms.fullAccess) return "crown";
  if (perms.canManageSupervisors || perms.canInviteUsers || secCount >= 3) return "star";
  if (secCount >= 1) return "flower";
  return "award";
}

export function getMemberPrivilegeMeta(user) {
  if (!user) {
    return {
      score: 0,
      tier: "restricted",
      colorHex: "#64748B",
      rank: "award"
    };
  }
  if (user.role === "admin") {
    return {
      score: 1000,
      tier: "founder",
      colorHex: "#F59E0B",
      rank: "shield"
    };
  }
  const perms = normalizePermissions(user.permissions, user.role);
  const secCount = normalizeAssignedSections(user.assignedSections).length;
  const rank = normalizeMemberRank(user.rank, "member", perms, user.assignedSections);
  let score = secCount * 10;
  if (perms.fullAccess) score += 200;
  if (perms.canManageSupervisors) score += 80;
  if (perms.canInviteUsers) score += 40;

  if (perms.fullAccess) {
    return { score, tier: "full_admin", colorHex: "#A855F7", rank };
  }
  if (perms.canManageSupervisors || perms.canInviteUsers || secCount >= 3) {
    return { score, tier: "senior_supervisor", colorHex: "#10B981", rank };
  }
  if (secCount >= 1) {
    return { score, tier: "supervisor", colorHex: "#38BDF8", rank };
  }
  return { score: 0, tier: "pending", colorHex: "#94A3B8", rank };
}

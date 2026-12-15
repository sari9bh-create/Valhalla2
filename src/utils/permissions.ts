import {
  AppConfig,
  BadgeDisplayConfig,
  DashboardLang,
  MemberRankId,
  SectionConfig,
  SectionIconId,
  UserPermissions,
  UserPublic,
  UserRole
} from "../types";

export const ALLIANCE_LOGO_PATH = "/assets/aistudio/Picsart_26-11-12_19-04-25-252_e2817f95.png";

export const DEFAULT_USER_PERMISSIONS_CLIENT: UserPermissions = {
  fullAccess: false,
  canInviteUsers: false,
  canManageSupervisors: false,
  canRunCheck: false,
  canManageSectionsReview: false
};

export const DEFAULT_BADGE_DISPLAY_CLIENT: BadgeDisplayConfig = {
  showRankIcon: true,
  showTitle: true,
  showColoredCard: true,
  showSectionIcons: true,
  showSectionNames: true
};

export function normalizePermissionsClient(
  raw?: Partial<UserPermissions> | null,
  role: UserRole = "member"
): UserPermissions {
  if (role === "admin" || role === "secondary_admin") {
    return {
      fullAccess: true,
      canInviteUsers: true,
      canManageSupervisors: true,
      canRunCheck: true,
      canManageSectionsReview: true
    };
  }
  return {
    fullAccess: Boolean(raw?.fullAccess),
    canInviteUsers: Boolean(raw?.canInviteUsers),
    canManageSupervisors: Boolean(raw?.canManageSupervisors),
    canRunCheck: Boolean(raw?.canRunCheck),
    canManageSectionsReview: Boolean(raw?.canManageSectionsReview)
  };
}

export function normalizeBadgeDisplayClient(
  raw?: Partial<BadgeDisplayConfig> | null
): BadgeDisplayConfig {
  return {
    showRankIcon: raw?.showRankIcon !== false,
    showTitle: raw?.showTitle !== false,
    showColoredCard: raw?.showColoredCard !== false,
    showSectionIcons: raw?.showSectionIcons !== false,
    showSectionNames: raw?.showSectionNames !== false
  };
}

export function normalizeNameColorClient(raw?: string | null): string {
  const clean = String(raw || "").trim().toUpperCase();
  return /^#[0-9A-F]{6}$/.test(clean) ? clean : "";
}

export function normalizeAssignedSectionsClient(raw?: string[] | null): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const s of raw) {
    const clean = String(s || "").trim();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      out.push(clean);
    }
  }
  return out;
}

export function isPrimaryAdminClient(user?: UserPublic | null): boolean {
  return Boolean(user && user.role === "admin");
}

export function isSecondaryAdminClient(user?: UserPublic | null): boolean {
  return Boolean(user && user.role === "secondary_admin");
}

export function isSiteAdminClient(user?: UserPublic | null): boolean {
  return isPrimaryAdminClient(user) || isSecondaryAdminClient(user);
}

export function hasFullAccessClient(user?: UserPublic | null): boolean {
  if (!user || user.enabled === false) return false;
  if (isSiteAdminClient(user)) return true;
  return Boolean(user.permissions?.fullAccess);
}

export function canInviteUsersClient(user?: UserPublic | null): boolean {
  if (!user || user.enabled === false) return false;
  if (hasFullAccessClient(user)) return true;
  return Boolean(user.permissions?.canInviteUsers);
}

export function canManageSupervisorsClient(user?: UserPublic | null): boolean {
  if (!user || user.enabled === false) return false;
  if (hasFullAccessClient(user)) return true;
  return Boolean(user.permissions?.canManageSupervisors);
}

export function canChooseMemberStyleClient(user?: UserPublic | null): boolean {
  if (!user || user.enabled === false) return false;
  return isSiteAdminClient(user) || hasFullAccessClient(user) || canManageSupervisorsClient(user);
}

export function canEditMemberTitleClient(user?: UserPublic | null): boolean {
  return canChooseMemberStyleClient(user);
}

export function canRunCheckClient(user?: UserPublic | null): boolean {
  if (!user || user.enabled === false) return false;
  if (isSiteAdminClient(user)) return true;
  const isSupervisorUser =
    hasFullAccessClient(user) ||
    canManageSupervisorsClient(user) ||
    normalizeAssignedSectionsClient(user.assignedSections).length > 0;
  return isSupervisorUser && Boolean(user.permissions?.canRunCheck);
}

export function canReviewSectionsClient(user?: UserPublic | null): boolean {
  if (!user || user.enabled === false) return false;
  if (hasFullAccessClient(user)) return true;
  return Boolean(user.permissions?.canManageSectionsReview);
}

export function canManageSectionClient(
  user?: UserPublic | null,
  section?: SectionConfig | null,
  sectionId = ""
): boolean {
  if (!user || user.enabled === false) return false;
  if (hasFullAccessClient(user)) return true;
  const targetId = String(sectionId || section?.id || "").trim();
  if (!targetId) return false;
  if (section?.createdBy && section.createdBy === user.id) return true;
  return normalizeAssignedSectionsClient(user.assignedSections).includes(targetId);
}

export function canCreateSectionClient(user?: UserPublic | null): boolean {
  if (!user || user.enabled === false) return false;
  if (hasFullAccessClient(user) || canManageSupervisorsClient(user)) return true;
  return normalizeAssignedSectionsClient(user.assignedSections).length > 0;
}

export function countMessagesInSectionClient(
  config: AppConfig | null | undefined,
  sectionId: string
): number {
  const sid = String(sectionId || "").trim();
  if (!sid || !config) return 0;
  if (sid === "gollion") {
    return (config.gollionMessages || []).filter((m) => !m.channel || m.channel === "gollion").length;
  }
  const wCount = (config.weeklyMessages || []).filter((m) => m.channel === sid).length;
  const gCount = (config.gollionMessages || []).filter((m) => m.channel === sid).length;
  return wCount + gCount;
}

export function canDeleteSectionClient(
  user: UserPublic | null | undefined,
  section: SectionConfig | null | undefined,
  config: AppConfig | null | undefined,
  lang: DashboardLang = "ar"
): { allowed: boolean; reason: string | null } {
  if (!user || user.enabled === false || !section) {
    return {
      allowed: false,
      reason:
        lang === "en"
          ? "Not authorized."
          : lang === "ru"
          ? "Нет доступа."
          : "الحساب غير مصرح له."
    };
  }

  if (isPrimaryAdminClient(user)) {
    return { allowed: true, reason: null };
  }

  const creator = String(section.createdBy || "admin");
  const msgCount = countMessagesInSectionClient(config, section.id);

  if (isSecondaryAdminClient(user) && creator !== "admin") {
    return { allowed: true, reason: null };
  }

  if (creator === "admin") {
    return {
      allowed: false,
      reason:
        lang === "en"
          ? "Sections created by Primary Admin cannot be deleted."
          : lang === "ru"
          ? "Разделы, созданные Главным Админом, защищены."
          : "الأقسام التي أنشأها المدير الأساسي محمية ولا يمكن حذفها."
    };
  }

  if (msgCount > 0) {
    return {
      allowed: false,
      reason:
        lang === "en"
          ? "Sections with messages can only be deleted by Admin."
          : lang === "ru"
          ? "Разделы с сообщениями может удалить только админ."
          : "لا يمكن حذف قسم يحتوي على رسائل إلا من قبل المدير فقط."
    };
  }

  if (creator !== user.id) {
    return {
      allowed: false,
      reason:
        lang === "en"
          ? "You can only delete empty sections that you created yourself."
          : lang === "ru"
          ? "Вы можете удалить только созданные вами пустые разделы."
          : "يمكنك فقط حذف الأقسام الفارغة التي قمت بإنشائها بنفسك."
    };
  }

  return { allowed: true, reason: null };
}

export type PrivilegeTier =
  | "founder"
  | "secondary_admin"
  | "full_admin"
  | "senior_supervisor"
  | "supervisor"
  | "pending";

export function normalizeMemberRankClient(
  rawRank?: string | null,
  role: UserRole = "member",
  permissions?: Partial<UserPermissions> | null,
  assignedSections?: string[] | null
): MemberRankId {
  if (role === "admin") return "shield";
  const valid: MemberRankId[] = [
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
  const clean = String(rawRank || "").trim().toLowerCase() as MemberRankId;
  if (valid.includes(clean)) return clean;
  if (role === "secondary_admin") return "crown";
  const perms = normalizePermissionsClient(permissions, "member");
  const secCount = normalizeAssignedSectionsClient(assignedSections).length;
  if (perms.fullAccess) return "crown";
  if (perms.canManageSupervisors || perms.canInviteUsers || perms.canManageSectionsReview || secCount >= 3) return "star";
  if (secCount >= 1) return "flower";
  return "award";
}

export function getDefaultSectionIcon(section?: SectionConfig | null): SectionIconId {
  if (section?.icon) return section.icon;
  switch (section?.id) {
    case "arcadia":
      return "swords";
    case "tank":
      return "shield";
    case "siege":
      return "crown";
    case "gollion":
      return "flame";
    case "events":
      return "trophy";
    case "turbo":
      return "zap";
    case "vs":
      return "crosshair";
    case "heart":
      return "heart";
    default:
      return "sparkles";
  }
}

export interface MemberPrivilegeMeta {
  score: number;
  tier: PrivilegeTier;
  colorHex: string;
  titleColorHex: string;
  rank: MemberRankId;
  tierLabel: Record<DashboardLang, string>;
}

export function getMemberPrivilegeMetaClient(user?: UserPublic | null): MemberPrivilegeMeta {
  if (!user || user.enabled === false) {
    const colorHex = normalizeNameColorClient(user?.nameColor) || "#64748B";
    return {
      score: 0,
      tier: "pending",
      colorHex,
      titleColorHex: normalizeNameColorClient(user?.titleColor) || colorHex,
      rank: "award",
      tierLabel: { ar: "متوقف", en: "Disabled", ru: "Отключён" }
    };
  }
  const customColor = normalizeNameColorClient(user.nameColor);
  const customTitleColor = normalizeNameColorClient(user.titleColor);

  if (user.role === "admin") {
    const colorHex = customColor || "#F59E0B";
    return {
      score: 1000,
      tier: "founder",
      colorHex,
      titleColorHex: customTitleColor || colorHex,
      rank: "shield",
      tierLabel: { ar: "المدير الأساسي", en: "Primary Admin", ru: "Главный Админ" }
    };
  }
  if (user.role === "secondary_admin") {
    const rank = normalizeMemberRankClient(user.rank, "secondary_admin", user.permissions, user.assignedSections);
    const colorHex = customColor || "#F59E0B";
    return {
      score: 800,
      tier: "secondary_admin",
      colorHex,
      titleColorHex: customTitleColor || colorHex,
      rank,
      tierLabel: { ar: "أدمن", en: "Admin", ru: "Админ" }
    };
  }

  const perms = normalizePermissionsClient(user.permissions, "member");
  const secCount = normalizeAssignedSectionsClient(user.assignedSections).length;
  const rank = normalizeMemberRankClient(user.rank, "member", perms, user.assignedSections);
  let score = secCount * 10;
  if (perms.fullAccess) score += 200;
  if (perms.canManageSupervisors) score += 80;
  if (perms.canManageSectionsReview) score += 60;
  if (perms.canInviteUsers) score += 40;
  if (perms.canRunCheck) score += 20;

  if (perms.fullAccess) {
    const colorHex = customColor || "#A855F7";
    return {
      score,
      tier: "full_admin",
      colorHex,
      titleColorHex: customTitleColor || colorHex,
      rank,
      tierLabel: { ar: "إدارة", en: "Manager", ru: "Управляющий" }
    };
  }
  if (perms.canManageSupervisors || perms.canInviteUsers || perms.canManageSectionsReview || secCount >= 3) {
    const colorHex = customColor || "#10B981";
    return {
      score,
      tier: "senior_supervisor",
      colorHex,
      titleColorHex: customTitleColor || colorHex,
      rank,
      tierLabel: { ar: "مشرف أول", en: "Senior Supervisor", ru: "Старший модератор" }
    };
  }
  if (secCount >= 1) {
    const colorHex = customColor || "#0EA5E9";
    return {
      score,
      tier: "supervisor",
      colorHex,
      titleColorHex: customTitleColor || colorHex,
      rank,
      tierLabel: { ar: "مشرف قسم", en: "Section Supervisor", ru: "Модератор раздела" }
    };
  }
  const colorHex = customColor || "#94A3B8";
  return {
    score: 0,
    tier: "pending",
    colorHex,
    titleColorHex: customTitleColor || colorHex,
    rank,
    tierLabel: { ar: "عضو", en: "Member", ru: "Участник" }
  };
}

import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_CONFIG } from "./defaultConfig.js";
import {
  appendAuditLogEntry,
  canChooseMemberStyle,
  canCreateSection,
  canEditMemberTitle,
  canInviteUsers,
  canManageSection,
  canManageSupervisors,
  canRunCheck,
  countMessagesInSection,
  evaluateSectionDeletePermission,
  getMemberPrivilegeMeta,
  hasDuplicateMemberName,
  hasFullAccess,
  isPrimaryAdmin,
  isRedHatIdentity,
  isSecondaryAdmin,
  isSiteAdmin,
  normalizeBadgeDisplay,
  normalizeNameColor,
  normalizePermissions,
  resolveTranslationApiKey
} from "./rbac.js";
import { mergeWithDefaults, sanitizeConfigForClient } from "./storage.js";

const primaryAdmin = {
  id: "usr_admin",
  role: "admin",
  name: "القائد الأعلى",
  title: "مؤسس التحالف",
  username: "admin_secret",
  email: "admin@valhalla.gg",
  assignedSections: Object.keys(DEFAULT_CONFIG.sections),
  permissions: {
    fullAccess: true,
    canInviteUsers: true,
    canManageSupervisors: true,
    canRunCheck: true
  },
  enabled: true
};

const redhatUserRaw = {
  id: "usr_redhat",
  role: "member",
  name: "Redhat",
  title: "مدير الموقع",
  username: "redhat",
  email: "redhat@valhalla.gg",
  assignedSections: [],
  permissions: {
    fullAccess: false,
    canInviteUsers: false,
    canManageSupervisors: false,
    canRunCheck: false
  },
  enabled: true
};

const fullSupervisor = {
  id: "usr_full",
  role: "member",
  name: "نائب القائد",
  title: "نائب أول",
  username: "deputy",
  email: "deputy@valhalla.gg",
  assignedSections: ["arcadia", "siege"],
  permissions: {
    fullAccess: true,
    canInviteUsers: true,
    canManageSupervisors: true,
    canRunCheck: true
  },
  enabled: true
};

const sectionSupervisor = {
  id: "usr_sup",
  role: "member",
  name: "مشرف أركاديا",
  title: "مشرف فعاليات",
  username: "sup1",
  email: "sup1@valhalla.gg",
  assignedSections: ["arcadia", "events", "turbo"],
  permissions: {
    fullAccess: false,
    canInviteUsers: true,
    canManageSupervisors: false,
    canRunCheck: false
  },
  enabled: true
};

const coSupervisorWithCheck = {
  id: "usr_sup2",
  role: "member",
  name: "مشرف مساعد",
  title: "مشرف مساعد",
  username: "sup2",
  email: "sup2@valhalla.gg",
  assignedSections: ["arcadia"],
  permissions: {
    fullAccess: false,
    canInviteUsers: false,
    canManageSupervisors: false,
    canRunCheck: true
  },
  enabled: true
};

const pendingInvite = {
  id: "usr_pending",
  role: "member",
  name: "عضو جديد",
  title: "",
  username: "newbie",
  email: "newbie@valhalla.gg",
  assignedSections: [],
  permissions: {
    fullAccess: false,
    canInviteUsers: false,
    canManageSupervisors: false,
    canRunCheck: true
  },
  enabled: true
};

test("Section deletion enforces strict owner, secondary_admin, and message rules", () => {
  const cfg = {
    ...DEFAULT_CONFIG,
    sections: {
      ...DEFAULT_CONFIG.sections,
      member_empty: {
        id: "member_empty",
        name: "قسم عضو فارغ",
        title: "قسم عضو فارغ",
        color: 0x5865f2,
        enabled: true,
        thumbnail: "",
        image: "",
        createdBy: sectionSupervisor.id
      },
      member_nonempty: {
        id: "member_nonempty",
        name: "قسم عضو برسائل",
        title: "قسم عضو برسائل",
        color: 0x5865f2,
        enabled: true,
        thumbnail: "",
        image: "",
        createdBy: sectionSupervisor.id
      }
    },
    weeklyMessages: [
      ...DEFAULT_CONFIG.weeklyMessages,
      {
        id: "m_member_1",
        taskName: "مهمة داخل قسم العضو",
        enabled: true,
        days: [1],
        times: ["12:00"],
        channel: "member_nonempty",
        thumbnail: "",
        image: "",
        text: "نص"
      }
    ]
  };

  const secondaryAdmin = { ...redhatUserRaw, role: "secondary_admin" };

  assert.equal(evaluateSectionDeletePermission(primaryAdmin, cfg.sections.arcadia, cfg).allowed, true);
  assert.equal(evaluateSectionDeletePermission(primaryAdmin, cfg.sections.member_nonempty, cfg).allowed, true);

  // Secondary admin (Redhat) can delete member sections, but primary admin sections stay protected
  assert.equal(evaluateSectionDeletePermission(secondaryAdmin, cfg.sections.arcadia, cfg).allowed, false);
  assert.equal(evaluateSectionDeletePermission(secondaryAdmin, cfg.sections.member_nonempty, cfg).allowed, true);

  // Regular full-access member CANNOT delete admin-created sections or non-empty sections
  assert.equal(evaluateSectionDeletePermission(fullSupervisor, cfg.sections.arcadia, cfg).allowed, false);
  assert.equal(evaluateSectionDeletePermission(fullSupervisor, cfg.sections.member_nonempty, cfg).allowed, false);
  assert.equal(evaluateSectionDeletePermission(fullSupervisor, cfg.sections.member_empty, cfg).allowed, false);

  // Creator CAN delete their own empty section, but CANNOT delete if it has messages
  assert.equal(countMessagesInSection(cfg, "member_empty"), 0);
  assert.equal(countMessagesInSection(cfg, "member_nonempty"), 1);
  assert.equal(evaluateSectionDeletePermission(sectionSupervisor, cfg.sections.member_empty, cfg).allowed, true);
  assert.equal(evaluateSectionDeletePermission(sectionSupervisor, cfg.sections.member_nonempty, cfg).allowed, false);

  // Other members cannot delete someone else's section even if empty
  assert.equal(evaluateSectionDeletePermission(coSupervisorWithCheck, cfg.sections.member_empty, cfg).allowed, false);
});

test("RBAC check permission, rank styling access, and zero-permission restrictions work accurately", () => {
  const secArcadia = DEFAULT_CONFIG.sections.arcadia;
  const secSiege = DEFAULT_CONFIG.sections.siege;

  assert.equal(isPrimaryAdmin(primaryAdmin), true);
  assert.equal(isPrimaryAdmin(fullSupervisor), false);
  assert.equal(hasFullAccess(fullSupervisor), true);
  assert.equal(canInviteUsers(sectionSupervisor), true);
  assert.equal(canManageSupervisors(fullSupervisor), true);
  assert.equal(canManageSupervisors(sectionSupervisor), false);

  // Special rank, title edit & style selection: allowed only for admins/managers, NOT section-only supervisors
  assert.equal(canChooseMemberStyle(primaryAdmin), true);
  assert.equal(canChooseMemberStyle(fullSupervisor), true);
  assert.equal(canChooseMemberStyle(sectionSupervisor), false);
  assert.equal(canChooseMemberStyle(coSupervisorWithCheck), false);
  assert.equal(canEditMemberTitle(primaryAdmin), true);
  assert.equal(canEditMemberTitle(fullSupervisor), true);
  assert.equal(canEditMemberTitle(sectionSupervisor), false);
  assert.equal(canEditMemberTitle(pendingInvite), false);

  // Manual check execution: requires BOTH supervisor/admin status AND canRunCheck permission
  assert.equal(canRunCheck(primaryAdmin), true);
  assert.equal(canRunCheck(sectionSupervisor), false);
  assert.equal(canRunCheck(coSupervisorWithCheck), true);
  assert.equal(canRunCheck(pendingInvite), false);

  // Section sharing & zero-permission member check
  assert.equal(canManageSection(sectionSupervisor, secArcadia, "arcadia"), true);
  assert.equal(canManageSection(coSupervisorWithCheck, secArcadia, "arcadia"), true);
  assert.equal(canManageSection(coSupervisorWithCheck, secSiege, "siege"), false);

  assert.equal(canManageSection({ ...pendingInvite, assignedSections: [] }, secArcadia, "arcadia"), false);
  assert.equal(canCreateSection(pendingInvite), false);
  assert.equal(canCreateSection(sectionSupervisor), true);

  assert.deepEqual(normalizePermissions(undefined, "member"), {
    fullAccess: false,
    canInviteUsers: false,
    canManageSupervisors: false,
    canRunCheck: false
  });
});

test("Stealth Primary Admin is 100% invisible to Redhat and supervisors, and Redhat auto-promotes to secondary_admin", () => {
  assert.equal(isRedHatIdentity(redhatUserRaw), true);
  assert.equal(isRedHatIdentity({ name: "Red Hat", username: "red hat" }), true);

  const merged = mergeWithDefaults({
    ...DEFAULT_CONFIG,
    siteTranslationApiKey: "AIza_GLOBAL_SECRET",
    sections: {
      ...DEFAULT_CONFIG.sections,
      arcadia: { ...DEFAULT_CONFIG.sections.arcadia, translationApiKey: "AIza_ARCADIA_KEY" },
      siege: { ...DEFAULT_CONFIG.sections.siege, translationApiKey: "AIza_SIEGE_KEY" }
    },
    users: [primaryAdmin, redhatUserRaw, fullSupervisor, coSupervisorWithCheck, pendingInvite],
    auditLog: appendAuditLogEntry([], {
      actor: redhatUserRaw,
      action: "login",
      details: "دخول"
    }),
    siteSnapshot: { savedAt: "2026-12-14T10:00:00.000Z", savedBy: "admin", data: {} }
  });

  const promotedRedhat = merged.users.find((u: any) => u.id === "usr_redhat");
  assert.equal(promotedRedhat?.role, "secondary_admin");
  assert.equal(isSecondaryAdmin(promotedRedhat), true);
  assert.equal(isSiteAdmin(promotedRedhat), true);
  assert.equal(promotedRedhat?.permissions?.canRunCheck, true);

  // Redhat (Secondary Admin) view: Primary Admin is COMPLETELY absent, auditLog & snapshot hidden, global key visible
  const redhatView = sanitizeConfigForClient(merged, promotedRedhat);
  assert.equal(redhatView.users.some((u: any) => u.role === "admin"), false);
  assert.equal(redhatView.users.some((u: any) => u.id === "usr_redhat"), true);
  assert.equal(redhatView.auditLog, undefined);
  assert.equal(redhatView.siteSnapshotMeta, undefined);
  assert.equal(redhatView.siteTranslationApiKey, "AIza_GLOBAL_SECRET");
  assert.equal(redhatView.hasGlobalTranslationKey, true);

  // Supervisor view: Primary Admin absent, other members' emails hidden, section key only for assigned sections
  const coView = sanitizeConfigForClient(merged, coSupervisorWithCheck);
  assert.equal(coView.users.some((u: any) => u.role === "admin"), false);
  assert.equal(coView.auditLog, undefined);
  assert.equal(coView.siteSnapshotMeta, undefined);
  assert.equal(coView.siteTranslationApiKey, "");
  assert.equal(coView.sections.arcadia.translationApiKey, "AIza_ARCADIA_KEY");
  assert.equal(coView.sections.siege.translationApiKey, "");
  assert.equal(coView.sections.siege.hasTranslationApiKey, true);
  assert.equal(coView.users.find((u: any) => u.id === fullSupervisor.id)?.email, "");
  assert.equal(coView.users.find((u: any) => u.id === coSupervisorWithCheck.id)?.email, "sup2@valhalla.gg");

  // Primary Admin view: sees everything including self, Redhat, auditLog, and siteSnapshotMeta
  const adminView = sanitizeConfigForClient(merged, primaryAdmin);
  assert.equal(adminView.users.some((u: any) => u.role === "admin"), true);
  assert.equal(adminView.users.some((u: any) => u.role === "secondary_admin"), true);
  assert.equal(adminView.siteTranslationApiKey, "AIza_GLOBAL_SECRET");
  assert.equal(adminView.users[0].email, "admin@valhalla.gg");
  assert.equal(Array.isArray(adminView.auditLog), true);
  assert.equal(adminView.auditLog.length, 1);
  assert.equal(adminView.siteSnapshotMeta?.savedAt, "2026-12-14T10:00:00.000Z");
});

test("Translation API key resolves section key -> site global key -> env fallback", () => {
  const cfg = {
    ...DEFAULT_CONFIG,
    siteTranslationApiKey: "SITE_KEY_123",
    sections: {
      ...DEFAULT_CONFIG.sections,
      arcadia: { ...DEFAULT_CONFIG.sections.arcadia, translationApiKey: "SEC_KEY_456" },
      siege: { ...DEFAULT_CONFIG.sections.siege, translationApiKey: "" }
    }
  };
  assert.equal(resolveTranslationApiKey(cfg, "arcadia"), "SEC_KEY_456");
  assert.equal(resolveTranslationApiKey(cfg, "siege"), "SITE_KEY_123");
});

test("Custom nameColor, badgeDisplay defaults, unique names, and privilege scores work accurately", () => {
  const users = [primaryAdmin, fullSupervisor, sectionSupervisor, pendingInvite];
  assert.equal(hasDuplicateMemberName(users, "  نائب القائد "), true);
  assert.equal(hasDuplicateMemberName(users, "نائب القائد", fullSupervisor.id), false);
  assert.equal(hasDuplicateMemberName(users, "اسم فريد تماماً"), false);

  assert.equal(normalizeNameColor(" #ff00aa "), "#FF00AA");
  assert.equal(normalizeNameColor("bad"), "");
  assert.deepEqual(normalizeBadgeDisplay({ showTitle: false }), {
    showRankIcon: true,
    showTitle: false,
    showColoredCard: true,
    showSectionIcons: true,
    showSectionNames: true
  });
  assert.equal(normalizeBadgeDisplay({ showColoredCard: false }).showColoredCard, false);

  const secondaryAdmin = {
    ...redhatUserRaw,
    role: "secondary_admin",
    nameColor: "#E11D48",
    titleColor: "#FACC15"
  };
  const mAdmin = getMemberPrivilegeMeta(primaryAdmin);
  const mSecondary = getMemberPrivilegeMeta(secondaryAdmin);
  const mFull = getMemberPrivilegeMeta(fullSupervisor);
  const mSenior = getMemberPrivilegeMeta(sectionSupervisor);
  const mCo = getMemberPrivilegeMeta(coSupervisorWithCheck);
  const mPending = getMemberPrivilegeMeta(pendingInvite);

  assert.equal(mAdmin.tier, "founder");
  assert.equal(mSecondary.tier, "secondary_admin");
  assert.equal(mSecondary.colorHex, "#E11D48");
  assert.equal(mSecondary.titleColorHex, "#FACC15");
  assert.equal(mFull.titleColorHex, mFull.colorHex);
  assert.equal(mFull.tier, "full_admin");
  assert.equal(mSenior.tier, "senior_supervisor");
  assert.equal(mCo.tier, "supervisor");
  assert.equal(mPending.tier, "pending");

  assert.ok(mAdmin.score > mSecondary.score);
  assert.ok(mSecondary.score > mFull.score);
  assert.ok(mFull.score > mSenior.score);
  assert.ok(mSenior.score > mCo.score);
  assert.ok(mCo.score > mPending.score);
});

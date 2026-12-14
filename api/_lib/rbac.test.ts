import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_CONFIG } from "./defaultConfig.js";
import {
  canCreateSection,
  canInviteUsers,
  canManageSection,
  canManageSupervisors,
  countMessagesInSection,
  evaluateSectionDeletePermission,
  getMemberPrivilegeMeta,
  hasDuplicateMemberName,
  hasFullAccess,
  isPrimaryAdmin,
  normalizePermissions,
  resolveTranslationApiKey
} from "./rbac.js";
import { sanitizeConfigForClient } from "./storage.js";

const primaryAdmin = {
  id: "usr_admin",
  role: "admin",
  name: "القائد الأعلى",
  title: "مؤسس التحالف",
  username: "admin_secret",
  email: "admin@valhalla.gg",
  assignedSections: Object.keys(DEFAULT_CONFIG.sections),
  permissions: { fullAccess: true, canInviteUsers: true, canManageSupervisors: true },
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
  permissions: { fullAccess: true, canInviteUsers: true, canManageSupervisors: true },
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
  permissions: { fullAccess: false, canInviteUsers: true, canManageSupervisors: false },
  enabled: true
};

const coSupervisor = {
  id: "usr_sup2",
  role: "member",
  name: "مشرف مساعد",
  title: "مشرف مساعد",
  username: "sup2",
  email: "sup2@valhalla.gg",
  assignedSections: ["arcadia"],
  permissions: { fullAccess: false, canInviteUsers: false, canManageSupervisors: false },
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
  permissions: { fullAccess: false, canInviteUsers: false, canManageSupervisors: false },
  enabled: true
};

test("Section deletion enforces strict owner and message rules", () => {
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

  // Primary admin can delete anything (even admin sections with messages)
  assert.equal(evaluateSectionDeletePermission(primaryAdmin, cfg.sections.arcadia, cfg).allowed, true);
  assert.equal(evaluateSectionDeletePermission(primaryAdmin, cfg.sections.member_nonempty, cfg).allowed, true);

  // Full-access non-primary member CANNOT delete admin-created sections or non-empty sections
  assert.equal(evaluateSectionDeletePermission(fullSupervisor, cfg.sections.arcadia, cfg).allowed, false);
  assert.equal(evaluateSectionDeletePermission(fullSupervisor, cfg.sections.member_nonempty, cfg).allowed, false);
  assert.equal(evaluateSectionDeletePermission(fullSupervisor, cfg.sections.member_empty, cfg).allowed, false);

  // Creator CAN delete their own empty section, but CANNOT delete if it has messages
  assert.equal(countMessagesInSection(cfg, "member_empty"), 0);
  assert.equal(countMessagesInSection(cfg, "member_nonempty"), 1);
  assert.equal(evaluateSectionDeletePermission(sectionSupervisor, cfg.sections.member_empty, cfg).allowed, true);
  assert.equal(evaluateSectionDeletePermission(sectionSupervisor, cfg.sections.member_nonempty, cfg).allowed, false);

  // Other members cannot delete someone else's section even if empty
  assert.equal(evaluateSectionDeletePermission(coSupervisor, cfg.sections.member_empty, cfg).allowed, false);
});

test("Multi-supervisor section assignment and zero-permission new member restrictions work accurately", () => {
  const secArcadia = DEFAULT_CONFIG.sections.arcadia;
  const secSiege = DEFAULT_CONFIG.sections.siege;

  assert.equal(isPrimaryAdmin(primaryAdmin), true);
  assert.equal(isPrimaryAdmin(fullSupervisor), false);
  assert.equal(hasFullAccess(fullSupervisor), true);
  assert.equal(canInviteUsers(sectionSupervisor), true);
  assert.equal(canManageSupervisors(fullSupervisor), true);
  assert.equal(canManageSupervisors(sectionSupervisor), false);

  // Multiple supervisors can share management of the same section
  assert.equal(canManageSection(sectionSupervisor, secArcadia, "arcadia"), true);
  assert.equal(canManageSection(coSupervisor, secArcadia, "arcadia"), true);
  assert.equal(canManageSection(coSupervisor, secSiege, "siege"), false);

  // Zero-permission invited member cannot manage or create any section
  assert.equal(canManageSection(pendingInvite, secArcadia, "arcadia"), false);
  assert.equal(canManageSection(pendingInvite, secSiege, "siege"), false);
  assert.equal(canCreateSection(pendingInvite), false);
  assert.equal(canCreateSection(sectionSupervisor), true);
  assert.deepEqual(normalizePermissions(undefined, "member"), {
    fullAccess: false,
    canInviteUsers: false,
    canManageSupervisors: false
  });
});

test("Admin privacy redacts admin username/email/permissions and hides all other users emails from supervisors", () => {
  const cfg = {
    ...DEFAULT_CONFIG,
    siteTranslationApiKey: "AIza_GLOBAL_SECRET",
    sections: {
      ...DEFAULT_CONFIG.sections,
      arcadia: {
        ...DEFAULT_CONFIG.sections.arcadia,
        translationApiKey: "AIza_ARCADIA_KEY"
      },
      siege: {
        ...DEFAULT_CONFIG.sections.siege,
        translationApiKey: "AIza_SIEGE_KEY"
      }
    },
    users: [primaryAdmin, fullSupervisor, coSupervisor, pendingInvite]
  };

  // Even a full-access member NEVER sees Primary Admin's email/username/permissions or other members' emails
  const fullView = sanitizeConfigForClient(cfg, fullSupervisor);
  const adminRowInFullView = fullView.users.find((u: any) => u.role === "admin");
  const coRowInFullView = fullView.users.find((u: any) => u.id === coSupervisor.id);
  const selfRowInFullView = fullView.users.find((u: any) => u.id === fullSupervisor.id);
  assert.equal(adminRowInFullView?.name, "القائد الأعلى");
  assert.equal(adminRowInFullView?.title, "مؤسس التحالف");
  assert.equal(adminRowInFullView?.username, "");
  assert.equal(adminRowInFullView?.email, "");
  assert.equal(adminRowInFullView?.rank, "shield");
  assert.deepEqual(adminRowInFullView?.assignedSections, []);
  assert.equal(adminRowInFullView?.permissions?.fullAccess, false);
  assert.equal(coRowInFullView?.email, "");
  assert.equal(selfRowInFullView?.email, "deputy@valhalla.gg");
  assert.equal(fullView.siteTranslationApiKey, "");
  assert.equal(fullView.hasGlobalTranslationKey, true);

  // Co-supervisor sees Arcadia key (assigned), NOT Siege key (unassigned), and no other user emails
  const coView = sanitizeConfigForClient(cfg, coSupervisor);
  assert.equal(coView.sections.arcadia.translationApiKey, "AIza_ARCADIA_KEY");
  assert.equal(coView.sections.siege.translationApiKey, "");
  assert.equal(coView.sections.siege.hasTranslationApiKey, true);
  assert.equal(coView.users.find((u: any) => u.id === fullSupervisor.id)?.email, "");

  // Primary Admin sees everything
  const adminView = sanitizeConfigForClient(cfg, primaryAdmin);
  assert.equal(adminView.siteTranslationApiKey, "AIza_GLOBAL_SECRET");
  assert.equal(adminView.users[0].email, "admin@valhalla.gg");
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

test("Unique display names and privilege tiers rank higher permissions/sections above lower ones", () => {
  const users = [primaryAdmin, fullSupervisor, sectionSupervisor, pendingInvite];
  assert.equal(hasDuplicateMemberName(users, "  نائب القائد "), true);
  assert.equal(hasDuplicateMemberName(users, "نائب القائد", fullSupervisor.id), false);
  assert.equal(hasDuplicateMemberName(users, "اسم فريد تماماً"), false);

  const mAdmin = getMemberPrivilegeMeta(primaryAdmin);
  const mFull = getMemberPrivilegeMeta(fullSupervisor);
  const mSenior = getMemberPrivilegeMeta(sectionSupervisor);
  const mCo = getMemberPrivilegeMeta(coSupervisor);
  const mPending = getMemberPrivilegeMeta(pendingInvite);

  assert.equal(mAdmin.tier, "founder");
  assert.equal(mFull.tier, "full_admin");
  assert.equal(mSenior.tier, "senior_supervisor");
  assert.equal(mCo.tier, "supervisor");
  assert.equal(mPending.tier, "pending");

  assert.ok(mAdmin.score > mFull.score);
  assert.ok(mFull.score > mSenior.score);
  assert.ok(mSenior.score > mCo.score);
  assert.ok(mCo.score > mPending.score);
  assert.notEqual(mFull.colorHex, mCo.colorHex);
  assert.notEqual(mCo.colorHex, mPending.colorHex);
});

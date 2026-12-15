import React, { useMemo, useRef, useState } from "react";
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  EyeOff,
  History,
  KeyRound,
  Languages,
  Lock,
  RotateCcw,
  Save,
  Search,
  ShieldAlert,
  Trash2,
  Upload,
  User,
  UserPlus,
  Users
} from "lucide-react";
import { createTranslator } from "../i18n";
import {
  AppConfig,
  BadgeDisplayConfig,
  DashboardLang,
  MemberRankId,
  UserPermissions,
  UserPublic,
  UserRole
} from "../types";
import {
  colorNumberToHex,
  formatIsoDateAr,
  getLocalizedSectionNameClient,
  readAndCompressImageFile
} from "../utils/clientHelpers";
import {
  DEFAULT_BADGE_DISPLAY_CLIENT,
  DEFAULT_USER_PERMISSIONS_CLIENT,
  canChooseMemberStyleClient,
  canEditMemberTitleClient,
  canInviteUsersClient,
  canManageSupervisorsClient,
  getDefaultSectionIcon,
  getMemberPrivilegeMetaClient,
  hasFullAccessClient,
  isPrimaryAdminClient,
  isSiteAdminClient,
  normalizeAssignedSectionsClient,
  normalizeBadgeDisplayClient,
  normalizeMemberRankClient,
  normalizeNameColorClient,
  normalizePermissionsClient
} from "../utils/permissions";
import { ColorPickerField } from "./ColorPickerField";
import {
  MEMBER_RANK_OPTIONS,
  MemberRankIcon,
  SectionEmblemIcon
} from "./RankAndSectionIcons";

interface AccountSettingsViewProps {
  config: AppConfig;
  lang: DashboardLang;
  onUpdateProfile: (payload: {
    currentPassword: string;
    newName: string;
    newTitle?: string;
    newTitleColor?: string;
    newNameColor?: string;
    newAvatar: string;
    newRank?: MemberRankId;
    newUsername: string;
    newEmail: string;
    newPassword: string;
  }) => Promise<boolean>;
  onCreateUser: (payload: {
    name: string;
    title?: string;
    titleColor?: string;
    avatar: string;
    nameColor?: string;
    badgeDisplay?: BadgeDisplayConfig;
    rank?: MemberRankId;
    role?: UserRole;
    username: string;
    email: string;
    password: string;
    assignedSections?: string[];
    permissions?: UserPermissions;
  }) => Promise<boolean>;
  onUpdateUser: (payload: {
    userId: string;
    name?: string;
    title?: string;
    titleColor?: string;
    avatar?: string;
    nameColor?: string;
    badgeDisplay?: BadgeDisplayConfig;
    rank?: MemberRankId;
    role?: UserRole;
    username?: string;
    email?: string;
    enabled?: boolean;
    password?: string;
    assignedSections?: string[];
    permissions?: UserPermissions;
  }) => Promise<boolean>;
  onDeleteUser: (userId: string) => Promise<boolean>;
  onUpdateGlobalTranslationKey: (apiKey: string) => Promise<boolean>;
  onSaveSiteSnapshot: () => Promise<boolean>;
  onRestoreSiteSnapshot: () => Promise<boolean>;
  onClearAuditLog: () => Promise<boolean>;
  onResetDefaults: () => Promise<void>;
}

const AUDIT_ACTION_LABELS: Record<DashboardLang, Record<string, string>> = {
  ar: {
    login: "تسجيل دخول",
    save_config: "تعديل الموقع",
    create_user: "إنشاء حساب",
    update_user: "تعديل عضو",
    delete_user: "حذف عضو",
    update_profile: "تعديل حساب",
    cron_manual: "تشغيل فحص",
    draw_heart: "سحب قلب التحالف",
    save_site_snapshot: "حفظ نقطة استعادة",
    restore_site_snapshot: "استعادة الموقع",
    clear_audit_log: "تصفير السجل",
    reset_defaults: "إعادة افتراضي"
  },
  en: {
    login: "Login",
    save_config: "Site Update",
    create_user: "Create Member",
    update_user: "Update Member",
    delete_user: "Delete Member",
    update_profile: "Update Profile",
    cron_manual: "Manual Check",
    draw_heart: "Heart Draw",
    save_site_snapshot: "Save Snapshot",
    restore_site_snapshot: "Restore Site",
    clear_audit_log: "Clear Log",
    reset_defaults: "Reset Defaults"
  },
  ru: {
    login: "Вход",
    save_config: "Изменение сайта",
    create_user: "Создание",
    update_user: "Правка участника",
    delete_user: "Удаление",
    update_profile: "Профиль",
    cron_manual: "Проверка",
    draw_heart: "Розыгрыш",
    save_site_snapshot: "Точка восст.",
    restore_site_snapshot: "Восстановление",
    clear_audit_log: "Очистка",
    reset_defaults: "Сброс"
  }
};

function getContrastTextForBg(hex: string): string {
  const clean = String(hex || "").replace("#", "");
  if (!/^[0-9a-fA-F]{6}$/.test(clean)) return "#FFFFFF";
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
  return luminance > 0.78 ? "#0F172A" : "#FFFFFF";
}

export const AccountSettingsView: React.FC<AccountSettingsViewProps> = ({
  config,
  lang,
  onUpdateProfile,
  onCreateUser,
  onUpdateUser,
  onDeleteUser,
  onUpdateGlobalTranslationKey,
  onSaveSiteSnapshot,
  onRestoreSiteSnapshot,
  onClearAuditLog,
  onResetDefaults
}) => {
  const t = createTranslator(lang);
  const isRtl = lang === "ar";
  const me = config.currentUser;
  const isPrimaryAdmin = isPrimaryAdminClient(me);
  const isSiteAdmin = isSiteAdminClient(me);
  const viewerHasFull = hasFullAccessClient(me);
  const viewerCanInvite = canInviteUsersClient(me);
  const viewerCanManageSups = canManageSupervisorsClient(me);
  const viewerCanEditMembers = isSiteAdmin || viewerHasFull || viewerCanManageSups;
  const viewerCanStyleMembers = canChooseMemberStyleClient(me);
  const viewerCanEditTitle = canEditMemberTitleClient(me);
  const [activeAccountPanel, setActiveAccountPanel] = useState<
    "none" | "invite" | "profile" | "translation"
  >("none");

  const sectionsList = useMemo(() => Object.values(config.sections || {}), [config.sections]);

  // Self profile update state
  const [currentPassword, setCurrentPassword] = useState("");
  const [newName, setNewName] = useState(me?.name || config.auth.username || "");
  const [newTitle, setNewTitle] = useState(me?.title || "");
  const [newTitleColor, setNewTitleColor] = useState(() => normalizeNameColorClient(me?.titleColor));
  const [newNameColor, setNewNameColor] = useState(() => normalizeNameColorClient(me?.nameColor));
  const [newAvatar, setNewAvatar] = useState(me?.avatar || "");
  const [newRank, setNewRank] = useState<MemberRankId>(() =>
    normalizeMemberRankClient(me?.rank, me?.role, me?.permissions, me?.assignedSections)
  );
  const [newUsername, setNewUsername] = useState(me?.username || config.auth.username || "");
  const [newEmail, setNewEmail] = useState(me?.email || "");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const selfAvatarInputRef = useRef<HTMLInputElement | null>(null);

  // Admin Global Site Translation Key state
  const [globalKeyInput, setGlobalKeyInput] = useState(config.siteTranslationApiKey || "");
  const [showGlobalKey, setShowGlobalKey] = useState(false);
  const [savingGlobalKey, setSavingGlobalKey] = useState(false);

  // Invite / Create Member state
  const [memberName, setMemberName] = useState("");
  const [memberTitle, setMemberTitle] = useState("");
  const [memberTitleColor, setMemberTitleColor] = useState("");
  const [memberAvatar, setMemberAvatar] = useState("");
  const [memberNameColor, setMemberNameColor] = useState("");
  const [memberBadgeDisplay, setMemberBadgeDisplay] = useState<BadgeDisplayConfig>({
    ...DEFAULT_BADGE_DISPLAY_CLIENT
  });
  const [memberRank, setMemberRank] = useState<MemberRankId>("star");
  const [memberRole, setMemberRole] = useState<UserRole>("member");
  const [memberUsername, setMemberUsername] = useState("");
  const [memberEmail, setMemberEmail] = useState("");
  const [memberPassword, setMemberPassword] = useState("");
  const [memberSections, setMemberSections] = useState<string[]>([]);
  const [memberPerms, setMemberPerms] = useState<UserPermissions>({
    ...DEFAULT_USER_PERMISSIONS_CLIENT
  });
  const [creatingMember, setCreatingMember] = useState(false);
  const [lastCreatedCreds, setLastCreatedCreds] = useState<{
    name: string;
    username: string;
    email: string;
    password: string;
  } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);
  const inviteAvatarInputRef = useRef<HTMLInputElement | null>(null);

  // Edit Existing Member state
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [editUserForm, setEditUserForm] = useState<{
    name: string;
    title: string;
    titleColor: string;
    avatar: string;
    nameColor: string;
    badgeDisplay: BadgeDisplayConfig;
    rank: MemberRankId;
    role: UserRole;
    username: string;
    email: string;
    password: string;
    assignedSections: string[];
    permissions: UserPermissions;
  }>({
    name: "",
    title: "",
    titleColor: "",
    avatar: "",
    nameColor: "",
    badgeDisplay: { ...DEFAULT_BADGE_DISPLAY_CLIENT },
    rank: "award",
    role: "member",
    username: "",
    email: "",
    password: "",
    assignedSections: [],
    permissions: { ...DEFAULT_USER_PERMISSIONS_CLIENT }
  });
  const editAvatarInputRef = useRef<HTMLInputElement | null>(null);

  // Stealth Primary Admin Vault state
  const [savingSnapshot, setSavingSnapshot] = useState(false);
  const [restoringSnapshot, setRestoringSnapshot] = useState(false);
  const [confirmRestoreSnap, setConfirmRestoreSnap] = useState(false);
  const [auditQuery, setAuditQuery] = useState("");

  // Sort members cleanly by privilege score -> name
  const sortedUsers = useMemo(() => {
    const list = [...(config.users || [])];
    list.sort((a, b) => {
      const scoreA = getMemberPrivilegeMetaClient(a).score;
      const scoreB = getMemberPrivilegeMetaClient(b).score;
      if (scoreA !== scoreB) return scoreB - scoreA;
      return String(a.name || "").localeCompare(String(b.name || ""));
    });
    return list;
  }, [config.users]);

  const filteredAuditLog = useMemo(() => {
    const entries = config.auditLog || [];
    const q = auditQuery.trim().toLowerCase();
    if (!q) return entries;
    return entries.filter(
      (e) =>
        String(e.actorName || "").toLowerCase().includes(q) ||
        String(e.actorUsername || "").toLowerCase().includes(q) ||
        String(e.action || "").toLowerCase().includes(q) ||
        String(e.details || "").toLowerCase().includes(q)
    );
  }, [config.auditLog, auditQuery]);

  const handleCompressAvatar = async (file: File, onDone: (dataUrl: string) => void) => {
    try {
      const dataUrl = await readAndCompressImageFile(file, 160);
      onDone(dataUrl);
    } catch {
      setError("تعذر معالجة ملف الصورة الرمزية.");
    }
  };

  const handleSubmitProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!currentPassword) {
      setError("أدخل كلمة المرور الحالية أولاً.");
      return;
    }
    if (!newName.trim()) {
      setError("يرجى إدخال الاسم الظاهر.");
      return;
    }
    if (newUsername.trim().length < 2) {
      setError("اسم المستخدم يجب أن يكون حرفين على الأقل.");
      return;
    }
    if (!isPrimaryAdmin && newEmail.trim() && !newEmail.trim().includes("@")) {
      setError("أدخل بريداً إلكترونياً صالحاً أو اتركه فارغاً.");
      return;
    }
    if (newPassword && newPassword.length < 3) {
      setError("كلمة المرور الجديدة يجب أن تكون 3 أحرف على الأقل.");
      return;
    }
    if (newPassword && newPassword !== confirmPassword) {
      setError("تأكيد كلمة المرور غير متطابق.");
      return;
    }

    setSubmitting(true);
    try {
      const ok = await onUpdateProfile({
        currentPassword,
        newName: newName.trim(),
        ...(viewerCanEditTitle
          ? {
              newTitle: newTitle.trim(),
              newTitleColor,
              newNameColor
            }
          : {}),
        newAvatar,
        ...(isPrimaryAdmin
          ? { newRank: "shield" }
          : viewerCanStyleMembers
          ? { newRank }
          : {}),
        newUsername: newUsername.trim(),
        newEmail: isPrimaryAdmin ? "" : newEmail.trim(),
        newPassword
      });
      if (ok) {
        setCurrentPassword("");
        setNewPassword("");
        setConfirmPassword("");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleCreateMemberSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingMember(true);
    try {
      const ok = await onCreateUser({
        name: memberName.trim(),
        ...(viewerCanStyleMembers
          ? {
              title: memberTitle.trim(),
              titleColor: memberTitleColor,
              nameColor: memberNameColor,
              badgeDisplay: memberBadgeDisplay,
              rank: memberRank
            }
          : {}),
        avatar: memberAvatar,
        ...(isPrimaryAdmin ? { role: memberRole } : {}),
        username: memberUsername.trim(),
        email: memberEmail.trim(),
        password: memberPassword,
        assignedSections: isSiteAdmin ? memberSections : [],
        permissions: isSiteAdmin ? memberPerms : { ...DEFAULT_USER_PERMISSIONS_CLIENT }
      });
      if (ok) {
        setLastCreatedCreds({
          name: memberName.trim(),
          username: memberUsername.trim(),
          email: memberEmail.trim(),
          password: memberPassword
        });
        setMemberName("");
        setMemberTitle("");
        setMemberTitleColor("");
        setMemberAvatar("");
        setMemberNameColor("");
        setMemberBadgeDisplay({ ...DEFAULT_BADGE_DISPLAY_CLIENT });
        setMemberRank("star");
        setMemberRole("member");
        setMemberUsername("");
        setMemberEmail("");
        setMemberPassword("");
        setMemberSections([]);
        setMemberPerms({ ...DEFAULT_USER_PERMISSIONS_CLIENT });
      }
    } finally {
      setCreatingMember(false);
    }
  };

  const handleCopyCreds = async () => {
    if (!lastCreatedCreds) return;
    const text =
      `${t("appName")}:\n` +
      `${lastCreatedCreds.name}\n` +
      `Username: ${lastCreatedCreds.username}\n` +
      (lastCreatedCreds.email ? `Email: ${lastCreatedCreds.email}\n` : "") +
      `Password: ${lastCreatedCreds.password}`;
    await navigator.clipboard.writeText(text);
    setCopiedCreds(true);
    setTimeout(() => setCopiedCreds(false), 2500);
  };

  const handleDownloadBackup = () => {
    const blob = new Blob([JSON.stringify(config, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `valhalla-config-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const startEditUser = (u: UserPublic) => {
    setEditingUserId(u.id);
    setEditUserForm({
      name: u.name,
      title: u.title || "",
      titleColor: normalizeNameColorClient(u.titleColor),
      avatar: u.avatar || "",
      nameColor: normalizeNameColorClient(u.nameColor),
      badgeDisplay: normalizeBadgeDisplayClient(u.badgeDisplay),
      rank: normalizeMemberRankClient(u.rank, u.role, u.permissions, u.assignedSections),
      role: u.role === "secondary_admin" ? "secondary_admin" : "member",
      username: u.username || "",
      email: u.email || "",
      password: "",
      assignedSections: normalizeAssignedSectionsClient(u.assignedSections),
      permissions: normalizePermissionsClient(u.permissions, u.role)
    });
  };

  const toggleSectionInList = (list: string[], secId: string) =>
    list.includes(secId) ? list.filter((x) => x !== secId) : [...list, secId];

  const myPriv = getMemberPrivilegeMetaClient(me);

  const renderBadgeDisplayCheckboxes = (
    val: BadgeDisplayConfig,
    onChange: (next: BadgeDisplayConfig) => void
  ) => (
    <div className="space-y-1.5">
      <div className="text-[10.5px] font-semibold v-text-secondary">
        {t("displayBesideNameLabel")}
      </div>
      <div className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 text-[10px]">
        <label className="flex items-center gap-1.5 p-1.5 rounded-lg v-surface border v-border cursor-pointer">
          <input
            type="checkbox"
            checked={val.showRankIcon}
            onChange={(e) => onChange({ ...val, showRankIcon: e.target.checked })}
            className="accent-[var(--accent)]"
          />
          <span className="v-text-primary">{t("showRankIconToggle")}</span>
        </label>
        <label className="flex items-center gap-1.5 p-1.5 rounded-lg v-surface border v-border cursor-pointer">
          <input
            type="checkbox"
            checked={val.showTitle}
            onChange={(e) => onChange({ ...val, showTitle: e.target.checked })}
            className="accent-[var(--accent)]"
          />
          <span className="v-text-primary">{t("showTitleToggle")}</span>
        </label>
        <label className="flex items-center gap-1.5 p-1.5 rounded-lg v-surface border v-border cursor-pointer">
          <input
            type="checkbox"
            checked={val.showColoredCard}
            onChange={(e) => onChange({ ...val, showColoredCard: e.target.checked })}
            className="accent-[var(--accent)]"
          />
          <span className="v-text-primary">{t("showColoredCardToggle")}</span>
        </label>
        <label className="flex items-center gap-1.5 p-1.5 rounded-lg v-surface border v-border cursor-pointer">
          <input
            type="checkbox"
            checked={val.showSectionIcons}
            onChange={(e) => onChange({ ...val, showSectionIcons: e.target.checked })}
            className="accent-[var(--accent)]"
          />
          <span className="v-text-primary">{t("showSectionIconsToggle")}</span>
        </label>
        <label className="flex items-center gap-1.5 p-1.5 rounded-lg v-surface border v-border cursor-pointer">
          <input
            type="checkbox"
            checked={val.showSectionNames}
            onChange={(e) => onChange({ ...val, showSectionNames: e.target.checked })}
            className="accent-[var(--accent)]"
          />
          <span className="v-text-primary">{t("showSectionNamesToggle")}</span>
        </label>
      </div>
    </div>
  );

  return (
    <div className="space-y-3 sm:space-y-4 max-w-5xl">
      {/* Top 3-Option Action Bar (Create/Invite Member · Edit My Profile · Translation Key) */}
      <div
        data-testid="account-actions-bar"
        className="flex flex-wrap items-center gap-2"
      >
        {viewerCanInvite && (
          <button
            type="button"
            data-testid="account-opt-invite"
            aria-expanded={activeAccountPanel === "invite"}
            onClick={() =>
              setActiveAccountPanel((prev) => (prev === "invite" ? "none" : "invite"))
            }
            className={`min-h-[34px] sm:min-h-[38px] px-3 sm:px-3.5 rounded-xl border text-[11px] sm:text-[12px] font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
              activeAccountPanel === "invite"
                ? "v-accent-btn border-transparent"
                : "v-surface v-border v-text-primary hover:opacity-90"
            }`}
          >
            <UserPlus className="w-3.5 h-3.5 shrink-0" />
            <span>{t("accountTabInvite")}</span>
          </button>
        )}

        <button
          type="button"
          data-testid="account-opt-profile"
          aria-expanded={activeAccountPanel === "profile"}
          onClick={() =>
            setActiveAccountPanel((prev) => (prev === "profile" ? "none" : "profile"))
          }
          className={`min-h-[34px] sm:min-h-[38px] px-3 sm:px-3.5 rounded-xl border text-[11px] sm:text-[12px] font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
            activeAccountPanel === "profile"
              ? "v-accent-btn border-transparent"
              : "v-surface v-border v-text-primary hover:opacity-90"
          }`}
        >
          <KeyRound className="w-3.5 h-3.5 shrink-0" />
          <span>{t("accountTabEditProfile")}</span>
        </button>

        {isSiteAdmin && (
          <button
            type="button"
            data-testid="account-opt-translation"
            aria-expanded={activeAccountPanel === "translation"}
            onClick={() =>
              setActiveAccountPanel((prev) =>
                prev === "translation" ? "none" : "translation"
              )
            }
            className={`min-h-[34px] sm:min-h-[38px] px-3 sm:px-3.5 rounded-xl border text-[11px] sm:text-[12px] font-bold flex items-center gap-1.5 cursor-pointer transition-colors ${
              activeAccountPanel === "translation"
                ? "v-accent-btn border-transparent"
                : "v-surface v-border v-text-primary hover:opacity-90"
            }`}
          >
            <Languages className="w-3.5 h-3.5 shrink-0" />
            <span>{t("accountTabTranslationKey")}</span>
          </button>
        )}
      </div>

      {/* 1. Site Admin Global Translation API Key (Expanded when selected) */}
      {isSiteAdmin && activeAccountPanel === "translation" && (
        <section
          data-testid="panel-translation-key"
          className="v-surface border v-border rounded-2xl p-3 sm:p-5 space-y-2.5 sm:space-y-3"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b v-border">
            <div className="flex items-center gap-2">
              <Languages className="w-4 h-4 shrink-0" style={{ color: "var(--accent-text)" }} />
              <div>
                <h2 className="text-[13px] sm:text-[15px] font-bold v-text-primary">
                  {t("globalSiteKeyTitle")}
                </h2>
                <p className="text-[10.5px] sm:text-[11px] v-text-muted">{t("globalSiteKeyDesc")}</p>
              </div>
            </div>
            {config.hasGlobalTranslationKey && (
              <span className="inline-flex items-center gap-1 text-[10.5px] v-ok-box px-2 py-0.5 rounded-lg font-medium">
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{t("globalKeyConfigured")}</span>
              </span>
            )}
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <div className="relative flex-1 min-w-0">
              <input
                type={showGlobalKey ? "text" : "password"}
                dir="ltr"
                value={globalKeyInput}
                onChange={(e) => setGlobalKeyInput(e.target.value)}
                placeholder={t("globalSiteKeyPlaceholder")}
                className="w-full min-h-[34px] sm:min-h-[38px] v-input rounded-xl pl-9 pr-3 py-1 text-[11.5px] sm:text-[12px] font-mono"
              />
              <button
                type="button"
                aria-label={showGlobalKey ? t("hide") : t("show")}
                onClick={() => setShowGlobalKey((s) => !s)}
                className="absolute left-2.5 top-1/2 -translate-y-1/2 v-text-muted hover:opacity-80 cursor-pointer"
              >
                {showGlobalKey ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
              </button>
            </div>

            <button
              type="button"
              disabled={savingGlobalKey}
              onClick={async () => {
                setSavingGlobalKey(true);
                try {
                  await onUpdateGlobalTranslationKey(globalKeyInput.trim());
                } finally {
                  setSavingGlobalKey(false);
                }
              }}
              className="min-h-[34px] sm:min-h-[38px] px-3.5 rounded-xl v-accent-btn disabled:opacity-50 text-[11.5px] sm:text-[12px] font-semibold flex items-center justify-center gap-1.5 shrink-0 cursor-pointer"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingGlobalKey ? t("saving") : t("saveGlobalKeyBtn")}</span>
            </button>
          </div>
        </section>
      )}

      {/* 2. Personal Profile Card (Expanded when selected) */}
      {activeAccountPanel === "profile" && (
        <section
          data-testid="panel-edit-profile"
          className="v-surface border v-border rounded-2xl p-3 sm:p-5 space-y-3 sm:space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b v-border">
            <div className="flex items-center gap-2">
              <KeyRound className="w-4 h-4" style={{ color: "var(--accent-text)" }} />
              <div>
                <h2 className="text-[13px] sm:text-[15px] font-bold v-text-primary">
                  {t("profileTitle")}
                </h2>
                <p className="text-[10.5px] sm:text-[11px] v-text-muted">{t("profileSubtitle")}</p>
              </div>
            </div>

            <span
              className="inline-flex items-center gap-1.5 text-[10.5px] sm:text-[11px] font-bold"
              style={{ color: myPriv.colorHex }}
            >
              <MemberRankIcon rank={myPriv.rank} className="w-3.5 h-3.5" style={{ color: myPriv.colorHex }} />
              {me?.title ? (
                <span
                  className="v-title-shimmer text-[10.5px] sm:text-[11px]"
                  style={{
                    backgroundColor: myPriv.titleColorHex,
                    color: getContrastTextForBg(myPriv.titleColorHex)
                  }}
                >
                  {me.title}
                </span>
              ) : (
                <span>{myPriv.tierLabel[lang]}</span>
              )}
            </span>
          </div>

        <form onSubmit={handleSubmitProfile} className="space-y-2.5 sm:space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 sm:gap-3">
            <div>
              <label htmlFor="acc-new-name" className="block text-[10.5px] sm:text-[11.5px] v-text-secondary mb-1">
                {t("displayNameUnique")}
              </label>
              <input
                id="acc-new-name"
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="w-full min-h-[34px] sm:min-h-[38px] v-input rounded-lg px-2.5 py-1 text-[11.5px] sm:text-[12px]"
              />
            </div>

            <div>
              <label htmlFor="acc-new-title" className="block text-[10.5px] sm:text-[11.5px] v-text-secondary mb-1">
                {t("memberTitleLabel")}
              </label>
              <input
                id="acc-new-title"
                type="text"
                disabled={!viewerCanEditTitle}
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder={viewerCanEditTitle ? t("memberTitlePlaceholder") : t("titleLockedNote")}
                className={`w-full min-h-[34px] sm:min-h-[38px] v-input rounded-lg px-2.5 py-1 text-[11.5px] sm:text-[12px] ${
                  !viewerCanEditTitle ? "opacity-65 cursor-not-allowed" : ""
                }`}
              />
              {!viewerCanEditTitle && (
                <div className="text-[10px] v-text-muted mt-0.5 flex items-center gap-1">
                  <Lock className="w-3 h-3 shrink-0" />
                  <span>{t("titleLockedNote")}</span>
                </div>
              )}
            </div>

            <div>
              <label htmlFor="acc-new-user" className="block text-[10.5px] sm:text-[11.5px] v-text-secondary mb-1">
                {t("usernameLabel")}
              </label>
              <input
                id="acc-new-user"
                type="text"
                dir="ltr"
                required
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                className="w-full min-h-[34px] sm:min-h-[38px] v-input rounded-lg px-2.5 py-1 text-[11.5px] sm:text-[12px] font-mono"
              />
            </div>

            {!isPrimaryAdmin && (
              <div>
                <label htmlFor="acc-new-email" className="block text-[10.5px] sm:text-[11.5px] v-text-secondary mb-1">
                  {t("emailOptionalLabel")}
                </label>
                <input
                  id="acc-new-email"
                  type="email"
                  dir="ltr"
                  value={newEmail}
                  onChange={(e) => setNewEmail(e.target.value)}
                  className="w-full min-h-[34px] sm:min-h-[38px] v-input rounded-lg px-2.5 py-1 text-[11.5px] sm:text-[12px]"
                />
              </div>
            )}

            <div>
              <label htmlFor="acc-current-pass" className="block text-[11.5px] v-text-secondary mb-1">
                {t("currentPassLabel")}
              </label>
              <input
                id="acc-current-pass"
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="••••••"
                className="w-full min-h-[38px] v-input rounded-lg px-2.5 py-1.5 text-[12px]"
              />
            </div>

            <div>
              <label htmlFor="acc-new-pass" className="block text-[11.5px] v-text-secondary mb-1">
                {t("newPassLabel")}
              </label>
              <input
                id="acc-new-pass"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="••••••"
                className="w-full min-h-[38px] v-input rounded-lg px-2.5 py-1.5 text-[12px]"
              />
            </div>

            <div>
              <label htmlFor="acc-confirm-pass" className="block text-[11.5px] v-text-secondary mb-1">
                {t("confirmPassLabel")}
              </label>
              <input
                id="acc-confirm-pass"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="••••••"
                className="w-full min-h-[38px] v-input rounded-lg px-2.5 py-1.5 text-[12px]"
              />
            </div>

            {/* Compact Avatar Picker (Shown ONLY in Members List) */}
            <div className="sm:col-span-2">
              <span className="block text-[11.5px] v-text-secondary mb-1">
                {t("avatarListOnlyLabel")}
              </span>
              <div className="flex flex-wrap items-center gap-2.5">
                <div className="w-9 h-9 rounded-full overflow-hidden v-surface-2 border v-border flex items-center justify-center shrink-0">
                  {newAvatar ? (
                    <img
                      src={newAvatar}
                      alt={newName}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <User className="w-4 h-4 v-text-muted" />
                  )}
                </div>
                <input
                  ref={selfAvatarInputRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void handleCompressAvatar(f, setNewAvatar);
                    e.target.value = "";
                  }}
                />
                <button
                  type="button"
                  onClick={() => selfAvatarInputRef.current?.click()}
                  className="min-h-[36px] px-3 rounded-lg v-ghost-btn text-[11.5px] font-medium flex items-center gap-1.5 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5" />
                  <span>{t("uploadAvatar")}</span>
                </button>
                {newAvatar && (
                  <button
                    type="button"
                    onClick={() => setNewAvatar("")}
                    className="min-h-[36px] px-2.5 rounded-lg v-err-box text-[11px] cursor-pointer"
                  >
                    {t("removeAvatar")}
                  </button>
                )}
              </div>
            </div>

            {/* Managers/Admins self Name/Card Color & Title Shimmer Color */}
            {viewerCanEditTitle && (
              <div className="sm:col-span-2 lg:col-span-3 grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="flex items-end gap-2">
                  <div className="flex-1 min-w-0">
                    <ColorPickerField
                      id="acc-name-color"
                      label={t("memberColorLabel")}
                      valueHex={newNameColor || myPriv.colorHex}
                      onChangeHex={(hex) => setNewNameColor(hex.toUpperCase())}
                      compact
                      lang={lang}
                    />
                  </div>
                  {newNameColor && (
                    <button
                      type="button"
                      onClick={() => setNewNameColor("")}
                      className="min-h-[32px] px-2.5 rounded-lg v-ghost-btn text-[10.5px] shrink-0 cursor-pointer"
                    >
                      {t("memberColorAuto")}
                    </button>
                  )}
                </div>

                <div className="flex items-end gap-2">
                  <div className="flex-1 min-w-0">
                    <ColorPickerField
                      id="acc-title-color"
                      label={t("titleColorLabel")}
                      valueHex={newTitleColor || myPriv.titleColorHex}
                      onChangeHex={(hex) => setNewTitleColor(hex.toUpperCase())}
                      compact
                      lang={lang}
                    />
                  </div>
                  {newTitleColor && (
                    <button
                      type="button"
                      onClick={() => setNewTitleColor("")}
                      className="min-h-[32px] px-2.5 rounded-lg v-ghost-btn text-[10.5px] shrink-0 cursor-pointer"
                    >
                      {t("memberColorAuto")}
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* Special Rank Badge Picker: Allowed ONLY for Managers / Supervisors Manager / Admins, NOT section-only supervisors */}
            {!isPrimaryAdmin && viewerCanStyleMembers && (
              <div className="sm:col-span-2 lg:col-span-3">
                <span className="block text-[10.5px] sm:text-[11.5px] v-text-secondary mb-1">
                  {t("rankLabel")}
                </span>
                <div className="max-h-[136px] overflow-y-auto p-1.5 rounded-xl border v-border v-surface-2 flex flex-wrap gap-1">
                  {MEMBER_RANK_OPTIONS.map((opt) => {
                    const active = newRank === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setNewRank(opt.id)}
                        className={`min-h-[27px] px-2 rounded-lg border text-[10px] font-medium flex items-center gap-1 cursor-pointer transition-colors ${
                          active ? "v-accent-btn border-transparent" : "v-ghost-btn"
                        }`}
                      >
                        <MemberRankIcon rank={opt.id} className="w-3 h-3 shrink-0" />
                        <span>{t(opt.labelKey)}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {error && (
            <div className="rounded-lg v-err-box px-3 py-2 text-[11px]">{error}</div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[36px] sm:min-h-[40px] px-3.5 sm:px-4 rounded-xl v-accent-btn disabled:opacity-50 text-[11.5px] sm:text-[12px] font-semibold flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Save className="w-3.5 h-3.5 sm:w-4 sm:h-4" />
              <span>{submitting ? t("saving") : t("updateProfileBtn")}</span>
            </button>
          </div>
        </form>
        </section>
      )}

      {/* 3. Invite / Create Member Panel (Expanded when selected) */}
      {viewerCanInvite && activeAccountPanel === "invite" && (
        <section
          data-testid="panel-invite-member"
          className="v-surface border v-border rounded-2xl p-3 sm:p-5 space-y-2.5 sm:space-y-3"
        >
          <form
            onSubmit={handleCreateMemberSubmit}
            className="space-y-2.5 sm:space-y-3"
          >
            <div
              className="text-[12px] sm:text-[13.5px] font-bold flex items-center gap-1.5 pb-2 border-b v-border"
              style={{ color: "var(--accent-text)" }}
            >
              <UserPlus className="w-4 h-4" />
              <span>{t("inviteMemberTitle")}</span>
            </div>

            {!isSiteAdmin && (
              <div className="rounded-lg v-warn-box px-2.5 py-1.5 text-[10.5px] sm:text-[11px]">
                {t("inviteZeroPermNotice")}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
              <div>
                <label htmlFor="m-name" className="block text-[10.5px] v-text-secondary mb-1">
                  {t("displayNameUnique")}
                </label>
                <input
                  id="m-name"
                  type="text"
                  required
                  value={memberName}
                  onChange={(e) => setMemberName(e.target.value)}
                  className="w-full min-h-[34px] v-input rounded-lg px-2.5 text-[11.5px]"
                />
              </div>

              {viewerCanStyleMembers && (
                <div>
                  <label htmlFor="m-title" className="block text-[10.5px] v-text-secondary mb-1">
                    {t("memberTitleLabel")}
                  </label>
                  <input
                    id="m-title"
                    type="text"
                    value={memberTitle}
                    onChange={(e) => setMemberTitle(e.target.value)}
                    placeholder={t("memberTitlePlaceholder")}
                    className="w-full min-h-[34px] v-input rounded-lg px-2.5 text-[11.5px]"
                  />
                </div>
              )}

              <div>
                <label htmlFor="m-username" className="block text-[10.5px] v-text-secondary mb-1">
                  {t("usernameLabel")}
                </label>
                <input
                  id="m-username"
                  type="text"
                  dir="ltr"
                  required
                  value={memberUsername}
                  onChange={(e) => setMemberUsername(e.target.value)}
                  className="w-full min-h-[34px] v-input rounded-lg px-2.5 text-[11.5px] font-mono"
                />
              </div>

              <div>
                <label htmlFor="m-email" className="block text-[10.5px] v-text-secondary mb-1">
                  {t("emailOptionalLabel")}
                </label>
                <input
                  id="m-email"
                  type="email"
                  dir="ltr"
                  value={memberEmail}
                  onChange={(e) => setMemberEmail(e.target.value)}
                  className="w-full min-h-[34px] v-input rounded-lg px-2.5 text-[11.5px]"
                />
              </div>

              <div>
                <label htmlFor="m-password" className="block text-[10.5px] v-text-secondary mb-1">
                  {t("passwordLabel")}
                </label>
                <input
                  id="m-password"
                  type="text"
                  dir="ltr"
                  required
                  value={memberPassword}
                  onChange={(e) => setMemberPassword(e.target.value)}
                  className="w-full min-h-[34px] v-input rounded-lg px-2.5 text-[11.5px] font-mono"
                />
              </div>

              <div>
                <span className="block text-[10.5px] v-text-secondary mb-1">
                  {t("avatarListOnlyLabel")}
                </span>
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-full overflow-hidden v-surface border v-border flex items-center justify-center shrink-0">
                    {memberAvatar ? (
                      <img
                        src={memberAvatar}
                        alt=""
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      <User className="w-4 h-4 v-text-muted" />
                    )}
                  </div>
                  <input
                    ref={inviteAvatarInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) void handleCompressAvatar(f, setMemberAvatar);
                      e.target.value = "";
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => inviteAvatarInputRef.current?.click()}
                    className="min-h-[32px] px-2.5 rounded-lg v-ghost-btn text-[10.5px] flex items-center gap-1 cursor-pointer"
                  >
                    <Upload className="w-3 h-3" />
                    <span>{t("uploadAvatar")}</span>
                  </button>
                  {memberAvatar && (
                    <button
                      type="button"
                      onClick={() => setMemberAvatar("")}
                      className="text-[10.5px] v-err-box px-2 py-1 rounded cursor-pointer"
                    >
                      {t("removeAvatar")}
                    </button>
                  )}
                </div>
              </div>
            </div>

            {/* Styling controls: Color + Title Color + Display Toggles + Special Rank Picker (Authorized managers/admins only) */}
            {viewerCanStyleMembers && (
              <div className="space-y-2.5 pt-2 border-t v-border">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div className="flex items-end gap-2">
                    <div className="flex-1 min-w-0">
                      <ColorPickerField
                        id="m-name-color"
                        label={t("memberColorLabel")}
                        valueHex={memberNameColor || "#38BDF8"}
                        onChangeHex={(hex) => setMemberNameColor(hex.toUpperCase())}
                        compact
                        lang={lang}
                      />
                    </div>
                    {memberNameColor && (
                      <button
                        type="button"
                        onClick={() => setMemberNameColor("")}
                        className="min-h-[32px] px-2.5 rounded-lg v-ghost-btn text-[10.5px] shrink-0 cursor-pointer"
                      >
                        {t("memberColorAuto")}
                      </button>
                    )}
                  </div>

                  <div className="flex items-end gap-2">
                    <div className="flex-1 min-w-0">
                      <ColorPickerField
                        id="m-title-color"
                        label={t("titleColorLabel")}
                        valueHex={memberTitleColor || memberNameColor || "#F59E0B"}
                        onChangeHex={(hex) => setMemberTitleColor(hex.toUpperCase())}
                        compact
                        lang={lang}
                      />
                    </div>
                    {memberTitleColor && (
                      <button
                        type="button"
                        onClick={() => setMemberTitleColor("")}
                        className="min-h-[32px] px-2.5 rounded-lg v-ghost-btn text-[10.5px] shrink-0 cursor-pointer"
                      >
                        {t("memberColorAuto")}
                      </button>
                    )}
                  </div>
                </div>

                {renderBadgeDisplayCheckboxes(memberBadgeDisplay, setMemberBadgeDisplay)}

                <div>
                  <span className="block text-[10.5px] v-text-secondary mb-1">{t("rankLabel")}</span>
                  <div className="max-h-[132px] overflow-y-auto p-1.5 rounded-xl border v-border v-surface flex flex-wrap gap-1">
                    {MEMBER_RANK_OPTIONS.map((opt) => {
                      const active = memberRank === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setMemberRank(opt.id)}
                          className={`min-h-[26px] px-2 rounded-lg border text-[10px] font-medium flex items-center gap-1 cursor-pointer transition-colors ${
                            active ? "v-accent-btn border-transparent" : "v-surface v-border v-text-secondary"
                          }`}
                        >
                          <MemberRankIcon rank={opt.id} className="w-3 h-3 shrink-0" />
                          <span>{t(opt.labelKey)}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* Site Admin initial permissions & sections on creation */}
            {isSiteAdmin && (
              <div className="pt-2 border-t v-border space-y-2">
                <div className="text-[10.5px] font-semibold v-text-secondary">
                  {t("permissionsHeading")}
                </div>

                {isPrimaryAdmin && (
                  <label className="flex items-start gap-2 p-2 rounded-lg v-warn-box cursor-pointer text-[10.5px] font-semibold">
                    <input
                      type="checkbox"
                      checked={memberRole === "secondary_admin"}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        setMemberRole(checked ? "secondary_admin" : "member");
                        if (checked) {
                          setMemberPerms({
                            fullAccess: true,
                            canInviteUsers: true,
                            canManageSupervisors: true,
                            canRunCheck: true,
                            canManageSectionsReview: true
                          });
                        }
                      }}
                      className="mt-0.5 accent-[var(--accent)]"
                    />
                    <span>{t("secondaryAdminToggle")}</span>
                  </label>
                )}

                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 text-[10.5px]">
                  <label className="flex items-start gap-2 p-2 rounded-lg v-surface border v-border cursor-pointer">
                    <input
                      type="checkbox"
                      checked={memberPerms.fullAccess}
                      onChange={(e) =>
                        setMemberPerms((p) => ({
                          ...p,
                          fullAccess: e.target.checked,
                          canInviteUsers: e.target.checked ? true : p.canInviteUsers,
                          canManageSupervisors: e.target.checked ? true : p.canManageSupervisors,
                          canRunCheck: e.target.checked ? true : p.canRunCheck,
                          canManageSectionsReview: e.target.checked ? true : p.canManageSectionsReview
                        }))
                      }
                      className="mt-0.5 accent-[var(--accent)]"
                    />
                    <span className="v-text-primary">{t("permFullAccess")}</span>
                  </label>
                  <label className="flex items-start gap-2 p-2 rounded-lg v-surface border v-border cursor-pointer">
                    <input
                      type="checkbox"
                      checked={memberPerms.canInviteUsers}
                      onChange={(e) =>
                        setMemberPerms((p) => ({ ...p, canInviteUsers: e.target.checked }))
                      }
                      className="mt-0.5 accent-[var(--accent)]"
                    />
                    <span className="v-text-primary">{t("permCanInvite")}</span>
                  </label>
                  <label className="flex items-start gap-2 p-2 rounded-lg v-surface border v-border cursor-pointer">
                    <input
                      type="checkbox"
                      checked={memberPerms.canManageSupervisors}
                      onChange={(e) =>
                        setMemberPerms((p) => ({ ...p, canManageSupervisors: e.target.checked }))
                      }
                      className="mt-0.5 accent-[var(--accent)]"
                    />
                    <span className="v-text-primary">{t("permCanManageSups")}</span>
                  </label>
                  <label className="flex items-start gap-2 p-2 rounded-lg v-surface border v-border cursor-pointer">
                    <input
                      type="checkbox"
                      checked={memberPerms.canRunCheck}
                      onChange={(e) =>
                        setMemberPerms((p) => ({ ...p, canRunCheck: e.target.checked }))
                      }
                      className="mt-0.5 accent-[var(--accent)]"
                    />
                    <span className="v-text-primary">{t("permCanRunCheck")}</span>
                  </label>
                  <label className="flex items-start gap-2 p-2 rounded-lg v-surface border v-border cursor-pointer md:col-span-2 lg:col-span-2">
                    <input
                      type="checkbox"
                      checked={memberPerms.canManageSectionsReview}
                      onChange={(e) =>
                        setMemberPerms((p) => ({
                          ...p,
                          canManageSectionsReview: e.target.checked
                        }))
                      }
                      className="mt-0.5 accent-[var(--accent)]"
                    />
                    <span className="v-text-primary">{t("permCanManageSectionsReview")}</span>
                  </label>
                </div>

                <div>
                  <div className="text-[10.5px] v-text-muted mb-1">
                    {t("assignedSectionsLabel")}
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    {sectionsList.map((sec) => {
                      const active = memberSections.includes(sec.id);
                      const secHex = colorNumberToHex(sec.color);
                      return (
                        <button
                          key={sec.id}
                          type="button"
                          onClick={() =>
                            setMemberSections((prev) => toggleSectionInList(prev, sec.id))
                          }
                          className={`min-h-[28px] px-2 rounded-lg text-[10.5px] font-medium border flex items-center gap-1 cursor-pointer transition-colors ${
                            active ? "v-accent-btn border-transparent" : "v-ghost-btn"
                          }`}
                        >
                          <SectionEmblemIcon
                            icon={getDefaultSectionIcon(sec)}
                            className="w-3 h-3"
                            style={{ color: active ? "#ffffff" : secHex }}
                          />
                          <span>{getLocalizedSectionNameClient(sec, lang)}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={creatingMember}
                className="min-h-[34px] sm:min-h-[38px] px-3.5 rounded-xl v-accent-btn disabled:opacity-50 text-[11.5px] font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>{creatingMember ? t("creatingBtn") : t("inviteBtn")}</span>
              </button>
            </div>
          </form>
        </section>
      )}

      {lastCreatedCreds && (
        <div className="rounded-xl v-ok-box p-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11px]">
          <div>
            <strong>{lastCreatedCreds.name}</strong> ({lastCreatedCreds.username})
          </div>
          <button
            type="button"
            onClick={handleCopyCreds}
            className="min-h-[30px] px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10.5px] font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer"
          >
            {copiedCreds ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedCreds ? t("copiedBtn") : t("copyCredsBtn")}</span>
          </button>
        </div>
      )}

      {/* 4. Members Directory (Always visible directly underneath the 3-option bar) */}
      <section className="v-surface border v-border rounded-2xl p-3 sm:p-5 space-y-3 sm:space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b v-border">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 shrink-0" style={{ color: "var(--accent-text)" }} />
            <div>
              <h2 className="text-[13px] sm:text-[15px] font-bold v-text-primary">
                {t("membersDirectoryTitle")} ({sortedUsers.length})
              </h2>
              <p className="text-[10.5px] sm:text-[11px] v-text-muted">{t("membersDirectoryDesc")}</p>
            </div>
          </div>
        </div>

        {/* Members List (Clean profiles: ZERO restricted/internal permissions text, only custom badges + assigned sections) */}
        <div data-testid="members-directory-list" className="space-y-2">
          {sortedUsers.map((u) => {
            const isRowPrimaryAdmin = u.role === "admin";
            const isRowSecondaryAdmin = u.role === "secondary_admin";
            const isEditing = editingUserId === u.id;
            const priv = getMemberPrivilegeMetaClient(u);
            const assignedSecs = normalizeAssignedSectionsClient(u.assignedSections).filter(
              (sid) => Boolean(config.sections?.[sid])
            );
            const badgeCfg = normalizeBadgeDisplayClient(u.badgeDisplay);
            const canEditRow =
              !isRowPrimaryAdmin &&
              viewerCanEditMembers &&
              (!isRowSecondaryAdmin || isPrimaryAdmin || u.id === me?.id);
            const canToggleOrDeleteRow =
              !isRowPrimaryAdmin &&
              (!isRowSecondaryAdmin || isPrimaryAdmin) &&
              u.id !== me?.id;

            return (
              <div
                key={u.id}
                data-testid={`member-card-${u.id}`}
                className="rounded-xl v-surface-2 border v-border p-2.5 sm:p-3 space-y-2 transition-colors"
                style={
                  isRowPrimaryAdmin || isRowSecondaryAdmin || badgeCfg.showColoredCard
                    ? {
                        borderColor: `${priv.colorHex}58`,
                        backgroundColor: `${priv.colorHex}12`
                      }
                    : undefined
                }
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {/* Small Circular Member Avatar */}
                    <div
                      className="w-9 h-9 sm:w-10 sm:h-10 rounded-full overflow-hidden v-surface border-2 flex items-center justify-center shrink-0"
                      style={{ borderColor: priv.colorHex }}
                    >
                      {u.avatar ? (
                        <img
                          src={u.avatar}
                          alt={u.name}
                          referrerPolicy="no-referrer"
                          className="w-full h-full object-cover"
                        />
                      ) : isRowPrimaryAdmin ? (
                        <MemberRankIcon rank="shield" className="w-4 h-4" style={{ color: priv.colorHex }} />
                      ) : (
                        <span
                          className="text-[12.5px] font-bold"
                          style={{ color: priv.colorHex }}
                        >
                          {String(u.name || "?").slice(0, 1).toUpperCase()}
                        </span>
                      )}
                    </div>

                    <div className="min-w-0 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-1">
                        {badgeCfg.showRankIcon && (
                          <MemberRankIcon
                            rank={priv.rank}
                            className="w-3.5 h-3.5 shrink-0"
                            style={{ color: priv.colorHex }}
                          />
                        )}
                        <span
                          className="text-[12.5px] sm:text-[13.5px] font-bold truncate"
                          style={{ color: priv.colorHex }}
                        >
                          {u.name}
                        </span>
                        {badgeCfg.showTitle && u.title && (
                          <span
                            data-testid={`member-title-${u.id}`}
                            className="v-title-shimmer text-[10px] sm:text-[10.5px]"
                            style={{
                              backgroundColor: priv.titleColorHex,
                              color: getContrastTextForBg(priv.titleColorHex)
                            }}
                          >
                            {u.title}
                          </span>
                        )}
                        {badgeCfg.showSectionIcons &&
                          !isRowPrimaryAdmin &&
                          assignedSecs.length > 0 && (
                            <span className="inline-flex items-center gap-1 ms-0.5">
                              {assignedSecs.map((sid) => {
                                const sec = config.sections?.[sid];
                                if (!sec) return null;
                                const secHex = colorNumberToHex(sec.color);
                                return (
                                  <span
                                    key={sid}
                                    title={getLocalizedSectionNameClient(sec, lang)}
                                    aria-label={getLocalizedSectionNameClient(sec, lang)}
                                    className="w-4 h-4 rounded flex items-center justify-center"
                                    style={{ backgroundColor: `${secHex}22`, color: secHex }}
                                  >
                                    <SectionEmblemIcon
                                      icon={getDefaultSectionIcon(sec)}
                                      className="w-2.5 h-2.5"
                                    />
                                  </span>
                                );
                              })}
                            </span>
                          )}
                        {!isRowPrimaryAdmin && !u.enabled && (
                          <span className="text-[10px] text-rose-400 font-semibold">
                            · ({t("disabled")})
                          </span>
                        )}
                      </div>

                      {/* Clean second row: Only username / assigned section names — emails are NEVER displayed here */}
                      {!isRowPrimaryAdmin && (u.username || (badgeCfg.showSectionNames && assignedSecs.length > 0)) && (
                        <div className="text-[10.5px] sm:text-[11px] v-text-muted flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          {u.username && <span className="font-mono">@{u.username}</span>}
                          {badgeCfg.showSectionNames && assignedSecs.length > 0 && (
                            <span className="v-text-secondary">
                              {assignedSecs
                                .map((sid) => getLocalizedSectionNameClient(config.sections?.[sid], lang, sid))
                                .join(" · ")}
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Action Controls (Protected for Secondary Admin unless Primary Admin) */}
                  {canEditRow && (
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0 self-end sm:self-center">
                      {canToggleOrDeleteRow && (
                        <button
                          type="button"
                          onClick={() => onUpdateUser({ userId: u.id, enabled: !u.enabled })}
                          className={`min-h-[28px] sm:min-h-[32px] px-2 rounded-lg text-[10.5px] sm:text-[11px] font-medium cursor-pointer ${
                            u.enabled ? "v-ok-box" : "v-ghost-btn"
                          }`}
                        >
                          {u.enabled ? t("enabled") : t("disabled")}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => (isEditing ? setEditingUserId(null) : startEditUser(u))}
                        className="min-h-[28px] sm:min-h-[32px] px-2 rounded-lg v-accent-soft text-[10.5px] sm:text-[11px] font-medium cursor-pointer"
                      >
                        {isEditing ? t("close") : t("editPermissionsAndInfo")}
                      </button>
                      {canToggleOrDeleteRow && (isSiteAdmin || viewerHasFull) && (
                        <button
                          type="button"
                          aria-label={`${t("delete")} ${u.name}`}
                          onClick={() => onDeleteUser(u.id)}
                          className="min-h-[28px] min-w-[28px] sm:min-h-[32px] sm:min-w-[32px] rounded-lg v-err-box flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  )}
                </div>

                {/* Inline Supervisor, Display, Color & Permissions Editor */}
                {isEditing && canEditRow && (
                  <div className="pt-2.5 border-t v-border space-y-2.5">
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[10px] v-text-muted mb-1">
                          {t("displayNameUnique")}
                        </label>
                        <input
                          type="text"
                          value={editUserForm.name}
                          onChange={(e) =>
                            setEditUserForm((p) => ({ ...p, name: e.target.value }))
                          }
                          className="w-full min-h-[32px] v-input rounded-lg px-2 text-[11px]"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] v-text-muted mb-1">
                          {t("memberTitleLabel")}
                        </label>
                        <input
                          type="text"
                          value={editUserForm.title}
                          onChange={(e) =>
                            setEditUserForm((p) => ({ ...p, title: e.target.value }))
                          }
                          className="w-full min-h-[32px] v-input rounded-lg px-2 text-[11px]"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] v-text-muted mb-1">
                          {t("usernameLabel")}
                        </label>
                        <input
                          type="text"
                          dir="ltr"
                          value={editUserForm.username}
                          onChange={(e) =>
                            setEditUserForm((p) => ({ ...p, username: e.target.value }))
                          }
                          className="w-full min-h-[32px] v-input rounded-lg px-2 text-[11px] font-mono"
                        />
                      </div>
                      {isPrimaryAdmin && (
                        <div>
                          <label className="block text-[10px] v-text-muted mb-1">
                            {t("emailOptionalLabel")}
                          </label>
                          <input
                            type="email"
                            dir="ltr"
                            value={editUserForm.email}
                            onChange={(e) =>
                              setEditUserForm((p) => ({ ...p, email: e.target.value }))
                            }
                            className="w-full min-h-[32px] v-input rounded-lg px-2 text-[11px]"
                          />
                        </div>
                      )}
                      <div>
                        <label className="block text-[10px] v-text-muted mb-1">
                          {t("newPassLabel")}
                        </label>
                        <input
                          type="text"
                          dir="ltr"
                          value={editUserForm.password}
                          onChange={(e) =>
                            setEditUserForm((p) => ({ ...p, password: e.target.value }))
                          }
                          placeholder="••••••"
                          className="w-full min-h-[32px] v-input rounded-lg px-2 text-[11px] font-mono"
                        />
                      </div>
                      <div>
                        <span className="block text-[10px] v-text-muted mb-1">
                          {t("avatarListOnlyLabel")}
                        </span>
                        <div className="flex items-center gap-1.5">
                          <input
                            ref={editAvatarInputRef}
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) => {
                              const f = e.target.files?.[0];
                              if (f) {
                                void handleCompressAvatar(f, (dataUrl) =>
                                  setEditUserForm((p) => ({ ...p, avatar: dataUrl }))
                                );
                              }
                              e.target.value = "";
                            }}
                          />
                          <button
                            type="button"
                            onClick={() => editAvatarInputRef.current?.click()}
                            className="min-h-[32px] px-2.5 rounded-lg v-ghost-btn text-[10.5px] cursor-pointer"
                          >
                            {t("uploadAvatar")}
                          </button>
                          {editUserForm.avatar && (
                            <button
                              type="button"
                              onClick={() => setEditUserForm((p) => ({ ...p, avatar: "" }))}
                              className="min-h-[32px] px-2 rounded-lg v-err-box text-[10px] cursor-pointer"
                            >
                              {t("removeAvatar")}
                            </button>
                          )}
                        </div>
                      </div>
                    </div>

                    {/* Member Custom Name/Card Color + Title Shimmer Color + Display Options + Special Rank Emblem */}
                    {viewerCanStyleMembers && (
                      <div className="space-y-2.5 pt-2 border-t v-border">
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <div className="flex items-end gap-2">
                            <div className="flex-1 min-w-0">
                              <ColorPickerField
                                id={`edit-color-${u.id}`}
                                label={t("memberColorLabel")}
                                valueHex={editUserForm.nameColor || priv.colorHex}
                                onChangeHex={(hex) =>
                                  setEditUserForm((p) => ({ ...p, nameColor: hex.toUpperCase() }))
                                }
                                compact
                                lang={lang}
                              />
                            </div>
                            {editUserForm.nameColor && (
                              <button
                                type="button"
                                onClick={() => setEditUserForm((p) => ({ ...p, nameColor: "" }))}
                                className="min-h-[32px] px-2.5 rounded-lg v-ghost-btn text-[10.5px] shrink-0 cursor-pointer"
                              >
                                {t("memberColorAuto")}
                              </button>
                            )}
                          </div>

                          <div className="flex items-end gap-2">
                            <div className="flex-1 min-w-0">
                              <ColorPickerField
                                id={`edit-title-color-${u.id}`}
                                label={t("titleColorLabel")}
                                valueHex={
                                  editUserForm.titleColor ||
                                  editUserForm.nameColor ||
                                  priv.titleColorHex
                                }
                                onChangeHex={(hex) =>
                                  setEditUserForm((p) => ({ ...p, titleColor: hex.toUpperCase() }))
                                }
                                compact
                                lang={lang}
                              />
                            </div>
                            {editUserForm.titleColor && (
                              <button
                                type="button"
                                onClick={() => setEditUserForm((p) => ({ ...p, titleColor: "" }))}
                                className="min-h-[32px] px-2.5 rounded-lg v-ghost-btn text-[10.5px] shrink-0 cursor-pointer"
                              >
                                {t("memberColorAuto")}
                              </button>
                            )}
                          </div>
                        </div>

                        {renderBadgeDisplayCheckboxes(editUserForm.badgeDisplay, (next) =>
                          setEditUserForm((p) => ({ ...p, badgeDisplay: next }))
                        )}

                        <div>
                          <span className="block text-[10.5px] font-semibold v-text-secondary mb-1">
                            {t("rankLabel")}
                          </span>
                          <div className="max-h-[132px] overflow-y-auto p-1.5 rounded-xl border v-border v-surface flex flex-wrap gap-1">
                            {MEMBER_RANK_OPTIONS.map((opt) => {
                              const active = editUserForm.rank === opt.id;
                              return (
                                <button
                                  key={opt.id}
                                  type="button"
                                  onClick={() => setEditUserForm((p) => ({ ...p, rank: opt.id }))}
                                  className={`min-h-[26px] px-2 rounded-lg border text-[10px] font-medium flex items-center gap-1 cursor-pointer transition-colors ${
                                    active ? "v-accent-btn border-transparent" : "v-ghost-btn"
                                  }`}
                                >
                                  <MemberRankIcon rank={opt.id} className="w-3 h-3 shrink-0" />
                                  <span>{t(opt.labelKey)}</span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      </div>
                    )}

                    {/* Section Assignment Checkboxes */}
                    <div>
                      <div className="text-[10.5px] font-semibold v-text-secondary mb-1">
                        {t("assignedSectionsLabel")}
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {sectionsList.map((sec) => {
                          const active = editUserForm.assignedSections.includes(sec.id);
                          const secHex = colorNumberToHex(sec.color);
                          return (
                            <button
                              key={sec.id}
                              type="button"
                              onClick={() =>
                                setEditUserForm((p) => ({
                                  ...p,
                                  assignedSections: toggleSectionInList(p.assignedSections, sec.id)
                                }))
                              }
                              className={`min-h-[28px] px-2 rounded-lg text-[10.5px] font-medium border flex items-center gap-1 cursor-pointer transition-colors ${
                                active ? "v-accent-btn border-transparent" : "v-ghost-btn"
                              }`}
                            >
                              <SectionEmblemIcon
                                icon={getDefaultSectionIcon(sec)}
                                className="w-3 h-3"
                                style={{ color: active ? "#ffffff" : secHex }}
                              />
                              <span>{getLocalizedSectionNameClient(sec, lang)}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Primary Admin role toggle (promote/demote secondary_admin) */}
                    {isPrimaryAdmin && !isRowPrimaryAdmin && (
                      <label className="flex items-start gap-2 p-2 rounded-lg v-warn-box cursor-pointer text-[10.5px] font-semibold">
                        <input
                          type="checkbox"
                          checked={editUserForm.role === "secondary_admin"}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setEditUserForm((p) => ({
                              ...p,
                              role: checked ? "secondary_admin" : "member",
                              permissions: checked
                                ? {
                                    fullAccess: true,
                                    canInviteUsers: true,
                                    canManageSupervisors: true,
                                    canRunCheck: true,
                                    canManageSectionsReview: true
                                  }
                                : p.permissions
                            }));
                          }}
                          className="mt-0.5 accent-[var(--accent)]"
                        />
                        <span>{t("secondaryAdminToggle")}</span>
                      </label>
                    )}

                    {/* Full Access & Supervisor Delegation Toggles */}
                    {(isSiteAdmin || viewerHasFull) && (
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2 text-[10.5px]">
                        <label className="flex items-start gap-2 p-2 rounded-lg v-surface border v-border cursor-pointer">
                          <input
                            type="checkbox"
                            checked={editUserForm.permissions.fullAccess}
                            onChange={(e) =>
                              setEditUserForm((p) => ({
                                ...p,
                                permissions: {
                                  ...p.permissions,
                                  fullAccess: e.target.checked,
                                  canInviteUsers: e.target.checked
                                    ? true
                                    : p.permissions.canInviteUsers,
                                  canManageSupervisors: e.target.checked
                                    ? true
                                    : p.permissions.canManageSupervisors,
                                  canRunCheck: e.target.checked
                                    ? true
                                    : p.permissions.canRunCheck,
                                  canManageSectionsReview: e.target.checked
                                    ? true
                                    : p.permissions.canManageSectionsReview
                                }
                              }))
                            }
                            className="mt-0.5 accent-[var(--accent)]"
                          />
                          <span className="v-text-primary">{t("permFullAccess")}</span>
                        </label>
                        <label className="flex items-start gap-2 p-2 rounded-lg v-surface border v-border cursor-pointer">
                          <input
                            type="checkbox"
                            checked={editUserForm.permissions.canInviteUsers}
                            onChange={(e) =>
                              setEditUserForm((p) => ({
                                ...p,
                                permissions: {
                                  ...p.permissions,
                                  canInviteUsers: e.target.checked
                                }
                              }))
                            }
                            className="mt-0.5 accent-[var(--accent)]"
                          />
                          <span className="v-text-primary">{t("permCanInvite")}</span>
                        </label>
                        <label className="flex items-start gap-2 p-2 rounded-lg v-surface border v-border cursor-pointer">
                          <input
                            type="checkbox"
                            checked={editUserForm.permissions.canManageSupervisors}
                            onChange={(e) =>
                              setEditUserForm((p) => ({
                                ...p,
                                permissions: {
                                  ...p.permissions,
                                  canManageSupervisors: e.target.checked
                                }
                              }))
                            }
                            className="mt-0.5 accent-[var(--accent)]"
                          />
                          <span className="v-text-primary">{t("permCanManageSups")}</span>
                        </label>
                        <label className="flex items-start gap-2 p-2 rounded-lg v-surface border v-border cursor-pointer">
                          <input
                            type="checkbox"
                            checked={editUserForm.permissions.canRunCheck}
                            onChange={(e) =>
                              setEditUserForm((p) => ({
                                ...p,
                                permissions: {
                                  ...p.permissions,
                                  canRunCheck: e.target.checked
                                }
                              }))
                            }
                            className="mt-0.5 accent-[var(--accent)]"
                          />
                          <span className="v-text-primary">{t("permCanRunCheck")}</span>
                        </label>
                        <label className="flex items-start gap-2 p-2 rounded-lg v-surface border v-border cursor-pointer md:col-span-2 lg:col-span-2">
                          <input
                            type="checkbox"
                            checked={editUserForm.permissions.canManageSectionsReview}
                            onChange={(e) =>
                              setEditUserForm((p) => ({
                                ...p,
                                permissions: {
                                  ...p.permissions,
                                  canManageSectionsReview: e.target.checked
                                }
                              }))
                            }
                            className="mt-0.5 accent-[var(--accent)]"
                          />
                          <span className="v-text-primary">{t("permCanManageSectionsReview")}</span>
                        </label>
                      </div>
                    )}

                    <div className="flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setEditingUserId(null)}
                        className="min-h-[32px] px-3 rounded-lg v-ghost-btn text-[10.5px] cursor-pointer"
                      >
                        {t("cancel")}
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          const ok = await onUpdateUser({
                            userId: u.id,
                            name: editUserForm.name.trim(),
                            ...(viewerCanEditTitle
                              ? {
                                  title: editUserForm.title.trim(),
                                  titleColor: editUserForm.titleColor
                                }
                              : {}),
                            avatar: editUserForm.avatar,
                            ...(viewerCanStyleMembers
                              ? {
                                  nameColor: editUserForm.nameColor,
                                  badgeDisplay: editUserForm.badgeDisplay,
                                  rank: editUserForm.rank
                                }
                              : {}),
                            ...(isPrimaryAdmin ? { role: editUserForm.role } : {}),
                            username: editUserForm.username.trim(),
                            ...(isPrimaryAdmin ? { email: editUserForm.email.trim() } : {}),
                            assignedSections: editUserForm.assignedSections,
                            ...(isSiteAdmin || viewerHasFull
                              ? { permissions: editUserForm.permissions }
                              : {}),
                            ...(editUserForm.password ? { password: editUserForm.password } : {})
                          });
                          if (ok) setEditingUserId(null);
                        }}
                        className="min-h-[32px] px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold cursor-pointer"
                      >
                        {t("save")}
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      </section>

      {/* 4. STEALTH PRIMARY-ADMIN-ONLY VAULT (100% Hidden from Secondary Admin "Redhat" & ALL supervisors) */}
      {isPrimaryAdmin && (
        <section
          aria-label={t("stealthVaultTitle")}
          className="v-surface border rounded-2xl p-3 sm:p-5 space-y-3.5"
          style={{ borderColor: "#F59E0B66" }}
        >
          <div className="flex flex-wrap items-start justify-between gap-2 pb-2 border-b v-border">
            <div className="flex items-start gap-2">
              <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
              <div>
                <h2 className="text-[13px] sm:text-[15px] font-bold text-amber-500">
                  {t("stealthVaultTitle")}
                </h2>
                <p className="text-[10.5px] sm:text-[11px] v-text-muted mt-0.5">
                  {t("stealthVaultDesc")}
                </p>
              </div>
            </div>
            <Lock className="w-4 h-4 text-amber-500 shrink-0" />
          </div>

          {/* Hidden Baseline Snapshot Save & Exact Restore */}
          <div className="rounded-xl v-surface-2 border v-border p-3 space-y-2.5">
            <div className="text-[11px] v-text-secondary">
              {config.siteSnapshotMeta?.savedAt ? (
                <span>
                  {t("snapshotLastSaved")}{" "}
                  <strong className="font-mono v-text-primary">
                    {formatIsoDateAr(config.siteSnapshotMeta.savedAt, lang)}
                  </strong>
                </span>
              ) : (
                <span>{t("snapshotNotSaved")}</span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={savingSnapshot}
                onClick={async () => {
                  setSavingSnapshot(true);
                  try {
                    await onSaveSiteSnapshot();
                  } finally {
                    setSavingSnapshot(false);
                  }
                }}
                className="min-h-[34px] px-3 rounded-xl v-accent-btn disabled:opacity-50 text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                <span>{savingSnapshot ? t("saving") : t("saveSnapshotBtn")}</span>
              </button>

              {!confirmRestoreSnap ? (
                <button
                  type="button"
                  onClick={() => setConfirmRestoreSnap(true)}
                  className="min-h-[34px] px-3 rounded-xl v-warn-box text-[11px] font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{t("restoreSnapshotBtn")}</span>
                </button>
              ) : (
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    disabled={restoringSnapshot}
                    onClick={async () => {
                      setRestoringSnapshot(true);
                      try {
                        await onRestoreSiteSnapshot();
                        setConfirmRestoreSnap(false);
                      } finally {
                        setRestoringSnapshot(false);
                      }
                    }}
                    className="min-h-[34px] px-3 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-bold cursor-pointer"
                  >
                    {restoringSnapshot ? t("saving") : t("confirmRestoreSnapshot")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmRestoreSnap(false)}
                    className="min-h-[34px] px-2.5 rounded-xl v-ghost-btn text-[11px] cursor-pointer"
                  >
                    {t("cancel")}
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* Hidden Full Login & Activity Audit Log */}
          <div className="rounded-xl v-surface-2 border v-border p-3 space-y-2.5">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-[12px] font-bold v-text-primary">
                <History className="w-4 h-4 text-amber-500" />
                <span>
                  {t("auditLogTitle")} ({filteredAuditLog.length})
                </span>
              </div>

              <div className="flex items-center gap-2">
                <div className="relative flex-1 sm:w-56">
                  <Search
                    className={`w-3.5 h-3.5 v-text-muted absolute ${
                      isRtl ? "right-2.5" : "left-2.5"
                    } top-1/2 -translate-y-1/2 pointer-events-none`}
                  />
                  <input
                    type="search"
                    value={auditQuery}
                    onChange={(e) => setAuditQuery(e.target.value)}
                    placeholder={t("searchAuditPlaceholder")}
                    className={`w-full min-h-[30px] v-input rounded-lg ${
                      isRtl ? "pr-8 pl-2.5" : "pl-8 pr-2.5"
                    } text-[11px]`}
                  />
                </div>
                {(config.auditLog || []).length > 0 && (
                  <button
                    type="button"
                    onClick={onClearAuditLog}
                    className="min-h-[30px] px-2.5 rounded-lg v-err-box text-[10.5px] font-medium shrink-0 cursor-pointer"
                  >
                    {t("clearAuditLogBtn")}
                  </button>
                )}
              </div>
            </div>

            {filteredAuditLog.length === 0 ? (
              <div className="text-center py-4 text-[11px] v-text-muted">{t("auditLogEmpty")}</div>
            ) : (
              <div className="max-h-[300px] overflow-y-auto space-y-1.5">
                {filteredAuditLog.map((entry) => {
                  const actionLabel =
                    AUDIT_ACTION_LABELS[lang]?.[entry.action] || entry.action;
                  return (
                    <div
                      key={entry.id}
                      className="rounded-lg v-surface border v-border px-2.5 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1.5 text-[11px]"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-bold text-amber-500">{entry.actorName}</span>
                          {entry.actorUsername && (
                            <span className="font-mono text-[10px] v-text-muted">
                              @{entry.actorUsername}
                            </span>
                          )}
                          <span className="px-1.5 py-0.5 rounded v-accent-soft text-[9.5px] font-semibold">
                            {actionLabel}
                          </span>
                        </div>
                        {entry.details && (
                          <div className="text-[10.5px] v-text-secondary break-words">
                            {entry.details}
                          </div>
                        )}
                      </div>
                      <span
                        dir="ltr"
                        className="font-mono text-[10px] v-text-muted shrink-0 tabular-nums"
                      >
                        {entry.riyadhTime || formatIsoDateAr(entry.at, lang)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </section>
      )}

      {/* 5. Backup & Admin-Only Reset */}
      <section className="v-surface border v-border rounded-2xl p-4 sm:p-5 space-y-3">
        <h3 className="text-[14px] sm:text-[15px] font-bold v-text-primary">
          {t("backupResetTitle")}
        </h3>
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={handleDownloadBackup}
            className="min-h-[38px] px-3.5 rounded-xl v-ghost-btn text-[11.5px] font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>{t("downloadBackup")}</span>
          </button>

          {isPrimaryAdmin &&
            (!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="min-h-[38px] px-3.5 rounded-xl v-err-box text-[11.5px] font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>{t("restoreDefaults")}</span>
              </button>
            ) : (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    await onResetDefaults();
                    setConfirmReset(false);
                  }}
                  className="min-h-[38px] px-3.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-[11.5px] font-semibold cursor-pointer"
                >
                  {t("confirmRestore")}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="min-h-[38px] px-3 rounded-xl v-ghost-btn text-[11.5px] cursor-pointer"
                >
                  {t("cancel")}
                </button>
              </div>
            ))}
        </div>
      </section>
    </div>
  );
};

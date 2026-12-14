import React, { useMemo, useRef, useState } from "react";
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  Languages,
  Mail,
  RotateCcw,
  Save,
  Trash2,
  Upload,
  User,
  UserPlus,
  Users
} from "lucide-react";
import { createTranslator } from "../i18n";
import {
  AppConfig,
  DashboardLang,
  MemberRankId,
  UserPermissions,
  UserPublic
} from "../types";
import { colorNumberToHex, readAndCompressImageFile } from "../utils/clientHelpers";
import {
  canInviteUsersClient,
  canManageSupervisorsClient,
  getDefaultSectionIcon,
  getMemberPrivilegeMetaClient,
  hasFullAccessClient,
  isPrimaryAdminClient,
  normalizeAssignedSectionsClient,
  normalizeMemberRankClient,
  normalizePermissionsClient
} from "../utils/permissions";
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
    newTitle: string;
    newAvatar: string;
    newRank?: MemberRankId;
    newUsername: string;
    newEmail: string;
    newPassword: string;
  }) => Promise<boolean>;
  onCreateUser: (payload: {
    name: string;
    title: string;
    avatar: string;
    rank?: MemberRankId;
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
    avatar?: string;
    rank?: MemberRankId;
    username?: string;
    email?: string;
    enabled?: boolean;
    password?: string;
    assignedSections?: string[];
    permissions?: UserPermissions;
  }) => Promise<boolean>;
  onDeleteUser: (userId: string) => Promise<boolean>;
  onUpdateGlobalTranslationKey: (apiKey: string) => Promise<boolean>;
  onResetDefaults: () => Promise<void>;
}

export const AccountSettingsView: React.FC<AccountSettingsViewProps> = ({
  config,
  lang,
  onUpdateProfile,
  onCreateUser,
  onUpdateUser,
  onDeleteUser,
  onUpdateGlobalTranslationKey,
  onResetDefaults
}) => {
  const t = createTranslator(lang);
  const me = config.currentUser;
  const isPrimaryAdmin = isPrimaryAdminClient(me);
  const viewerHasFull = hasFullAccessClient(me);
  const viewerCanInvite = canInviteUsersClient(me);
  const viewerCanManageSups = canManageSupervisorsClient(me);
  const viewerCanEditMembers = isPrimaryAdmin || viewerHasFull || viewerCanManageSups;

  const sectionsList = useMemo(() => Object.values(config.sections || {}), [config.sections]);

  // Self profile update state
  const [currentPassword, setCurrentPassword] = useState("");
  const [newName, setNewName] = useState(me?.name || config.auth.username || "");
  const [newTitle, setNewTitle] = useState(me?.title || "");
  const [newAvatar, setNewAvatar] = useState(me?.avatar || "");
  const [newRank, setNewRank] = useState<MemberRankId>(() =>
    normalizeMemberRankClient(me?.rank, me?.role)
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
  const [memberAvatar, setMemberAvatar] = useState("");
  const [memberRank, setMemberRank] = useState<MemberRankId>("star");
  const [memberUsername, setMemberUsername] = useState("");
  const [memberEmail, setMemberEmail] = useState("");
  const [memberPassword, setMemberPassword] = useState("");
  const [memberSections, setMemberSections] = useState<string[]>([]);
  const [memberPerms, setMemberPerms] = useState<UserPermissions>({
    fullAccess: false,
    canInviteUsers: false,
    canManageSupervisors: false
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
    avatar: string;
    rank: MemberRankId;
    username: string;
    email: string;
    password: string;
    assignedSections: string[];
    permissions: UserPermissions;
  }>({
    name: "",
    title: "",
    avatar: "",
    rank: "award",
    username: "",
    email: "",
    password: "",
    assignedSections: [],
    permissions: { fullAccess: false, canInviteUsers: false, canManageSupervisors: false }
  });
  const editAvatarInputRef = useRef<HTMLInputElement | null>(null);

  // Sort members cleanly: Primary Admin -> Full Access -> Senior Supervisors -> Supervisors -> Pending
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
        newTitle: newTitle.trim(),
        newAvatar,
        ...(isPrimaryAdmin ? { newRank: "shield" } : { newRank }),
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
        title: memberTitle.trim(),
        avatar: memberAvatar,
        rank: memberRank,
        username: memberUsername.trim(),
        email: memberEmail.trim(),
        password: memberPassword,
        assignedSections: isPrimaryAdmin ? memberSections : [],
        permissions: isPrimaryAdmin
          ? memberPerms
          : { fullAccess: false, canInviteUsers: false, canManageSupervisors: false }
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
        setMemberAvatar("");
        setMemberRank("star");
        setMemberUsername("");
        setMemberEmail("");
        setMemberPassword("");
        setMemberSections([]);
        setMemberPerms({ fullAccess: false, canInviteUsers: false, canManageSupervisors: false });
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
      avatar: u.avatar || "",
      rank: normalizeMemberRankClient(u.rank, u.role),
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

  return (
    <div className="space-y-3 sm:space-y-4 max-w-5xl">
      {/* 1. Primary Admin Global Translation API Key */}
      {isPrimaryAdmin && (
        <section className="v-surface border v-border rounded-2xl p-3 sm:p-5 space-y-2.5 sm:space-y-3">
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

      {/* 2. Personal Profile Card (Primary Admin sees only Name, Title, Username, Avatar, Password — NO email) */}
      <section className="v-surface border v-border rounded-2xl p-3 sm:p-5 space-y-3 sm:space-y-4">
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
            className="inline-flex items-center gap-1.5 text-[10.5px] sm:text-[11px] font-bold px-2 py-0.5 sm:px-2.5 sm:py-1 rounded-lg border"
            style={{
              color: myPriv.colorHex,
              borderColor: `${myPriv.colorHex}55`,
              backgroundColor: `${myPriv.colorHex}18`
            }}
          >
            <MemberRankIcon rank={myPriv.rank} className="w-3.5 h-3.5" />
            <span>{myPriv.tierLabel[lang]}</span>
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
                value={newTitle}
                onChange={(e) => setNewTitle(e.target.value)}
                placeholder={t("memberTitlePlaceholder")}
                className="w-full min-h-[34px] sm:min-h-[38px] v-input rounded-lg px-2.5 py-1 text-[11.5px] sm:text-[12px]"
              />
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
            {!isPrimaryAdmin && (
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

      {/* 3. Members Directory & Invite / Supervisor Assignment Panel */}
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
          {!isPrimaryAdmin && (
            <span className="text-[10px] v-text-muted">{t("emailsHiddenNote")}</span>
          )}
        </div>

        {/* Invite / Create Member Form (Primary Admin, Full Access, or Supervisor with canInviteUsers) */}
        {viewerCanInvite && (
          <form
            onSubmit={handleCreateMemberSubmit}
            className="rounded-xl v-surface-2 border v-border p-3 space-y-2.5 sm:space-y-3"
          >
            <div
              className="text-[12px] sm:text-[12.5px] font-bold flex items-center gap-1.5"
              style={{ color: "var(--accent-text)" }}
            >
              <UserPlus className="w-4 h-4" />
              <span>{t("inviteMemberTitle")}</span>
            </div>

            {!isPrimaryAdmin && (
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

            {/* Member Rank Emblem Picker */}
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

            {/* Only Primary Admin can assign sections & grant initial permissions on creation */}
            {isPrimaryAdmin && (
              <div className="pt-2 border-t v-border space-y-2">
                <div className="text-[10.5px] font-semibold v-text-secondary">
                  {t("permissionsHeading")}
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-[10.5px]">
                  <label className="flex items-start gap-2 p-2 rounded-lg v-surface border v-border cursor-pointer">
                    <input
                      type="checkbox"
                      checked={memberPerms.fullAccess}
                      onChange={(e) =>
                        setMemberPerms((p) => ({
                          ...p,
                          fullAccess: e.target.checked,
                          canInviteUsers: e.target.checked ? true : p.canInviteUsers,
                          canManageSupervisors: e.target.checked ? true : p.canManageSupervisors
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
                          <span>{sec.name}</span>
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

        {/* Members List (Avatars shown ONLY here + Privilege-based Colors + Rank Emblems + Strict Admin Minimal Card + Hidden Emails) */}
        <div className="space-y-2">
          {sortedUsers.map((u) => {
            const isRowAdmin = u.role === "admin";
            const isEditing = editingUserId === u.id;
            const priv = getMemberPrivilegeMetaClient(u);
            const assignedSecs = normalizeAssignedSectionsClient(u.assignedSections);
            const perms = normalizePermissionsClient(u.permissions, u.role);

            return (
              <div
                key={u.id}
                className="rounded-xl v-surface-2 border v-border p-2.5 sm:p-3 space-y-2"
                style={
                  isRowAdmin
                    ? {
                        borderColor: `${priv.colorHex}55`,
                        backgroundColor: `${priv.colorHex}0D`
                      }
                    : undefined
                }
              >
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {/* Small Circular Member Avatar — Displayed ONLY in Members List */}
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
                      ) : isRowAdmin ? (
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
                      <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                        <MemberRankIcon
                          rank={priv.rank}
                          className="w-3.5 h-3.5 shrink-0"
                          style={{ color: priv.colorHex }}
                        />
                        <span
                          className="text-[12.5px] sm:text-[13.5px] font-bold truncate"
                          style={{ color: priv.colorHex }}
                        >
                          {u.name}
                        </span>
                        {u.title && (
                          <span className="text-[10.5px] sm:text-[11px] font-medium v-text-secondary">
                            · {u.title}
                          </span>
                        )}
                        {!isRowAdmin && (
                          <span
                            className="text-[10px] sm:text-[10.5px] font-semibold"
                            style={{ color: priv.colorHex }}
                          >
                            · {priv.tierLabel[lang]}
                          </span>
                        )}
                        {!isRowAdmin && !u.enabled && (
                          <span className="text-[10px] text-rose-400 font-semibold">
                            · ({t("disabled")})
                          </span>
                        )}
                      </div>

                      {/* Admin Row shows ONLY exclusive Gold color, Shield emblem, Name & Title — ZERO permissions, ZERO email, ZERO username */}
                      {!isRowAdmin && (
                        <div className="text-[10.5px] sm:text-[11px] v-text-muted flex flex-wrap items-center gap-x-2 gap-y-0.5">
                          {(u.username || (isPrimaryAdmin && u.email)) && (
                            <span className="inline-flex flex-wrap items-center gap-1.5 font-mono">
                              {u.username && <span>@{u.username}</span>}
                              {isPrimaryAdmin && u.email && (
                                <>
                                  {u.username && <span aria-hidden="true">·</span>}
                                  <span className="inline-flex items-center gap-1">
                                    <Mail className="w-3 h-3" />
                                    {u.email}
                                  </span>
                                </>
                              )}
                            </span>
                          )}
                          <span className="v-text-secondary">
                            {perms.fullAccess
                              ? t("permFullAccess")
                              : assignedSecs.length > 0
                              ? assignedSecs
                                  .map((sid) => config.sections?.[sid]?.name || sid)
                                  .join(" · ")
                              : t("zeroPermBadge")}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Action Controls (Only for authorized managers & NEVER on Primary Admin) */}
                  {!isRowAdmin && viewerCanEditMembers && (
                    <div className="flex flex-wrap items-center gap-1.5 shrink-0 self-end sm:self-center">
                      <button
                        type="button"
                        onClick={() => onUpdateUser({ userId: u.id, enabled: !u.enabled })}
                        className={`min-h-[28px] sm:min-h-[32px] px-2 rounded-lg text-[10.5px] sm:text-[11px] font-medium cursor-pointer ${
                          u.enabled ? "v-ok-box" : "v-ghost-btn"
                        }`}
                      >
                        {u.enabled ? t("enabled") : t("disabled")}
                      </button>
                      <button
                        type="button"
                        onClick={() => (isEditing ? setEditingUserId(null) : startEditUser(u))}
                        className="min-h-[28px] sm:min-h-[32px] px-2 rounded-lg v-accent-soft text-[10.5px] sm:text-[11px] font-medium cursor-pointer"
                      >
                        {isEditing ? t("close") : t("editPermissionsAndInfo")}
                      </button>
                      {(isPrimaryAdmin || viewerHasFull) && u.id !== me?.id && (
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

                {/* Inline Supervisor & Permissions Editor */}
                {isEditing && !isRowAdmin && viewerCanEditMembers && (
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

                    {/* Member Rank Emblem Picker */}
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

                    {/* Section Assignment Checkboxes (Multi-member per section supported) */}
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
                              <span>{sec.name}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    {/* Full Access & Supervisor Delegation Toggles (Admin or Full-Access managers) */}
                    {(isPrimaryAdmin || viewerHasFull) && (
                      <div className="grid grid-cols-1 md:grid-cols-3 gap-2 text-[10.5px]">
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
                                    : p.permissions.canManageSupervisors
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
                            title: editUserForm.title.trim(),
                            avatar: editUserForm.avatar,
                            rank: editUserForm.rank,
                            username: editUserForm.username.trim(),
                            ...(isPrimaryAdmin ? { email: editUserForm.email.trim() } : {}),
                            assignedSections: editUserForm.assignedSections,
                            ...(isPrimaryAdmin || viewerHasFull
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

      {/* 4. Backup & Admin-Only Reset */}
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

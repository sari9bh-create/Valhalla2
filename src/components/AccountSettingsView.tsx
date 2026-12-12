import React, { useState } from "react";
import {
  Check,
  Copy,
  Download,
  KeyRound,
  Mail,
  RotateCcw,
  Save,
  Shield,
  Trash2,
  UserPlus,
  Users
} from "lucide-react";
import { AppConfig, UserPublic } from "../types";

interface AccountSettingsViewProps {
  config: AppConfig;
  isAdmin: boolean;
  onUpdateProfile: (payload: {
    currentPassword: string;
    newName: string;
    newUsername: string;
    newEmail: string;
    newPassword: string;
  }) => Promise<boolean>;
  onCreateUser: (payload: {
    name: string;
    username: string;
    email: string;
    password: string;
  }) => Promise<boolean>;
  onUpdateUser: (payload: {
    userId: string;
    name?: string;
    username?: string;
    email?: string;
    enabled?: boolean;
    password?: string;
  }) => Promise<boolean>;
  onDeleteUser: (userId: string) => Promise<boolean>;
  onResetDefaults: () => Promise<void>;
}

export const AccountSettingsView: React.FC<AccountSettingsViewProps> = ({
  config,
  isAdmin,
  onUpdateProfile,
  onCreateUser,
  onUpdateUser,
  onDeleteUser,
  onResetDefaults
}) => {
  const me = config.currentUser;

  // Self profile update state
  const [currentPassword, setCurrentPassword] = useState("");
  const [newName, setNewName] = useState(me?.name || config.auth.username || "");
  const [newUsername, setNewUsername] = useState(me?.username || config.auth.username || "");
  const [newEmail, setNewEmail] = useState(me?.email || "");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  // Admin Create Member state
  const [memberName, setMemberName] = useState("");
  const [memberUsername, setMemberUsername] = useState("");
  const [memberEmail, setMemberEmail] = useState("");
  const [memberPassword, setMemberPassword] = useState("");
  const [creatingMember, setCreatingMember] = useState(false);
  const [lastCreatedCreds, setLastCreatedCreds] = useState<{
    name: string;
    username: string;
    email: string;
    password: string;
  } | null>(null);
  const [copiedCreds, setCopiedCreds] = useState(false);

  // Admin Edit Member Password / Toggle
  const [editingUserId, setEditingUserId] = useState<string | null>(null);
  const [editUserForm, setEditUserForm] = useState<{
    name: string;
    username: string;
    email: string;
    password: string;
  }>({ name: "", username: "", email: "", password: "" });

  const handleSubmitProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!currentPassword) {
      setError("أدخل كلمة المرور الحالية أولاً.");
      return;
    }
    if (newUsername.trim().length < 2) {
      setError("اسم المستخدم يجب أن يكون حرفين على الأقل.");
      return;
    }
    if (!newEmail.trim().includes("@")) {
      setError("أدخل بريداً إلكترونياً صالحاً لاستعادة الحساب.");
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
        newName: newName.trim() || newUsername.trim(),
        newUsername: newUsername.trim(),
        newEmail: newEmail.trim(),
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
        username: memberUsername.trim(),
        email: memberEmail.trim(),
        password: memberPassword
      });
      if (ok) {
        setLastCreatedCreds({
          name: memberName.trim(),
          username: memberUsername.trim(),
          email: memberEmail.trim(),
          password: memberPassword
        });
        setMemberName("");
        setMemberUsername("");
        setMemberEmail("");
        setMemberPassword("");
      }
    } finally {
      setCreatingMember(false);
    }
  };

  const handleCopyCreds = async () => {
    if (!lastCreatedCreds) return;
    const text =
      `بيانات دخول لوحة إدارة تنبيهات Valhalla:\n` +
      `الاسم: ${lastCreatedCreds.name}\n` +
      `اسم المستخدم: ${lastCreatedCreds.username}\n` +
      `البريد الإلكتروني: ${lastCreatedCreds.email}\n` +
      `كلمة المرور: ${lastCreatedCreds.password}`;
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
      username: u.username,
      email: u.email,
      password: ""
    });
  };

  return (
    <div className="space-y-4 max-w-4xl">
      {/* Personal Profile Card (Private to current user) */}
      <section className="bg-[#121826] border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-800/80">
          <div className="flex items-center gap-2.5">
            <KeyRound className="w-4 h-4 text-indigo-400" />
            <div>
              <h2 className="text-[13.5px] sm:text-[15px] font-bold text-slate-100">
                بيانات حسابي الشخصي ({isAdmin ? "Admin" : "عضو"})
              </h2>
              <p className="text-[10.5px] sm:text-[11px] text-slate-400">
                بياناتك محجوبة عن بقية الأعضاء وتُحفظ مشفّرة في Upstash Redis.
              </p>
            </div>
          </div>

          <span
            className={`rounded-lg px-2.5 py-1 text-[10.5px] font-semibold border ${
              isAdmin
                ? "bg-amber-500/15 border-amber-500/35 text-amber-300"
                : "bg-indigo-500/15 border-indigo-500/35 text-indigo-200"
            }`}
          >
            {isAdmin ? "صلاحيات Admin كاملة" : "حساب عضو"}
          </span>
        </div>

        <form onSubmit={handleSubmitProfile} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="acc-new-name" className="block text-[11.5px] text-slate-300 mb-1">
                الاسم الظاهر
              </label>
              <input
                id="acc-new-name"
                type="text"
                required
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/80 rounded-lg px-2.5 py-1.5 text-[12px] text-slate-100 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label htmlFor="acc-new-user" className="block text-[11.5px] text-slate-300 mb-1">
                اسم المستخدم
              </label>
              <input
                id="acc-new-user"
                type="text"
                required
                value={newUsername}
                onChange={(e) => setNewUsername(e.target.value)}
                className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/80 rounded-lg px-2.5 py-1.5 text-[12px] text-slate-100 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label htmlFor="acc-new-email" className="block text-[11.5px] text-slate-300 mb-1">
                البريد الإلكتروني (للاستعادة والدخول)
              </label>
              <input
                id="acc-new-email"
                type="email"
                dir="ltr"
                required
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/80 rounded-lg px-2.5 py-1.5 text-[12px] text-slate-100 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label htmlFor="acc-current-pass" className="block text-[11.5px] text-slate-300 mb-1">
                كلمة المرور الحالية (مطلوبة للحفظ)
              </label>
              <input
                id="acc-current-pass"
                type="password"
                required
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                placeholder="••••••"
                className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/80 rounded-lg px-2.5 py-1.5 text-[12px] text-slate-100 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label htmlFor="acc-new-pass" className="block text-[11.5px] text-slate-300 mb-1">
                كلمة المرور الجديدة (اختياري)
              </label>
              <input
                id="acc-new-pass"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="اتركه فارغاً للإبقاء على الحالية"
                className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/80 rounded-lg px-2.5 py-1.5 text-[12px] text-slate-100 focus:outline-none focus:border-indigo-500"
              />
            </div>

            <div>
              <label htmlFor="acc-confirm-pass" className="block text-[11.5px] text-slate-300 mb-1">
                تأكيد كلمة المرور الجديدة
              </label>
              <input
                id="acc-confirm-pass"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="أعد كتابة كلمة المرور الجديدة"
                className="w-full min-h-[38px] bg-[#0B0F17] border border-slate-700/80 rounded-lg px-2.5 py-1.5 text-[12px] text-slate-100 focus:outline-none focus:border-indigo-500"
              />
            </div>
          </div>

          {error && (
            <div className="rounded-lg bg-rose-500/10 border border-rose-500/30 px-3 py-2 text-[11.5px] text-rose-300">
              {error}
            </div>
          )}

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={submitting}
              className="min-h-[40px] px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-[12px] font-semibold flex items-center gap-2 cursor-pointer transition-colors"
            >
              <Save className="w-4 h-4" />
              <span>{submitting ? "جارٍ الحفظ..." : "تحديث بيانات حسابي"}</span>
            </button>
          </div>
        </form>
      </section>

      {/* Admin-Only Multi-User Management Panel */}
      {isAdmin && (
        <section className="bg-[#121826] border border-amber-500/30 rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex items-center gap-2.5 pb-2.5 border-b border-slate-800/80">
            <Users className="w-4 h-4 text-amber-400" />
            <div>
              <h2 className="text-[13.5px] sm:text-[15px] font-bold text-slate-100">
                إدارة حسابات الأعضاء والمديرين (Admin فقط)
              </h2>
              <p className="text-[10.5px] sm:text-[11px] text-slate-400">
                أنشئ حساباً مستقلاً لكل عضو وأرسل له بيانات الدخول. لا يستطيع أي عضو رؤية بيانات عضو آخر أو المساس بحساب الـ Admin.
              </p>
            </div>
          </div>

          {/* Create New Member Form */}
          <form
            onSubmit={handleCreateMemberSubmit}
            className="rounded-xl bg-[#0B0F17] border border-slate-800 p-3.5 space-y-3"
          >
            <div className="text-[12px] font-bold text-amber-300 flex items-center gap-1.5">
              <UserPlus className="w-4 h-4" />
              <span>إنشاء حساب عضو جديد</span>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <div>
                <label htmlFor="m-name" className="block text-[11px] text-slate-300 mb-1">
                  الاسم
                </label>
                <input
                  id="m-name"
                  type="text"
                  required
                  value={memberName}
                  onChange={(e) => setMemberName(e.target.value)}
                  placeholder="مثال: خالد العتيبي"
                  className="w-full min-h-[36px] bg-[#121826] border border-slate-700 rounded-lg px-2.5 text-[12px] text-slate-100"
                />
              </div>

              <div>
                <label htmlFor="m-username" className="block text-[11px] text-slate-300 mb-1">
                  اسم المستخدم (اليوزر)
                </label>
                <input
                  id="m-username"
                  type="text"
                  dir="ltr"
                  required
                  value={memberUsername}
                  onChange={(e) => setMemberUsername(e.target.value)}
                  placeholder="khaled_v"
                  className="w-full min-h-[36px] bg-[#121826] border border-slate-700 rounded-lg px-2.5 text-[12px] font-mono text-slate-100"
                />
              </div>

              <div>
                <label htmlFor="m-email" className="block text-[11px] text-slate-300 mb-1">
                  البريد الإلكتروني
                </label>
                <input
                  id="m-email"
                  type="email"
                  dir="ltr"
                  required
                  value={memberEmail}
                  onChange={(e) => setMemberEmail(e.target.value)}
                  placeholder="khaled@example.com"
                  className="w-full min-h-[36px] bg-[#121826] border border-slate-700 rounded-lg px-2.5 text-[12px] text-slate-100"
                />
              </div>

              <div>
                <label htmlFor="m-password" className="block text-[11px] text-slate-300 mb-1">
                  كلمة المرور
                </label>
                <input
                  id="m-password"
                  type="text"
                  dir="ltr"
                  required
                  value={memberPassword}
                  onChange={(e) => setMemberPassword(e.target.value)}
                  placeholder="كلمة مرور قوية"
                  className="w-full min-h-[36px] bg-[#121826] border border-slate-700 rounded-lg px-2.5 text-[12px] font-mono text-slate-100"
                />
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={creatingMember}
                className="min-h-[38px] px-4 rounded-xl bg-amber-600 hover:bg-amber-500 disabled:opacity-50 text-white text-[12px] font-semibold flex items-center gap-1.5 cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                <span>{creatingMember ? "جارٍ الإنشاء..." : "إنشاء حساب العضو"}</span>
              </button>
            </div>
          </form>

          {lastCreatedCreds && (
            <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-[11.5px] text-emerald-200">
              <div>
                تم إنشاء حساب <strong>{lastCreatedCreds.name}</strong> ({lastCreatedCreds.username}). انسخ البيانات وأرسلها للعضو للدخول:
              </div>
              <button
                type="button"
                onClick={handleCopyCreds}
                className="min-h-[34px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer"
              >
                {copiedCreds ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedCreds ? "تم النسخ!" : "نسخ بيانات الدخول للعضو"}</span>
              </button>
            </div>
          )}

          {/* Existing Users Table / List */}
          <div className="space-y-2">
            <h3 className="text-[12.5px] font-bold text-slate-200">
              الحسابات المسجلة ({config.users?.length || 0})
            </h3>
            {(config.users || []).map((u) => {
              const isRowAdmin = u.role === "admin";
              const isEditing = editingUserId === u.id;
              return (
                <div
                  key={u.id}
                  className="rounded-xl bg-[#0B0F17] border border-slate-800 p-3 space-y-2.5"
                >
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-[12.5px] font-bold text-slate-100">{u.name}</span>
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                            isRowAdmin
                              ? "bg-amber-500/15 text-amber-300 border border-amber-500/30"
                              : "bg-slate-800 text-slate-300 border border-slate-700"
                          }`}
                        >
                          {isRowAdmin ? "Admin محمي" : "عضو"}
                        </span>
                        {!u.enabled && (
                          <span className="text-[10px] text-rose-400">(معطّل)</span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 flex flex-wrap items-center gap-2 mt-0.5 font-mono">
                        <span>@{u.username}</span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1">
                          <Mail className="w-3 h-3" />
                          {u.email}
                        </span>
                      </div>
                    </div>

                    {!isRowAdmin ? (
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateUser({ userId: u.id, enabled: !u.enabled })
                          }
                          className={`min-h-[32px] px-2.5 rounded-lg text-[11px] border cursor-pointer ${
                            u.enabled
                              ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"
                              : "bg-slate-800 border-slate-700 text-slate-400"
                          }`}
                        >
                          {u.enabled ? "مفعّل" : "معطّل"}
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            isEditing ? setEditingUserId(null) : startEditUser(u)
                          }
                          className="min-h-[32px] px-2.5 rounded-lg bg-indigo-500/15 border border-indigo-500/30 text-indigo-200 text-[11px] cursor-pointer"
                        >
                          {isEditing ? "إغلاق" : "تعديل / كلمة مرور"}
                        </button>
                        <button
                          type="button"
                          aria-label={`حذف حساب ${u.name}`}
                          onClick={() => onDeleteUser(u.id)}
                          className="min-h-[32px] min-w-[32px] rounded-lg bg-rose-500/10 border border-rose-500/30 text-rose-300 flex items-center justify-center cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-[11px] text-amber-300">
                        <Shield className="w-3.5 h-3.5" />
                        <span>محمي بالكامل</span>
                      </span>
                    )}
                  </div>

                  {isEditing && !isRowAdmin && (
                    <div className="pt-2 border-t border-slate-800 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 items-end">
                      <div>
                        <label className="block text-[10.5px] text-slate-400 mb-1">الاسم</label>
                        <input
                          type="text"
                          value={editUserForm.name}
                          onChange={(e) =>
                            setEditUserForm((p) => ({ ...p, name: e.target.value }))
                          }
                          className="w-full min-h-[34px] bg-[#121826] border border-slate-700 rounded-lg px-2 text-[11.5px] text-slate-100"
                        />
                      </div>
                      <div>
                        <label className="block text-[10.5px] text-slate-400 mb-1">اسم المستخدم</label>
                        <input
                          type="text"
                          dir="ltr"
                          value={editUserForm.username}
                          onChange={(e) =>
                            setEditUserForm((p) => ({ ...p, username: e.target.value }))
                          }
                          className="w-full min-h-[34px] bg-[#121826] border border-slate-700 rounded-lg px-2 text-[11.5px] text-slate-100"
                        />
                      </div>
                      <div>
                        <label className="block text-[10.5px] text-slate-400 mb-1">البريد الإلكتروني</label>
                        <input
                          type="email"
                          dir="ltr"
                          value={editUserForm.email}
                          onChange={(e) =>
                            setEditUserForm((p) => ({ ...p, email: e.target.value }))
                          }
                          className="w-full min-h-[34px] bg-[#121826] border border-slate-700 rounded-lg px-2 text-[11.5px] text-slate-100"
                        />
                      </div>
                      <div className="flex items-end gap-1.5">
                        <div className="flex-1">
                          <label className="block text-[10.5px] text-slate-400 mb-1">
                            كلمة مرور جديدة
                          </label>
                          <input
                            type="text"
                            dir="ltr"
                            value={editUserForm.password}
                            onChange={(e) =>
                              setEditUserForm((p) => ({ ...p, password: e.target.value }))
                            }
                            placeholder="اختياري"
                            className="w-full min-h-[34px] bg-[#121826] border border-slate-700 rounded-lg px-2 text-[11.5px] text-slate-100"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            const ok = await onUpdateUser({
                              userId: u.id,
                              name: editUserForm.name,
                              username: editUserForm.username,
                              email: editUserForm.email,
                              ...(editUserForm.password ? { password: editUserForm.password } : {})
                            });
                            if (ok) setEditingUserId(null);
                          }}
                          className="min-h-[34px] px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-semibold cursor-pointer"
                        >
                          حفظ
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}

      {/* Backup & Admin-Only Reset */}
      <section className="bg-[#121826] border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3">
        <h3 className="text-[13.5px] sm:text-[15px] font-bold text-slate-100">
          النسخ الاحتياطي {isAdmin ? "واستعادة الافتراضي" : ""}
        </h3>
        <div className="flex flex-wrap gap-2.5">
          <button
            type="button"
            onClick={handleDownloadBackup}
            className="min-h-[38px] px-3.5 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-[11.5px] font-medium flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>تنزيل نسخة احتياطية (JSON)</span>
          </button>

          {isAdmin &&
            (!confirmReset ? (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                className="min-h-[38px] px-3.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 border border-rose-500/30 text-rose-300 text-[11.5px] font-medium flex items-center gap-1.5 cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
                <span>استعادة الإعدادات الافتراضية</span>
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
                  تأكيد الاستعادة
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="min-h-[38px] px-3 rounded-xl bg-slate-800 text-slate-300 text-[11.5px] cursor-pointer"
                >
                  إلغاء
                </button>
              </div>
            ))}
        </div>
      </section>
    </div>
  );
};

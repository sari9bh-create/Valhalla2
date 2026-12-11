import React, { useState } from "react";
import { Download, KeyRound, RotateCcw, Save } from "lucide-react";
import { AppConfig } from "../types";

interface AccountSettingsViewProps {
  config: AppConfig;
  onUpdateCredentials: (payload: {
    currentPassword: string;
    newUsername: string;
    newPassword: string;
  }) => Promise<boolean>;
  onResetDefaults: () => Promise<void>;
}

export const AccountSettingsView: React.FC<AccountSettingsViewProps> = ({
  config,
  onUpdateCredentials,
  onResetDefaults
}) => {
  const [currentPassword, setCurrentPassword] = useState("");
  const [newUsername, setNewUsername] = useState(config.auth.username || "admin");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!currentPassword) {
      setError("أدخل كلمة المرور الحالية أولاً.");
      return;
    }
    if (newUsername.trim().length < 2) {
      setError("اسم المستخدم الجديد يجب أن يكون حرفين على الأقل.");
      return;
    }
    if (newPassword.length < 3) {
      setError("كلمة المرور الجديدة يجب أن تكون 3 أحرف على الأقل.");
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("تأكيد كلمة المرور غير متطابق.");
      return;
    }

    setSubmitting(true);
    try {
      const ok = await onUpdateCredentials({
        currentPassword,
        newUsername: newUsername.trim(),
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

  const handleDownloadBackup = () => {
    const blob = new Blob([JSON.stringify(config, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `alliance-config-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4 max-w-2xl">
      {/* Credentials Update Card */}
      <section className="bg-[#121826] border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-4">
        <div className="flex items-center gap-2.5 pb-2.5 border-b border-slate-800/80">
          <KeyRound className="w-4 h-4 text-indigo-400" />
          <div>
            <h2 className="text-[13.5px] sm:text-[15px] font-bold text-slate-100">
              تغيير اسم المستخدم وكلمة المرور
            </h2>
            <p className="text-[10.5px] sm:text-[11px] text-slate-400">
              تُحفظ البيانات الجديدة مشفّرة في قاعدة البيانات وتُطلب عند تسجيل الدخول القادم.
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label htmlFor="acc-current-pass" className="block text-[11.5px] text-slate-300 mb-1">
                كلمة المرور الحالية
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
              <label htmlFor="acc-new-user" className="block text-[11.5px] text-slate-300 mb-1">
                اسم المستخدم الجديد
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
              <label htmlFor="acc-new-pass" className="block text-[11.5px] text-slate-300 mb-1">
                كلمة المرور الجديدة
              </label>
              <input
                id="acc-new-pass"
                type="password"
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="3 أحرف على الأقل"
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
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="أعد كتابة كلمة المرور"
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
              <span>{submitting ? "جارٍ الحفظ..." : "تحديث بيانات الدخول"}</span>
            </button>
          </div>
        </form>
      </section>

      {/* Backup & Reset */}
      <section className="bg-[#121826] border border-slate-800 rounded-2xl p-4 sm:p-5 space-y-3">
        <h3 className="text-[13.5px] sm:text-[15px] font-bold text-slate-100">
          النسخ الاحتياطي واستعادة الافتراضي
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

          {!confirmReset ? (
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
          )}
        </div>
      </section>
    </div>
  );
};

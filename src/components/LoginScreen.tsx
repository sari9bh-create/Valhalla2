import React, { useState } from "react";
import { ArrowRight, KeyRound, Lock, LogIn, Mail, ShieldCheck, User } from "lucide-react";

interface LoginScreenProps {
  onLogin: (identifier: string, password: string, rememberMe: boolean) => Promise<void>;
  error: string | null;
  loading: boolean;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({ onLogin, error, loading }) => {
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(true);

  // Forgot password modal state
  const [showForgot, setShowForgot] = useState(false);
  const [resetStep, setResetStep] = useState<"email" | "code">("email");
  const [resetEmail, setResetEmail] = useState("");
  const [resetCode, setResetCode] = useState("");
  const [resetNewPass, setResetNewPass] = useState("");
  const [resetLoading, setResetLoading] = useState(false);
  const [resetMsg, setResetMsg] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!identifier.trim() || !password) return;
    await onLogin(identifier.trim(), password, rememberMe);
  };

  const handleRequestReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetLoading(true);
    setResetMsg(null);
    try {
      const res = await fetch("/api/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "request_password_reset", email: resetEmail.trim() })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setResetMsg({ type: "err", text: data.error || "تعذر إرسال رمز التحقق." });
        return;
      }
      setResetMsg({ type: "ok", text: data.message || "تم إرسال رمز التحقق إلى بريدك الإلكتروني." });
      setResetStep("code");
    } catch {
      setResetMsg({ type: "err", text: "تعذر الاتصال بالخادم." });
    } finally {
      setResetLoading(false);
    }
  };

  const handleConfirmReset = async (e: React.FormEvent) => {
    e.preventDefault();
    setResetLoading(true);
    setResetMsg(null);
    try {
      const res = await fetch("/api/config", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "confirm_password_reset",
          email: resetEmail.trim(),
          code: resetCode.trim(),
          newPassword: resetNewPass
        })
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setResetMsg({ type: "err", text: data.error || "تعذر إعادة تعيين كلمة المرور." });
        return;
      }
      setResetMsg({ type: "ok", text: data.message || "تم تحديث كلمة المرور بنجاح." });
      setIdentifier(resetEmail.trim());
      setTimeout(() => {
        setShowForgot(false);
        setResetStep("email");
        setResetCode("");
        setResetNewPass("");
      }, 1400);
    } catch {
      setResetMsg({ type: "err", text: "تعذر الاتصال بالخادم." });
    } finally {
      setResetLoading(false);
    }
  };

  return (
    <main className="min-h-screen w-full bg-[#0B0F17] flex items-center justify-center px-4 py-8">
      <div className="w-full max-w-[420px] bg-[#121826] border border-slate-800/90 rounded-2xl p-5 sm:p-7 shadow-2xl">
        <div className="flex flex-col items-center text-center mb-6">
          <div className="w-12 h-12 rounded-xl bg-indigo-500/15 border border-indigo-400/30 flex items-center justify-center text-indigo-300 mb-3">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <h1 className="text-[16.5px] sm:text-[18.5px] font-bold text-slate-100 leading-snug">
            إدارة تنبيهات Valhalla
          </h1>
          <p className="text-[11.5px] sm:text-[12.5px] text-slate-400 mt-1">
            تسجيل الدخول لإدارة التنبيهات المجدولة بتوقيت السعودية (Asia/Riyadh)
          </p>
        </div>

        {!showForgot ? (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="login-identifier"
                className="block text-[11.5px] sm:text-[12.5px] font-medium text-slate-300 mb-1.5"
              >
                اسم المستخدم أو البريد الإلكتروني
              </label>
              <div className="relative">
                <User className="w-4 h-4 text-slate-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-identifier"
                  name="identifier"
                  type="text"
                  autoComplete="username"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder="اسم المستخدم أو name@example.com"
                  className="w-full min-h-[42px] bg-[#0B0F17] border border-slate-700/80 rounded-xl pr-9 pl-3 py-2 text-[12px] sm:text-[13px] text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-indigo-500 transition-colors"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-[11.5px] sm:text-[12.5px] font-medium text-slate-300 mb-1.5"
              >
                كلمة المرور
              </label>
              <div className="relative">
                <Lock className="w-4 h-4 text-slate-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  id="login-password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••"
                  className="w-full min-h-[42px] bg-[#0B0F17] border border-slate-700/80 rounded-xl pr-9 pl-3 py-2 text-[12px] sm:text-[13px] text-slate-100 placeholder:text-slate-600 focus:outline-none focus:border-indigo-500 transition-colors"
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 text-[11.5px]">
              <label className="inline-flex items-center gap-2 text-slate-300 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="rounded border-slate-600 bg-[#0B0F17] text-indigo-500 focus:ring-indigo-500"
                />
                <span>حفظ بياناتي</span>
              </label>

              <button
                type="button"
                onClick={() => {
                  setShowForgot(true);
                  setResetMsg(null);
                  setResetStep("email");
                }}
                className="text-indigo-300 hover:text-indigo-200 underline-offset-2 hover:underline cursor-pointer"
              >
                نسيت بيانات تسجيل الدخول؟
              </button>
            </div>

            {error && (
              <div
                role="alert"
                className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3 py-2.5 text-[11.5px] text-rose-300"
              >
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading || !identifier.trim() || !password}
              className="w-full min-h-[44px] rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold text-[12.5px] sm:text-[13.5px] flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              <span>{loading ? "جارٍ التحقق..." : "دخول إلى لوحة التحكم"}</span>
            </button>

            <p className="pt-2 border-t border-slate-800/80 text-center text-[10.5px] sm:text-[11px] text-slate-500">
              يتم إنشاء حسابات الأعضاء حصرياً من قبل الـ Admin من داخل لوحة التحكم.
            </p>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b border-slate-800/80 pb-2.5">
              <div className="flex items-center gap-2 text-indigo-300 font-bold text-[13.5px]">
                <KeyRound className="w-4 h-4" />
                <span>استعادة بيانات الدخول</span>
              </div>
              <button
                type="button"
                onClick={() => setShowForgot(false)}
                className="text-[11.5px] text-slate-400 hover:text-white flex items-center gap-1 cursor-pointer"
              >
                <ArrowRight className="w-3.5 h-3.5" />
                <span>العودة</span>
              </button>
            </div>

            {resetStep === "email" ? (
              <form onSubmit={handleRequestReset} className="space-y-3">
                <div>
                  <label htmlFor="reset-email" className="block text-[11.5px] text-slate-300 mb-1.5">
                    البريد الإلكتروني المسجّل في الحساب
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      id="reset-email"
                      type="email"
                      dir="ltr"
                      required
                      value={resetEmail}
                      onChange={(e) => setResetEmail(e.target.value)}
                      placeholder="member@example.com"
                      className="w-full min-h-[42px] bg-[#0B0F17] border border-slate-700/80 rounded-xl pr-9 pl-3 py-2 text-[12px] text-slate-100 focus:outline-none focus:border-indigo-500"
                    />
                  </div>
                </div>

                {resetMsg && (
                  <div
                    className={`rounded-xl px-3 py-2.5 text-[11.5px] border ${
                      resetMsg.type === "ok"
                        ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                        : "bg-rose-500/10 border-rose-500/30 text-rose-300"
                    }`}
                  >
                    {resetMsg.text}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={resetLoading || !resetEmail.trim()}
                  className="w-full min-h-[42px] rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white font-semibold text-[12px] cursor-pointer"
                >
                  {resetLoading ? "جارٍ الإرسال..." : "إرسال رمز الاستعادة عبر البريد"}
                </button>
              </form>
            ) : (
              <form onSubmit={handleConfirmReset} className="space-y-3">
                <div>
                  <label htmlFor="reset-code" className="block text-[11.5px] text-slate-300 mb-1">
                    رمز التحقق المرسل للبريد الإلكتروني
                  </label>
                  <input
                    id="reset-code"
                    type="text"
                    dir="ltr"
                    required
                    value={resetCode}
                    onChange={(e) => setResetCode(e.target.value)}
                    placeholder="123456"
                    className="w-full min-h-[40px] bg-[#0B0F17] border border-slate-700/80 rounded-xl px-3 text-[12.5px] font-mono text-slate-100 focus:outline-none focus:border-indigo-500"
                  />
                </div>

                <div>
                  <label htmlFor="reset-new-pass" className="block text-[11.5px] text-slate-300 mb-1">
                    كلمة المرور الجديدة
                  </label>
                  <input
                    id="reset-new-pass"
                    type="password"
                    required
                    value={resetNewPass}
                    onChange={(e) => setResetNewPass(e.target.value)}
                    placeholder="3 أحرف على الأقل"
                    className="w-full min-h-[40px] bg-[#0B0F17] border border-slate-700/80 rounded-xl px-3 text-[12px] text-slate-100 focus:outline-none focus:border-indigo-500"
                  />
                </div>

                {resetMsg && (
                  <div
                    className={`rounded-xl px-3 py-2.5 text-[11.5px] border ${
                      resetMsg.type === "ok"
                        ? "bg-emerald-500/10 border-emerald-500/30 text-emerald-300"
                        : "bg-rose-500/10 border-rose-500/30 text-rose-300"
                    }`}
                  >
                    {resetMsg.text}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={resetLoading || !resetCode.trim() || resetNewPass.length < 3}
                  className="w-full min-h-[42px] rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold text-[12px] cursor-pointer"
                >
                  {resetLoading ? "جارٍ التحديث..." : "تأكيد كلمة المرور الجديدة"}
                </button>
              </form>
            )}
          </div>
        )}
      </div>
    </main>
  );
};

import React, { useState } from "react";
import { ArrowRight, KeyRound, Lock, LogIn, Mail, User } from "lucide-react";
import { createTranslator } from "../i18n";
import { DashboardLang, DashboardTheme } from "../types";
import { ALLIANCE_LOGO_PATH } from "../utils/permissions";
import { ThemeLangSwitcher } from "./ThemeLangSwitcher";

interface LoginScreenProps {
  lang: DashboardLang;
  theme: DashboardTheme;
  onChangeLang: (lang: DashboardLang) => void;
  onChangeTheme: (theme: DashboardTheme) => void;
  onLogin: (identifier: string, password: string, rememberMe: boolean) => Promise<void>;
  error: string | null;
  loading: boolean;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({
  lang,
  theme,
  onChangeLang,
  onChangeTheme,
  onLogin,
  error,
  loading
}) => {
  const t = createTranslator(lang);
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [rememberMe, setRememberMe] = useState(true);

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

  const isRtl = lang === "ar";

  return (
    <main className="min-h-screen w-full v-canvas flex flex-col items-center justify-center px-4 py-6 gap-4">
      <ThemeLangSwitcher
        lang={lang}
        theme={theme}
        onChangeLang={onChangeLang}
        onChangeTheme={onChangeTheme}
        compact
      />

      <div className="w-full max-w-[440px] v-surface border v-border rounded-2xl p-5 sm:p-7 shadow-xl">
        <div className="flex flex-col items-center text-center mb-6">
          <div className="w-20 h-20 rounded-2xl v-surface-2 border v-border flex items-center justify-center p-1.5 mb-3 shadow-md">
            <img
              src={ALLIANCE_LOGO_PATH}
              alt="Valhalla Alliance Emblem"
              referrerPolicy="no-referrer"
              className="w-full h-full object-contain"
            />
          </div>
          <h1 className="text-[17px] sm:text-[19px] font-bold v-text-primary leading-snug">
            {t("appName")}
          </h1>
          <p className="text-[11.5px] sm:text-[12.5px] v-text-muted mt-1">{t("loginSubtitle")}</p>
        </div>

        {!showForgot ? (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label
                htmlFor="login-identifier"
                className="block text-[11.5px] sm:text-[12.5px] font-medium v-text-secondary mb-1.5"
              >
                {t("identifierLabel")}
              </label>
              <div className="relative">
                <User
                  className={`w-4 h-4 v-text-muted absolute ${
                    isRtl ? "right-3" : "left-3"
                  } top-1/2 -translate-y-1/2 pointer-events-none`}
                />
                <input
                  id="login-identifier"
                  name="identifier"
                  type="text"
                  autoComplete="username"
                  required
                  value={identifier}
                  onChange={(e) => setIdentifier(e.target.value)}
                  placeholder={t("identifierPlaceholder")}
                  className={`w-full min-h-[42px] v-input rounded-xl ${
                    isRtl ? "pr-9 pl-3" : "pl-9 pr-3"
                  } py-2 text-[12px] sm:text-[13px] transition-colors`}
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="login-password"
                className="block text-[11.5px] sm:text-[12.5px] font-medium v-text-secondary mb-1.5"
              >
                {t("passwordLabel")}
              </label>
              <div className="relative">
                <Lock
                  className={`w-4 h-4 v-text-muted absolute ${
                    isRtl ? "right-3" : "left-3"
                  } top-1/2 -translate-y-1/2 pointer-events-none`}
                />
                <input
                  id="login-password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••"
                  className={`w-full min-h-[42px] v-input rounded-xl ${
                    isRtl ? "pr-9 pl-3" : "pl-9 pr-3"
                  } py-2 text-[12px] sm:text-[13px] transition-colors`}
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 text-[11.5px]">
              <label className="inline-flex items-center gap-2 v-text-secondary cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={rememberMe}
                  onChange={(e) => setRememberMe(e.target.checked)}
                  className="rounded border-slate-500 accent-[var(--accent)]"
                />
                <span>{t("rememberMe")}</span>
              </label>

              <button
                type="button"
                onClick={() => {
                  setShowForgot(true);
                  setResetMsg(null);
                  setResetStep("email");
                }}
                className="underline-offset-2 hover:underline cursor-pointer font-medium"
                style={{ color: "var(--accent-text)" }}
              >
                {t("forgotPassword")}
              </button>
            </div>

            {error && (
              <div role="alert" className="rounded-xl v-err-box px-3 py-2.5 text-[11.5px]">
                {error}
              </div>
            )}

            <button
              type="submit"
              disabled={loading || !identifier.trim() || !password}
              className="w-full min-h-[44px] rounded-xl v-accent-btn disabled:opacity-50 disabled:cursor-not-allowed font-semibold text-[12.5px] sm:text-[13.5px] flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <LogIn className="w-4 h-4" />
              <span>{loading ? t("loginLoading") : t("loginBtn")}</span>
            </button>

            <p className="pt-2 border-t v-border text-center text-[10.5px] sm:text-[11px] v-text-muted">
              {t("loginFooterNote")}
            </p>
          </form>
        ) : (
          <div className="space-y-4">
            <div className="flex items-center justify-between border-b v-border pb-2.5">
              <div
                className="flex items-center gap-2 font-bold text-[13.5px]"
                style={{ color: "var(--accent-text)" }}
              >
                <KeyRound className="w-4 h-4" />
                <span>{t("resetTitle")}</span>
              </div>
              <button
                type="button"
                onClick={() => setShowForgot(false)}
                className="text-[11.5px] v-text-muted hover:opacity-80 flex items-center gap-1 cursor-pointer"
              >
                <ArrowRight className={`w-3.5 h-3.5 ${!isRtl ? "rotate-180" : ""}`} />
                <span>{t("back")}</span>
              </button>
            </div>

            {resetStep === "email" ? (
              <form onSubmit={handleRequestReset} className="space-y-3">
                <div>
                  <label htmlFor="reset-email" className="block text-[11.5px] v-text-secondary mb-1.5">
                    {t("resetEmailLabel")}
                  </label>
                  <div className="relative">
                    <Mail
                      className={`w-4 h-4 v-text-muted absolute ${
                        isRtl ? "right-3" : "left-3"
                      } top-1/2 -translate-y-1/2 pointer-events-none`}
                    />
                    <input
                      id="reset-email"
                      type="email"
                      dir="ltr"
                      required
                      value={resetEmail}
                      onChange={(e) => setResetEmail(e.target.value)}
                      placeholder="member@example.com"
                      className={`w-full min-h-[42px] v-input rounded-xl ${
                        isRtl ? "pr-9 pl-3" : "pl-9 pr-3"
                      } py-2 text-[12px]`}
                    />
                  </div>
                </div>

                {resetMsg && (
                  <div
                    className={`rounded-xl px-3 py-2.5 text-[11.5px] ${
                      resetMsg.type === "ok" ? "v-ok-box" : "v-err-box"
                    }`}
                  >
                    {resetMsg.text}
                  </div>
                )}

                <button
                  type="submit"
                  disabled={resetLoading || !resetEmail.trim()}
                  className="w-full min-h-[42px] rounded-xl v-accent-btn disabled:opacity-50 font-semibold text-[12px] cursor-pointer"
                >
                  {resetLoading ? t("sending") : t("sendResetCode")}
                </button>
              </form>
            ) : (
              <form onSubmit={handleConfirmReset} className="space-y-3">
                <div>
                  <label htmlFor="reset-code" className="block text-[11.5px] v-text-secondary mb-1">
                    {t("resetCodeLabel")}
                  </label>
                  <input
                    id="reset-code"
                    type="text"
                    dir="ltr"
                    required
                    value={resetCode}
                    onChange={(e) => setResetCode(e.target.value)}
                    placeholder="123456"
                    className="w-full min-h-[40px] v-input rounded-xl px-3 text-[12.5px] font-mono"
                  />
                </div>

                <div>
                  <label htmlFor="reset-new-pass" className="block text-[11.5px] v-text-secondary mb-1">
                    {t("resetNewPassLabel")}
                  </label>
                  <input
                    id="reset-new-pass"
                    type="password"
                    required
                    value={resetNewPass}
                    onChange={(e) => setResetNewPass(e.target.value)}
                    placeholder="••••••"
                    className="w-full min-h-[40px] v-input rounded-xl px-3 text-[12px]"
                  />
                </div>

                {resetMsg && (
                  <div
                    className={`rounded-xl px-3 py-2.5 text-[11.5px] ${
                      resetMsg.type === "ok" ? "v-ok-box" : "v-err-box"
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
                  {resetLoading ? t("updating") : t("confirmResetBtn")}
                </button>
              </form>
            )}
          </div>
        )}
      </div>
    </main>
  );
};

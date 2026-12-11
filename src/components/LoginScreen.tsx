import React, { useState } from "react";
import { Lock, LogIn, ShieldCheck, User } from "lucide-react";

interface LoginScreenProps {
  onLogin: (username: string, password: string) => Promise<void>;
  error: string | null;
  loading: boolean;
}

export const LoginScreen: React.FC<LoginScreenProps> = ({ onLogin, error, loading }) => {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) return;
    await onLogin(username.trim(), password);
  };

  return (
    <main className="min-h-screen w-full bg-[#0B0F17] flex items-center justify-center px-4 py-8">
      <div className="w-full max-w-[400px] bg-[#121826] border border-slate-800/90 rounded-2xl p-5 sm:p-7 shadow-2xl">
        <div className="flex flex-col items-center text-center mb-6">
          <div className="w-12 h-12 rounded-xl bg-indigo-500/15 border border-indigo-400/30 flex items-center justify-center text-indigo-300 mb-3">
            <ShieldCheck className="w-6 h-6" />
          </div>
          <h1 className="text-[16px] sm:text-[18px] font-bold text-slate-100 leading-snug">
            لوحة إدارة تنبيهات التحالف
          </h1>
          <p className="text-[11.5px] sm:text-[12.5px] text-slate-400 mt-1">
            تسجيل الدخول لإدارة الجدولة، قنوات Discord، وقرعة قلب التحالف
          </p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label
              htmlFor="login-username"
              className="block text-[11.5px] sm:text-[12.5px] font-medium text-slate-300 mb-1.5"
            >
              اسم المستخدم
            </label>
            <div className="relative">
              <User className="w-4 h-4 text-slate-500 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="login-username"
                name="username"
                type="text"
                autoComplete="username"
                required
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="admin"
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
            disabled={loading || !username.trim() || !password}
            className="w-full min-h-[44px] rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 disabled:cursor-not-allowed text-white font-semibold text-[12.5px] sm:text-[13.5px] flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <LogIn className="w-4 h-4" />
            <span>{loading ? "جارٍ التحقق..." : "دخول إلى لوحة التحكم"}</span>
          </button>
        </form>

        <p className="mt-4 pt-3 border-t border-slate-800/80 text-center text-[10.5px] sm:text-[11px] text-slate-500">
          البيانات الافتراضية عند التثبيت الأول: <span className="font-mono text-slate-300">admin</span> /{" "}
          <span className="font-mono text-slate-300">123</span> (يمكن تغييرها فور الدخول)
        </p>
      </div>
    </main>
  );
};

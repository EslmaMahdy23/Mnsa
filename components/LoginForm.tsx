"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { SiteLogo } from "@/components/SiteBrand";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { getUserDashboardPath, readAuthReturn } from "@/lib/auth-return";
import GoogleAuthButton from "@/components/GoogleAuthButton";
import OtpStep from "./OtpStep";
import "@/app/auth.css";

export default function LoginForm() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPw, setShowPw] = useState(false);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const [needOtp, setNeedOtp] = useState(false);
  const [returnTo, setReturnTo] = useState("/dashboard");

  // لو مسجّل دخول بالفعل (جلسة محفوظة) ما نعرضش الفورم ونودّيه على الداشبورد
  useEffect(() => {
    const target = readAuthReturn();
    setReturnTo(target);
    let cancelled = false;
    void supabase.auth.getSession().then(async ({ data }) => {
      if (!data.session) return;
      if (new URLSearchParams(window.location.search).get("google") === "1") {
        const oauthFlow = new URLSearchParams(window.location.search).get("flow") === "signup" ? "signup" : "login";
        const { data: profile, error: profileError } = await supabase
          .from("profiles")
          .select("role, phone, parent_phone, grade")
          .eq("id", data.session.user.id)
          .maybeSingle();
        if (cancelled) return;
        if (profileError) {
          setError("تم تسجيل الدخول، لكن تعذر تحميل بيانات الحساب. حدّث الصفحة للمحاولة مرة أخرى.");
          return;
        }
        const studentProfileIncomplete = !profile || (profile.role === "student" && (!profile.phone || !profile.parent_phone || profile.grade == null));
        if (oauthFlow === "login" && studentProfileIncomplete) {
          await supabase.auth.signOut({ scope: "global" });
          if (!cancelled) setError("بيانات حساب الطالب غير مكتملة على EduHelp. استخدم إنشاء حساب بجوجل لإكمالها.");
          return;
        }
        if (oauthFlow === "signup" && studentProfileIncomplete) {
          const completion = new URL("/signup", window.location.origin);
          completion.searchParams.set("google", "complete");
          completion.searchParams.set("flow", "signup");
          if (target !== "/dashboard") completion.searchParams.set("next", target);
          router.replace(completion.pathname + completion.search);
          return;
        }
      }
      const destination = target === "/dashboard"
        ? await getUserDashboardPath(data.session.user.id).catch(() => "/dashboard")
        : target;
      if (!cancelled) router.replace(destination);
    });
    return () => { cancelled = true; };
  }, [router]);

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    setLoading(true);
    const cleanEmail = email.trim().toLowerCase();
    const { data: signInData, error } = await supabase.auth.signInWithPassword({ email: cleanEmail, password });

    if (error) {
      // الحساب اتعمل بس البريد لسه ما اتأكدش: نبعت كود جديد ونفتح خطوة التأكيد
      if (/not confirmed/i.test(error.message)) {
        await supabase.auth.resend({ type: "signup", email: cleanEmail });
        setLoading(false);
        setEmail(cleanEmail);
        return setNeedOtp(true);
      }
      setLoading(false);
      return setError("البريد الإلكتروني أو كلمة السر غير صحيحة");
    }
    const target = readAuthReturn();
    const destination = target === "/dashboard"
      ? await getUserDashboardPath(signInData.user.id).catch(() => "/dashboard")
      : target;
    router.replace(destination);
  }

  if (needOtp) {
    return (
      <div className="auth-wrap auth-screen">
        <div className="card auth-card">
          <OtpStep email={email} onBack={() => setNeedOtp(false)} redirectTo={returnTo} />
        </div>
      </div>
    );
  }

  return (
    <div className="auth-wrap auth-screen auth-screen-login">
      <div className="card auth-card">
        <Link href="/" className="auth-logo auth-brand"><SiteLogo className="site-logo-auth" /></Link>
        <h1>تسجيل الدخول</h1>
        <p className="auth-sub">سجّل دخولك لمتابعة رحلتك التعليمية.</p>
        <GoogleAuthButton next={returnTo} intent="login" />
        <div className="auth-divider"><span>أو سجّل بالبريد الإلكتروني</span></div>
        <form className="auth-login-form" onSubmit={onSubmit}>
          <div className="field auth-field">
            <label htmlFor="email">البريد الإلكتروني</label>
            <div className="auth-control"><i className="fa-solid fa-envelope" /><input id="email" type="email" required dir="ltr" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" placeholder="البريد الإلكتروني" /></div>
          </div>
          <div className="field auth-field">
            <label htmlFor="password">كلمة السر</label>
            <div className="pw-wrap auth-control">
              <i className="fa-solid fa-lock" />
              <input id="password" type={showPw ? "text" : "password"} required dir="ltr" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" />
              <button type="button" className="pw-toggle" aria-label={showPw ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"} title={showPw ? "إخفاء كلمة المرور" : "إظهار كلمة المرور"} onClick={() => setShowPw((s) => !s)}>
                <i className={`fa-solid ${showPw ? "fa-eye-slash" : "fa-eye"}`} aria-hidden="true" />
              </button>
            </div>
          </div>
          <div className="login-forgot-link">
            <Link href="/forgot-password" className="link-btn">نسيت كلمة السر؟</Link>
          </div>
          {error && <p className="msg-error">{error}</p>}
          <button className="btn auth-submit" style={{ width: "100%" }} disabled={loading}>
            {loading ? "برجاء الانتظار..." : "دخول"}
          </button>
        </form>
        <p className="auth-foot">
          معندكش حساب؟ <Link href={returnTo === "/dashboard" ? "/signup" : `/signup?next=${encodeURIComponent(returnTo)}`}>أنشئ حساب</Link>
        </p>
      </div>
    </div>
  );
}

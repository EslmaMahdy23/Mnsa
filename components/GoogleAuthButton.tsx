"use client";

import { useState } from "react";
import { supabase } from "@/lib/supabase";

export default function GoogleAuthButton({ next = "/dashboard", intent = "login" }: { next?: string; intent?: "login" | "signup" }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function continueWithGoogle() {
    if (busy) return;
    setBusy(true);
    setError("");
    const callback = new URL("/login", window.location.origin);
    callback.searchParams.set("google", "1");
    callback.searchParams.set("flow", intent);
    if (next !== "/dashboard") callback.searchParams.set("next", next);
    try {
      const { error: authError } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: callback.toString(), queryParams: { prompt: "select_account" } },
      });
      if (!authError) return;
      setBusy(false);
      setError("تسجيل Google مش متاح حاليًا. تأكد من إعداد مزود Google في Supabase.");
    } catch {
      setBusy(false);
      setError("تعذر بدء تسجيل Google. راجع الاتصال وحاول مرة أخرى.");
    }
  }

  return <div className="google-auth-wrap">
    <button type="button" className="google-auth-button" onClick={continueWithGoogle} disabled={busy}>
      {busy ? <i className="fa-solid fa-spinner fa-spin" aria-hidden="true" /> : <svg className="google-auth-mark" viewBox="0 0 48 48" aria-hidden="true">
        <path fill="#4285F4" d="M43.6 24.5c0-1.4-.1-2.8-.4-4.1H24v7.8h11a9.4 9.4 0 0 1-4.1 6.2v5.1h6.6c3.9-3.6 6.1-8.8 6.1-15z" />
        <path fill="#34A853" d="M24 44c5.5 0 10.1-1.8 13.5-4.8l-6.6-5.1c-1.8 1.2-4.1 2-6.9 2-5.3 0-9.8-3.6-11.4-8.4H5.8v5.2A20 20 0 0 0 24 44z" />
        <path fill="#FBBC05" d="M12.6 27.7a12 12 0 0 1 0-7.4v-5.2H5.8a20 20 0 0 0 0 17.8z" />
        <path fill="#EA4335" d="M24 12c3 0 5.7 1 7.8 3.1l5.9-5.9C34.1 5.9 29.5 4 24 4A20 20 0 0 0 5.8 15.1l6.8 5.2C14.2 15.6 18.7 12 24 12z" />
      </svg>}
      <span>{busy ? "جاري فتح Google..." : "المتابعة باستخدام Google"}</span>
    </button>
    {error && <p className="msg-error" role="alert">{error}</p>}
  </div>;
}

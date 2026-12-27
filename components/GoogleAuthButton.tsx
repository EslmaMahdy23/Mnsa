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
      {busy ? <i className="fa-solid fa-spinner fa-spin" aria-hidden="true" /> : <span className="google-auth-mark" aria-hidden="true">G</span>}
      <span>{busy ? "جاري فتح Google..." : "المتابعة باستخدام Google"}</span>
    </button>
    {error && <p className="msg-error" role="alert">{error}</p>}
  </div>;
}

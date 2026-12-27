"use client";

import { useEffect } from "react";
import { supabase } from "@/lib/supabase";

function currentFeature(): string {
  const path = window.location.pathname.toLowerCase();
  if (path.startsWith("/dashboard/admin")) return "admin";
  if (path.includes("study-plan")) return "study_plan";
  if (path.includes("parent-report")) return "parent_reports";
  if (path.includes("notification")) return "notifications";
  if (path.includes("forum")) return "forum";
  if (path.includes("schedule") || path.includes("live-session")) return "schedules";
  if (path.includes("wallet") || path.includes("topup")) return "wallet";
  if (path.includes("exam") || path.includes("attempt")) return "exams";
  if (path.includes("lesson")) return "lessons";
  if (path.includes("file")) return "files";
  if (path.includes("certificate")) return "certificates";
  if (path.includes("support")) return "support";
  if (path.includes("auth") || path.includes("login")) return "auth";
  if (path.includes("course")) return "courses";
  if (path.includes("profile")) return "profile";
  return "other";
}

export default function RuntimeMonitor() {
  useEffect(() => {
    const lastSent = new Map<string, number>();
    let active = true;
    const report = async (eventType: "api_failure" | "browser_error" | "unhandled_rejection", code: string, httpStatus?: number) => {
      const feature = currentFeature();
      const key = `${eventType}:${feature}:${code}`;
      const now = Date.now();
      if (now - (lastSent.get(key) ?? 0) < 60_000) return;
      lastSent.set(key, now);
      try {
        const { data } = await supabase.auth.getSession();
        const token = data.session?.access_token;
        if (!active || !token) return;
        await fetch("/api/monitoring/client-event", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ eventType, feature, errorCode: code, httpStatus }),
          keepalive: true,
        });
      } catch {
        // Diagnostics are best-effort and never interrupt the app.
      }
    };
    const onError = () => { void report("browser_error", "WINDOW_ERROR"); };
    const onRejection = () => { void report("unhandled_rejection", "UNHANDLED_PROMISE"); };
    const originalFetch = window.fetch;
    const trackedFetch: typeof window.fetch = async (input, init) => {
      const rawUrl = input instanceof Request ? input.url : String(input);
      let isAppApi = false;
      try {
        const parsed = new URL(rawUrl, window.location.href);
        isAppApi = parsed.origin === window.location.origin && parsed.pathname.startsWith("/api/") && parsed.pathname !== "/api/monitoring/client-event";
      } catch {}
      try {
        const response = await originalFetch(input, init);
        if (isAppApi && (response.status >= 500 || response.status === 429 || response.status === 403)) {
          void report("api_failure", `HTTP_${response.status}`, response.status);
        }
        return response;
      } catch (error) {
        if (isAppApi) void report("api_failure", error instanceof TypeError ? "NETWORK_ERROR" : "FETCH_ERROR");
        throw error;
      }
    };
    window.fetch = trackedFetch;
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      active = false;
      if (window.fetch === trackedFetch) window.fetch = originalFetch;
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  return null;
}

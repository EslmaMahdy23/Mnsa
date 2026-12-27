import { createClient } from "@supabase/supabase-js";

// Placeholders keep the build from crashing before you add your real keys in .env.local
// الجلسة بتتحفظ في المتصفح وبتتجدد لوحدها، فالطالب مش محتاج يسجّل دخول كل مرة
const recentReports = new Map<string, number>();

function featureFor(value: string): string {
  const path = value.toLowerCase();
  if (path.includes("admin")) return "admin";
  if (path.includes("study_plan")) return "study_plan";
  if (path.includes("parent_report")) return "parent_reports";
  if (path.includes("notification")) return "notifications";
  if (path.includes("forum")) return "forum";
  if (path.includes("schedule") || path.includes("live_session")) return "schedules";
  if (path.includes("wallet") || path.includes("topup")) return "wallet";
  if (path.includes("exam") || path.includes("attempt")) return "exams";
  if (path.includes("lesson")) return "lessons";
  if (path.includes("storage") || path.includes("file")) return "files";
  if (path.includes("certificate")) return "certificates";
  if (path.includes("support")) return "support";
  if (path.includes("auth")) return "auth";
  if (path.includes("course")) return "courses";
  return "other";
}

async function reportSupabaseFailure(eventType: string, feature: string, errorCode: string, httpStatus?: number) {
  if (typeof window === "undefined") return;
  const key = `${eventType}:${feature}:${errorCode}:${httpStatus ?? 0}`;
  const now = Date.now();
  if (now - (recentReports.get(key) ?? 0) < 60_000) return;
  recentReports.set(key, now);
  try {
    const { data } = await supabase.auth.getSession();
    const accessToken = data.session?.access_token;
    if (!accessToken) return;
    await fetch("/api/monitoring/client-event", {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${accessToken}` },
      body: JSON.stringify({ eventType, feature, errorCode, httpStatus }),
      keepalive: true,
    });
  } catch {
    // Reporting must never interfere with the feature that failed.
  }
}

const monitoredFetch: typeof fetch = async (input, init) => {
  const requestUrl = input instanceof Request ? input.url : String(input);
  const isSupabase = requestUrl.startsWith(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "https://placeholder.supabase.co");
  const method = (init?.method ?? (input instanceof Request ? input.method : "GET")).toUpperCase();
  const readRpc = /\/rest\/v1\/rpc\/(get_public_courses|get_public_course|get_course_section_locks|get_course_locked_items)(?:\?|$)/i.test(requestUrl);
  // Retry only idempotent reads. Purchases, progress writes, uploads, and other
  // mutations must never be replayed automatically on a flaky connection.
  const canRetry = isSupabase && (method === "GET" || method === "HEAD" || (method === "POST" && readRpc));
  const signal = init?.signal ?? (input instanceof Request ? input.signal : undefined);
  const retryDelays = [250, 750];

  const waitBeforeRetry = (delay: number) => new Promise<void>((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
    const timer = setTimeout(resolve, delay);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
    }, { once: true });
  });

  try {
    for (let attempt = 0; ; attempt += 1) {
      try {
        // Request bodies from Supabase RPC calls are JSON strings, so they can
        // be replayed safely for the explicitly allow-listed read RPCs above.
        const response = await fetch(input instanceof Request ? input.clone() : input, init);
        const transient = response.status === 429 || response.status === 502 || response.status === 503 || response.status === 504;
        if (canRetry && transient && attempt < retryDelays.length) {
          await response.body?.cancel().catch(() => undefined);
          await waitBeforeRetry(retryDelays[attempt]);
          continue;
        }
        if (isSupabase && typeof window !== "undefined" && (response.status >= 500 || response.status === 429 || response.status === 403)) {
          void reportSupabaseFailure("supabase_failure", featureFor(requestUrl), `HTTP_${response.status}`, response.status);
        }
        return response;
      } catch (error) {
        if (!canRetry || signal?.aborted || attempt >= retryDelays.length) throw error;
        await waitBeforeRetry(retryDelays[attempt]);
      }
    }
  } catch (error) {
    if (isSupabase && typeof window !== "undefined") {
      void reportSupabaseFailure("supabase_failure", featureFor(requestUrl), error instanceof TypeError ? "NETWORK_ERROR" : "FETCH_ERROR");
    }
    throw error;
  }
};

export const supabase = createClient(
  process.env.NEXT_PUBLIC_SUPABASE_URL ?? "https://placeholder.supabase.co",
  process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY ?? "placeholder-key",
  { auth: { persistSession: true, autoRefreshToken: true }, global: { fetch: monitoredFetch } }
);

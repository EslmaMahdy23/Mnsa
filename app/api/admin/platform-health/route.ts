import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";

type Check = { id: string; label: string; status: "ok" | "warning" | "critical"; detail: string };
async function probe(id: string, label: string, action: () => Promise<{ error?: unknown }>): Promise<Check> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const result = await Promise.race([
      action(),
      new Promise<{ error: string }>((resolve) => { timer = setTimeout(() => resolve({ error: "timeout" }), 7000); }),
    ]);
    return result.error
      ? { id, label, status: "critical", detail: result.error === "timeout" ? "استغرق الاتصال أكثر من 7 ثوانٍ." : "تعذر الاتصال بالخدمة." }
      : { id, label, status: "ok", detail: "الخدمة تستجيب الآن." };
  } catch {
    return { id, label, status: "critical", detail: "تعذر الاتصال بالخدمة." };
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export async function GET(request: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const token = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!url || !anon || !token) return NextResponse.json({ error: "unauthorized" }, { status: 401 });

  const authClient = createClient(url, anon, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: { user }, error: authError } = await authClient.auth.getUser(token);
  if (authError || !user) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!serviceKey) return NextResponse.json({ error: "health service is not configured" }, { status: 503 });

  const db = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: profile } = await db.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profile?.role !== "admin") return NextResponse.json({ error: "forbidden" }, { status: 403 });

  const checks = await Promise.all([
    Promise.resolve({ id: "app", label: "واجهة EduHelp وـ API", status: "ok" as const, detail: "مسار الفحص يعمل على بيئة الإنتاج." }),
    probe("database", "قاعدة البيانات", async () => {
      const { error } = await db.from("profiles").select("id").limit(1).maybeSingle();
      return { error };
    }),
    probe("auth", "تسجيل الدخول والحسابات", async () => {
      const { error } = await db.auth.admin.listUsers({ page: 1, perPage: 1 });
      return { error };
    }),
    probe("storage", "رفع الملفات والتخزين", async () => {
      const { error } = await db.storage.listBuckets();
      return { error };
    }),
    Promise.resolve({
      id: "mail", label: "إعداد إرسال البريد",
      status: process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS ? "ok" as const : "warning" as const,
      detail: process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS ? "بيانات SMTP موجودة؛ لم نرسل رسالة اختبار." : "بيانات SMTP غير مكتملة؛ إرسال البريد قد لا يعمل.",
    }),
    Promise.resolve({
      id: "video", label: "إعداد تشغيل الفيديو", status: process.env.MUX_SIGNING_KEY_ID && process.env.MUX_PRIVATE_KEY ? "ok" as const : "warning" as const,
      detail: process.env.MUX_SIGNING_KEY_ID && process.env.MUX_PRIVATE_KEY ? "مفاتيح تشغيل الفيديو موجودة؛ لم نشغّل فيديو تجريبيًا." : "مفاتيح Mux غير مكتملة.",
    }),
  ]);

  const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const { data: incidents, count: incidentCount, error: incidentsError } = await db.from("platform_incidents")
    .select("id,created_at,event_type,feature,error_code,http_status", { count: "exact" })
    .gte("created_at", since).order("created_at", { ascending: false }).limit(80);

  return NextResponse.json({
    checked_at: new Date().toISOString(),
    checks,
    incidents: incidentsError ? [] : incidents ?? [],
    incidents_configured: !incidentsError,
    error_count_24h: incidentsError ? null : (incidentCount ?? (incidents ?? []).length),
  }, { headers: { "Cache-Control": "private, no-store" } });
}

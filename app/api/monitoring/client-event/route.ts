import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";

const EVENT_TYPES = new Set(["supabase_failure", "api_failure", "browser_error", "unhandled_rejection"]);
const FEATURES = new Set(["courses", "lessons", "exams", "files", "wallet", "auth", "certificates", "support", "profile", "admin", "forum", "schedules", "study_plan", "parent_reports", "notifications", "other"]);

export async function POST(request: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const token = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!url || !anon || !token) return NextResponse.json({ ok: false }, { status: 401 });

  let payload: { eventType?: string; feature?: string; errorCode?: string; httpStatus?: number };
  try { payload = await request.json(); }
  catch { return NextResponse.json({ ok: false }, { status: 400 }); }
  if (!EVENT_TYPES.has(payload.eventType ?? "")) return NextResponse.json({ ok: false }, { status: 400 });

  const client = createClient(url, anon, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: { user }, error: authError } = await client.auth.getUser(token);
  if (authError || !user) return NextResponse.json({ ok: false }, { status: 401 });

  const feature = FEATURES.has(payload.feature ?? "") ? payload.feature : "other";
  const errorCode = typeof payload.errorCode === "string" ? payload.errorCode.slice(0, 40) : null;
  const httpStatus = Number.isInteger(payload.httpStatus) && Number(payload.httpStatus) >= 400 && Number(payload.httpStatus) <= 599
    ? Number(payload.httpStatus) : null;
  const { error } = await client.rpc("record_platform_incident", {
    p_event_type: payload.eventType,
    p_feature: feature,
    p_error_code: errorCode,
    p_http_status: httpStatus,
  });
  if (error) {
    console.error("platform incident could not be recorded", error.code);
    return NextResponse.json({ ok: false }, { status: error.code === "PGRST202" ? 503 : 400 });
  }
  return NextResponse.json({ ok: true }, { headers: { "Cache-Control": "no-store" } });
}

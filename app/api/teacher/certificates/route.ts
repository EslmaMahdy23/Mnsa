import { NextResponse } from "next/server";
import { createClient } from "@supabase/supabase-js";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  const service = process.env.SUPABASE_SERVICE_ROLE_KEY;
  const token = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!url || !anon || !service) return NextResponse.json({ error: "إعدادات الخدمة غير مكتملة." }, { status: 500 });
  if (!token) return NextResponse.json({ error: "سجّل الدخول من جديد." }, { status: 401 });

  const auth = createClient(url, anon, { auth: { persistSession: false } });
  const { data: { user } } = await auth.auth.getUser(token);
  if (!user) return NextResponse.json({ error: "سجّل الدخول من جديد." }, { status: 401 });
  const db = createClient(url, service, { auth: { persistSession: false } });
  const { data: profile } = await db.from("profiles").select("role").eq("id", user.id).maybeSingle();
  if (profile?.role !== "teacher") return NextResponse.json({ error: "الصفحة للمدرس فقط." }, { status: 403 });

  const examColumns = "id,title,course_id,created_by,created_at,certificate_template_url,certificate_name_x,certificate_name_y,certificate_name_color,certificate_name_size";
  const { data: courses, error: coursesError } = await db.from("courses")
    .select("id,title").eq("teacher_id", user.id);
  if (coursesError) {
    console.error("teacher certificate course list failed", coursesError);
    return NextResponse.json({ error: "تعذر تحميل كورسات المدرس." }, { status: 500 });
  }

  const courseIds = (courses ?? []).map((course) => course.id);
  const examQueries = await Promise.all([
    courseIds.length
      ? db.from("exams").select(examColumns).eq("is_published", true).in("course_id", courseIds)
      : Promise.resolve({ data: [], error: null }),
    db.from("exams").select(examColumns).eq("is_published", true)
      .is("course_id", null).eq("created_by", user.id),
  ]);
  const queryError = examQueries.find((result) => result.error)?.error;
  if (queryError) {
    console.error("teacher certificate exam list failed", queryError);
    return NextResponse.json({ error: "تعذر تحميل الامتحانات. راجع تحديث قاعدة البيانات لشهادات الامتحانات." }, { status: 500 });
  }

  const courseTitles = new Map((courses ?? []).map((course) => [course.id, course.title]));
  const exams = [...(examQueries[0].data ?? []), ...(examQueries[1].data ?? [])]
    .map((exam) => ({ ...exam, courses: exam.course_id ? { title: courseTitles.get(exam.course_id) } : null }))
    .sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at));
  return NextResponse.json({ exams });
}

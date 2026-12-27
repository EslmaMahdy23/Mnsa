"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useProfile } from "@/components/dashboard/ProfileContext";
import CourseCard, { type Course } from "@/components/dashboard/CourseCard";
import LoadingState from "@/components/dashboard/LoadingState";
import { readCache, removeCache, updateCache, writeCache } from "@/lib/cache";
import { COURSE_FORMATS } from "@/lib/course-format";

// المحفوظ في المتصفح لصفحة الكورسات: نعرضه فوراً ونحدّثه من الموقع بعده
type CoursesCache = { courses: Course[]; teachers: Record<string, string>; enrolled: string[] };

// بعد اشتراك أكيد في كورس، نحدّث المحفوظ فوراً عشان ما يرجعش يظهر "مش مشترك" لحظة
function rememberEnrolled(uid: string, courseId: string) {
  updateCache<CoursesCache>(uid, "courses", (d) => ({
    ...d,
    enrolled: d.enrolled.includes(courseId) ? d.enrolled : [...d.enrolled, courseId],
  }));
}

export default function CoursesPage() {
  const p = useProfile();
  const [courses, setCourses] = useState<Course[]>([]);
  const [teachers, setTeachers] = useState<Record<string, string>>({});
  const [enrolled, setEnrolled] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [formatFilter, setFormatFilter] = useState("all");

  useEffect(() => {
    const readSearch = () => setSearchQuery(new URLSearchParams(window.location.search).get("search")?.trim() ?? "");
    const onDashboardSearch = (event: Event) => {
      const query = (event as CustomEvent<string>).detail;
      setSearchQuery(query?.trim() ?? "");
    };
    readSearch();
    window.addEventListener("eduhelp:dashboard-search", onDashboardSearch);
    window.addEventListener("popstate", readSearch);
    return () => {
      window.removeEventListener("eduhelp:dashboard-search", onDashboardSearch);
      window.removeEventListener("popstate", readSearch);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      // لو في بيانات محفوظة نعرضها فوراً، والجديد بيوصل بعدها وبيستبدلها
      const cached = readCache<CoursesCache>(p.id, "courses");
      if (cached) {
        setCourses(cached.courses);
        setTeachers(cached.teachers);
        setEnrolled(new Set(cached.enrolled));
        setLoading(false);
      }

      try {
        // أسماء المدرّسين مش شرط لعرض الكورسات، فبنجيب بيانات الكروت والتسجيلات الأول.
        const [challengeCoursesResult, eRes] = await Promise.all([
          supabase
            .from("courses")
            .select("id, title, description, cover_url, teacher_id, grade, price, subject, course_format, is_challenge, qualifying_percent, qualifying_exam:exams!courses_qualifying_exam_id_fkey(title)")
            .eq("is_published", true)
            .order("created_at", { ascending: false })
            .limit(200),
          supabase.from("enrollments").select("course_id").eq("user_id", p.id),
        ]);
        if (cancelled) return;

        let courseRows = challengeCoursesResult.data;
        let courseError = challengeCoursesResult.error;
        // Keep the existing course dashboard usable until the challenge-course SQL migration is applied.
        if (courseError && /course_format|is_challenge|qualifying_percent|courses_qualifying_exam_id_fkey|schema cache/i.test(courseError.message)) {
          let fallback = await supabase.from("courses")
            .select("id, title, description, cover_url, teacher_id, grade, price, subject, course_format")
            .eq("is_published", true)
            .order("created_at", { ascending: false })
            .limit(200);
          if (fallback.error && /course_format|schema cache/i.test(fallback.error.message)) {
            fallback = await supabase.from("courses")
              .select("id, title, description, cover_url, teacher_id, grade, price, subject")
              .eq("is_published", true)
              .order("created_at", { ascending: false })
              .limit(200) as typeof fallback;
          }
          courseRows = fallback.data as typeof courseRows;
          courseError = fallback.error;
        }

        if (courseError || eRes.error) {
          console.error("courses load failed:", courseError ?? eRes.error);
          setError("مقدرناش نحمّل الكورسات، جرّب تحدّث الصفحة");
          return;
        }

        const list = [...((courseRows ?? []) as Course[])].map((course) => ({ ...course, course_format: course.course_format || "comprehensive" })).sort(
          (a, b) => Number(Boolean(b.is_challenge)) - Number(Boolean(a.is_challenge)),
        );
        const enrolledIds = (eRes.data ?? []).map((e) => e.course_id as string);
        setCourses(list);
        setEnrolled(new Set(enrolledIds));
        setLoading(false);
        writeCache<CoursesCache>(p.id, "courses", { courses: list, teachers: cached?.teachers ?? {}, enrolled: enrolledIds });

        // أسماء المدرّسين توصل في الخلفية، من غير ما تأخر ظهور الكروت.
        supabase.from("public_profiles").select("id, full_name").then(({ data, error: teacherError }) => {
          if (cancelled || teacherError) return;
          const map: Record<string, string> = {};
          (data ?? []).forEach((t) => { if (t.full_name) map[t.id as string] = t.full_name as string; });
          setTeachers(map);
          writeCache<CoursesCache>(p.id, "courses", { courses: list, teachers: map, enrolled: enrolledIds });
        });
      } catch (e) {
        console.error("courses load crashed:", e);
        if (!cancelled) setError("حصلت مشكلة في الاتصال، جرّب تحدّث الصفحة");
      } finally {
        // شاشة "جاري التحميل" لازم تقفل في أي حالة، حتى لو الطلب فشل
        if (!cancelled) setLoading(false);
      }
    }

    load();
    return () => {
      cancelled = true;
    };
  }, [p.id]);

  async function enroll(c: Course) {
    setBusyId(c.id);
    setError("");
    setSuccess("");
    const { error: err } = await supabase.rpc("purchase_course_with_code", { p_course: c.id, p_code: null });
    setBusyId(null);
    // 23505 = مسجّل قبل كده، يعني التسجيل أصلاً محفوظ فنعتبره نجح
    if (err && err.code !== "23505") {
      console.error("enroll failed:", err);
      return setError(err.code === "42501" ? "الكورس ده له شرط اجتياز امتحان تصفية قبل الاشتراك." : "مقدرناش نسجّلك في الكورس، جرّب تاني");
    }
    setEnrolled((prev) => new Set(prev).add(c.id));
    rememberEnrolled(p.id, c.id);
    removeCache(p.id, "my-enrollments");
    setSuccess("تم اشتراكك في الكورس وحفظ فاتورته في حسابك.");
  }

  if (loading) return <LoadingState label="بنحمّل الكورسات" detail="ثواني ونجهّز لك كورساتك والكورسات المتاحة" />;

  // الطالب يشوف كورسات سنته + الكورسات المفتوحة لكل السنوات + أي كورس هو مسجّل فيه
  const visible = courses.filter((c) =>
    p.role !== "student"
      || c.grade === null
      || (p.grade != null && Number(c.grade) === Number(p.grade))
  ).filter((c) => {
    if (!searchQuery) return true;
    const query = searchQuery.toLocaleLowerCase().trim();
    return [c.title, c.subject, teachers[c.teacher_id]].some((value) => value?.toLocaleLowerCase().includes(query));
  })
    .filter((c) => formatFilter === "all" || (c.course_format || "comprehensive") === formatFilter);
  const mine = visible.filter((c) => enrolled.has(c.id));
  const available = visible.filter((c) => !enrolled.has(c.id));
  const renderCard = (c: Course) => (
    <CourseCard
      key={c.id}
      course={c}
      teacherName={teachers[c.teacher_id]}
      enrolled={enrolled.has(c.id)}
      busy={busyId === c.id}
      onEnroll={() => enroll(c)}
    />
  );

  return (
    <div className="student-courses-page">
      <nav className="course-format-tabs" aria-label="تصنيف الكورسات">
        {COURSE_FORMATS.map((format) => <button key={format.id} type="button" className={formatFilter === format.id ? "active" : ""} aria-pressed={formatFilter === format.id} onClick={() => setFormatFilter(format.id)}>{format.label}</button>)}
      </nav>
      {error && <p className="msg-error">{error}</p>}
      {success && <p className="msg-ok" role="status">{success}</p>}
      {searchQuery && <p className="card" style={{ marginBottom: 16 }}>نتائج البحث عن «{searchQuery}»</p>}

      <h2 className="section-title">كورساتي</h2>
      {mine.length > 0 ? (
        <div className="course-grid">{mine.map(renderCard)}</div>
      ) : searchQuery ? null : (
        <p className="card empty" style={{ marginBottom: 28 }}>لسه ما سجّلتش في أي كورس.</p>
      )}

      <h2 className="section-title">كورسات متاحة</h2>
      {available.length > 0 ? (
        <div className="course-grid">{available.map(renderCard)}</div>
      ) : searchQuery ? null : (
        <p className="card empty">مفيش كورسات متاحة لسنتك دلوقتي، هنضيف قريب.</p>
      )}
      {searchQuery && visible.length === 0 && <p className="card empty">مفيش كورسات مطابقة للبحث.</p>}
    </div>
  );
}

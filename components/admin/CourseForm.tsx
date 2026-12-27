"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { adminErrorMessage, isHttpUrl } from "@/lib/admin";
import { GRADES } from "@/lib/validation";
import { parseSubjects, teacherCourseGrades } from "@/lib/teacher-application";
import { COURSE_FORMATS, type CourseFormat } from "@/lib/course-format";
import { useProfile } from "@/components/dashboard/ProfileContext";
import "./course-form.css";

export type ApprovalStatus = "draft" | "pending" | "approved" | "rejected";

export type CourseData = {
  id: string;
  title: string;
  description: string | null;
  cover_url: string | null;
  teacher_id: string;
  grade: number | null;
  price: number;
  is_published: boolean;
  show_on_home?: boolean;
  subject?: string | null;
  approval_status?: ApprovalStatus;
  approval_note?: string | null;
  is_challenge?: boolean;
  qualifying_exam_id?: string | null;
  qualifying_percent?: number;
  course_format?: CourseFormat;
};

type Teacher = { id: string; full_name: string | null };
type QualifyingExam = { id: string; title: string; course_id: string; course_title: string };

const COVER_TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp" };

// نموذج إضافة/تعديل كورس. لو اتبعت course يبقى تعديل، غير كده يبقى كورس جديد.
// للمدرّس: المادة والسنوات بتيجي من بيانات تسجيله، والسعر والظهور في الرئيسية من الأدمن،
// والنشر بعد موافقة الأدمن (الداتابيز بتفرض ده كمان).
export default function CourseForm({ course }: { course?: CourseData }) {
  const me = useProfile();
  const router = useRouter();
  const isTeacher = me.role === "teacher";
  const approved = !isTeacher || course?.approval_status === "approved";
  const [teachers, setTeachers] = useState<Teacher[]>([]);
  const [qualifyingExams, setQualifyingExams] = useState<QualifyingExam[]>([]);
  const [qualifyingExamsLoading, setQualifyingExamsLoading] = useState(false);
  const [challengeSchemaReady, setChallengeSchemaReady] = useState(false);
  // بيانات تسجيل المدرّس: المواد وسنواته اللي سجّل بيها (null = لسه بتتحمّل)
  const [tinfo, setTinfo] = useState<{ subjects: string[]; grades: number[] } | null>(null);
  const [f, setF] = useState({
    title: course?.title ?? "",
    description: course?.description ?? "",
    coverUrl: course?.cover_url ?? "",
    teacherId: course?.teacher_id ?? me.id,
    grade: course?.grade ? String(course.grade) : "",
    subject: course?.subject ?? "",
    price: course ? String(course.price) : "0",
    published: course?.is_published ?? false,
    showOnHome: course?.show_on_home ?? false,
    isChallenge: course?.is_challenge ?? false,
    qualifyingExamId: course?.qualifying_exam_id ?? "",
    qualifyingPercent: String(course?.qualifying_percent ?? 70),
    courseFormat: course?.course_format ?? "comprehensive",
  });
  const [error, setError] = useState("");
  const [ok, setOk] = useState("");
  const [loading, setLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const canConfigureChallenge = challengeSchemaReady && (me.role === "admin" || (isTeacher && !course));

  useEffect(() => {
    if (me.role !== "admin" && !isTeacher) return;
    supabase.from("courses").select("is_challenge").limit(1).then(({ error: err }) => {
      setChallengeSchemaReady(!err);
    });
  }, [isTeacher, me.role]);

  useEffect(() => {
    if (!canConfigureChallenge) return;
    let cancelled = false;
    async function loadQualifyingExams() {
      setQualifyingExamsLoading(true);
      setQualifyingExams([]);
      const { data: teacherCourses, error: coursesError } = await supabase
        .from("courses").select("id, title").eq("teacher_id", f.teacherId);
      if (cancelled) return;
      if (coursesError) {
        console.error("challenge source courses load failed:", coursesError);
        setQualifyingExamsLoading(false);
        return;
      }
      const courseIds = (teacherCourses ?? []).map((item) => item.id as string);
      if (!courseIds.length) {
        setQualifyingExamsLoading(false);
        return;
      }
      const courseTitles = new Map((teacherCourses ?? []).map((item) => [item.id as string, item.title as string]));
      const { data, error: examError } = await supabase
        .from("exams")
        .select("id, title, course_id")
        .in("course_id", courseIds)
        .eq("is_published", true)
        .eq("approval_status", "approved")
        .gt("question_count", 0)
        .order("created_at", { ascending: false });
      if (cancelled) return;
      setQualifyingExamsLoading(false);
      if (examError) {
        console.error("challenge qualifying exams load failed:", examError);
        return;
      }
      setQualifyingExams((data ?? []).map((exam) => ({
        id: exam.id,
        title: exam.title,
        course_id: exam.course_id as string,
        course_title: courseTitles.get(exam.course_id as string) ?? "الكورس",
      })));
    }
    void loadQualifyingExams();
    return () => { cancelled = true; };
  }, [canConfigureChallenge, f.teacherId]);

  // المدرّسين والأدمن بس (من الـ view العام). المدرّس نفسه مايحتاجش القايمة.
  useEffect(() => {
    if (isTeacher) return;
    supabase
      .from("public_profiles")
      .select("id, full_name")
      .order("full_name")
      .then(({ data, error: err }) => {
        if (err) return console.error("teachers load failed:", err);
        const available = (data ?? []) as Teacher[];
        setTeachers(available);
        if (!course && me.role === "course_manager" && available[0]) {
          setF((current) => ({ ...current, teacherId: available[0].id }));
        }
      });
  }, [course, me.role, isTeacher]);

  // مواد وسنوات المدرّس من طلب التسجيل بتاعه
  useEffect(() => {
    if (!isTeacher) return;
    supabase
      .from("teacher_applications")
      .select("subjects, stage_grades, primary_grades")
      .eq("user_id", me.id)
      .maybeSingle()
      .then(({ data, error: err }) => {
        if (err) {
          console.error("teacher registration data load failed:", err);
          return setTinfo({ subjects: [], grades: [] });
        }
        setTinfo({
          subjects: parseSubjects(data?.subjects),
          grades: teacherCourseGrades({ stage_grades: data?.stage_grades, primary_grades: data?.primary_grades }),
        });
      });
  }, [isTeacher, me.id]);

  const set = (k: "title" | "description" | "coverUrl" | "teacherId" | "grade" | "subject" | "price") =>
    (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
      setOk("");
      setF({ ...f, [k]: e.target.value });
    };

  // رفع صورة الغلاف لباكت course-covers، والرابط العام بيتحط في الفورم ويتحفظ مع الكورس
  async function uploadCover(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = ""; // عشان نقدر نختار نفس الملف تاني
    if (!file) return;

    const ext = COVER_TYPES[file.type];
    if (!ext) return setError("الصورة لازم تكون JPG أو PNG أو WEBP");
    if (file.size > 2 * 1024 * 1024) return setError("حجم الصورة لازم يكون أقل من 2 ميجا");

    setError("");
    setOk("");
    setUploading(true);
    const path = `${crypto.randomUUID()}.${ext}`;
    const { error: err } = await supabase.storage
      .from("course-covers")
      .upload(path, file, { cacheControl: "31536000", contentType: file.type });
    setUploading(false);
    if (err) {
      console.error("cover upload failed:", err);
      return setError("مقدرناش نرفع الصورة، اتأكد إنك شغّلت ملف 07_course_covers.sql وجرّب تاني");
    }
    const { data } = supabase.storage.from("course-covers").getPublicUrl(path);
    setF((prev) => ({ ...prev, coverUrl: data.publicUrl }));
  }

  function validate(price: number): string {
    if (f.title.trim().length < 3) return "اكتب عنوان الكورس (3 حروف على الأقل)";
    if (f.coverUrl.trim() && !isHttpUrl(f.coverUrl.trim())) return "رابط الصورة لازم يبدأ بـ https://";
    if (!f.teacherId) return "اختار المدرّس";
    if (f.isChallenge && !f.qualifyingExamId) return "اختار امتحان التصفية للكورس";
    if (f.isChallenge && (!Number.isInteger(Number(f.qualifyingPercent)) || Number(f.qualifyingPercent) < 1 || Number(f.qualifyingPercent) > 100)) return "اختار نسبة تأهيل بين 1 و100";
    if (isTeacher) {
      if (!tinfo) return "استنى لحظة لحد ما بيانات تسجيلك تتحمّل";
      if (f.subject.trim().length < 2) return "اختار مادة الكورس";
      if (tinfo.grades.length > 0 && !f.grade) return "اختار السنة الدراسية للكورس";
      return "";
    }
    if (!Number.isFinite(price) || price < 0 || price > 100000) return "السعر لازم يكون رقم من 0 لـ 100000 (0 يعني مجاني)";
    return "";
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const price = Number(f.price);
    const problem = validate(price);
    if (problem) return setError(problem);

    setError("");
    setOk("");
    setLoading(true);

    const basePayload = {
      title: f.title.trim(),
      description: f.description.trim() || null,
      cover_url: f.coverUrl.trim() || null,
      teacher_id: f.teacherId,
      grade: f.grade ? Number(f.grade) : null,
      course_format: f.courseFormat,
    };

    const teacherPayload = { ...basePayload, subject: f.subject.trim() || null, is_published: f.published };
    const adminPayload = {
      ...basePayload,
      price,
      is_published: f.published,
      show_on_home: f.showOnHome,
      ...(me.role === "admin" && challengeSchemaReady ? {
        is_challenge: f.isChallenge,
        qualifying_exam_id: f.isChallenge ? f.qualifyingExamId : null,
        qualifying_percent: f.isChallenge ? Number(f.qualifyingPercent) : 70,
      } : {}),
    };

    if (course) {
      const result = isTeacher
        ? await supabase.from("courses").update(teacherPayload).eq("id", course.id).select("id")
        : await supabase.from("courses").update(adminPayload).eq("id", course.id).select("id");
      const { data, error: err } = result; // بنطلب الصف المتعدّل عشان نتأكد إن التعديل حصل فعلاً
      setLoading(false);
      if (err || !data || data.length === 0) {
        console.error("course update failed:", err);
        return setError(courseSaveError(err, "مقدرناش نحفظ التعديلات، جرّب تاني"));
      }
      return setOk("اتحفظت التعديلات ✔");
    }

    if (isTeacher) {
      const { data: courseId, error: requestError } = f.isChallenge
        ? await supabase.rpc("teacher_create_challenge_course_request", {
          p_title: basePayload.title,
          p_description: basePayload.description,
          p_cover_url: basePayload.cover_url,
          p_subject: teacherPayload.subject,
          p_grade: basePayload.grade,
          p_qualifying_exam: f.qualifyingExamId,
          p_qualifying_percent: Number(f.qualifyingPercent),
          p_course_format: f.courseFormat,
        })
        : await supabase.rpc("teacher_create_course_request", {
          p_title: basePayload.title,
          p_description: basePayload.description,
          p_cover_url: basePayload.cover_url,
          p_subject: teacherPayload.subject,
          p_grade: basePayload.grade,
          p_course_format: f.courseFormat,
        });
      setLoading(false);
      if (requestError || !courseId) {
        console.error("teacher course request failed:", requestError);
        if (requestError?.code === "PGRST202" || requestError?.code === "42883") {
          return setError("شغّل ملف supabase/95_course_formats.sql في Supabase الأول، ثم جرّب تاني.");
        }
        return setError(requestError?.message?.includes("subject_required")
          ? "اختار مادة الكورس قبل الإرسال."
          : "مقدرناش نبعت الكورس للأدمن. راجع البيانات وحاول تاني.");
      }
      try { sessionStorage.setItem("eduhelp:course-request-sent", "1"); } catch {}
      router.push(f.isChallenge ? `/teacher/courses/${courseId}` : "/teacher/courses");
      return;
    }

    const result = await supabase.from("courses").insert(adminPayload).select("id").single();
    const { data, error: err } = result;
    if (err || !data) {
      setLoading(false);
      console.error("course insert failed:", err);
      return setError(courseSaveError(err, "مقدرناش نضيف الكورس، جرّب تاني"));
    }
    router.push(`/dashboard/admin/courses/${data.id}`);
  }

  // لو عمود المادة لسه مش موجود يبقى ملف 53 ما اتشغّلش
  function courseSaveError(err: { code?: string; message?: string } | null, fallback: string) {
    if (err?.message?.includes("course_format")) {
      return "شغّل ملف supabase/95_course_formats.sql في Supabase الأول، ثم جرّب تاني.";
    }
    if (err?.code === "42703" || err?.code === "PGRST204") {
      return "لازم تشغّل ملف supabase/53_course_approval.sql في Supabase الأول";
    }
    return isTeacher ? fallback : adminErrorMessage(err, fallback);
  }

  const subjectOptions = tinfo
    ? [...tinfo.subjects, ...(f.subject && !tinfo.subjects.includes(f.subject) ? [f.subject] : [])]
    : [];
  // المدرّس يشوف سنواته المسجّل بيها بس (ابتدائي/إعدادي). لو مسجّل ثانوي/جامعي بس، مفيش رقم سنة ليهم لسه فبنسيب "كل السنوات".
  const teacherGrades = tinfo?.grades ?? [];
  const gradeList =
    isTeacher && teacherGrades.length > 0
      ? GRADES.filter((g) => teacherGrades.includes(g.value) || String(g.value) === f.grade)
      : GRADES;
  const showAllYears = !isTeacher || teacherGrades.length === 0;
  const eligibleQualifierExams = qualifyingExams;

  return (
    <form className={`course-form${isTeacher ? " course-form-teacher" : ""}`} onSubmit={onSubmit} noValidate>
      <div className="course-form-intro">
        <span className="course-form-kicker"><i className="fa-solid fa-circle-info" /> {course ? "تحديث بيانات الكورس" : "بيانات أساسية"}</span>
        <p>{isTeacher
          ? approved
            ? "الكورس معتمد. أكمل الأقسام والدروس، ثم انشره للطلاب عندما يصبح جاهزًا."
            : course?.approval_status === "pending"
              ? "الكورس قيد مراجعة الأدمن. بعد الموافقة وتحديد السعر ستقدر تكمل محتواه."
              : "احفظ بيانات الكورس لإرسالها مباشرة إلى الأدمن. بعد الموافقة وتحديد السعر ستقدر تكمل الأقسام والدروس."
          : "اكتب المعلومات التي سيستخدمها الطلاب لرؤية الكورس واختيار الاشتراك المناسب."}</p>
      </div>
      <div className="course-form-section">
        <div className="course-form-section-head"><span><i className="fa-solid fa-pen-to-square" /></span><div><b>معلومات الكورس</b><small>العنوان والوصف وصورة الغلاف</small></div></div>
      <div className="field course-field-primary">
        <label htmlFor="c-title">عنوان الكورس</label>
        <input id="c-title" value={f.title} onChange={set("title")} placeholder="مثال: الرياضيات للصف الرابع الابتدائي" />
      </div>
      <div className="field course-field-description">
        <label htmlFor="c-desc">الوصف</label>
        <textarea id="c-desc" value={f.description} onChange={set("description")} placeholder="اكتب نبذة قصيرة توضّح للطالب ماذا سيتعلم في هذا الكورس..." />
      </div>
      <div className="field course-field-cover">
        <label htmlFor="c-cover">صورة الغلاف (اختياري)</label>
        {f.coverUrl && (
          <div className="adm-cover">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={f.coverUrl} alt="غلاف الكورس" />
          </div>
        )}
        <div className="adm-actions">
          <label className="btn btn-outline btn-sm" style={{ cursor: uploading ? "not-allowed" : "pointer" }}>
            {uploading ? "جاري الرفع..." : f.coverUrl ? "تغيير الصورة" : "ارفع صورة"}
            <input
              id="c-cover"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={uploadCover}
              disabled={uploading}
              style={{ display: "none" }}
            />
          </label>
          {f.coverUrl && (
            <button
              type="button"
              className="btn btn-danger btn-sm"
              disabled={uploading}
              onClick={() => {
                setOk("");
                setF({ ...f, coverUrl: "" });
              }}
            >
              إزالة الصورة
            </button>
          )}
        </div>
        <p className="hint">JPG أو PNG أو WEBP، أقل من 2 ميجا. الأفضل نسبة 16:9. الصورة بتتحفظ مع الكورس لما تضغط حفظ.</p>
      </div>
      </div>

      <section className="course-format-config">
        <div className="field">
          <label htmlFor="c-course-format">نوع الكورس</label>
          <select id="c-course-format" value={f.courseFormat} onChange={(event) => {
            setOk("");
            setF({ ...f, courseFormat: event.target.value as CourseFormat });
          }}>
            {COURSE_FORMATS.filter((format) => format.id !== "all").map((format) => (
              <option key={format.id} value={format.id}>{format.label}</option>
            ))}
          </select>
          <p className="hint">اختيارك هيساعد الطالب يلاقي الكورس بسهولة في التصنيفات.</p>
        </div>
      </section>

      {canConfigureChallenge && (
        <section className="course-challenge-config">
          <label className="adm-check course-challenge-toggle">
            <input
              type="checkbox"
              checked={f.isChallenge}
              onChange={(event) => {
                setOk("");
                setF({ ...f, isChallenge: event.target.checked });
              }}
            />
            <span><b>كورس تحدّي بتأهيل</b><small>يظهر للطالب في كورساته المتاحة بعد تحقيق النسبة المطلوبة في امتحان محدد.</small></span>
          </label>
          {f.isChallenge && <div className="course-challenge-fields">
            <div className="field">
              <label htmlFor="c-qualifying-exam">امتحان التصفية</label>
              <select id="c-qualifying-exam" value={f.qualifyingExamId} onChange={(event) => {
                setOk("");
                setF({ ...f, qualifyingExamId: event.target.value });
              }} disabled={qualifyingExamsLoading}>
                <option value="">{qualifyingExamsLoading ? "جاري تحميل الامتحانات..." : "اختار امتحانًا منشورًا"}</option>
                {eligibleQualifierExams.map((exam) => <option key={exam.id} value={exam.id}>{exam.title} — {exam.course_title}</option>)}
              </select>
              {!qualifyingExamsLoading && eligibleQualifierExams.length === 0 && <small className="course-challenge-hint">لا توجد امتحانات منشورة لهذا المدرس. انشر امتحانًا في أحد كورساتك أولًا.</small>}
            </div>
            <div className="field">
              <label htmlFor="c-qualifying-percent">نسبة التأهل</label>
              <div className="course-challenge-percent"><input id="c-qualifying-percent" type="number" min="1" max="100" step="1" value={f.qualifyingPercent} onChange={(event) => {
                setOk("");
                setF({ ...f, qualifyingPercent: event.target.value });
              }} /><span>% أو أكثر</span></div>
            </div>
          </div>}
        </section>
      )}
      {course?.is_challenge && !canConfigureChallenge && <p className="course-challenge-readonly"><i className="fa-solid fa-trophy" /> هذا كورس تحدّي؛ شرط التأهل يحدده الأدمن.</p>}

      {isTeacher && (
        <div className="course-form-section">
        <div className="course-form-section-head"><span><i className="fa-solid fa-graduation-cap" /></span><div><b>تصنيف الكورس</b><small>المادة والسنة الدراسية من بيانات تسجيلك</small></div></div>
        <div className="field">
          <label htmlFor="c-subject">المادة</label>
          {!tinfo ? (
            <select id="c-subject" disabled>
              <option>جاري التحميل...</option>
            </select>
          ) : subjectOptions.length > 0 ? (
            <select id="c-subject" value={f.subject} onChange={set("subject")}>
              <option value="">اختار المادة</option>
              {subjectOptions.map((s) => (
                <option key={s} value={s}>{s}</option>
              ))}
            </select>
          ) : (
            <input id="c-subject" value={f.subject} onChange={set("subject")} maxLength={80} placeholder="اسم المادة" />
          )}
          {tinfo && subjectOptions.length > 0 && <p className="hint">دي المواد اللي سجّلت بيها كمدرّس.</p>}
        </div>
        </div>
      )}

      <div className="field-row course-field-row">
        <div className="field">
          <label htmlFor="c-teacher">المدرّس</label>
          <select id="c-teacher" value={f.teacherId} onChange={(event) => {
            setOk("");
            setF({ ...f, teacherId: event.target.value, qualifyingExamId: "" });
          }} disabled={isTeacher}>
            {isTeacher ? (
              <option value={f.teacherId}>أنت (مدرّس الكورس)</option>
            ) : (
              <>
                {/* لو بيانات المدرّسين لسه ما وصلتش، نعرض المختار الحالي عشان القيمة ما تضيعش */}
                {teachers.length === 0 && <option value={f.teacherId}>جاري التحميل...</option>}
                {teachers.map((t) => (
                  <option key={t.id} value={t.id}>{t.full_name || "بدون اسم"}</option>
                ))}
              </>
            )}
          </select>
        </div>
        <div className="field">
          <label htmlFor="c-grade">السنة الدراسية</label>
          <select id="c-grade" value={f.grade} onChange={set("grade")} disabled={isTeacher && !tinfo}>
            {isTeacher && teacherGrades.length > 0 && <option value="">اختار السنة</option>}
            {showAllYears && <option value="">كل السنوات</option>}
            {gradeList.map((g) => (
              <option key={g.value} value={g.value}>{g.label}</option>
            ))}
          </select>
          {isTeacher && tinfo && teacherGrades.length > 0 && <p className="hint">دي السنوات اللي سجّلت بيها كمدرّس.</p>}
        </div>
      </div>

      {isTeacher ? (
        <p className="hint">
          {course && Number(course.price) > 0
            ? `سعر الكورس: ${Number(course.price).toLocaleString("ar-EG-u-nu-latn")} جنيه (حدّده الأدمن).`
            : "السعر بيحدده الأدمن بعد الموافقة على الكورس."}
        </p>
      ) : (
        <div className="field">
          <label htmlFor="c-price">السعر بالجنيه</label>
          <input id="c-price" type="number" min="0" step="1" inputMode="decimal" value={f.price} onChange={set("price")} />
          <p className="hint">0 يعني الكورس مجاني والطالب يسجّل فيه بنفسه. المدفوع التسجيل فيه من عندك.</p>
        </div>
      )}

      {(!isTeacher || approved) && (
        <label className="adm-check course-publish-check">
          <input
            type="checkbox"
            checked={f.published}
            onChange={(e) => {
              setOk("");
              setF({ ...f, published: e.target.checked });
            }}
          />
          منشور (يظهر للطلاب)
        </label>
      )}
      {!isTeacher && (<>
      <label className="adm-check course-home-check">
        <input
          type="checkbox"
          checked={f.showOnHome}
          onChange={(e) => {
            setOk("");
            setF({ ...f, showOnHome: e.target.checked });
          }}
        />
        يظهر في الرئيسية ككورس مميّز
      </label>
      <p className="hint course-home-hint">الزائر يقدر يشوف محتويات الكورس، لكن روابط الدروس المجانية فقط هي اللي هتظهر للزوار.</p>
      </>)}

      {error && <p className="msg-error">{error}</p>}
      {ok && <p className="msg-ok">{ok}</p>}
      <div className="course-form-submit">
      <button className="btn" disabled={loading || uploading}>
        {loading ? "برجاء الانتظار..." : course ? "حفظ التعديلات" : "إضافة الكورس"}
      </button>
      </div>
    </form>
  );
}

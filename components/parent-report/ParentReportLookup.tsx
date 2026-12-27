"use client";

import { useState, type FormEvent } from "react";
import { supabase } from "@/lib/supabase";
import { formatParentReportDate } from "./period";
import styles from "./parent-report-lookup.module.css";

type ParentReport = {
  student_first_name: string;
  period_from: string;
  period_to: string;
  last_login_at: string | null;
  courses: { course_id: string; course_title: string; completed_items: number; total_items: number; progress_percent: number }[];
  exam_summary: { submitted_exams: number; graded_exams: number; pending_exams: number; average_percent: number | null };
  exam_results: { exam_title: string; course_title: string | null; score: number | null; total: number | null; percent: number | null; question_count: number | null; pending_review: boolean; submitted_at: string }[];
  activity: { last_activity_at: string | null; completed_lessons: number; started_exams: number; submitted_exams: number };
};

function dateTime(value: string | null) {
  if (!value) return "لا يوجد نشاط في الترم الحالي";
  return new Intl.DateTimeFormat("ar-EG", { dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Cairo" }).format(new Date(value));
}

function count(value: number | null) {
  return value === null ? "—" : Number(value).toLocaleString("en-US");
}

function normalizeEgyptianPhone(value: string) {
  const digits = value.replace(/\D/g, "");
  const local = digits.startsWith("20") ? `0${digits.slice(2)}` : digits;
  return /^01[0125]\d{8}$/.test(local) ? local : "";
}

export default function ParentReportLookup() {
  const [parentPhone, setParentPhone] = useState("");
  const [studentPhone, setStudentPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [report, setReport] = useState<ParentReport | null>(null);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    const parent = normalizeEgyptianPhone(parentPhone);
    const student = normalizeEgyptianPhone(studentPhone);
    if (!parent || !student) {
      setError("اكتب رقمَي الهاتف المصريين بشكل صحيح.");
      return;
    }

    setBusy(true);
    try {
      const { data, error: lookupError } = await supabase.rpc("lookup_parent_report", {
        p_parent_phone: parent,
        p_student_phone: student,
      });
      if (lookupError) {
        console.error("parent report lookup failed:", lookupError.code);
        setError(lookupError.code === "PGRST202" || lookupError.code === "42883"
          ? "تحديث قاعدة بيانات تقارير الأهل لم يكتمل. شغّل ملف SQL المحدّث في Supabase ثم حاول مرة أخرى."
          : "خدمة التقارير غير متاحة مؤقتًا. حاول مرة أخرى بعد قليل.");
        return;
      }
      if (!data || typeof data !== "object" || !("student_first_name" in data)) {
        setError("تعذر مطابقة الرقمين مع بيانات الطالب. تأكد من إدخالهما كما سُجّلا في الحساب.");
        return;
      }
      setReport(data as ParentReport);
    } catch {
      setError("حصلت مشكلة مؤقتة. جرّب مرة أخرى بعد قليل.");
    } finally {
      setBusy(false);
    }
  }

  if (report) return <main className={styles.page} dir="rtl">
    <div className={styles.reportWrap}>
      <header className={styles.reportHero}>
        <span className={styles.heroIcon}><i className="fa-solid fa-book-open-reader" /></span>
        <span className={styles.eyebrow}>EduHelp · متابعة الطالب</span>
        <h1>مرحبًا ولي أمر الطالب <strong>{report.student_first_name}</strong></h1>
        <p>ملخص التقدم والنشاط التعليمي من {formatParentReportDate(report.period_from)} إلى {formatParentReportDate(report.period_to)}</p>
      </header>
      <section className={styles.stats} aria-label="ملخص النشاط">
        <article><span><i className="fa-regular fa-clock" /> آخر دخول</span><strong>{dateTime(report.last_login_at)}</strong></article>
        <article><span><i className="fa-solid fa-book-open" /> دروس مكتملة</span><strong>{count(report.activity.completed_lessons)}</strong></article>
        <article><span><i className="fa-solid fa-file-circle-check" /> امتحانات بدأها</span><strong>{count(report.activity.started_exams)}</strong></article>
        <article><span><i className="fa-solid fa-paper-plane" /> امتحانات سلّمها</span><strong>{count(report.activity.submitted_exams)}</strong></article>
        <article className={styles.lastActivity}><span><i className="fa-solid fa-chart-line" /> آخر نشاط</span><strong>{dateTime(report.activity.last_activity_at)}</strong></article>
      </section>
      <section className={styles.reportSection}>
        <div className={styles.reportSectionHead}><span><i className="fa-solid fa-layer-group" /></span><div><h2>الكورسات والتقدم الإجمالي</h2><p>نسبة إنجاز الطالب في الكورسات المسجل بها.</p></div></div>
        {report.courses.length ? <div className={styles.courseList}>{report.courses.map((course) => <article className={styles.course} key={course.course_id}>
          <div><h3>{course.course_title}</h3><strong>{Number(course.progress_percent).toLocaleString("en-US")}%</strong></div>
          <span className={styles.progress}><i style={{ width: `${Math.min(100, Math.max(0, course.progress_percent))}%` }} /></span>
          <small>أكمل {count(course.completed_items)} من {count(course.total_items)} عنصر</small>
        </article>)}</div> : <p className={styles.empty}>لا توجد كورسات مسجل بها الطالب حتى الآن.</p>}
      </section>
      <section className={styles.reportSection}>
        <div className={styles.reportSectionHead}><span><i className="fa-solid fa-square-poll-vertical" /></span><div><h2>نتائج الامتحانات في الترم</h2><p>لا نعرض إجابات الطالب أو الإجابات الصحيحة.</p></div></div>
        <div className={styles.examSummary}>
          <article><span>متوسط النتائج · {count(report.exam_summary.graded_exams)} امتحان مصحح</span><strong>{report.exam_summary.average_percent === null ? "—" : `${count(report.exam_summary.average_percent)}%`}</strong></article>
          <article><span>امتحانات تم تسليمها</span><strong>{count(report.exam_summary.submitted_exams)}</strong></article>
          <article><span>بانتظار التصحيح</span><strong>{count(report.exam_summary.pending_exams)}</strong></article>
        </div>
        {report.exam_results.length ? <div className={styles.results}>{report.exam_results.map((result, index) => <article key={`${result.exam_title}-${result.submitted_at}-${index}`}>
          <div><h3>{result.exam_title}</h3><small>{result.course_title || "امتحان عام"} · {dateTime(result.submitted_at)}</small><small>{result.question_count === null ? "عدد الأسئلة غير متاح" : `${count(result.question_count)} سؤال`}</small></div>
          {result.pending_review ? <b className={styles.pending}>بانتظار التصحيح</b> : <div className={styles.resultScore}><strong className={styles.score}>{count(result.score)} <small>من {count(result.total)} درجة</small></strong><b>{result.percent === null ? "—" : `${count(result.percent)}%`}</b></div>}
        </article>)}</div> : <p className={styles.empty}>لا توجد امتحانات مسلّمة في الترم الحالي.</p>}
      </section>
      <button className={styles.searchAgain} type="button" onClick={() => setReport(null)}><i className="fa-solid fa-magnifying-glass" /> بحث عن طالب آخر</button>
    </div>
  </main>;

  return <main className={styles.page} dir="rtl">
    <section className={styles.card}>
      <div className={styles.icon}><i className="fa-solid fa-people-roof" /></div>
      <span className={styles.eyebrow}>متابعة الطالب</span>
      <h1>تقارير للأهل</h1>
      <p className={styles.intro}>اكتب رقم ولي الأمر المسجل ورقم هاتف الطالب لعرض تقريره التعليمي.</p>
      <form onSubmit={submit} noValidate>
        <label htmlFor="parent-phone">رقم هاتف ولي الأمر</label>
        <div className={styles.inputWrap}>
          <i className="fa-solid fa-phone" />
          <input id="parent-phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="01xxxxxxxxx" value={parentPhone} onChange={(event) => setParentPhone(event.target.value)} required />
        </div>
        <label htmlFor="student-phone">رقم هاتف الطالب</label>
        <div className={styles.inputWrap}>
          <i className="fa-solid fa-user-graduate" />
          <input id="student-phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="01xxxxxxxxx" value={studentPhone} onChange={(event) => setStudentPhone(event.target.value)} required />
        </div>
        {error && <p className={styles.error} role="alert"><i className="fa-solid fa-circle-exclamation" />{error}</p>}
        <button type="submit" disabled={busy}>
          <i className={"fa-solid " + (busy ? "fa-spinner fa-spin" : "fa-arrow-left")} />
          {busy ? "جارٍ التحقق..." : "عرض تقرير الطالب"}
        </button>
      </form>
      <small className={styles.privacy}><i className="fa-solid fa-lock" /> نتحقق من تطابق الرقمين مع بيانات الطالب المسجلة، ولا نعرض بيانات حسابه أو إجاباته.</small>
    </section>
  </main>;
}

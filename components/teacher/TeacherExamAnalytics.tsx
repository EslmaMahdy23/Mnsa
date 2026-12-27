"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import LoadingState from "@/components/dashboard/LoadingState";
import "./teacher-exam-analytics.css";

type ExamRow = { id: string; title: string; course_id: string; course_title: string; is_published: boolean; total_points: number; pass_percent: number; attempts: number; submitted: number; average_percent: number | null; pass_count: number };
type QuestionRow = { id: string; position: number; body: string; question_type: "choice" | "essay"; points: number; answered: number; wrong: number; correct: number; skipped: number; accuracy: number | null };
type ResultRow = { student_name: string; score: number | null; total: number | null; percent: number | null; passed: boolean | null; submitted_at: string; essay_pending: boolean };
type Selected = { id: string; title: string; course_title: string; total_points: number; pass_percent: number; enrolled_count: number; attempts: number; submitted: number; in_progress: number; not_started: number; passed: number; failed: number; pass_rate: number | null; average_percent: number | null; median_percent: number | null; highest_percent: number | null; lowest_percent: number | null; score_bands: { label: string; count: number }[]; questions: QuestionRow[]; recent_results: ResultRow[] };
type Payload = { exams: ExamRow[]; selected: Selected | null };

const n = (value: number | null | undefined) => value == null ? "—" : value.toLocaleString("en-US", { maximumFractionDigits: 1 });
const date = (value: string) => new Intl.DateTimeFormat("ar-EG", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));

export default function TeacherExamAnalytics() {
  const [data, setData] = useState<Payload | null>(null);
  const [examId, setExamId] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async (id = examId) => {
    setLoading(true); setError("");
    const { data: response, error: rpcError } = await supabase.rpc("teacher_exam_analytics", { p_exam: id || null });
    if (rpcError) {
      console.error("teacher exam analytics failed", rpcError);
      setError(rpcError.message.includes("teacher_exam_analytics")
        ? "فعّل لوحة الإحصائيات بتشغيل الملف supabase/_teacher_exam_analytics.sql من Supabase SQL Editor."
        : "تعذر تحميل الإحصائيات. تأكد من تسجيل الدخول وأن الامتحان تابع لك.");
      setData(null);
    } else {
      const next = response as Payload;
      setData(next);
      if (!id && next.exams.length) setExamId(next.exams[0].id);
    }
    setLoading(false);
  }, [examId]);

  useEffect(() => { void load(""); }, []); // load list once, then selected exam below
  useEffect(() => { if (examId && data && data.selected?.id !== examId) void load(examId); }, [examId, data, load]);

  const selected = data?.selected ?? null;
  const toughest = useMemo(() => selected?.questions.filter(q => q.question_type === "choice" && q.answered > 0).sort((a, b) => b.wrong - a.wrong).slice(0, 5) ?? [], [selected]);

  return <main className="tea-analytics" dir="rtl">
    <header className="tea-analytics-head"><div><span>بيانات حقيقية من محاولات طلاب كورساتك</span><h1>تحليل الامتحانات</h1><p>تابع الدرجات، نسبة النجاح، والأسئلة التي تحتاج مراجعة مع الطلاب.</p></div><label>اختار الامتحان<select value={examId} onChange={e => setExamId(e.target.value)} disabled={!data?.exams.length}>{data?.exams.map(exam => <option key={exam.id} value={exam.id}>{exam.title} · {exam.course_title}</option>)}</select></label></header>
    {error && <div className="tea-analytics-alert" role="alert"><i className="fa-solid fa-circle-info" />{error}</div>}
    {loading && <LoadingState label="بنحمّل تحليل الامتحان" detail="بنحسب النتائج ونراجع إجابات الأسئلة" compact />}
    {!loading && data && !data.exams.length && <section className="tea-analytics-empty"><i className="fa-solid fa-chart-column"/><h2>لسه مفيش امتحانات مرتبطة بكورساتك</h2><p>أضف امتحانًا لكورس، وبعد ما الطلاب يبدؤوا الحل هتظهر الإحصائيات هنا.</p></section>}
    {!loading && selected && <>
      <div className="tea-analytics-context"><b>{selected.title}</b><span>{selected.course_title}</span><small>درجة النجاح: {n(selected.pass_percent)}%</small></div>
      <section className="tea-analytics-kpis">
        <Kpi label="بدأوا الامتحان" value={selected.attempts} icon="fa-users" />
        <Kpi label="سلّموا الامتحان" value={selected.submitted} icon="fa-paper-plane" />
        <Kpi label="متوسط النتيجة" value={selected.average_percent == null ? "—" : `${n(selected.average_percent)}%`} icon="fa-chart-line" />
        <Kpi label="نسبة النجاح" value={selected.pass_rate == null ? "—" : `${n(selected.pass_rate)}%`} icon="fa-circle-check" />
        <Kpi label="ناجحون" value={selected.passed} icon="fa-award" />
        <Kpi label="لم يبدأوا" value={selected.not_started} icon="fa-hourglass-start" />
      </section>

      <section className="tea-analytics-panels">
        <article className="tea-analytics-card"><div className="tea-analytics-card-head"><div><span>توزيع الدرجات</span><h2>مستويات الطلاب</h2></div><i className="fa-solid fa-chart-simple"/></div>
          <div className="tea-score-bands">{selected.score_bands.map(band => { const width = selected.submitted ? Math.max(3, band.count / selected.submitted * 100) : 0; return <div className="tea-score-row" key={band.label}><span>{band.label}</span><div><i style={{ width: `${width}%` }} /></div><b>{n(band.count)}</b></div>; })}</div>
          <div className="tea-analytics-minis"><span>الوسيط <b>{selected.median_percent == null ? "—" : `${n(selected.median_percent)}%`}</b></span><span>أعلى درجة <b>{selected.highest_percent == null ? "—" : `${n(selected.highest_percent)}%`}</b></span><span>أقل درجة <b>{selected.lowest_percent == null ? "—" : `${n(selected.lowest_percent)}%`}</b></span></div>
        </article>
        <article className="tea-analytics-card"><div className="tea-analytics-card-head"><div><span>مراجعة المحتوى</span><h2>أسئلة وقع فيها الطلاب</h2></div><i className="fa-solid fa-bullseye"/></div>
          {toughest.length ? <ol className="tea-tough-questions">{toughest.map(q => <li key={q.id}><div><b>سؤال {n(q.position)}</b><span>{q.body}</span></div><strong>{n(q.wrong)} خطأ</strong><small>دقة الإجابة {q.accuracy == null ? "—" : `${n(q.accuracy)}%`}</small></li>)}</ol> : <p className="tea-analytics-muted">تظهر الأسئلة بعد تسليم الطلاب لمحاولاتهم.</p>}
        </article>
      </section>

      <section className="tea-analytics-card tea-question-card"><div className="tea-analytics-card-head"><div><span>تفاصيل كل سؤال</span><h2>الإجابات الصحيحة والخاطئة والمتروكة</h2></div><i className="fa-solid fa-list-ol"/></div>
        {selected.questions.length ? <div className="tea-question-list">{selected.questions.map(q => <article key={q.id}><div className="tea-question-title"><b>س{n(q.position)}</b><p>{q.body}</p><small>{q.question_type === "essay" ? "مقالي" : `${n(q.points)} درجة`}</small></div>{q.question_type === "essay" ? <span className="tea-essay-note">إجابة مقالية · التحليل حسب الدرجات بعد التصحيح</span> : <div className="tea-question-stats"><span>صح <b>{n(q.correct)}</b></span><span>غلط <b>{n(q.wrong)}</b></span><span>متروك <b>{n(q.skipped)}</b></span><span>الدقة <b>{q.accuracy == null ? "—" : `${n(q.accuracy)}%`}</b></span></div>}</article>)}</div> : <p className="tea-analytics-muted">لا توجد أسئلة لهذا الامتحان.</p>}
      </section>

      <section className="tea-analytics-card tea-recent-card"><div className="tea-analytics-card-head"><div><span>آخر التسليمات</span><h2>نتائج الطلاب</h2></div><small>آخر 30 محاولة</small></div>
        {selected.recent_results.length ? <div className="tea-results-table-wrap"><table><thead><tr><th>الطالب</th><th>الدرجة</th><th>النسبة</th><th>النتيجة</th><th>وقت التسليم</th></tr></thead><tbody>{selected.recent_results.map((row, i) => <tr key={`${row.submitted_at}-${i}`}><td>{row.student_name}</td><td>{n(row.score)} / {n(row.total)}</td><td>{row.percent == null ? "—" : `${n(row.percent)}%`}</td><td><span className={`tea-result-pill ${row.passed ? "passed" : "failed"}`}>{row.essay_pending ? "بانتظار تصحيح المقالي" : row.passed ? "ناجح" : "يحتاج مراجعة"}</span></td><td>{date(row.submitted_at)}</td></tr>)}</tbody></table></div> : <p className="tea-analytics-muted">لا توجد محاولات مسلّمة بعد.</p>}
      </section>
      <p className="tea-analytics-footnote">الإحصائيات تخص هذا الامتحان وكورساتك فقط. لا تظهر إجابات الطلاب الصحيحة أو بيانات التواصل.</p>
    </>}
  </main>;
}

function Kpi({ label, value, icon }: { label: string; value: string | number; icon: string }) {
  return <article className="tea-analytics-kpi"><span><i className={`fa-solid ${icon}`} /></span><small>{label}</small><b>{typeof value === "number" ? n(value) : value}</b></article>;
}

"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { supabase } from "@/lib/supabase";
import { useProfile } from "@/components/dashboard/ProfileContext";
import LoadingState from "@/components/dashboard/LoadingState";
import "./student-study-plan.css";

type Course = { id: string; title: string };
type Lesson = { id: string; title: string; course_id: string; position: number };
type PlanItem = { id: string; title: string; course_id: string | null; course_title: string | null; lesson_id: string | null; scheduled_date: string; minutes: number; completed: boolean };
type Plan = { id: string; title: string; exam_date: string; daily_minutes: number; study_days: number[]; items: PlanItem[]; created_at: string; updated_at: string };

const WEEKDAYS = ["الأحد", "الإثنين", "الثلاثاء", "الأربعاء", "الخميس", "الجمعة", "السبت"];
const todayLocal = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };
const dateLabel = (value: string) => new Intl.DateTimeFormat("ar-EG", { weekday: "long", day: "numeric", month: "long" }).format(new Date(`${value}T12:00:00`));
const dateDiff = (value: string) => Math.max(0, Math.ceil((new Date(`${value}T12:00:00`).getTime() - new Date(`${todayLocal()}T12:00:00`).getTime()) / 86400000));

function createSchedule(items: PlanItem[], examDate: string, studyDays: number[], dailyMinutes: number) {
  const start = new Date(`${todayLocal()}T12:00:00`);
  const end = new Date(`${examDate}T12:00:00`);
  if (!examDate || end < start) return null;
  const days: string[] = [];
  const cursor = new Date(start);
  while (cursor <= end) {
    if (studyDays.includes(cursor.getDay())) days.push(`${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, "0")}-${String(cursor.getDate()).padStart(2, "0")}`);
    cursor.setDate(cursor.getDate() + 1);
  }
  if (!days.length) days.push(examDate);
  const itemsPerDay = Math.max(1, Math.ceil(items.length / days.length));
  const minutesPerItem = Math.max(10, Math.floor(dailyMinutes / itemsPerDay));
  return items.map((item, index) => ({ ...item, minutes: minutesPerItem, scheduled_date: days[Math.floor(index * days.length / items.length)] ?? examDate }));
}

export default function StudentStudyPlan() {
  const profile = useProfile();
  const [requestedCourse, setRequestedCourse] = useState("");
  const [plans, setPlans] = useState<Plan[]>([]);
  const [activeId, setActiveId] = useState("");
  const [courses, setCourses] = useState<Course[]>([]);
  const [lessons, setLessons] = useState<Lesson[]>([]);
  const [selectedLessons, setSelectedLessons] = useState<string[]>([]);
  const [courseId, setCourseId] = useState(requestedCourse);
  const [title, setTitle] = useState("");
  const [examDate, setExamDate] = useState("");
  const [dailyMinutes, setDailyMinutes] = useState(60);
  const [studyDays, setStudyDays] = useState<number[]>([0, 1, 2, 3, 4, 5, 6]);
  const [customLesson, setCustomLesson] = useState("");
  const [draftItems, setDraftItems] = useState<PlanItem[]>([]);
  const [editingId, setEditingId] = useState("");
  const [deleteId, setDeleteId] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const loadPlans = useCallback(async (selectId?: string) => {
    setLoading(true);
    const { data, error: fetchError } = await supabase.from("student_study_plans").select("*").order("updated_at", { ascending: false });
    if (fetchError) {
      console.error("study plans load failed", fetchError);
      setError(fetchError.message.includes("student_study_plans") ? "شغّل ملف supabase/_student_study_plans.sql في Supabase أولًا." : "تعذر تحميل خططك حاليًا.");
      setLoading(false);
      return;
    }
    const next = (data ?? []) as Plan[];
    setPlans(next);
    const target = selectId || next[0]?.id || "";
    setActiveId(target);
    const active = next.find(plan => plan.id === target);
    if (active) showPlan(active);
    setLoading(false);
  }, []);

  useEffect(() => {
    setRequestedCourse(new URLSearchParams(window.location.search).get("course") ?? "");
  }, []);

  useEffect(() => {
    if (!error && !message) return;
    const timer = window.setTimeout(() => { setError(""); setMessage(""); }, 4500);
    return () => window.clearTimeout(timer);
  }, [error, message]);

  useEffect(() => {
    if (profile.role !== "student") { setLoading(false); return; }
    void loadPlans();
  }, [loadPlans, profile.role]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data: enrollments, error: enrollError } = await supabase.from("enrollments").select("course_id").eq("user_id", profile.id);
      if (cancelled) return;
      if (enrollError) { console.error("study plan enrollments failed", enrollError); return; }
      const ids = (enrollments ?? []).map((row: { course_id: string }) => row.course_id);
      if (!ids.length) { setCourses([]); return; }
      const { data: rows, error: courseError } = await supabase.from("courses").select("id,title").in("id", ids).order("title");
      if (cancelled) return;
      if (courseError) { console.error("study plan courses failed", courseError); return; }
      const list = (rows ?? []) as Course[];
      setCourses(list);
      if (requestedCourse && list.some(course => course.id === requestedCourse)) setCourseId(requestedCourse);
    })();
    return () => { cancelled = true; };
  }, [profile.id, requestedCourse]);

  useEffect(() => {
    let cancelled = false;
    if (!courseId) { setLessons([]); setSelectedLessons([]); return; }
    supabase.from("lessons").select("id,title,course_id,position").eq("course_id", courseId).order("position").then(({ data, error: lessonError }) => {
      if (cancelled) return;
      if (lessonError) { console.error("study plan lessons failed", lessonError); setLessons([]); setError("مش قادرين نحمل دروس الكورس. تأكد أنك مشترك فيه."); return; }
      setLessons((data ?? []) as Lesson[]);
    });
    return () => { cancelled = true; };
  }, [courseId]);

  const activePlan = plans.find(plan => plan.id === activeId) ?? null;
  const doneCount = activePlan?.items.filter(item => item.completed).length ?? 0;
  const progress = activePlan?.items.length ? Math.round(doneCount * 100 / activePlan.items.length) : 0;
  const groupedItems = useMemo(() => {
    if (!activePlan) return [] as [string, PlanItem[]][];
    const groups = new Map<string, PlanItem[]>();
    for (const item of activePlan.items) groups.set(item.scheduled_date, [...(groups.get(item.scheduled_date) ?? []), item]);
    return [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [activePlan]);

  function showPlan(plan: Plan) {
    setTitle(plan.title); setExamDate(plan.exam_date); setDailyMinutes(plan.daily_minutes); setStudyDays(plan.study_days ?? [0, 1, 2, 3, 4, 5, 6]); setDraftItems(plan.items ?? []); setEditingId(""); setActiveId(plan.id); setSelectedLessons([]); setError(""); setMessage("");
  }

  function startNew() {
    setActiveId(""); setEditingId(""); setTitle(""); setExamDate(""); setDailyMinutes(60); setStudyDays([0, 1, 2, 3, 4, 5, 6]); setDraftItems([]); setSelectedLessons([]); setError(""); setMessage("");
  }

  function editPlan(plan: Plan) {
    setActiveId(plan.id); setEditingId(plan.id); setTitle(plan.title); setExamDate(plan.exam_date); setDailyMinutes(plan.daily_minutes); setStudyDays(plan.study_days ?? [0, 1, 2, 3, 4, 5, 6]); setDraftItems(plan.items ?? []); setSelectedLessons([]); setError(""); setMessage("");
  }

  function addSelectedLessons() {
    const chosen = lessons.filter(lesson => selectedLessons.includes(lesson.id));
    const course = courses.find(item => item.id === courseId);
    const additions = chosen.filter(lesson => !draftItems.some(item => item.lesson_id === lesson.id)).map(lesson => ({ id: crypto.randomUUID(), title: lesson.title, course_id: lesson.course_id, course_title: course?.title ?? null, lesson_id: lesson.id, scheduled_date: "", minutes: 30, completed: false }));
    if (!additions.length) return;
    setDraftItems(current => [...current, ...additions]); setSelectedLessons([]); setMessage(`أضفت ${additions.length.toLocaleString("en-US")} درس للخطة.`);
  }

  function addCustomLesson() {
    const value = customLesson.trim();
    if (!value) return;
    setDraftItems(current => [...current, { id: crypto.randomUUID(), title: value, course_id: null, course_title: null, lesson_id: null, scheduled_date: "", minutes: 30, completed: false }]);
    setCustomLesson(""); setMessage("اتضاف الدرس للخطة.");
  }

  function distribute() {
    setError(""); setMessage("");
    if (title.trim().length < 2) return setError("اكتب اسم الخطة أو المادة.");
    if (!examDate || examDate < todayLocal()) return setError("اختار موعد امتحان اليوم أو بعده.");
    if (!draftItems.length) return setError("أضف دروسًا من كورس أو اكتب أسماء الدروس بنفسك.");
    if (!studyDays.length) return setError("اختار يوم مذاكرة واحد على الأقل.");
    const scheduled = createSchedule(draftItems, examDate, studyDays, dailyMinutes);
    if (!scheduled) return setError("راجع موعد الامتحان.");
    setDraftItems(scheduled); setMessage("اتوزعت الدروس على أيام المذاكرة. راجع الجدول واحفظه.");
  }

  async function savePlan() {
    if (draftItems.some(item => !item.scheduled_date)) return setError("وزّع الدروس على الأيام قبل الحفظ.");
    if (!title.trim() || !examDate || !draftItems.length) return setError("كمّل اسم الخطة وموعد الامتحان وأضف الدروس.");
    if (examDate < todayLocal() || draftItems.some(item => item.scheduled_date > examDate || !studyDays.includes(new Date(`${item.scheduled_date}T12:00:00`).getDay()))) return setError("موعد الامتحان أو أيام المذاكرة اتغيرت. أعد توزيع الدروس قبل الحفظ.");
    setSaving(true); setError(""); setMessage("");
    const values = { student_id: profile.id, title: title.trim(), exam_date: examDate, daily_minutes: dailyMinutes, study_days: studyDays, items: draftItems };
    const result = editingId
      ? await supabase.from("student_study_plans").update(values).eq("id", editingId).select("*").single()
      : await supabase.from("student_study_plans").insert(values).select("*").single();
    setSaving(false);
    if (result.error || !result.data) { console.error("study plan save failed", result.error); setError("تعذر حفظ الخطة. تأكد من تشغيل تحديث قاعدة البيانات وحاول مرة أخرى."); return; }
    const saved = result.data as Plan;
    setEditingId(""); setPlans(current => current.some(plan => plan.id === saved.id) ? current.map(plan => plan.id === saved.id ? saved : plan) : [saved, ...current]);
    showPlan(saved); setMessage("اتحفظت خطة المذاكرة.");
  }

  async function toggleItem(itemId: string) {
    if (!activePlan) return;
    const updatedItems = activePlan.items.map(item => item.id === itemId ? { ...item, completed: !item.completed } : item);
    setPlans(current => current.map(plan => plan.id === activePlan.id ? { ...plan, items: updatedItems } : plan));
    const { error: updateError } = await supabase.from("student_study_plans").update({ items: updatedItems }).eq("id", activePlan.id);
    if (updateError) { console.error("study plan progress save failed", updateError); setError("تعذر حفظ إنجازك. تأكد من الاتصال وحاول تاني."); void loadPlans(activePlan.id); }
  }

  async function deletePlan(id: string) {
    const { error: deleteError } = await supabase.from("student_study_plans").delete().eq("id", id);
    if (deleteError) { console.error("study plan delete failed", deleteError); setError("تعذر حذف الخطة."); return; }
    setDeleteId(""); setPlans(current => current.filter(plan => plan.id !== id));
    if (activeId === id) startNew();
  }

  if (profile.role !== "student") return <main className="student-study-plan" dir="rtl"><section className="ssp-empty"><i className="fa-solid fa-user-lock"/><b>الأداة دي متاحة لحسابات الطلاب.</b></section></main>;

  return <main className="student-study-plan" dir="rtl">
    <header className="ssp-hero"><span className="ssp-hero-icon"><i className="fa-solid fa-calendar-check"/></span><div><small>نظّم مذاكرتك لحد الامتحان</small><h1>خطة مذاكرتي</h1><p>اختار دروس الكورس أو اكتبها بنفسك، واحنا نوزعها على جدول يناسب الأيام اللي تقدر تذاكر فيها.</p></div><button className="ssp-new-button" type="button" onClick={startNew}><i className="fa-solid fa-plus"/> خطة جديدة</button></header>
    {error && <div className="ssp-toast is-error" role="alert"><i className="fa-solid fa-circle-exclamation"/><span>{error}</span><button type="button" aria-label="إغلاق التنبيه" onClick={() => setError("")}><i className="fa-solid fa-xmark"/></button></div>}
    {message && <div className="ssp-toast is-success" role="status"><i className="fa-solid fa-circle-check"/><span>{message}</span><button type="button" aria-label="إغلاق الإشعار" onClick={() => setMessage("")}><i className="fa-solid fa-xmark"/></button></div>}
    {loading ? <LoadingState label="بنحمّل خططك" detail="لحظة ونرتب جدول المذاكرة" compact/> : <div className="ssp-layout">
      <aside className="ssp-sidebar"><div className="ssp-sidebar-head"><div><small>خططك المحفوظة</small><h2>مراجعاتك</h2></div><b>{plans.length.toLocaleString("en-US")}</b></div>
        {plans.length ? <div className="ssp-plan-list">{plans.map(plan => <article className={`ssp-plan-row${plan.id === activeId && !editingId ? " active" : ""}`} key={plan.id}><button type="button" className="ssp-plan-select" onClick={() => showPlan(plan)}><span><b>{plan.title}</b><small><i className="fa-regular fa-calendar"/> {dateLabel(plan.exam_date)} · {plan.items.filter(item => item.completed).length.toLocaleString("en-US")}/{plan.items.length.toLocaleString("en-US")} درس</small></span><i className="fa-solid fa-chevron-left"/></button><div className="ssp-plan-actions"><button type="button" onClick={() => editPlan(plan)}><i className="fa-solid fa-pen"/> تعديل</button>{deleteId === plan.id ? <><button type="button" className="danger" onClick={() => void deletePlan(plan.id)}>تأكيد الحذف</button><button type="button" onClick={() => setDeleteId("")}>إلغاء</button></> : <button type="button" className="danger" onClick={() => setDeleteId(plan.id)}><i className="fa-regular fa-trash-can"/> حذف</button>}</div></article>)}</div> : <div className="ssp-sidebar-empty"><i className="fa-regular fa-calendar-plus"/><span>لسه مفيش خطط محفوظة.<br/>اعمل أول خطة من هنا.</span></div>}
      </aside>
      <section className="ssp-main-card">
        {activePlan && !editingId ? <>
          <header className="ssp-current-head"><div><small>موعد الامتحان {dateDiff(activePlan.exam_date) === 0 ? "اليوم" : `بعد ${dateDiff(activePlan.exam_date).toLocaleString("en-US")} يوم`}</small><h2>{activePlan.title}</h2><p>{dateLabel(activePlan.exam_date)} · {activePlan.daily_minutes.toLocaleString("en-US")} دقيقة مذاكرة يوميًا</p></div><button type="button" className="ssp-edit-active" onClick={() => editPlan(activePlan)}><i className="fa-solid fa-pen"/> تعديل الخطة</button></header>
          <div className="ssp-progress"><div><span>إنجاز الخطة</span><b>{progress.toLocaleString("en-US")}%</b></div><span className="ssp-progress-bar"><i style={{ width: `${progress}%` }}/></span><small>{doneCount.toLocaleString("en-US")} من {activePlan.items.length.toLocaleString("en-US")} درس مكتمل</small></div>
          <div className="ssp-day-list">{groupedItems.map(([day, items]) => <section className="ssp-day" key={day}><header><span className="ssp-day-icon"><i className="fa-regular fa-calendar-day"/></span><div><h3>{dateLabel(day)}</h3><small>{items.length.toLocaleString("en-US")} درس · حوالي {items.reduce((sum, item) => sum + (item.minutes || 30), 0).toLocaleString("en-US")} دقيقة</small></div></header><div className="ssp-day-items">{items.map(item => <label className={`ssp-task${item.completed ? " done" : ""}`} key={item.id}><input type="checkbox" checked={item.completed} onChange={() => void toggleItem(item.id)}/><span className="ssp-check"><i className="fa-solid fa-check"/></span><span className="ssp-task-copy"><b>{item.title}</b><small>{item.course_title || "درس أضفته بنفسك"}</small></span><span className="ssp-task-time">{(item.minutes || 30).toLocaleString("en-US")} د</span></label>)}</div></section>)}</div>
        </> : <>
          <header className="ssp-editor-head"><span><i className="fa-solid fa-list-check"/></span><div><small>{editingId ? "تعديل جدولك" : "ابدأ بتنظيم وقتك"}</small><h2>{editingId ? "عدّل خطة المراجعة" : "اعمل خطة مراجعة"}</h2><p>أضف الدروس من كورساتك أو اكتب أسماءها بنفسك، والخطة هتتوزع قبل موعد امتحانك.</p></div></header>
          <div className="ssp-form-grid"><label>اسم المادة أو الخطة<input value={title} onChange={event => setTitle(event.target.value)} maxLength={120} placeholder="مثال: مراجعة رياضيات"/></label><label>موعد الامتحان<input type="date" min={todayLocal()} value={examDate} onChange={event => { setExamDate(event.target.value); setDraftItems(current => current.map(item => ({ ...item, scheduled_date: "" }))); }}/></label><label>وقت المذاكرة اليومي<select value={dailyMinutes} onChange={event => { setDailyMinutes(Number(event.target.value)); setDraftItems(current => current.map(item => ({ ...item, scheduled_date: "" }))); }}><option value={30}>30 دقيقة</option><option value={45}>45 دقيقة</option><option value={60}>ساعة</option><option value={90}>ساعة ونصف</option><option value={120}>ساعتان</option><option value={180}>3 ساعات</option></select></label></div>
          <fieldset className="ssp-weekdays"><legend>الأيام المناسبة للمذاكرة</legend><div>{WEEKDAYS.map((day, index) => <label className={studyDays.includes(index) ? "selected" : ""} key={day}><input type="checkbox" checked={studyDays.includes(index)} onChange={() => { setStudyDays(current => current.includes(index) ? current.filter(value => value !== index) : [...current, index].sort()); setDraftItems(current => current.map(item => ({ ...item, scheduled_date: "" }))); }}/>{day}</label>)}</div></fieldset>
          <section className="ssp-lesson-picker"><div className="ssp-section-title"><span><i className="fa-solid fa-book-open"/></span><div><h3>اختار الدروس</h3><small>ممكن تجمع من الكورس وتضيف دروسًا بنفسك.</small></div></div>
            <label className="ssp-course-select">كورساتك<select value={courseId} onChange={event => setCourseId(event.target.value)}><option value="">اختار كورسًا (اختياري)</option>{courses.map(course => <option value={course.id} key={course.id}>{course.title}</option>)}</select></label>
            {courseId && <><div className="ssp-lessons-checks">{lessons.map(lesson => <label key={lesson.id}><input type="checkbox" checked={selectedLessons.includes(lesson.id)} onChange={() => setSelectedLessons(current => current.includes(lesson.id) ? current.filter(id => id !== lesson.id) : [...current, lesson.id])}/><span>{lesson.title}</span>{draftItems.some(item => item.lesson_id === lesson.id) && <small>مضاف</small>}</label>)}</div><button className="ssp-add-course-lessons" type="button" disabled={!selectedLessons.length} onClick={addSelectedLessons}><i className="fa-solid fa-plus"/> إضافة الدروس المختارة للخطة {selectedLessons.length ? `(${selectedLessons.length.toLocaleString("en-US")})` : ""}</button></>}
            <div className="ssp-custom-add"><label>أو اكتب اسم درس بنفسك<input value={customLesson} onChange={event => setCustomLesson(event.target.value)} maxLength={180} placeholder="مثال: قوانين الحركة" onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); addCustomLesson(); }}}/></label><button type="button" onClick={addCustomLesson} disabled={!customLesson.trim()}><i className="fa-solid fa-plus"/> إضافة</button></div>
            <div className="ssp-draft-list"><div className="ssp-draft-heading"><b>دروس الخطة</b><span>{draftItems.length.toLocaleString("en-US")} درس</span></div>{draftItems.length ? draftItems.map((item, index) => <div className="ssp-draft-item" key={item.id}><span className="ssp-draft-number">{(index + 1).toLocaleString("en-US")}</span><div><b>{item.title}</b><small>{item.course_title || "مضاف يدويًا"}</small></div><button type="button" aria-label={`حذف ${item.title}`} onClick={() => setDraftItems(current => current.filter(row => row.id !== item.id))}><i className="fa-regular fa-trash-can"/></button></div>) : <p>أضف دروسًا من كورس أو اكتب عناوينها بنفسك.</p>}</div>
          </section>
          <footer className="ssp-editor-actions"><button type="button" className="ssp-distribute" onClick={distribute}><i className="fa-solid fa-wand-magic-sparkles"/> وزّع الدروس على الأيام</button><button type="button" className="ssp-save" disabled={saving || !draftItems.length} onClick={() => void savePlan()}><i className={`fa-solid ${saving ? "fa-spinner fa-spin" : "fa-floppy-disk"}`}/>{saving ? "جاري الحفظ..." : editingId ? "حفظ التعديلات" : "حفظ الخطة"}</button></footer>
        </>}
      </section>
    </div>}
  </main>;
}

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { adminErrorMessage } from "@/lib/admin";
import { GRADES } from "@/lib/validation";
import Pagination from "@/components/admin/Pagination";
import { useDebounce } from "@/components/admin/useDebounce";
import ParentReportActions from "@/components/parent-report/ParentReportActions";
import ParentReportPeriodPicker from "@/components/parent-report/ParentReportPeriodPicker";
import { defaultParentReportPeriod, type ParentReportPeriod } from "@/components/parent-report/period";
import "./admin-parent-reports.css";

const PAGE_SIZE = 12;
type StudentRow = { id: string; full_name: string | null; email: string; phone: string | null; parent_phone: string | null; grade: number | null; created_at: string; enrollments_count: number; total_count: number };
type LinkState = { token: string; period: ParentReportPeriod | null };

export default function AdminParentReportsPage() {
  const [students, setStudents] = useState<StudentRow[]>([]);
  const [links, setLinks] = useState<Record<string, LinkState>>({});
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [period, setPeriod] = useState<ParentReportPeriod>(defaultParentReportPeriod);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const requestId = useRef(0);
  const query = useDebounce(search.trim());

  const load = useCallback(async () => {
    const id = ++requestId.current;
    setLoading(true); setError("");
    const { data, error: rpcError } = await supabase.rpc("admin_list_users", {
      p_search: query || null, p_role: "student", p_limit: PAGE_SIZE, p_offset: (page - 1) * PAGE_SIZE,
    });
    if (id !== requestId.current) return;
    if (rpcError) {
      console.error("admin parent reports students failed", rpcError);
      setStudents([]); setLinks({}); setTotal(0); setError(adminErrorMessage(rpcError, "تعذر تحميل الطلاب. حدّث الصفحة وجرب تاني.")); setLoading(false); return;
    }
    const rows = (data ?? []) as StudentRow[];
    setStudents(rows); setTotal(rows[0]?.total_count ?? 0);
    if (!rows.length) { setLinks({}); setLoading(false); return; }
    const { data: activeLinks, error: linksError } = await supabase.rpc("get_parent_report_links", { p_students: rows.map(row => row.id) });
    if (id !== requestId.current) return;
    if (linksError) {
      console.error("parent report links load failed", linksError);
      setLinks({});
    } else {
      setLinks(Object.fromEntries((activeLinks ?? []).map((link: { student_id: string; token: string; report_from?: string | null; report_to?: string | null }) => [link.student_id, {
        token: link.token,
        period: link.report_from && link.report_to ? { from: link.report_from, to: link.report_to } : null,
      }])));
    }
    setLoading(false);
  }, [page, query]);

  useEffect(() => { void load(); }, [load]);

  const withPhone = students.filter(student => Boolean(student.parent_phone)).length;
  const withLink = students.filter(student => Boolean(links[student.id]?.token)).length;

  return <main className="admin-parent-reports" dir="rtl">
    <header className="apr-hero"><span className="apr-icon"><i className="fa-solid fa-user-shield" /></span><div><small>تقارير ومتابعة الطلاب</small><h1>متابعة أولياء الأمور</h1><p>أنشئ رابط تقرير آمن للطالب، حدّد فترة النشاط، ثم انسخه أو أرسله لولي الأمر.</p></div><span className="apr-total"><b>{total.toLocaleString("en-US")}</b><small>طالب</small></span></header>
    <section className="apr-kpis"><article><i className="fa-solid fa-users"/><span><small>إجمالي الطلاب</small><b>{total.toLocaleString("en-US")}</b></span></article><article><i className="fa-solid fa-phone"/><span><small>أرقام أولياء أمور بالصفحة</small><b>{withPhone.toLocaleString("en-US")}</b></span></article><article><i className="fa-solid fa-link"/><span><small>روابط نشطة بالصفحة</small><b>{withLink.toLocaleString("en-US")}</b></span></article></section>
    <section className="apr-tools"><label className="apr-search"><i className="fa-solid fa-magnifying-glass"/><input type="search" value={search} placeholder="ابحث باسم الطالب أو رقم ولي الأمر أو الهاتف..." onChange={event => { setSearch(event.target.value); setPage(1); }}/></label><span className="apr-tools-hint"><i className="fa-solid fa-lock"/> الروابط خاصة، وإعادة التوليد تلغي الرابط السابق.</span></section>
    <ParentReportPeriodPicker value={period} onChange={setPeriod}/>
    {error && <p className="apr-error" role="alert">{error}</p>}
    {loading && students.length === 0 ? <div className="apr-empty"><i className="fa-solid fa-circle-notch fa-spin"/> جاري تحميل قائمة الطلاب...</div> : students.length === 0 ? <div className="apr-empty"><i className="fa-solid fa-user-group"/><b>لا يوجد طلاب مطابقون</b><span>جرّب اسمًا أو رقم هاتف مختلفًا.</span></div> : <section className="apr-grid" aria-label="طلاب متابعة ولي الأمر">
      {students.map(student => <article className="apr-card" key={student.id}>
        <header><span className="apr-student-avatar"><i className="fa-solid fa-user-graduate"/></span><div><h2>{student.full_name || "طالب بدون اسم"}</h2><small>{GRADES.find(grade => grade.value === student.grade)?.label ?? "الصف غير محدد"} · {student.enrollments_count.toLocaleString("en-US")} كورس</small></div><span className={student.parent_phone ? "apr-phone-state ready" : "apr-phone-state"}><i className={`fa-solid ${student.parent_phone ? "fa-check" : "fa-minus"}`}/>{student.parent_phone ? "رقم موجود" : "لا يوجد رقم"}</span></header>
        <ParentReportActions studentId={student.id} studentName={student.full_name} parentPhone={student.parent_phone} initialToken={links[student.id]?.token} initialPeriod={links[student.id]?.period} selectedPeriod={period}/>
      </article>)}
    </section>}
    <Pagination page={page} pageSize={PAGE_SIZE} total={total} onChange={setPage}/>
  </main>;
}

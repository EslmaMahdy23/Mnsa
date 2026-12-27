"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/lib/supabase";
import { adminErrorMessage, fmtDate } from "@/lib/admin";
import { useProfile, ROLE_LABEL } from "@/components/dashboard/ProfileContext";
import { GRADES } from "@/lib/validation";
import Pagination from "@/components/admin/Pagination";
import UserEditModal, { type AdminUser } from "@/components/admin/UserEditModal";
import { useDebounce } from "@/components/admin/useDebounce";
import "./users.css";

const PAGE_SIZE = 20;

type Row = AdminUser & { total_count: number };

export default function AdminUsersPage() {
  const me = useProfile();
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [role, setRole] = useState("__non_teacher__");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState<Row | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const q = useDebounce(search.trim());
  const reqId = useRef(0); // عشان نتجاهل أي ردّ قديم وصل بعد ردّ أحدث

  const load = useCallback(async () => {
    const id = ++reqId.current;
    setLoading(true);
    const { data, error: err } = await supabase.rpc("admin_list_users", {
      p_search: q || null,
      p_role: role || null,
      p_limit: PAGE_SIZE,
      p_offset: (page - 1) * PAGE_SIZE,
    });
    if (id !== reqId.current) return;

    setLoading(false);
    if (err) {
      console.error("admin_list_users failed:", err);
      return setError(adminErrorMessage(err, "مقدرناش نحمّل المستخدمين، جرّب تحدّث الصفحة"));
    }
    setError("");
    const list = (data ?? []) as Row[];
    setRows(list);
    setTotal(list[0]?.total_count ?? 0);
  }, [q, role, page]);

  useEffect(() => {
    load();
  }, [load]);

  async function changeRole(u: Row, newRole: string) {
    if (newRole === u.role) return;
    const name = u.full_name || u.email;
    if (newRole === "admin" && !confirm(`ترقية "${name}" لأدمن؟ هيبقى عنده صلاحية على كل حاجة في الموقع.`)) return;

    setBusyId(u.id);
    setError("");
    const { error: err } = await supabase.rpc("admin_set_role", { p_user: u.id, p_role: newRole });
    setBusyId(null);
    if (err) {
      console.error("admin_set_role failed:", err);
      return setError(adminErrorMessage(err, "مقدرناش نغيّر الدور، جرّب تاني"));
    }
    setRows((prev) => prev.map((r) => (r.id === u.id ? { ...r, role: newRole as Row["role"] } : r)));
  }

  return (
    <>
      <div className="adm-head">
        <div><h1>المستخدمين</h1><p className="adm-sub">إدارة الحسابات والأدوار وبيانات كل مستخدم في مكان واحد.</p></div>
        {total > 0 && <span className="admin-users-total"><i className="fa-solid fa-users" /> {total.toLocaleString("ar-EG-u-nu-latn")} حساب</span>}
      </div>

      <div className="adm-toolbar">
        <input
          type="search"
          placeholder="ابحث بالاسم أو الإيميل أو رقم الهاتف..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
        <select
          value={role}
          onChange={(e) => {
            setRole(e.target.value);
            setPage(1);
          }}
          aria-label="فلتر الدور"
        >
          <option value="__non_teacher__">كل المستخدمين (بدون المدرسين)</option>
          <option value="student">طلاب</option>
          <option value="admin">أدمن</option>
          <option value="essay_grader">مصححين مقالي</option>
          <option value="course_manager">مديري محتوى الكورسات</option>
          <option value="forum_moderator">مسؤولي المنتدى</option>
          <option value="payment_manager">مسؤولي طلبات الدفع</option>
          <option value="support_agent">مسؤولي الدعم</option>
        </select>
      </div>

      {error && <p className="msg-error">{error}</p>}

      <div className="admin-users-grid">
        {rows.map((u) => <article className="admin-user-card" key={u.id}>
          <header className="admin-user-card-head"><span className="admin-user-avatar"><i className={`fa-solid ${u.role === "teacher" ? "fa-chalkboard-user" : u.role === "student" ? "fa-user-graduate" : "fa-user"}`} /></span><div><h2>{u.full_name || "بدون اسم"}{u.id === me.id && <small>أنت</small>}</h2><span className={`admin-user-role role-${u.role}`}>{ROLE_LABEL[u.role]}</span></div><button className="btn btn-outline btn-sm" onClick={() => setEditing(u)}><i className="fa-solid fa-pen" /> تعديل</button></header>
          <div className="admin-user-contact"><span><i className="fa-regular fa-envelope" /> <b dir="ltr">{u.email || "—"}</b></span><span><i className="fa-solid fa-phone" /> <b dir="ltr">{u.phone || "—"}</b></span></div>
          <div className="admin-user-facts"><span><small>الصف</small><b>{GRADES.find((g) => g.value === u.grade)?.label ?? "—"}</b></span><span><small>الكورسات</small><b>{u.enrollments_count.toLocaleString("en-US")}</b></span><span><small>تاريخ التسجيل</small><b>{fmtDate(u.created_at)}</b></span></div>
          <footer className="admin-user-card-footer"><label>الدور<select className="adm-inline-select" value={u.role} disabled={u.id === me.id || busyId === u.id} onChange={(e) => changeRole(u, e.target.value)} aria-label={`دور ${u.full_name || u.email}`}>
            {(["student", "teacher", "admin", "essay_grader", "course_manager", "forum_moderator", "payment_manager", "support_agent"] as const).map((r) => <option key={r} value={r} disabled={r === "essay_grader" || r === "course_manager" || r === "forum_moderator" || r === "payment_manager" || r === "support_agent"}>{ROLE_LABEL[r]}</option>)}
          </select></label></footer>
        </article>)}
        {loading && rows.length === 0 && <p className="admin-users-empty"><i className="fa-solid fa-circle-notch fa-spin" /> جاري تحميل الحسابات...</p>}
        {!loading && rows.length === 0 && !error && <p className="admin-users-empty">مفيش حسابات مطابقة للبحث.</p>}
      </div>

      <Pagination page={page} pageSize={PAGE_SIZE} total={total} onChange={setPage} />

      {editing && (
        <UserEditModal
          user={editing}
          onClose={() => setEditing(null)}
          onSaved={(u) => {
            setRows((prev) => prev.map((r) => (r.id === u.id ? { ...r, ...u } : r)));
            setEditing(null);
          }}
        />
      )}
    </>
  );
}

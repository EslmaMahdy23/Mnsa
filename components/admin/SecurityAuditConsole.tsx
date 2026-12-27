"use client";

import { useState } from "react";
import "./security-audit.css";

type AuditCheck = {
  id: string;
  title: string;
  detail: string;
  status: "pass" | "warning" | "fail";
  result: string;
};

const PUBLIC_ROUTES = [
  { path: "/", title: "الرئيسية" },
  { path: "/login", title: "تسجيل الدخول" },
  { path: "/signup", title: "إنشاء الحساب" },
  { path: "/parent-access", title: "متابعة ولي الأمر" },
];

const ACCESS_PROBES = [
  { path: "/api/admin/staff", method: "POST", title: "منع إنشاء أو رفع دور إداري", detail: "محاولة بلا جلسة وببيانات فارغة" },
  { path: "/api/teacher/graders", method: "POST", title: "منع إنشاء مساعد مدرس بلا صلاحية", detail: "محاولة بلا جلسة وببيانات فارغة" },
  { path: "/api/teacher/exams/00000000-0000-0000-0000-000000000000/certificate-template", method: "PATCH", title: "منع تعديل إعدادات امتحان بلا صلاحية", detail: "معرّف تجريبي وطلب بلا جلسة" },
  { path: "/api/teacher/exams/00000000-0000-0000-0000-000000000000/certificates", method: "POST", title: "منع إصدار شهادات بلا صلاحية", detail: "معرّف تجريبي وبيانات فارغة" },
];

const SECURITY_HEADERS = [
  { name: "x-content-type-options", expected: "nosniff", title: "منع تخمين نوع الملفات" },
  { name: "referrer-policy", expected: "present", title: "سياسة بيانات الإحالة" },
  { name: "x-frame-options", expected: "present", title: "منع تضمين الصفحات بإطار خارجي" },
  { name: "strict-transport-security", expected: "https", title: "فرض الاتصال المشفر HTTPS" },
];

export default function SecurityAuditConsole() {
  const [checks, setChecks] = useState<AuditCheck[]>([]);
  const [running, setRunning] = useState(false);
  const [error, setError] = useState("");
  const [checkedAt, setCheckedAt] = useState<string | null>(null);

  async function runAudit() {
    if (running) return;
    setRunning(true);
    setError("");
    setChecks([]);
    const results: AuditCheck[] = [];
    let homeHeaders: Headers | null = null;

    for (const route of PUBLIC_ROUTES) {
      try {
        const response = await fetch(route.path, {
          method: "GET",
          cache: "no-store",
          credentials: "same-origin",
          redirect: "manual",
          signal: AbortSignal.timeout(10000),
        });
        await response.body?.cancel();
        if (route.path === "/") homeHeaders = response.headers;
        results.push({
          id: `route-${route.path}`,
          title: route.title,
          detail: `GET ${route.path}`,
          status: response.status === 200 ? "pass" : response.status >= 500 ? "fail" : "warning",
          result: `HTTP ${response.status}`,
        });
      } catch {
        results.push({
          id: `route-${route.path}`,
          title: route.title,
          detail: `GET ${route.path}`,
          status: "fail",
          result: "تعذر الاتصال",
        });
      }
    }

    try {
      const response = await fetch("/api/teacher/certificates", {
        method: "GET",
        cache: "no-store",
        credentials: "omit",
        redirect: "manual",
        signal: AbortSignal.timeout(10000),
      });
      await response.body?.cancel();
      const protectedStatus = response.status === 401 || response.status === 403;
      results.push({
        id: "protected-route",
        title: "حماية مسار المدرس",
        detail: "طلب بلا جلسة دخول إلى API الشهادات",
        status: protectedStatus ? "pass" : response.ok ? "fail" : "warning",
        result: protectedStatus ? `محمي · HTTP ${response.status}` : `HTTP ${response.status}`,
      });
    } catch {
      results.push({ id: "protected-route", title: "حماية مسار المدرس", detail: "طلب بلا جلسة دخول إلى API الشهادات", status: "fail", result: "تعذر الاتصال" });
    }

    for (const probe of ACCESS_PROBES) {
      try {
        const response = await fetch(probe.path, {
          method: probe.method,
          cache: "no-store",
          credentials: "omit",
          redirect: "manual",
          headers: { "content-type": "application/json" },
          body: "{}",
          signal: AbortSignal.timeout(10000),
        });
        await response.body?.cancel();
        const denied = response.status === 401 || response.status === 403;
        results.push({
          id: `access-${probe.path}`,
          title: probe.title,
          detail: `${probe.method} · ${probe.detail}`,
          status: denied ? "pass" : response.ok ? "fail" : "warning",
          result: denied ? `مرفوض كما ينبغي · HTTP ${response.status}` : `HTTP ${response.status} · راجع المسار`,
        });
      } catch {
        results.push({ id: `access-${probe.path}`, title: probe.title, detail: `${probe.method} · ${probe.detail}`, status: "fail", result: "تعذر الاتصال" });
      }
    }

    for (const header of SECURITY_HEADERS) {
      const value = homeHeaders?.get(header.name) ?? "";
      const passes = header.expected === "nosniff"
        ? value.toLowerCase() === "nosniff"
        : header.expected === "https"
          ? window.location.protocol !== "https:" || Boolean(value)
          : Boolean(value);
      results.push({
        id: `header-${header.name}`,
        title: header.title,
        detail: header.name,
        status: passes ? "pass" : "warning",
        result: value || (header.expected === "https" && window.location.protocol !== "https:" ? "غير مطبق على اتصال HTTP" : "غير موجود"),
      });
    }

    setChecks(results);
    setCheckedAt(new Date().toISOString());
    setRunning(false);
    if (!results.length) setError("لم يكتمل الفحص. أعد المحاولة.");
  }

  const passCount = checks.filter((check) => check.status === "pass").length;
  const warningCount = checks.filter((check) => check.status === "warning").length;
  const failCount = checks.filter((check) => check.status === "fail").length;

  return <main className="security-audit-page" dir="rtl">
    <section className="security-audit-hero">
      <div className="security-audit-hero-copy">
        <span><i className="fa-solid fa-shield-halved" /> أدوات الإدارة</span>
        <h1>الفحص الأمني</h1>
        <p>اختبر استجابة الصفحات وترويسات الحماية الأساسية، وتأكد أن مسارات المدرسين لا تُفتح بدون تسجيل دخول.</p>
      </div>
      <button type="button" className="security-audit-run" onClick={() => void runAudit()} disabled={running}>
        <i className={`fa-solid ${running ? "fa-circle-notch fa-spin" : "fa-play"}`} />
        {running ? "الفحص شغال..." : "ابدأ الفحص"}
      </button>
      <div className="security-audit-safe-note"><i className="fa-solid fa-lock" /> الفحص يرسل طلبات قراءة وطلبات مرفوضة بدون جلسة؛ ولا ينفّذ أي تغيير على الحسابات أو الكورسات.</div>
    </section>

    {error && <p className="security-audit-error" role="alert">{error}</p>}

    <section className="security-audit-summary" aria-label="ملخص نتائج الفحص">
      <Summary tone="green" label="اجتاز" value={passCount} icon="fa-circle-check" />
      <Summary tone="amber" label="يحتاج مراجعة" value={warningCount} icon="fa-triangle-exclamation" />
      <Summary tone="red" label="تعذر أو فشل" value={failCount} icon="fa-circle-xmark" />
    </section>

    <section className="security-audit-results" aria-live="polite">
      <header><div><span>نتائج مباشرة</span><h2>فحوصات الموقع</h2></div>{checkedAt && <time dateTime={checkedAt}>آخر فحص: {new Intl.DateTimeFormat("ar-EG", { dateStyle: "medium", timeStyle: "short" }).format(new Date(checkedAt))}</time>}</header>
      {!checks.length ? <div className="security-audit-empty"><i className="fa-solid fa-clipboard-check" /><b>ابدأ الفحص لعرض حالة الموقع</b><p>الفحص يقرأ صفحات عامة ويتحقق من أن API المدرس يرفض الزائر غير المسجل.</p></div> : <div className="security-audit-check-list">{checks.map((check) => <article className={`security-audit-check is-${check.status}`} key={check.id}>
        <span className="security-audit-check-icon"><i className={`fa-solid ${check.status === "pass" ? "fa-check" : check.status === "warning" ? "fa-exclamation" : "fa-xmark"}`} /></span>
        <span className="security-audit-check-copy"><b>{check.title}</b><small>{check.detail}</small></span>
        <strong>{check.result}</strong>
      </article>)}</div>}
      <aside className="security-audit-staging-note"><i className="fa-solid fa-database" /><span><b>اختبار صلاحيات السعر والدور على نسخة تجريبية</b><small>السكربت يحاكي طالبًا ويحاول تغيير سعر كورس منشور وترقية دوره إلى أدمن، ثم ينفّذ ROLLBACK. شغّله في مشروع Supabase التجريبي؛ لا تشغّله على قاعدة الإنتاج.</small><a className="security-audit-sql-link" href="/security-authorization-probe.sql" download="security-authorization-probe.sql"><i className="fa-solid fa-download" /> تنزيل سكربت فحص RLS</a></span></aside>
    </section>
    <p className="security-audit-disclaimer"><i className="fa-solid fa-circle-info" /> الفحص يراجع هذه المؤشرات فقط، ولا يغني عن مراجعة صلاحيات قاعدة البيانات أو اختبار اختراق احترافي.</p>
  </main>;
}

function Summary({ tone, label, value, icon }: { tone: string; label: string; value: number; icon: string }) {
  return <article className={`security-audit-kpi ${tone}`}><span><i className={`fa-solid ${icon}`} /></span><div><small>{label}</small><b>{value.toLocaleString("en-US")}</b></div></article>;
}

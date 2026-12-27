"use client";

import { useContext, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import "@/app/home.css";
import { MaintenanceAdminContext } from "@/components/MaintenanceAdminContext";
import { SiteLogo } from "@/components/SiteBrand";
import { supabase } from "@/lib/supabase";
import { getUserDashboardPath } from "@/lib/auth-return";

const links = [
  ["#subjects", "الكورسات", "fa-book-open"],
  ["#how", "طريقة الاستخدام", "fa-circle-play"],
  ["#teach", "درّس معنا", "fa-chalkboard-user"],
];

// الصفحات اللي الوضع الليلي شغّال فيها (الزرار بيظهر في الناف بار والتصميم الليلي بيتطبّق).
// بنضيف صفحة واحدة واحدة: ضيف مسارها هنا بعد ما تتأكد إن ستايلها فيه قواعد .eh.dark-mode.
export default function PublicSiteChrome({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const maintenanceAdmin = useContext(MaintenanceAdminContext);
  // الداشبورد ولوحة المدرّس (/teacher) لهم هيكلهم الخاص، مش ناف بار الموقع العام. (/teacher-signup صفحة عامة عادية)
  if (pathname.startsWith("/dashboard") || pathname === "/teacher" || pathname.startsWith("/teacher/") || pathname.startsWith("/certificates/")) return children;
  return <PublicSiteFrame pathname={pathname} maintenanceAdmin={maintenanceAdmin}>{children}</PublicSiteFrame>;
}

function PublicSiteFrame({ pathname, children, maintenanceAdmin }: { pathname: string; children: React.ReactNode; maintenanceAdmin: boolean }) {
  const isHome = pathname === "/";
  // All public routes share the homepage theme and its persistent toggle.
  const themeEnabled = true;
  const [dark, setDark] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [accountHref, setAccountHref] = useState<string | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    // بنقرا الاختيار المحفوظ مرة واحدة عند فتح الموقع (من أي صفحة)
    try { setDark(localStorage.getItem("eh_theme_index") === "dark"); } catch {}
  }, []);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 60);
    onScroll();
    window.addEventListener("scroll", onScroll);
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    let active = true;
    const updateAccount = async (userId: string | null) => {
      if (!userId) {
        if (active) { setAccountHref(null); setAuthReady(true); }
        return;
      }
      const href = await getUserDashboardPath(userId).catch(() => "/dashboard");
      if (active) { setAccountHref(href); setAuthReady(true); }
    };
    void supabase.auth.getSession().then(({ data }) => updateAccount(data.session?.user.id ?? null));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => {
      window.setTimeout(() => void updateAccount(session?.user.id ?? null), 0);
    });
    return () => { active = false; subscription.unsubscribe(); };
  }, []);

  useEffect(() => {
    if (!menuOpen) return;
    const onClick = (event: MouseEvent) => {
      const target = event.target as Node;
      if (!menuRef.current?.contains(target) && !buttonRef.current?.contains(target)) setMenuOpen(false);
    };
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [menuOpen]);

  function toggleDark() {
    const next = !dark;
    setDark(next);
    try { localStorage.setItem("eh_theme_index", next ? "dark" : "light"); } catch {}
  }

  const hrefFor = (anchor: string) => isHome ? anchor : `/${anchor}`;

  return (
    <div className={`eh${themeEnabled && dark && !maintenanceAdmin ? " dark-mode" : ""}${pathname.startsWith("/courses/") ? " public-course-shell" : ""}${maintenanceAdmin ? " maintenance-admin-view" : ""}`}>
      <nav className={`site-nav${scrolled ? " scrolled" : ""}`}>
        <Link href="/" className="nav-logo" onClick={() => setMenuOpen(false)}>
          <SiteLogo className="site-logo-nav" />
        </Link>
        <ul className="nav-links">
          {links.map(([href, label]) => <li key={href}><a href={hrefFor(href)}>{label}</a></li>)}
        </ul>
        <div className="nav-controls">
        <div className="nav-btns">
          {themeEnabled && !maintenanceAdmin && (
            <button type="button" className="dm-toggle" onClick={toggleDark} title="الوضع الليلي" aria-label="تبديل الوضع الليلي">
              <i className={dark ? "fa-solid fa-sun" : "fa-solid fa-moon"} />
            </button>
          )}
          {maintenanceAdmin ? (
            <>
              <Link href="/dashboard/admin" className="btn-ghost-nav">لوحة الإدارة</Link>
              <span className="admin-preview-badge"><i className="fa-solid fa-user-shield" /> وضع الأدمن</span>
            </>
          ) : (
            <>
              {authReady && accountHref && <Link href={accountHref} className="btn-ghost-nav">حسابي</Link>}<Link href="/login" className="btn-ghost-nav" style={{ display: accountHref ? "none" : undefined }}>تسجيل دخول</Link>
              <Link href="/signup" className="btn-cta-nav" style={{ display: accountHref ? "none" : undefined }}>ابدأ مجاناً ✦</Link>
            </>
          )}
        </div>
        <button ref={buttonRef} className={`hamburger-nav${menuOpen ? " open" : ""}`} onClick={() => setMenuOpen((open) => !open)} aria-label="القائمة" aria-expanded={menuOpen}>
          <span /><span /><span />
        </button>
        </div>
      </nav>
      <div ref={menuRef} className={`nav-mobile-menu${menuOpen ? " open" : ""}`} onClick={() => setMenuOpen(false)}>
        {links.map(([href, label, icon]) => <a href={hrefFor(href)} key={href}><i className={`fa-solid ${icon}`} /> {label}</a>)}
        <div className="menu-divider" />
        {maintenanceAdmin ? (
          <Link href="/dashboard/admin"><i className="fa-solid fa-user-shield" /> لوحة الإدارة</Link>
        ) : (
          <>
            {authReady && accountHref && <Link href={accountHref}><i className="fa-solid fa-user" /> حسابي</Link>}<Link href="/login" style={{ display: accountHref ? "none" : undefined }}><i className="fa-solid fa-right-to-bracket" /> تسجيل دخول</Link>
            <Link href="/signup" className="menu-cta" style={{ display: accountHref ? "none" : undefined }}><i className="fa-solid fa-rocket" /> ابدأ مجاناً ✦</Link>
          </>
        )}
      </div>
      {children}
    </div>
  );
}

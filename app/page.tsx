"use client";

import { Fragment, useContext, useEffect, useState, type CSSProperties } from "react";
import Link from "next/link";
import { SiteLogo } from "@/components/SiteBrand";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import { getUserDashboardPath } from "@/lib/auth-return";
import { MaintenanceAdminContext } from "@/components/MaintenanceAdminContext";
import { readCache, writeCache } from "@/lib/cache";
import {
  DEFAULT_HOME,
  fetchHomeRaw,
  fontCss,
  parseHomePage,
  parseMaintenance,
  safeHref,
  safeIcon,
  statValue,
  type AutoStats,
  type HomeData,
  type StatItem,
} from "@/lib/home-content";
import HomeCourses from "@/components/HomeCourses";
import HomeTeachers from "@/components/HomeTeachers";
import "./home-editor-overrides.css";

// كل النصوص جاية من الداتابيز (لوحة الأدمن > الصفحة الرئيسية)، وبتتعرض كنص عادي: React بيهرّب أي HTML.
// الروابط والصور والأيقونات بتعدّي على safeHref / safeImg / safeIcon قبل العرض.

function SmartLink({ href, className, children }: { href: string; className?: string; children: React.ReactNode }) {
  const h = safeHref(href);
  if (h.startsWith("/")) return <Link href={h} className={className}>{children}</Link>;
  const ext = /^https?:/i.test(h);
  return <a href={h} className={className} {...(ext ? { rel: "noopener noreferrer" } : {})}>{children}</a>;
}

// "fa-star" -> "fa-solid fa-star"، و"fab fa-x" بيفضل زي ما هو
function iconClass(v: string, fallback: string) {
  const s = safeIcon(v, fallback);
  return s.startsWith("fa-") && !s.includes(" ") ? `fa-solid ${s}` : s;
}

const fmtNum = (n: number) => n.toLocaleString("en-US");

function useStatsValue(auto: AutoStats | null) {
  return (it: StatItem) => statValue(it, auto);
}

async function prepareHomeFont(font: HomeData["content"]["font"]) {
  const css = fontCss(font);
  let el = document.getElementById("eh-custom-font") as HTMLStyleElement | null;
  if (!css) {
    el?.remove();
    return;
  }
  if (!el) {
    el = document.createElement("style");
    el.id = "eh-custom-font";
    document.head.appendChild(el);
  }
  el.textContent = css;

  if (!document.fonts?.load) return;
  // Keep the homepage splash visible until the uploaded font is ready.
  await Promise.race([
    document.fonts.load('900 16px "EHCustom"').catch(() => []),
    new Promise<void>((resolve) => window.setTimeout(resolve, 6000)),
  ]);
}

function homeFontKey(home: HomeData) {
  const font = home.content.font;
  return `${font.url}|${font.format}|${font.scope}`;
}

export default function Home() {
  const router = useRouter();
  const maintenanceAdmin = useContext(MaintenanceAdminContext);
  const [home, setHome] = useState<HomeData>(DEFAULT_HOME);
  const valueOf = useStatsValue(home.auto);

  // signed-in users go straight to the dashboard
  useEffect(() => {
    const isAdminPreview = new URLSearchParams(window.location.search).get("preview") === "admin";
    if (maintenanceAdmin || isAdminPreview) return;
    let cancelled = false;
    async function redirectSignedInUser() {
      const { data } = await supabase.auth.getSession();
      if (cancelled || !data.session) return;
      const destination = await getUserDashboardPath(data.session.user.id).catch(() => "/dashboard");
      if (!cancelled) router.replace(destination);
    }
    void redirectSignedInUser();
    return () => { cancelled = true; };
  }, [router, maintenanceAdmin]);

  // محتوى الصفحة: المحفوظ يظهر فوراً، والجديد من الداتابيز بيستبدله. لو حصل خطأ بنفضل على اللي معروض (الافتراضي أو المحفوظ)
  useEffect(() => {
    let cancelled = false;
    const cached = readCache<unknown>("public", "home-page", 5 * 60 * 1000);
    const cachedHome = cached ? parseHomePage(cached) : null;
    const cachedFontReady = cachedHome ? prepareHomeFont(cachedHome.content.font) : Promise.resolve();
    const remoteHome = fetchHomeRaw();
    void remoteHome.catch(() => undefined);

    if (cached) {
      void cachedFontReady.then(() => {
        if (cancelled) return;
        setHome(cachedHome!);
      });
    }
    const load = async () => {
      try {
        if (cachedHome) await cachedFontReady;
        const raw = await remoteHome;
        const nextHome = parseHomePage(raw);
        if (cancelled) return;
        if (homeFontKey(nextHome) !== (cachedHome ? homeFontKey(cachedHome) : "")) {
          await prepareHomeFont(nextHome.content.font);
        }
        if (cancelled) return;
        setHome(nextHome);
        writeCache("public", "home-page", raw);
      } catch (err) {
        console.error("home content load failed:", err);
        if (cancelled) return;
        if (!cachedHome) {
          const fallback = parseHomePage(null);
          await prepareHomeFont(fallback.content.font);
          if (cancelled) return;
          setHome(fallback);
        }
      } finally {
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  // الخط المخصّص بيتشال لما المستخدم يغادر الرئيسية.
  useEffect(() => () => { document.getElementById("eh-custom-font")?.remove(); }, []);

  // scroll reveal (بيتعاد كل ما المحتوى يتغيّر عشان العناصر الجديدة تتراقب)
  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => entries.forEach((e) => {
        if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); }
      }),
      { threshold: 0.1 }
    );
    document.querySelectorAll(".eh .rv:not(.in)").forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, [home]);

  const c = home.content;
  const hidden = (k: string) => home.layout.hidden.includes(k as never);
  const design = c.design;
  const designStyle = {
    "--eh-hero-height": `${design.heroHeight}px`,
    "--eh-hero-title-size": `${design.heroTitleSize}rem`,
    "--eh-section-title-size": `${design.sectionTitleSize}rem`,
    "--eh-section-spacing": `${design.sectionSpacing}px`,
    "--eh-page-width": `${design.pageWidth}px`,
    "--eh-card-radius": `${design.cardRadius}px`,
    "--eh-primary-color": design.primaryColor,
    "--eh-accent-color": design.accentColor,
  } as CSSProperties;

  const movable: Record<string, React.ReactNode> = {
    subjects: (
      <>
        {/* SUBJECTS — الكورسات المختارة بقت فوق بعد الهيرو على طول */}
        <section className="section-pad subjects-section" id="subjects">
          <div className="section-head home-courses-heading">
            <h2 className="sec-title vip-heading">
              {c.subjects.titlePre === "كورسات مميزة" && c.subjects.titleHighlight === "اخترناها ليك"
                ? <>اختار كورسك <span>اللي يوصلك لهدفك</span></>
                : <>{c.subjects.titlePre} <span>{c.subjects.titleHighlight}</span></>}
            </h2>
            <p className="sec-sub">{c.subjects.sub}</p>
          </div>
          <HomeCourses />
          <div className="subjects-cta-wrap">
            <SmartLink href={c.subjects.ctaHref} className="btn-all-courses">
              <div className="bac-icon"><i className="fa-solid fa-book-open" aria-hidden="true" /></div>
              <div className="bac-text-wrap">
                <span className="bac-main">{c.subjects.ctaMain}</span>
                <span className="bac-sub">{c.subjects.ctaSub}</span>
              </div>
              <i className="fas fa-arrow-left bac-arrow"></i>
            </SmartLink>
          </div>
        </section>
        <div className="divider-line"></div>
      </>
    ),

    teachers: <HomeTeachers content={c.teachers} />,

    features: (
      <section className="section-pad features-section" id="features">
        <div className="section-head">
          <div className="sec-tag">{c.features.tag}</div>
          <h2 className="sec-title vip-heading">{c.features.titlePre} <span>{c.features.titleHighlight}</span></h2>
          <p className="sec-sub">{c.features.sub}</p>
        </div>
        <div className="features-grid">
          {c.features.items.map((feature, i) => (
            <article className="feature-card rv" key={i} style={{ transitionDelay: `${i * 80}ms` }}>
              <span className="feature-icon"><i className={iconClass(feature.icon, "fa-star")} aria-hidden="true" /></span>
              <h3>{feature.title}</h3>
              <p>{feature.text}</p>
            </article>
          ))}
        </div>
      </section>
    ),

    how: (
      <section className="section-pad how-section" id="how">
        <div className="how-mesh"><span></span><span></span></div>
        <div className="section-head" style={{ position: "relative", zIndex: 1 }}>
          <div className="sec-tag" style={{ color: "rgba(255,255,255,.7)" }}>{c.how.tag}</div>
          <h2 className="sec-title vip-heading" style={{ color: "#fff" }}>{c.how.titlePre} <span>{c.how.titleHighlight}</span></h2>
          <p className="sec-sub" style={{ color: "rgba(255,255,255,.65)" }}>{c.how.sub}</p>
        </div>
        <div className="how-steps rv">
          {c.how.steps.map((s, i) => (
            <div className="how-step rv" key={i} style={{ transitionDelay: `${i * 120}ms` }}>
              <div className="step-circle"><span className="step-num">{i + 1}</span><i className={`step-icon ${iconClass(s.icon, "fa-star")}`} aria-hidden="true" /></div>
              <h4>{s.title}</h4>
              <p>{s.text}</p>
            </div>
          ))}
        </div>
      </section>
    ),

    stats: (
      <div className="stats-section">
        <div className="stats-inner">
          {c.stats.items.filter((s) => !(valueOf(s) === 98 && /[%٪]/.test(s.suffix))).map((s, i) => (
            <Fragment key={i}>
              {i > 0 && <div className="stat-sep"></div>}
              <div className="stat-block">
                <span className="stat-bigval">{s.prefix}<em>{fmtNum(valueOf(s))}</em>{s.suffix}</span>
                <div className="stat-desc">{s.label}</div>
              </div>
            </Fragment>
          ))}
        </div>
      </div>
    ),

    teach: (
      <section className="teach-section" id="teach">
        <div className="teach-inner">
          <div>
            <div className="teach-left-tag"><span></span>{c.teach.tag}<span></span></div>
            <h2 className="teach-left-head">{c.teach.headPre} <span>{c.teach.headHighlight}</span> {c.teach.headPost}</h2>
            <p className="teach-left-desc">{c.teach.desc}</p>
            <div className="teach-perks-grid">
              {c.teach.perks.map((p, i) => (
                <div className="teach-perk-card" key={i}>
                  <div className={`tpc-icon ic${(i % 4) + 1}`}>{p.emoji}</div>
                  <div><div className="tpc-title">{p.title}</div><div className="tpc-sub">{p.sub}</div></div>
                </div>
              ))}
            </div>
            <SmartLink href={c.teach.ctaHref} className="teach-cta-btn">
              <i className="fas fa-chalkboard-teacher"></i> {c.teach.ctaLabel}
              <i className="fas fa-arrow-left" style={{ opacity: 0.6, fontSize: ".8rem" }}></i>
            </SmartLink>
          </div>

          <div className="teach-right">
            <div className="teach-illustration-card" aria-hidden="true">
              <div className="teach-illustration-glow" />
              <div className="teach-illustration-orbit orbit-a" />
              <div className="teach-illustration-orbit orbit-b" />
              {/* unDraw Educator illustration, open source: https://undraw.co/illustration/educator_6dgp */}
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img className="teach-vector" src="/curious-teacher.svg" alt="" />
              <div className="teach-illustration-caption"><span className="teach-illustration-icon"><i className="fa-solid fa-chalkboard-user" /></span><div><b>مكانك بين مدرّسي EduHelp</b><small>قدّم محتوى مفيدًا ووصل شرحك لطلابك</small></div><i className="fa-solid fa-arrow-left" /></div>
            </div>
          </div>
        </div>
      </section>
    ),

    faq: (
      <section className="section-pad faq-section" id="faq">
        <div className="section-head">
          <div className="sec-tag">{c.faq.tag}</div>
          <h2 className="sec-title vip-heading">{c.faq.titlePre} <span>{c.faq.titleHighlight}</span></h2>
          <p className="sec-sub">{c.faq.sub}</p>
        </div>
        <div className="faq-list rv">
          {c.faq.items.map((f, i) => (
            <details className="faq-item" key={i}>
              <summary><span>{f.q}</span><i className="fa-solid fa-chevron-down" aria-hidden="true" /></summary>
              <p>{f.a}</p>
            </details>
          ))}
        </div>
      </section>
    ),
    parentFollow: (
      <section className="parent-follow-section" aria-labelledby="parent-follow-title" dir="rtl">
        <div className="parent-follow-orbit parent-follow-orbit-a" aria-hidden="true" />
        <div className="parent-follow-orbit parent-follow-orbit-b" aria-hidden="true" />
        <div className="parent-follow-copy">
          <span className="parent-follow-kicker"><i className="fa-solid fa-heart-pulse" /> {c.parentFollow.tag}</span>
          <h2 id="parent-follow-title">{c.parentFollow.titlePre} <span>{c.parentFollow.titleHighlight}</span></h2>
          <p>{c.parentFollow.desc}</p>
          <SmartLink href={c.parentFollow.ctaHref} className="parent-follow-cta">
            <i className="fa-solid fa-chart-line" /> {c.parentFollow.ctaLabel} <i className="fa-solid fa-arrow-left" aria-hidden="true" />
          </SmartLink>
          <small><i className="fa-solid fa-lock" /> {c.parentFollow.note}</small>
        </div>
        <div className="parent-follow-preview" aria-hidden="true">
          <header><span className="parent-follow-preview-icon"><i className="fa-solid fa-chart-pie" /></span><div><b>{c.parentFollow.previewTitle}</b><small>{c.parentFollow.previewSubtitle}</small></div><span className="parent-follow-live"><i /> {c.parentFollow.liveLabel}</span></header>
          <div className="parent-follow-visual">
            <div className="parent-follow-ring"><span><i className="fa-solid fa-graduation-cap" /></span></div>
            <div className="parent-follow-chart"><div className="parent-follow-chart-head"><b>{c.parentFollow.chartTitle}</b><i className="fa-solid fa-arrow-trend-up" /></div><div className="parent-follow-bars"><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /><i /></div><div className="parent-follow-chart-foot"><span /><span /><span /></div></div>
          </div>
          <div className="parent-follow-preview-footer"><span><i className="fa-solid fa-circle-check" /> {c.parentFollow.footerLabel}</span><span className="parent-follow-footer-dots"><i /><i /><i /></span></div>
        </div>
      </section>
    ),
  };

  return (
    <div className="eh-home-content" style={designStyle}>
      {/* HERO */}
      {!hidden("hero") && <section className="hero" id="hero">
        <div className="hero-mesh"><span></span><span></span><span></span></div>
        <div className="hero-grid"></div>
        <div className="hero-inner">
          <div>
            <h1>
              {c.hero.titlePre} <span className="h1-glow">{c.hero.titleGlow}</span>
              <span className="h1-accent">{c.hero.titleAccent}</span>
            </h1>
            <p className="hero-desc">{c.hero.desc}</p>
            <div className="hero-actions">
              <SmartLink href={c.hero.primaryHref} className="btn-hero-main"><i className="fas fa-rocket"></i> {c.hero.primaryLabel}</SmartLink>
              <SmartLink href={c.hero.secondaryHref} className="btn-hero-sec"><i className="fas fa-play-circle"></i> {c.hero.secondaryLabel}</SmartLink>
            </div>
            <div className="hero-stats">
              {c.hero.stats.map((s, i) => (
                <div key={i}>
                  <span className="hs-val">{s.prefix}<em>{fmtNum(valueOf(s))}</em>{s.suffix}</span>
                  <div className="hs-lbl">{s.label}</div>
                </div>
              ))}
            </div>
          </div>

          <div className="hero-right">
            <div className="hero-image-frame">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/brain-organ.svg" alt="رسم توضيحي لدماغ" />
            </div>
            <span className="hero-orbit hero-orbit-one" aria-hidden="true" />
            <span className="hero-orbit hero-orbit-two" aria-hidden="true" />
          </div>
        </div>
      </section>}

      {/* MARQUEE */}
      {!hidden("marquee") && c.marquee.items.length > 0 && (
        <div className="marquee-wrap" aria-hidden="true">
          <div className="marquee-track">
            {[...c.marquee.items, ...c.marquee.items, ...c.marquee.items, ...c.marquee.items].map((m, i) => (
              <div className="marquee-item" key={i}>{m.text} <span className="marquee-sep">✦</span></div>
            ))}
          </div>
        </div>
      )}

      {/* الأقسام المتحرّكة: الترتيب والإخفاء من لوحة الأدمن */}
      {home.layout.order.filter((k) => !hidden(k)).map((k) => (
        <Fragment key={k}>{movable[k]}</Fragment>
      ))}

      {/* CTA */}
      {!hidden("cta") && (
        <section className="cta-section" id="cta">
          <div className="cta-glow"></div>
          <div className="cta-inner">
            <div className="cta-eyebrow"><i className="fas fa-rocket"></i> {c.cta.eyebrow}</div>
            <h2 className="vip-heading-cta">{c.cta.titlePre} <span>{c.cta.titleHighlight}</span></h2>
            <p>{c.cta.desc}</p>
            <div className="cta-btns">
              <SmartLink href={c.cta.primaryHref} className="btn-cta-main"><i className="fas fa-user-plus"></i> {c.cta.primaryLabel}</SmartLink>
              <SmartLink href={c.cta.secondaryHref} className="btn-cta-sec"><i className="fas fa-sign-in-alt"></i> {c.cta.secondaryLabel}</SmartLink>
            </div>
          </div>
        </section>
      )}

      {/* New scrolling story section: kept separate so the existing homepage sections remain untouched. */}
      <section className="experience-section" aria-labelledby="experience-title" dir="rtl">
        <div className="experience-orbit experience-orbit-one" aria-hidden="true" />
        <div className="experience-orbit experience-orbit-two" aria-hidden="true" />
        <div className="experience-inner">
          <header className="experience-heading rv">
            <span className="experience-kicker"><i className="fa-solid fa-sparkles" aria-hidden="true" /> رحلتك مع EduHelp</span>
            <h2 id="experience-title">مش مجرد منصة، دي <span>خبرة سنين</span> بتعلّمك صح</h2>
            <p>من أول درس لحد ما تشوف تقدمك بنفسك، كل خطوة في مكان واحد.</p>
          </header>
          <div className="experience-cards">
            <article className="experience-card rv">
              <span className="experience-index">01</span>
              <span className="experience-icon"><i className="fa-solid fa-book-open" aria-hidden="true" /></span>
              <h3>ابدأ من شرح مرتب</h3>
              <p>دروس الكورس متقسمة وواضحة، عشان تعرف تبدأ منين وتكمل إزاي.</p>
              <span className="experience-chip">درس ورا درس</span>
            </article>
            <article className="experience-card rv">
              <span className="experience-index">02</span>
              <span className="experience-icon"><i className="fa-solid fa-pen-to-square" aria-hidden="true" /></span>
              <h3>طبّق اللي اتعلمته</h3>
              <p>حل واجبات وامتحانات مرتبطة بدروسك، واعرف نتيجتك بعد كل محاولة.</p>
              <span className="experience-chip">تدريب ونتيجة</span>
            </article>
            <article className="experience-card rv">
              <span className="experience-index">03</span>
              <span className="experience-icon"><i className="fa-solid fa-chart-line" aria-hidden="true" /></span>
              <h3>شوف تقدمك بوضوح</h3>
              <p>ارجع لإنجاز دروسك ونتائجك، وحدد الخطوة الجاية في مذاكرتك.</p>
              <span className="experience-chip">تقدم خطوة بخطوة</span>
            </article>
          </div>
        </div>
      </section>

      {/* FOOTER */}
      {!hidden("footer") && <footer>
        <div className="footer-grid">
          <div>
            <div className="footer-logo-wrap">
              <SiteLogo className="site-logo-footer" />
            </div>
            <p className="footer-desc">{c.footer.desc}</p>
            <div className="socials">
              {c.footer.socials.map((s, i) => {
                const h = safeHref(s.href);
                const ext = /^https?:/i.test(h);
                return (
                  <a key={i} href={h} className="social-btn" aria-label={s.label} {...(ext ? { target: "_blank", rel: "noopener noreferrer" } : {})}>
                    <i className={safeIcon(s.icon, "fa-solid fa-link")}></i>
                  </a>
                );
              })}
            </div>
          </div>
          {c.footer.columns.map((col, i) => (
            <div className="footer-col" key={i}>
              <h5>{col.heading}</h5>
              <ul>
                {col.links.map((l, j) => (
                  <Fragment key={j}>
                    <li><SmartLink href={l.href}>{l.label}</SmartLink></li>
                    {l.href === "#how" && <li><SmartLink href="/parent-access">متابعة ولي أمر</SmartLink></li>}
                  </Fragment>
                ))}
              </ul>
            </div>
          ))}
        </div>
        <div className="footer-bottom">
          <p>{c.footer.bottom}</p>
        </div>
      </footer>}
    </div>
  );
}

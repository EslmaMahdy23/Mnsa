"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";
import { notifySiteLogoChanged, type SiteLogos } from "@/components/SiteBrand";

const MAX_SIZE = 2 * 1024 * 1024;
const EMPTY_LOGOS: SiteLogos = { light: "", dark: "" };
type LogoVariant = "light" | "dark";

export default function SiteLogoManager() {
  const [logos, setLogos] = useState<SiteLogos>(EMPTY_LOGOS);
  const [busy, setBusy] = useState<LogoVariant | "load" | null>("load");
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    supabase.rpc("get_site_logos").then(({ data, error: loadError }) => {
      if (!active) return;
      if (loadError) setError("شغّل ملف supabase/94_site_logos.sql في Supabase أولاً.");
      else if (data && typeof data === "object") {
        const value = data as Record<string, unknown>;
        setLogos({ light: typeof value.light === "string" ? value.light : "", dark: typeof value.dark === "string" ? value.dark : "" });
      }
      setBusy(null);
    });
    return () => { active = false; };
  }, []);

  async function saveVariant(variant: LogoVariant, file?: File) {
    setMessage(""); setError("");
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) return setError("ارفع صورة PNG أو JPG أو WebP.");
    if (file.size > MAX_SIZE) return setError("حجم الصورة لازم يكون أقل من 2 ميجابايت.");
    setBusy(variant);
    try {
      const ext = file.type === "image/jpeg" ? "jpg" : file.type === "image/webp" ? "webp" : "png";
      const path = `site-logo/${variant}/${crypto.randomUUID()}.${ext}`;
      const { error: uploadError } = await supabase.storage.from("home-media").upload(path, file, {
        cacheControl: "31536000", contentType: file.type, upsert: false,
      });
      if (uploadError) throw uploadError;
      const url = supabase.storage.from("home-media").getPublicUrl(path).data.publicUrl;
      const next = { ...logos, [variant]: url };
      const { error: saveError } = await supabase.rpc("admin_save_site_logos", { p_light: next.light, p_dark: next.dark });
      if (saveError) throw saveError;
      setLogos(next);
      notifySiteLogoChanged(next);
      setMessage(variant === "light" ? "تم تحديث شعار الخلفيات الفاتحة." : "تم تحديث شعار الخلفيات الغامقة.");
    } catch (cause) {
      console.error("site logo update failed:", cause);
      setError("مقدرناش نحفظ الشعار. اتأكد إن ملف 94_site_logos.sql اتشغّل وإنك داخل بحساب أدمن.");
    } finally { setBusy(null); }
  }

  async function removeVariant(variant: LogoVariant) {
    setMessage(""); setError(""); setBusy(variant);
    try {
      const next = { ...logos, [variant]: "" };
      const { error: saveError } = await supabase.rpc("admin_save_site_logos", { p_light: next.light, p_dark: next.dark });
      if (saveError) throw saveError;
      setLogos(next);
      notifySiteLogoChanged(next);
      setMessage(variant === "light" ? "تمت إزالة شعار الخلفيات الفاتحة." : "تمت إزالة شعار الخلفيات الغامقة.");
    } catch (cause) {
      console.error("site logo removal failed:", cause);
      setError("مقدرناش نحذف الشعار. اتأكد إن ملف 94_site_logos.sql اتشغّل.");
    } finally { setBusy(null); }
  }

  const picker = (variant: LogoVariant, title: string, hint: string) => <div className={`site-logo-preview${variant === "dark" ? " dark" : ""}`} key={variant}>
    <b>{title}</b>
    {logos[variant] ? <img src={logos[variant]} alt={`معاينة ${title}`} width={300} height={90} /> : <strong className="site-logo-preview-fallback">Edu<span>Help</span></strong>}
    <small>{hint}</small>
    <div className="site-logo-actions">
      <label className="btn btn-sm" aria-disabled={busy !== null}>
        <i className={`fa-solid ${busy === variant ? "fa-spinner fa-spin" : "fa-upload"}`} /> {busy === variant ? "جاري الحفظ..." : logos[variant] ? "تغيير الشعار" : "رفع الشعار"}
        <input type="file" accept="image/png,image/jpeg,image/webp" disabled={busy !== null} onChange={(event) => { const file = event.target.files?.[0]; event.target.value = ""; void saveVariant(variant, file); }} />
      </label>
      {logos[variant] && <button className="btn btn-outline btn-sm" type="button" disabled={busy !== null} onClick={() => void removeVariant(variant)}>إزالة</button>}
    </div>
  </div>;

  return <section className="card site-logo-manager" dir="rtl">
    <span className="site-logo-manager-icon"><i className="fa-solid fa-images" /></span>
    <div className="site-logo-manager-main">
      <h2>شعار الموقع</h2>
      <p>ارفع نسخة للخلفيات الفاتحة ونسخة للخلفيات الغامقة. كل صفحة هتعرض النسخة المناسبة تلقائيًا، من غير خلفية بيضاء مضافة حول الشعار.</p>
      <div className="site-logo-guidance"><i className="fa-solid fa-wand-magic-sparkles" /> المقاس المقترح لكل نسخة: <bdi dir="ltr">1200 × 360 px</bdi> — PNG شفاف أو WebP، بحد أقصى 2MB. للفاتح استخدم كتابة غامقة، وللداكن كتابة فاتحة.</div>
      <div className="site-logo-previews" aria-label="معاينة الشعار على الخلفيات المختلفة">
        {picker("light", "خلفية فاتحة", "للصفحة الرئيسية والصفحات البيضاء")}
        {picker("dark", "خلفية غامقة", "للوحات المدرس والطالب والوضع الليلي")}
      </div>
      {busy === "load" && <p className="hint">جاري تحميل إعدادات الشعار...</p>}
      {error && <p className="msg-error" role="alert">{error}</p>}{message && <p className="msg-ok" role="status">{message}</p>}
    </div>
  </section>;
}

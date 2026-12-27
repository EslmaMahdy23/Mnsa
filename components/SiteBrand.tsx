"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { supabase } from "@/lib/supabase";

const CACHE_KEY = "eduhelp:site-logos:v2";
const BRAND_EVENT = "eduhelp:site-logo-updated";
export type SiteLogos = { light: string; dark: string };
const EMPTY_LOGOS: SiteLogos = { light: "", dark: "" };
const BrandContext = createContext<SiteLogos>(EMPTY_LOGOS);
let request: Promise<SiteLogos> | null = null;

function parseLogos(value: unknown): SiteLogos {
  if (!value || typeof value !== "object") return EMPTY_LOGOS;
  const record = value as Record<string, unknown>;
  return { light: validLogo(record.light), dark: validLogo(record.dark) };
}

function validLogo(value: unknown): string {
  if (typeof value !== "string") return "";
  const url = value.trim();
  if (!url || url.length > 2000 || !/^https:\/\//i.test(url)) return "";
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  return base && url.startsWith(`${base}/storage/v1/object/public/home-media/`) ? url : "";
}

export function SiteBrandProvider({ children }: { children: React.ReactNode }) {
  const [logos, setLogos] = useState<SiteLogos>(EMPTY_LOGOS);

  useEffect(() => {
    try {
      const cached = localStorage.getItem(CACHE_KEY);
      if (cached) setLogos(parseLogos(JSON.parse(cached)));
    } catch {}
    const onUpdate = (event: Event) => {
      const next = parseLogos((event as CustomEvent<SiteLogos>).detail);
      setLogos(next);
      try { (next.light || next.dark) ? localStorage.setItem(CACHE_KEY, JSON.stringify(next)) : localStorage.removeItem(CACHE_KEY); } catch {}
    };
    window.addEventListener(BRAND_EVENT, onUpdate);

    let cancelled = false;
    request ??= Promise.resolve(supabase.rpc("get_site_logos")).then(({ data, error }) => {
      if (error) throw error;
      return parseLogos(data);
    }).catch((error) => {
      console.warn("Site logo could not be loaded:", error);
      return EMPTY_LOGOS;
    }).finally(() => { request = null; });
    request.then((next) => {
      if (cancelled) return;
      setLogos(next);
      try { (next.light || next.dark) ? localStorage.setItem(CACHE_KEY, JSON.stringify(next)) : localStorage.removeItem(CACHE_KEY); } catch {}
    });

    return () => {
      cancelled = true;
      window.removeEventListener(BRAND_EVENT, onUpdate);
    };
  }, []);

  return <BrandContext.Provider value={logos}>{children}</BrandContext.Provider>;
}

export function SiteLogo({ className = "", compact = false }: { className?: string; compact?: boolean }) {
  const logos = useContext(BrandContext);
  const variants = new Set(className.split(/\s+/));
  const sharedClass = `${compact ? " compact" : ""}${className ? ` ${className}` : ""}`;
  if (logos.light || logos.dark) return <>
    {/* Both transparent variants occupy the same reserved dimensions; CSS selects by the nearest surface theme. */}
    {/* eslint-disable-next-line @next/next/no-img-element */}
    {(logos.light || logos.dark) && <img className={`site-logo-image site-logo-light${sharedClass}`} src={logos.light || logos.dark} alt="EduHelp" width={compact ? 44 : 240} height={compact ? 44 : 72} decoding="async" />}
    {/* eslint-disable-next-line @next/next/no-img-element */}
    {(logos.dark || logos.light) && <img className={`site-logo-image site-logo-dark${sharedClass}`} src={logos.dark || logos.light} alt="EduHelp" width={compact ? 44 : 240} height={compact ? 44 : 72} decoding="async" />}
  </>;
  return <span className={`site-logo-fallback${sharedClass}`} aria-label="EduHelp">{compact ? "E" : variants.has("site-logo-nav") ? <><span className="nav-logo-icon">E</span><span className="nav-logo-text">Edu<span>Help</span></span></> : variants.has("site-logo-footer") ? <><span className="footer-logo-icon">E</span><span className="footer-logo-text">Edu<span>Help</span></span></> : variants.has("site-logo-auth") ? <><span>Edu<span>Help</span></span><i className="fa-solid fa-book-open-reader" /></> : variants.has("site-logo-maintenance") ? <><span className="mt-brand-icon">E</span><span className="mt-brand-name">Edu<span>Help</span></span></> : <>Edu<span>Help</span></>}</span>;
}

export function notifySiteLogoChanged(logos: SiteLogos) {
  if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(BRAND_EVENT, { detail: logos }));
}

"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { supabase } from "@/lib/supabase";
import "../../public-course.css";

type Preview = { kind: "video" | "file"; mode: "iframe" | "video"; title: string; url: string; download_url?: string };

export default function PublicLessonPreviewPage() {
  const { id, lessonId } = useParams<{ id: string; lessonId: string }>();
  const router = useRouter();
  const [preview, setPreview] = useState<Preview | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const destination = `/courses/${id}/preview/${lessonId}`;
      const { data } = await supabase.auth.getSession();
      if (cancelled) return;
      if (!data.session) {
        router.replace(`/login?next=${encodeURIComponent(destination)}`);
        return;
      }
      try {
        const response = await fetch(`/api/public/lessons/${encodeURIComponent(lessonId)}/preview`, { cache: "no-store" });
        const payload = await response.json() as Preview | { error?: string };
        if (!response.ok || !("url" in payload) || !payload.url) throw new Error("المعاينة غير متاحة. تأكد أن المدرس اختار هذا الدرس كمعاينة مجانية.");
        if (!cancelled) setPreview(payload);
      } catch (cause) {
        if (!cancelled) setError(cause instanceof Error ? cause.message : "تعذر فتح المعاينة المجانية.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void load();
    return () => { cancelled = true; };
  }, [id, lessonId, router]);

  return <main className="public-preview-page">
    <header className="public-preview-page-head">
      <Link href={`/courses/${id}`}><i className="fa-solid fa-arrow-right" /> العودة للكورس</Link>
      <span><i className="fa-solid fa-circle-play" /> معاينة مجانية</span>
    </header>
    <section className="public-preview-page-card">
      <div className="public-preview-page-title">
        <span>جرّب درسًا من الكورس قبل الاشتراك</span>
        <h1>{preview?.title ?? (loading ? "بنجهز الدرس..." : "معاينة الدرس")}</h1>
      </div>
      {loading ? <div className="public-preview-page-state"><i className="fa-solid fa-circle-notch fa-spin" /> جارٍ تحميل المعاينة</div> : error ? <div className="public-preview-page-state is-error"><i className="fa-solid fa-circle-exclamation" /> {error}</div> : preview ? <>
        <div className="public-preview-page-player">
          {preview.mode === "video" ? <video src={preview.url} controls autoPlay playsInline /> : <iframe src={preview.url} title={preview.title} allow="autoplay; fullscreen; picture-in-picture" allowFullScreen />}
        </div>
        {preview.kind === "file" && preview.download_url && <a className="public-preview-download" href={preview.download_url} target="_blank" rel="noreferrer"><i className="fa-solid fa-download" /> تحميل الملف</a>}
      </> : null}
    </section>
  </main>;
}

import { createClient } from "@supabase/supabase-js";
import { createSign } from "node:crypto";
import { getMuxPlaybackId, toPlayable } from "@/lib/media";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function muxPreviewUrl(playbackId: string): string {
  const keyId = process.env.MUX_SIGNING_KEY_ID;
  const encodedPrivateKey = process.env.MUX_PRIVATE_KEY;
  if (!keyId || !encodedPrivateKey) return `https://player.mux.com/${playbackId}`;

  const decoded = Buffer.from(encodedPrivateKey, "base64").toString("utf8");
  const privateKey = decoded.includes("PRIVATE KEY") ? decoded : encodedPrivateKey.replace(/\\n/g, "\n");
  const now = Math.floor(Date.now() / 1000);
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT", kid: keyId })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({ sub: playbackId, aud: "v", exp: now + 60 * 60 })).toString("base64url");
  const unsigned = `${header}.${payload}`;
  const signer = createSign("RSA-SHA256");
  signer.update(unsigned);
  signer.end();
  return `https://player.mux.com/${playbackId}?playback-token=${unsigned}.${signer.sign(privateKey).toString("base64url")}`;
}

function sameOriginHttps(value: string): boolean {
  try { return new URL(value).protocol === "https:"; } catch { return false; }
}

export async function GET(_request: Request, { params }: { params: { id: string } }) {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !anonKey) return Response.json({ error: "preview unavailable" }, { status: 503 });

  const client = createClient(supabaseUrl, anonKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data, error } = await client.rpc("get_public_lesson_preview", { p_lesson: params.id });
  const lesson = data as { id: string; title: string; kind: "video" | "file"; video_url: string | null; file_url: string | null } | null;
  if (error || !lesson) return Response.json({ error: "preview unavailable" }, { status: 404 });

  if (lesson.kind === "video" && lesson.video_url) {
    const muxId = getMuxPlaybackId(lesson.video_url);
    if (muxId) return Response.json({ kind: "video", mode: "iframe", title: lesson.title, url: muxPreviewUrl(muxId) }, { headers: { "Cache-Control": "private, no-store" } });
    const playable = toPlayable(lesson.video_url);
    if (!playable || playable.type === "pdf") return Response.json({ error: "preview unavailable" }, { status: 404 });
    return Response.json({ kind: "video", mode: playable.type === "video" ? "video" : "iframe", title: lesson.title, url: playable.src }, { headers: { "Cache-Control": "private, no-store" } });
  }

  if (lesson.kind === "file" && lesson.file_url) {
    if (sameOriginHttps(lesson.file_url)) {
      return Response.json({ kind: "file", mode: "iframe", title: lesson.title, url: lesson.file_url, download_url: lesson.file_url }, { headers: { "Cache-Control": "private, no-store" } });
    }
    const storagePath = lesson.file_url.trim();
    if (!/^[0-9a-f-]+\/[0-9a-f-]+\.pdf$/i.test(storagePath)) return Response.json({ error: "preview unavailable" }, { status: 404 });
    const bucket = client.storage.from("course-pdfs");
    const [view, download] = await Promise.all([
      bucket.createSignedUrl(storagePath, 60 * 60),
      bucket.createSignedUrl(storagePath, 60 * 60, { download: `${lesson.title.replace(/[\\/:*?"<>|]/g, " ").trim() || "lesson"}.pdf` }),
    ]);
    if (view.error || download.error || !view.data?.signedUrl || !download.data?.signedUrl) {
      console.error("public lesson PDF preview signing failed:", view.error?.message ?? download.error?.message);
      return Response.json({ error: "preview unavailable" }, { status: 404 });
    }
    return Response.json({ kind: "file", mode: "iframe", title: lesson.title, url: view.data.signedUrl, download_url: download.data.signedUrl }, { headers: { "Cache-Control": "private, no-store" } });
  }

  return Response.json({ error: "preview unavailable" }, { status: 404 });
}

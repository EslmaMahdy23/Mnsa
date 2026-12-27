import { createClient } from "@supabase/supabase-js";

export const dynamic = "force-dynamic";

export async function GET(request: Request, { params }: { params: { id: string } }) {
  const bearer = request.headers.get("authorization")?.match(/^Bearer\s+(.+)$/i)?.[1];
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!bearer || !url || !anon) return Response.json({ error: "unauthorized" }, { status: 401 });

  const client = createClient(url, anon, {
    global: { headers: { Authorization: `Bearer ${bearer}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: auth, error: authError } = await client.auth.getUser(bearer);
  if (authError || !auth.user) return Response.json({ error: "unauthorized" }, { status: 401 });

  const { data: lesson, error } = await client.from("lessons").select("kind, file_url").eq("id", params.id).maybeSingle();
  if (error || !lesson || lesson.kind !== "file" || !lesson.file_url) {
    return Response.json({ error: "file unavailable" }, { status: 404 });
  }
  let storagePath = lesson.file_url.trim();
  if (/^https?:\/\//i.test(storagePath)) {
    try {
      const fileUrl = new URL(storagePath);
      const supabaseOrigin = new URL(url).origin;
      const match = fileUrl.origin === supabaseOrigin
        ? fileUrl.pathname.match(/\/storage\/v1\/object\/(?:sign|public|authenticated)\/course-pdfs\/(.+)$/i)
        : null;
      if (!match) return Response.json({ error: "file unavailable" }, { status: 404 });
      storagePath = decodeURIComponent(match[1]);
    } catch {
      return Response.json({ error: "file unavailable" }, { status: 404 });
    }
  }
  if (!/^[0-9a-f-]+\/[0-9a-f-]+\.pdf$/i.test(storagePath)) {
    return Response.json({ error: "file unavailable" }, { status: 404 });
  }
  const bucket = client.storage.from("course-pdfs");
  const [view, download] = await Promise.all([
    bucket.createSignedUrl(storagePath, 60 * 60 * 6),
    bucket.createSignedUrl(storagePath, 60 * 60 * 6, { download: "EduHelp-lesson.pdf" }),
  ]);
  if (view.error || download.error || !view.data?.signedUrl || !download.data?.signedUrl) {
    return Response.json({ error: "file unavailable" }, { status: 404 });
  }
  return Response.json({ url: view.data.signedUrl, downloadUrl: download.data.signedUrl }, { headers: { "Cache-Control": "private, no-store" } });
}

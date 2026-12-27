import { execFileSync } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const findings = [];
const add = (level, area, message) => findings.push({ level, area, message });
const sourceExtensions = new Set([".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".sql", ".json", ".css"]);
const scanRoots = ["app", "components", "lib", "supabase", "scripts"];
const ignoredDirectories = new Set(["node_modules", ".next", ".git", "dist", "build"]);

async function collectFiles(directory) {
  let entries;
  try { entries = await readdir(directory, { withFileTypes: true }); }
  catch { return []; }
  const files = [];
  for (const entry of entries) {
    if (entry.name.startsWith(".") || ignoredDirectories.has(entry.name)) continue;
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) files.push(...await collectFiles(fullPath));
    else if (sourceExtensions.has(path.extname(entry.name))) files.push(fullPath);
  }
  return files;
}

const files = [
  ...(await Promise.all(scanRoots.map((directory) => collectFiles(path.join(root, directory))))).flat(),
  path.join(root, "next.config.mjs"),
];
const contents = new Map();
for (const file of files) {
  try { contents.set(path.relative(root, file).replaceAll("\\", "/"), await readFile(file, "utf8")); }
  catch { /* unreadable files are skipped without printing their contents */ }
}

// Secret-shaped literals only; values are never included in the output.
const secretPatterns = [
  /\bsk-[A-Za-z0-9_-]{24,}/,
  /\bAIza[0-9A-Za-z_-]{30,}/,
  /\beyJ[A-Za-z0-9_-]{40,}\.eyJ[A-Za-z0-9_-]{20,}\.[A-Za-z0-9_-]{20,}/,
];
for (const [file, content] of contents) {
  const isClientCode = file.startsWith("components/") || /^app\/(?!api\/)/.test(file);
  if (isClientCode && /NEXT_PUBLIC_[A-Z0-9_]*(?:SERVICE_ROLE|SERVICE_KEY|SECRET|PRIVATE_KEY)/i.test(content)) {
    add("HIGH", file, "متغير بيئة حساس يحمل NEXT_PUBLIC_ داخل كود الواجهة وقد يُضمّن في ملفات المتصفح.");
  }
  if (secretPatterns.some((pattern) => pattern.test(content))) {
    add("HIGH", file, "ظهر نص يشبه مفتاحًا أو رمز وصول ثابتًا. راجع الملف من دون مشاركة قيمة السر.");
  }
  if (/dangerouslySetInnerHTML\s*=\s*\{\s*\{/.test(content)) {
    add("REVIEW", file, "يوجد إدراج HTML مباشر؛ تأكد أن المحتوى موثوق أو منظّف قبل عرضه.");
  }
}

// Unauthenticated routes can be intentional; report them for review instead of asserting a vulnerability.
for (const [file, content] of contents) {
  if (!/^app\/api\/.*\/route\.(ts|js)$/.test(file)) continue;
  const hasAuthCheck = /auth\.getUser|auth\.getSession|authorization|is_admin|\.role\s*!==?|requireUser|requireAdmin|verify.*token/i.test(content);
  if (!hasAuthCheck) add("REVIEW", file, "لم أجد فحص هوية واضحًا في فحص النص؛ تحقق يدويًا هل المسار عام عمدًا أم يحتاج صلاحيات.");
}

const nextConfig = contents.get("next.config.mjs") ?? "";
const headersConfigured = /async\s+headers\s*\(/.test(nextConfig);
if (!headersConfigured) add("MEDIUM", "next.config.mjs", "لا توجد Security Headers مضافة من إعدادات Next.js (مثل nosniff وReferrer-Policy وframe policy).");
else {
  for (const [header, label] of [["x-content-type-options", "X-Content-Type-Options"], ["referrer-policy", "Referrer-Policy"], ["x-frame-options", "X-Frame-Options"]]) {
    if (!nextConfig.toLowerCase().includes(header)) add("MEDIUM", "next.config.mjs", `لم أجد إعداد ${label}.`);
  }
}

try {
  const trackedFiles = execFileSync("git", ["ls-files"], { cwd: root, encoding: "utf8" });
  const trackedEnv = trackedFiles.split(/\r?\n/).filter((file) => /^\.env(?:\.(?:local|development|production|test|staging))?$/.test(path.basename(file))).join("\n");
  if (trackedEnv) add("HIGH", "Git", `ملف بيئة يبدو متعقبًا في Git: ${trackedEnv.split(/\r?\n/).join(", ")}.`);
} catch {
  add("REVIEW", "Git", "تعذر فحص الملفات المتعقبة في Git.");
}

const rawUrl = process.argv.find((arg) => arg.startsWith("--url="))?.slice("--url=".length) ?? "http://localhost:3000";
let target;
try { target = new URL(rawUrl); }
catch { console.error("عنوان غير صالح. استخدم --url=http://localhost:3000"); process.exit(2); }
if (!["http:", "https:"].includes(target.protocol)) {
  console.error("استخدم HTTP أو HTTPS فقط."); process.exit(2);
}
const localHosts = new Set(["localhost", "127.0.0.1", "::1"]);
if (!localHosts.has(target.hostname) && !process.argv.includes("--allow-public-target")) {
  console.error("الفحص الشبكي محصور بالموقع المحلي. للموقع المملوك لك أضف --allow-public-target بعد التأكد من موافقتك على فحصه.");
  process.exit(2);
}

const httpResults = [];
const safePaths = ["/", "/login", "/signup", "/parent-access", "/api/teacher/certificates"];
for (const route of safePaths) {
  try {
    const response = await fetch(new URL(route, target), {
      method: "GET",
      redirect: "manual",
      headers: { "user-agent": "EduHelp-Safe-Security-Audit/1.0" },
      signal: AbortSignal.timeout(10000),
    });
    await response.body?.cancel();
    const headers = response.headers;
    httpResults.push({ route, status: response.status, headers });
    if (response.status >= 500) add("HIGH", route, `المسار أعاد HTTP ${response.status} بطلب GET عادي.`);
    if (route === "/api/teacher/certificates" && ![401, 403].includes(response.status)) {
      add("REVIEW", route, `المسار المخصص للمدرس أعاد HTTP ${response.status} بدون تسجيل دخول؛ راجع نتيجة الحماية.`);
    }
    const cacheControl = headers.get("cache-control") ?? "";
    const sharedCacheEnabled = /s-maxage\s*=\s*(?!0\b)\d+/i.test(cacheControl)
      || /public/i.test(cacheControl) && /max-age\s*=\s*(?!0\b)\d+/i.test(cacheControl);
    if (route.startsWith("/api/") && sharedCacheEnabled) {
      add("MEDIUM", route, "المسار أعاد ترويسة تخزين عامة؛ تأكد أنه لا يخزن بيانات مستخدم.");
    }
    for (const [header, label] of [["x-content-type-options", "nosniff"], ["referrer-policy", "Referrer-Policy"], ["x-frame-options", "X-Frame-Options"]]) {
      if (!headers.has(header)) add("MEDIUM", route, `استجابة الصفحة لا تحتوي ${label}.`);
    }
    if (target.protocol === "https:" && !headers.has("strict-transport-security")) {
      add("MEDIUM", route, "استجابة HTTPS لا تحتوي Strict-Transport-Security.");
    }
  } catch (error) {
    add("INFO", route, `تعذر الاتصال؛ شغّل الموقع أو تحقق من العنوان (${error instanceof Error ? error.message : "network error"}).`);
    break;
  }
}

const order = { HIGH: 0, MEDIUM: 1, REVIEW: 2, INFO: 3 };
findings.sort((a, b) => order[a.level] - order[b.level]);
console.log("EduHelp — فحص أمني دفاعي غير تدميري");
console.log(`الملفات المفحوصة: ${contents.size} | طلبات GET الآمنة: ${httpResults.length} | الهدف: ${target.origin}`);
for (const result of httpResults) console.log(`GET ${result.route} → HTTP ${result.status}`);
if (!findings.length) console.log("لم تظهر مؤشرات في الفحوصات المحدودة.");
for (const finding of findings) console.log(`[${finding.level}] ${finding.area}: ${finding.message}`);
console.log("\nالفحص لا يجرّب كلمات مرور، ولا يرسل payloads هجومية، ولا يغيّر بيانات الموقع. راجع النتائج يدويًا قبل اعتبارها ثغرات مؤكدة.");
if (findings.some((finding) => finding.level === "HIGH")) process.exitCode = 1;

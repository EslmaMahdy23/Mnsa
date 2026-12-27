"use client";

import { useRef, useState } from "react";
import { parseExamQuestionText, type ExamQuestionImportResult } from "@/lib/exam-question-import";
import type { QuestionData } from "./ExamForm";

const TEMPLATE = `قالب استيراد أسئلة EduHelp
امسح سطور الإرشاد، واكتب كل سؤال في مجموعة تبدأ بكلمة "سؤال". احفظ الملف بصيغة Word .docx أو ملف نصي .txt.

سؤال 1: ما عاصمة مصر؟
أ) القاهرة
ب) الإسكندرية
ج) أسوان
د) الأقصر
الإجابة الصحيحة: أ
الدرجة: 1
الشرح: القاهرة هي عاصمة مصر.

سؤال 2: اشرح أهمية نهر النيل.
نوع السؤال: مقالي
الدرجة: 5

ملاحظات:
- اكتب اختيارًا واحدًا في كل سطر، وابدأه بحرف مثل أ) أو ب) أو ج) أو د).
- اكتب الإجابة الصحيحة بحرف الاختيار نفسه.
- الدرجة اختيارية، وقيمتها الافتراضية 1. والشرح اختياري.
- السؤال المقالي يحتاج نوع السؤال: مقالي، ودرجته اختيارية.
- اترك سطرًا فارغًا بين الأسئلة. الحد الأقصى 200 سؤال.
`;

export default function ExamQuestionImporter({ onImport }: { onImport: (questions: QuestionData[], replace: boolean) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [result, setResult] = useState<ExamQuestionImportResult | null>(null);
  const [fileName, setFileName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function readFile(file?: File) {
    if (!file) return;
    setError(""); setResult(null); setFileName(file.name);
    if (file.size > 10 * 1024 * 1024) { setError("الحد الأقصى لحجم الملف 10 ميجا."); return; }
    setBusy(true);
    try {
      let text: string;
      if (/\.docx$/i.test(file.name)) {
        const mammoth = await import("mammoth");
        const extracted = await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() });
        text = extracted.value;
      } else if (/\.txt$/i.test(file.name)) text = await file.text();
      else { setError("ارفع ملف Word بصيغة DOCX أو ملف نصي TXT. ملفات PDF مش مدعومة عشان ترتيب الاختيارات ممكن يتغير."); return; }
      const parsed = parseExamQuestionText(text);
      setResult(parsed);
      if (!parsed.questions.length && !parsed.errors.length) setError("ملقيناش أسئلة قابلة للاستيراد في الملف.");
    } catch (e) {
      console.error("exam question import failed", e);
      setError("معرفناش نقرأ الملف. جرّب تحفظه من Word بصيغة DOCX أو تنزّل القالب النصي وتستخدمه.");
    } finally {
      setBusy(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  }

  function downloadTemplate() {
    const blob = new Blob(["\ufeff", TEMPLATE], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url; anchor.download = "EduHelp-exam-questions-template.txt"; anchor.click();
    URL.revokeObjectURL(url);
  }

  const choices = result?.questions.filter((question) => question.question_type !== "essay").length ?? 0;
  const essays = result?.questions.length ? result.questions.length - choices : 0;

  return <section className="exam-importer" aria-label="استيراد أسئلة من ملف">
    <div className="exam-importer-head">
      <span className="exam-importer-icon"><i className="fa-solid fa-file-import" /></span>
      <div><b>استيراد الأسئلة من ملف</b><p>جهّز الأسئلة مرة واحدة، وراجعها قبل إضافتها للامتحان.</p></div>
    </div>
    <div className="exam-importer-actions">
      <button type="button" className="btn btn-outline" onClick={() => inputRef.current?.click()} disabled={busy}>
        <i className={`fa-solid ${busy ? "fa-spinner fa-spin" : "fa-folder-open"}`} /> {busy ? "بنقرأ الملف..." : "اختيار ملف Word أو TXT"}
      </button>
      <button type="button" className="exam-importer-template" onClick={downloadTemplate}><i className="fa-solid fa-download" /> تحميل القالب</button>
      <input ref={inputRef} type="file" accept=".docx,.txt,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain" hidden onChange={(event) => void readFile(event.target.files?.[0])} />
    </div>
    {error && <p className="exam-importer-error" role="alert">{error}</p>}
    {result && <div className="exam-importer-preview">
      <div className="exam-importer-summary"><b>{fileName}</b><span>{result.questions.length.toLocaleString("en-US")} سؤال صالح: {choices.toLocaleString("en-US")} اختيار من متعدد · {essays.toLocaleString("en-US")} مقالي</span></div>
      {result.questions.length > 0 && <ol className="exam-importer-sample">{result.questions.slice(0, 3).map((question, index) => <li key={`${question.body}-${index}`}>{question.body}</li>)}</ol>}
      {result.errors.length > 0 && <div className="exam-importer-warnings"><b>راجع التنسيق في {result.errors.length.toLocaleString("en-US")} سؤال:</b><ul>{result.errors.slice(0, 5).map((item) => <li key={item}>{item}</li>)}</ul>{result.errors.length > 5 && <small>وباقي الأخطاء مخفية للعرض.</small>}</div>}
      {result.questions.length > 0 && <div className="exam-importer-commit">
        <button type="button" className="btn" onClick={() => onImport(result.questions, false)}>أضف {result.questions.length.toLocaleString("en-US")} سؤال للأسئلة الحالية</button>
        <button type="button" className="btn btn-outline" onClick={() => onImport(result.questions, true)}>استبدل الأسئلة الحالية</button>
      </div>}
      {result.errors.length > 0 && <small className="exam-importer-note">الأسئلة ذات التنسيق غير المكتمل لن تُضاف. تقدر تصلح الملف وتختاره تاني.</small>}
    </div>}
    <details className="exam-importer-format"><summary>شكل القالب المطلوب</summary><pre>{TEMPLATE}</pre></details>
  </section>;
}

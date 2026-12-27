import type { QuestionData } from "@/components/admin/ExamForm";

export type ExamQuestionImportResult = {
  questions: QuestionData[];
  errors: string[];
};

const QUESTION_START = /^(?:سؤال|س|question|q)\s*\d+\s*[:：.)\-]?\s*/i;
const CHOICE_MARKER = /^\s*(أ|ا|إ|آ|ب|ت|ج|ح|د|ه|و|ز|A|B|C|D|E|F|[1-6])\s*[).:\-]\s*(.*)$/i;
const CHOICE_LABELS: Record<string, number> = {
  "أ": 0, "ا": 0, "إ": 0, "آ": 0, A: 0, "1": 0,
  "ب": 1, B: 1, "2": 1,
  "ج": 2, C: 2, "3": 2,
  "د": 3, D: 3, "4": 3,
  "ه": 4, E: 4, "5": 4,
  "و": 5, F: 5, "6": 5,
};

function answerIndex(value: string, options: string[]): number {
  const normalized = value.trim().replace(/[.)،,]$/, "").trim();
  const byLabel = CHOICE_LABELS[normalized.toUpperCase()] ?? CHOICE_LABELS[normalized];
  if (byLabel !== undefined && byLabel < options.length) return byLabel;
  return options.findIndex((option) => option.trim() === normalized);
}

function parseBlock(lines: string[], number: number): { question?: QuestionData; error?: string } {
  const body: string[] = [];
  const options: string[] = [];
  const explanation: string[] = [];
  let correct: string | null = null;
  let points = 1;
  let essay = false;
  let readingExplanation = false;

  for (const original of lines) {
    const line = original.trim();
    if (!line) continue;
    const questionLine = line.replace(QUESTION_START, "").replace(/^(?:نص السؤال|السؤال)\s*[:：]\s*/i, "").trim();
    const choice = questionLine.match(CHOICE_MARKER);
    if (choice) {
      readingExplanation = false;
      options.push(choice[2].trim());
      continue;
    }
    const answer = questionLine.match(/^(?:الإجابة(?:\s+الصحيحة)?|الاجابة(?:\s+الصحيحة)?|الإجابة الصحيحة|الصح)\s*[:：=\-]\s*(.+)$/i);
    if (answer) {
      readingExplanation = false;
      correct = answer[1].trim();
      continue;
    }
    const score = questionLine.match(/^(?:الدرجة|الدرجات|النقاط)\s*[:：=\-]\s*(\d+)\s*$/i);
    if (score) {
      readingExplanation = false;
      points = Number(score[1]);
      continue;
    }
    const type = questionLine.match(/^(?:نوع السؤال|النوع)\s*[:：=\-]\s*(.+)$/i);
    if (type) {
      readingExplanation = false;
      essay = /مقالي|essay/i.test(type[1]);
      continue;
    }
    const explanationStart = questionLine.match(/^(?:الشرح|التوضيح)\s*[:：=\-]?\s*(.*)$/i);
    if (explanationStart) {
      readingExplanation = true;
      if (explanationStart[1]) explanation.push(explanationStart[1].trim());
      continue;
    }
    if (readingExplanation) explanation.push(questionLine);
    else body.push(questionLine);
  }

  const cleanBody = body.join("\n").trim();
  const label = `السؤال ${number.toLocaleString("en-US")}`;
  if (!cleanBody) return { error: `${label}: نص السؤال غير موجود.` };
  if (essay) {
    if (!Number.isInteger(points) || points < 1 || points > 100) return { error: `${label}: الدرجة لازم تكون من 1 إلى 100.` };
    return { question: { question_type: "essay", body: cleanBody, options: [], correct_index: 0, points, explanation: "" } };
  }
  if (options.length < 2 || options.length > 6 || options.some((option) => !option)) {
    return { error: `${label}: سؤال الاختيار يحتاج من اختيارين إلى 6 اختيارات مكتملة.` };
  }
  if (!correct) return { error: `${label}: اكتب الإجابة الصحيحة باستخدام حرف الاختيار.` };
  const correctIndex = answerIndex(correct, options);
  if (correctIndex < 0 || correctIndex >= options.length) return { error: `${label}: الإجابة الصحيحة لا تطابق أي اختيار.` };
  if (!Number.isInteger(points) || points < 1 || points > 100) return { error: `${label}: الدرجة لازم تكون من 1 إلى 100.` };
  return { question: { question_type: "choice", body: cleanBody, options, correct_index: correctIndex, points, explanation: explanation.join("\n").trim() } };
}

export function parseExamQuestionText(source: string): ExamQuestionImportResult {
  const normalized = source.replace(/\r\n?/g, "\n").replace(/[\u00a0\u200f\u200e]/g, " ");
  const lines = normalized.split("\n");
  const starts = lines.reduce<number[]>((indices, line, index) => {
    if (QUESTION_START.test(line.trim())) indices.push(index);
    return indices;
  }, []);
  const blocks: string[][] = [];

  if (starts.length) {
    for (let i = 0; i < starts.length; i++) blocks.push(lines.slice(starts[i], starts[i + 1] ?? lines.length));
  } else {
    let current: string[] = [];
    for (const line of lines) {
      if (!line.trim()) {
        if (current.length) blocks.push(current);
        current = [];
      } else current.push(line);
    }
    if (current.length) blocks.push(current);
  }

  const questions: QuestionData[] = [];
  const errors: string[] = [];
  blocks.forEach((block, index) => {
    const parsed = parseBlock(block, index + 1);
    if (parsed.question) questions.push(parsed.question);
    else if (parsed.error) errors.push(parsed.error);
  });
  if (!blocks.length) errors.push("الملف فاضي أو مفيهوش أسئلة بالتنسيق المطلوب.");
  if (questions.length > 200) return { questions: [], errors: ["الحد الأقصى 200 سؤال في الامتحان الواحد."] };
  return { questions, errors };
}

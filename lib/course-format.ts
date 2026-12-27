export const COURSE_FORMATS = [
  { id: "all", label: "كل الكورسات" },
  { id: "comprehensive", label: "كورسات مجمعة" },
  { id: "monthly", label: "كورسات الشهور" },
  { id: "separate", label: "محاضرات منفصلة" },
] as const;

export type CourseFormat = Exclude<(typeof COURSE_FORMATS)[number]["id"], "all">;

export function courseFormatLabel(value: string | null | undefined): string {
  switch (value) {
    case "monthly": return "كورس شهري";
    case "separate": return "محاضرات منفصلة";
    default: return "كورس مجمع";
  }
}

export function isCourseFormat(value: string): value is CourseFormat {
  return value === "comprehensive" || value === "monthly" || value === "separate";
}

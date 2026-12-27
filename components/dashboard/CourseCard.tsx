"use client";

import Link from "next/link";
import { GRADES } from "@/lib/validation";
import { courseFormatLabel } from "@/lib/course-format";
import { LoadingButton } from "@/components/dashboard/LoadingState";
import CourseCover from "@/components/CourseCover";

export type Course = {
  id: string;
  title: string;
  description: string | null;
  subject?: string | null;
  cover_url: string | null;
  teacher_id: string;
  grade: number | null;
  price: number;
  is_challenge?: boolean;
  qualifying_percent?: number;
  qualifying_exam?: { title: string } | { title: string }[] | null;
  course_format?: string | null;
};

type Props = {
  course: Course;
  teacherName?: string;
  enrolled: boolean;
  busy: boolean;
  onEnroll: () => void;
};

export default function CourseCard({ course: c, teacherName, enrolled, busy, onEnroll }: Props) {
  const price = Number(c.price);
  const free = price === 0;
  const gradeLabel = GRADES.find((g) => g.value === c.grade)?.label;
  const qualifyingExamTitle = Array.isArray(c.qualifying_exam)
    ? c.qualifying_exam[0]?.title
    : c.qualifying_exam?.title;

  return (
    <article className="course-card course-listing-card">
      <div className="course-cover">
        <CourseCover src={c.cover_url} alt={c.title} placeholderClassName="course-ph" />
        <span className={`course-price ${free ? "free" : "paid"}`}>
          {free ? "مجاني" : `${price.toLocaleString("ar-EG-u-nu-latn")} جنيه`}
        </span>
        {c.is_challenge && <span className="course-challenge-badge"><i className="fa-solid fa-trophy" /> كورس تحدّي</span>}
      </div>

      <div className="course-body">
        <h3><span aria-hidden="true">💗</span> {c.title}</h3>
        <div className="course-details">
          <p className="course-meta"><i className="fa-solid fa-chalkboard-user" /> {teacherName ?? "مدرس الكورس"}</p>
          <p className="course-meta"><i className="fa-solid fa-graduation-cap" /> {gradeLabel ?? "كل السنوات"}</p>
        </div>
        <span className="course-format-badge"><i className="fa-solid fa-layer-group" /> {courseFormatLabel(c.course_format)}</span>
        {c.description && <p className="course-desc">{c.description}</p>}
        {c.is_challenge && <p className="course-challenge-requirement"><i className="fa-solid fa-bullseye" /> تأهلت من {qualifyingExamTitle ?? "امتحان التصفية"} بنتيجة {Number(c.qualifying_percent ?? 70).toLocaleString("en-US")}% أو أكثر</p>}
      </div>

      <div className="course-foot">
        {enrolled ? (
          <>
            <span className="course-enrolled"><i className="fa-solid fa-circle-check" /> أنت مسجّل في الكورس</span>
            <Link href={`/dashboard/courses/${c.id}`} className="btn">الدخول للكورس</Link>
          </>
        ) : free ? (
          <>
            <Link href={`/dashboard/courses/${c.id}`} className="course-preview-link"><i className="fa-regular fa-eye" /> عرض تفاصيل الكورس</Link>
            <button className="btn" onClick={onEnroll} disabled={busy}>
              {busy ? <LoadingButton>جاري التسجيل</LoadingButton> : "اشترك في الكورس"}
            </button>
          </>
        ) : (
          <>
            <Link href={`/dashboard/courses/${c.id}`} className="course-preview-link"><i className="fa-regular fa-eye" /> عرض تفاصيل الكورس</Link>
            <Link href={`/dashboard/courses/${c.id}/checkout`} className="btn"><i className="fa-solid fa-lock" /> اشترك في الكورس</Link>
          </>
        )}
      </div>
    </article>
  );
}

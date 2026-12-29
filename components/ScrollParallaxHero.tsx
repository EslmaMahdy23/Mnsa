import type { ReactNode } from "react";
import "./ScrollParallaxHero.css";

export type ScrollParallaxMetric = {
  value: string;
  label: string;
};

type ScrollParallaxHeroProps = {
  titlePre: string;
  titleGlow: string;
  titleAccent: string;
  description: string;
  courseTag: string;
  courseTitle: string;
  courseHighlight: string;
  metrics: ScrollParallaxMetric[];
  primaryAction: ReactNode;
  secondaryAction: ReactNode;
};

export default function ScrollParallaxHero({
  titlePre,
  titleGlow,
  titleAccent,
  description,
  courseTag,
  courseTitle,
  courseHighlight,
  metrics,
  primaryAction,
  secondaryAction,
}: ScrollParallaxHeroProps) {
  return (
    <section className="eh-parallax-preview" dir="rtl" aria-labelledby="eh-parallax-title">
      <div className="eh-parallax-back eh-parallax-layer" aria-hidden="true">
        <span className="eh-parallax-word">EduHelp</span>
        <span className="eh-parallax-ring" />
        <span className="eh-parallax-cross">+</span>
      </div>

      <div className="eh-parallax-inner">
        <div className="eh-parallax-copy eh-parallax-layer">
          <span className="eh-parallax-eyebrow">
            <i className="fa-solid fa-sparkles" aria-hidden="true" /> EduHelp
          </span>
          <h2 id="eh-parallax-title">
            <span>{titlePre} <em>{titleGlow}</em></span>
            <span className="eh-parallax-title-accent">{titleAccent}</span>
          </h2>
          <p>{description}</p>
          <div className="eh-parallax-actions">
            {primaryAction}
            {secondaryAction}
          </div>
        </div>

        <div className="eh-parallax-front eh-parallax-layer">
          <article className="eh-parallax-course-card">
            <div className="eh-parallax-card-top">
              <span className="eh-parallax-book-icon"><i className="fa-solid fa-book-open" aria-hidden="true" /></span>
              <span className="eh-parallax-course-tag">{courseTag}</span>
              <i className="fa-solid fa-arrow-up-left-from-circle eh-parallax-card-arrow" aria-hidden="true" />
            </div>
            <div className="eh-parallax-course-title">
              <small>{courseHighlight}</small>
              <strong>{courseTitle}</strong>
            </div>
            <div className="eh-parallax-metrics" aria-label="إحصائيات المنصة">
              {metrics.map((metric) => (
                <div className="eh-parallax-metric" key={metric.label}>
                  <strong>{metric.value}</strong>
                  <span>{metric.label}</span>
                </div>
              ))}
            </div>
          </article>
          <span className="eh-parallax-subject-chip"><i className="fa-solid fa-graduation-cap" aria-hidden="true" /> {titleAccent}</span>
          <span className="eh-parallax-dot" aria-hidden="true" />
        </div>
      </div>
    </section>
  );
}

"use client";

import { useEffect, useState } from "react";
import { SiteLogo } from "@/components/SiteBrand";

type CourseCoverProps = {
  src?: string | null;
  alt: string;
  placeholderClassName: string;
  imageClassName?: string;
  compact?: boolean;
  loading?: "eager" | "lazy";
};

/** Consistent course-cover fallback for courses without a usable uploaded image. */
export default function CourseCover({
  src,
  alt,
  placeholderClassName,
  imageClassName,
  compact = false,
  loading = "lazy",
}: CourseCoverProps) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);

  if (src && !failed) {
    // eslint-disable-next-line @next/next/no-img-element
    return <div className={`course-cover-frame ${placeholderClassName}${compact ? " compact" : ""}`}>
      <img className={imageClassName} src={src} alt={alt} loading={loading} decoding="async" onError={() => setFailed(true)} />
    </div>;
  }

  return <div className={`course-cover-placeholder ${placeholderClassName}${compact ? " compact" : ""}`} role="img" aria-label={`شعار EduHelp — ${alt}`}>
    <SiteLogo className="course-cover-placeholder-logo" compact={compact} />
  </div>;
}

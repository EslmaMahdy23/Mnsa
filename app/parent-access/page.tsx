import type { Metadata } from "next";
import ParentReportLookup from "@/components/parent-report/ParentReportLookup";

export const metadata: Metadata = {
  title: "تقارير للأهل | EduHelp",
  robots: { index: false, follow: false, googleBot: { index: false, follow: false } },
};

export default function ParentAccessPage() {
  return <ParentReportLookup />;
}

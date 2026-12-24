import type { Metadata } from "next";
import { en } from "@/lib/i18n/en";
import { LocalizedGuide } from "./localized-guide";

export const metadata: Metadata = {
  title: en.docs.title,
  description:
    "Integrate public audits of GitHub profiles with versioned contracts and explicit diagnostics.",
};

export default function ApiDocsPage() {
  return <LocalizedGuide />;
}

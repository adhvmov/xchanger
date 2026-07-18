import type { Metadata } from "next";

import { HomePage } from "@/components/home-page";
import { absoluteUrl } from "@/lib/i18n/config";

export const metadata: Metadata = {
  title: "OmniConvert — Convert files privately in your browser",
  description:
    "Free online file converter that runs entirely in your browser. Convert images, PDFs, documents, spreadsheets, audio and video without uploading anything.",
  alternates: {
    canonical: absoluteUrl("en", "/"),
    languages: {
      en: absoluteUrl("en", "/"),
      ar: absoluteUrl("ar", "/"),
      // Tells search engines which version to serve when no language matches.
      "x-default": absoluteUrl("en", "/"),
    },
  },
};

export default function Page() {
  return <HomePage locale="en" />;
}

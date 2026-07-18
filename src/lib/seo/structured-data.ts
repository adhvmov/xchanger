import { absoluteUrl, type Locale } from "@/lib/i18n/config";

import type { PairContent } from "./content";
import type { ConversionPair } from "./pairs";

/**
 * JSON-LD builders.
 *
 * Every claim here is one the page actually backs up — the FAQ entries are
 * rendered visibly on the page, and the price really is zero. Structured data
 * that describes content a visitor cannot see is a manual-action risk, not a
 * ranking trick.
 */

export function softwareApplicationLd(locale: Locale) {
  return {
    "@context": "https://schema.org",
    "@type": "SoftwareApplication",
    name: "OmniConvert",
    applicationCategory: "UtilitiesApplication",
    operatingSystem: "Any (web browser)",
    url: absoluteUrl(locale, "/"),
    description:
      locale === "ar"
        ? "محوّل ملفات يعمل بالكامل داخل المتصفح، دون رفع أي ملف إلى خادم."
        : "A file converter that runs entirely in your browser — no file is ever uploaded to a server.",
    offers: {
      "@type": "Offer",
      price: "0",
      priceCurrency: "USD",
    },
    featureList: [
      "Client-side image, document, spreadsheet, audio and video conversion",
      "Works offline once installed",
      "No account required",
    ],
  };
}

export function faqPageLd(content: PairContent) {
  return {
    "@context": "https://schema.org",
    "@type": "FAQPage",
    mainEntity: content.faq.map((item) => ({
      "@type": "Question",
      name: item.question,
      acceptedAnswer: { "@type": "Answer", text: item.answer },
    })),
  };
}

export function breadcrumbLd(
  locale: Locale,
  pair: ConversionPair,
  heading: string,
) {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      {
        "@type": "ListItem",
        position: 1,
        name: "OmniConvert",
        item: absoluteUrl(locale, "/"),
      },
      {
        "@type": "ListItem",
        position: 2,
        name: heading,
        item: absoluteUrl(locale, `/convert/${pair.slug}/`),
      },
    ],
  };
}

/**
 * Renders JSON-LD into a script tag.
 *
 * JSON.stringify output is escaped so a "</script>" sequence inside any string
 * cannot terminate the tag early — the standard XSS hole in hand-rolled JSON-LD.
 */
export function jsonLdScript(data: unknown): { __html: string } {
  return {
    __html: JSON.stringify(data).replace(/</g, "\\u003c"),
  };
}

import type { MetadataRoute } from "next";

import { LOCALES, absoluteUrl } from "@/lib/i18n/config";
import { CONVERSION_PAIRS } from "@/lib/seo/pairs";
import { TOOL_PAGES } from "@/lib/seo/tool-pages";

/**
 * Fully static: everything is computed at build time from the curated pair
 * list, with no request-dependent logic, which is what lets it work under
 * `output: "export"`.
 *
 * Every entry carries its hreflang alternates so the English and Arabic
 * versions of a page are understood as translations rather than duplicates.
 */
export const dynamic = "force-static";

function alternatesFor(path: string) {
  return {
    languages: Object.fromEntries(
      LOCALES.map((locale) => [locale, absoluteUrl(locale, path)]),
    ),
  };
}

export default function sitemap(): MetadataRoute.Sitemap {
  const lastModified = new Date();

  const staticPaths: Array<{ path: string; priority: number }> = [
    { path: "/", priority: 1 },
    { path: "/formats/", priority: 0.6 },
  ];

  const entries: MetadataRoute.Sitemap = [];

  for (const { path, priority } of staticPaths) {
    for (const locale of LOCALES) {
      entries.push({
        url: absoluteUrl(locale, path),
        lastModified,
        changeFrequency: "monthly",
        priority,
        alternates: alternatesFor(path),
      });
    }
  }

  // Tools target higher search volume than most conversion pairs, so they get
  // a higher priority than the long tail of format combinations.
  for (const page of TOOL_PAGES) {
    const path = `/tools/${page.slug}/`;
    for (const locale of LOCALES) {
      entries.push({
        url: absoluteUrl(locale, path),
        lastModified,
        changeFrequency: "monthly",
        priority: 0.9,
        alternates: alternatesFor(path),
      });
    }
  }

  for (const pair of CONVERSION_PAIRS) {
    const path = `/convert/${pair.slug}/`;
    for (const locale of LOCALES) {
      entries.push({
        url: absoluteUrl(locale, path),
        lastModified,
        changeFrequency: "monthly",
        priority: 0.8,
        alternates: alternatesFor(path),
      });
    }
  }

  return entries;
}

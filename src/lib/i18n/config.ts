/**
 * English lives at the site root and Arabic under /ar/.
 *
 * The alternative — putting both behind an /en/ and /ar/ prefix — would mean
 * the root URL either 404s or duplicates /en/, and under static export there
 * is no server to redirect it away. Root-as-default keeps the canonical URLs
 * clean, which matters because these pages are the growth engine.
 */
export const LOCALES = ["en", "ar"] as const;
export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "en";

export const LOCALE_DIR: Record<Locale, "ltr" | "rtl"> = {
  en: "ltr",
  ar: "rtl",
};

export const LOCALE_LABEL: Record<Locale, string> = {
  en: "English",
  ar: "العربية",
};

/** BCP-47 tags for hreflang annotations. */
export const LOCALE_HREFLANG: Record<Locale, string> = {
  en: "en",
  ar: "ar",
};

export const SITE_URL =
  process.env.NEXT_PUBLIC_SITE_URL?.replace(/\/$/, "") ??
  "https://omniconvert.app";

/** Builds a locale-correct path; English gets no prefix. */
export function localePath(locale: Locale, path = "/"): string {
  const normalized = path.startsWith("/") ? path : `/${path}`;
  if (locale === DEFAULT_LOCALE) return normalized;
  return `/${locale}${normalized === "/" ? "/" : normalized}`;
}

export function absoluteUrl(locale: Locale, path = "/"): string {
  return `${SITE_URL}${localePath(locale, path)}`;
}

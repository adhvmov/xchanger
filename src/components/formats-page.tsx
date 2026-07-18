"use client";

import Link from "next/link";

import { OfflineBanner, SiteFooter, SiteHeader } from "@/components/site-chrome";
import {
  CATEGORY_LABELS,
  CATEGORY_ORDER,
  formatsInCategory,
} from "@/lib/formats/catalog";
import { getTargets } from "@/lib/formats/matrix";
import { LOCALE_DIR, localePath, type Locale } from "@/lib/i18n/config";
import { getDictionary } from "@/lib/i18n/dictionaries";
import { CONVERSION_PAIRS } from "@/lib/seo/pairs";

/**
 * The full support matrix, stated honestly.
 *
 * Formats that can only be read (HEIC, AVIF, SVG, DOCX) are labelled as such
 * rather than hidden, so the page answers "can this tool do X?" directly —
 * including when the answer is no.
 */
export function FormatsPage({ locale }: { locale: Locale }) {
  const dictionary = getDictionary(locale);
  const isArabic = locale === "ar";
  const linkedSlugs = new Set(CONVERSION_PAIRS.map((p) => p.slug));

  return (
    <div dir={LOCALE_DIR[locale]} lang={locale} className="flex min-h-full flex-col">
      <OfflineBanner message={dictionary.offline} />
      <SiteHeader dictionary={dictionary} locale={locale} />

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-10">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          {isArabic ? "الصيغ المدعومة" : "Supported formats"}
        </h1>
        <p className="mt-3 max-w-3xl text-muted-foreground">
          {isArabic
            ? "كل تحويل يجري داخل متصفحك. بعض الصيغ يمكن قراءتها فقط دون إنشائها، وهو موضّح أدناه بصراحة."
            : "Every conversion runs inside your browser. Some formats can be read but not written — that limitation is stated here rather than hidden behind an option that would fail."}
        </p>

        <div className="mt-10 space-y-10">
          {CATEGORY_ORDER.map((category) => {
            const formats = formatsInCategory(category);
            if (formats.length === 0) return null;

            return (
              <section key={category}>
                <h2 className="text-xl font-semibold tracking-tight">
                  {CATEGORY_LABELS[category]}
                </h2>
                <ul className="mt-3 grid gap-2 sm:grid-cols-2">
                  {formats.map((format) => {
                    const targets = getTargets(format.id);
                    return (
                      <li
                        key={format.id}
                        className="rounded-xl border border-border bg-card p-3.5"
                      >
                        <div className="flex items-baseline justify-between gap-2">
                          <span className="font-medium">{format.label}</span>
                          <span className="font-mono text-xs text-muted-foreground">
                            .{format.extensions[0]}
                          </span>
                        </div>

                        <p className="mt-1 text-xs text-muted-foreground">
                          {format.encode
                            ? isArabic
                              ? "قراءة وكتابة"
                              : "Read and write"
                            : isArabic
                              ? "قراءة فقط"
                              : "Read only"}
                          {targets.length > 0
                            ? ` · ${targets.length} ${isArabic ? "وجهة" : "targets"}`
                            : ""}
                        </p>

                        {format.note && (
                          <p className="mt-1.5 text-xs text-muted-foreground">
                            {format.note}
                          </p>
                        )}

                        {targets.length > 0 && (
                          <ul className="mt-2 flex flex-wrap gap-1">
                            {targets.slice(0, 8).map((target) => {
                              const slug = `${format.id}-to-${target.id}`;
                              const chip = (
                                <span className="inline-flex rounded bg-secondary px-1.5 py-0.5 font-mono text-[11px] uppercase">
                                  {target.id}
                                </span>
                              );
                              // Only link chips that have a real landing page,
                              // so no internal link ever 404s.
                              return (
                                <li key={target.id}>
                                  {linkedSlugs.has(slug) ? (
                                    <Link
                                      href={localePath(
                                        locale,
                                        `/convert/${slug}/`,
                                      )}
                                      className="hover:underline"
                                    >
                                      {chip}
                                    </Link>
                                  ) : (
                                    chip
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        )}
                      </li>
                    );
                  })}
                </ul>
              </section>
            );
          })}
        </div>

        <section className="mt-14 rounded-2xl border border-border bg-card p-6">
          <h2 className="text-lg font-semibold tracking-tight">
            {isArabic ? "ما هو خارج النطاق" : "What's out of scope"}
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            {isArabic
              ? "بعض الصيغ لا يمكن دعمها داخل المتصفح بشكل صادق: ملفات PSD المعقّدة، وصيغ CAD، والوسائط المحمية بـ DRM. استبعدناها بدل تقديم دعم شكلي يفشل."
              : "Some formats cannot honestly be supported client-side: layered PSD, CAD formats, and DRM-protected media. They are excluded rather than offered as options that would fail. Large video conversion also runs slower than a native app — that is an inherent trade-off of running ffmpeg in WebAssembly, not a defect."}
          </p>
        </section>
      </main>

      <SiteFooter dictionary={dictionary} />
    </div>
  );
}

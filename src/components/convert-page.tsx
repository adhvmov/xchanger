"use client";

import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { Toaster } from "sonner";

import { Converter } from "@/components/converter/converter";
import { OfflineBanner, SiteFooter, SiteHeader } from "@/components/site-chrome";
import { LOCALE_DIR, localePath, type Locale } from "@/lib/i18n/config";
import { getDictionary } from "@/lib/i18n/dictionaries";
import type { PairContent } from "@/lib/seo/content";
import type { ConversionPair } from "@/lib/seo/pairs";

/**
 * A single conversion's landing page: the same converter widget as the home
 * page, but pre-configured for this pair and wrapped in copy that explains it.
 */
export function ConvertPage({
  locale,
  pair,
  content,
  related,
}: {
  locale: Locale;
  pair: ConversionPair;
  content: PairContent;
  related: Array<{ pair: ConversionPair; label: string }>;
}) {
  const dictionary = getDictionary(locale);
  const direction = LOCALE_DIR[locale];

  return (
    <div dir={direction} lang={locale} className="flex min-h-full flex-col">
      <OfflineBanner message={dictionary.offline} />
      <SiteHeader dictionary={dictionary} locale={locale} />

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-10">
        {/* Visible breadcrumb matching the BreadcrumbList JSON-LD. */}
        <nav aria-label="Breadcrumb" className="mb-6">
          <Link
            href={localePath(locale, "/")}
            className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
          >
            <ChevronLeft className="size-4 rtl-flip" aria-hidden />
            {dictionary.nav.home}
          </Link>
        </nav>

        <header className="mb-8">
          <h1 className="text-balance text-3xl font-semibold tracking-tight sm:text-4xl">
            {content.heading}
          </h1>
          <p className="mt-3 max-w-3xl text-base leading-relaxed text-muted-foreground">
            {content.intro}
          </p>
        </header>

        <Converter dictionary={dictionary} presetTarget={pair.to} />

        <section className="mt-14">
          <h2 className="text-xl font-semibold tracking-tight">
            {locale === "ar" ? "أسئلة شائعة" : "Frequently asked questions"}
          </h2>
          <dl className="mt-4 divide-y divide-border rounded-2xl border border-border bg-card">
            {content.faq.map((item) => (
              <div key={item.question} className="p-5">
                <dt className="text-sm font-medium">{item.question}</dt>
                <dd className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                  {item.answer}
                </dd>
              </div>
            ))}
          </dl>
        </section>

        {related.length > 0 && (
          <section className="mt-12">
            <h2 className="text-xl font-semibold tracking-tight">
              {locale === "ar" ? "تحويلات ذات صلة" : "Related conversions"}
            </h2>
            <ul className="mt-4 flex flex-wrap gap-2">
              {related.map(({ pair: item, label }) => (
                <li key={item.slug}>
                  <Link
                    href={localePath(locale, `/convert/${item.slug}/`)}
                    className="inline-flex rounded-lg border border-border bg-card px-3 py-1.5 text-sm hover:border-primary/60 hover:bg-accent"
                  >
                    {label}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
      </main>

      <SiteFooter dictionary={dictionary} />
      <Toaster position="bottom-center" dir={direction} />
    </div>
  );
}

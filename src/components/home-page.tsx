"use client";

import { motion } from "framer-motion";
import { Cpu, Gauge, ShieldCheck, WifiOff } from "lucide-react";
import { Toaster } from "sonner";

import { Converter } from "@/components/converter/converter";
import { OfflineBanner, SiteFooter, SiteHeader } from "@/components/site-chrome";
import { LOCALE_DIR, type Locale } from "@/lib/i18n/config";
import { getDictionary } from "@/lib/i18n/dictionaries";

/**
 * The whole tool on one screen. Shared by the English and Arabic routes so
 * there is exactly one implementation of the converter UI.
 */
export function HomePage({ locale }: { locale: Locale }) {
  const dictionary = getDictionary(locale);
  const direction = LOCALE_DIR[locale];

  const assurances = [
    { icon: ShieldCheck, text: dictionary.hero.privacyBadge },
    { icon: Cpu, text: dictionary.footer.builtWith },
    { icon: WifiOff, text: dictionary.offline },
    { icon: Gauge, text: dictionary.privacy.title },
  ];

  return (
    <div dir={direction} lang={locale} className="flex min-h-full flex-col">
      <OfflineBanner message={dictionary.offline} />
      <SiteHeader dictionary={dictionary} locale={locale} />

      <main className="mx-auto w-full max-w-5xl flex-1 px-4 py-10 sm:py-14">
        <motion.header
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.4, ease: "easeOut" }}
          className="mb-8 text-center"
        >
          <h1 className="text-balance text-3xl font-semibold tracking-tight sm:text-5xl">
            {dictionary.hero.title}
          </h1>
          <p className="mx-auto mt-3 max-w-2xl text-balance text-base text-muted-foreground sm:text-lg">
            {dictionary.hero.subtitle}
          </p>
        </motion.header>

        <Converter dictionary={dictionary} />

        <section className="mt-14 rounded-2xl border border-border bg-card p-6 sm:p-8">
          <h2 className="text-lg font-semibold tracking-tight">
            {dictionary.privacy.title}
          </h2>
          <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted-foreground">
            {dictionary.privacy.body}
          </p>

          <ul className="mt-6 grid gap-3 sm:grid-cols-2">
            {assurances.map(({ icon: Icon, text }) => (
              <li
                key={text}
                className="flex items-start gap-2.5 text-sm text-muted-foreground"
              >
                <Icon
                  className="mt-0.5 size-4 shrink-0 text-primary"
                  aria-hidden
                />
                {text}
              </li>
            ))}
          </ul>
        </section>
      </main>

      <SiteFooter dictionary={dictionary} />
      <Toaster
        position="bottom-center"
        // Toasts must mirror with the rest of the page in Arabic.
        dir={direction}
        toastOptions={{ className: "rounded-xl" }}
      />
    </div>
  );
}

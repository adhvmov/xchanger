"use client";

import { Moon, Sun, WifiOff } from "lucide-react";
import { useTheme } from "next-themes";
import Link from "next/link";
import * as React from "react";

import { Button, buttonVariants } from "@/components/ui/button";
import { LOCALE_LABEL, localePath, type Locale } from "@/lib/i18n/config";
import type { Dictionary } from "@/lib/i18n/dictionaries";

export function SiteHeader({
  dictionary,
  locale,
}: {
  dictionary: Dictionary;
  locale: Locale;
}) {
  const otherLocale: Locale = locale === "en" ? "ar" : "en";

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-background/80 backdrop-blur">
      <div className="mx-auto flex h-14 w-full max-w-5xl items-center gap-3 px-4">
        <Link
          href={localePath(locale, "/")}
          className="flex items-center gap-2 font-semibold tracking-tight"
        >
          <span
            aria-hidden
            className="flex size-7 items-center justify-center rounded-lg bg-primary text-sm font-bold text-primary-foreground"
          >
            O
          </span>
          OmniConvert
        </Link>

        {/* Links carry the button styling directly rather than being wrapped
            in a <Button>, which would nest an anchor inside a button. */}
        <nav className="ms-auto flex items-center gap-1">
          <Link
            href={localePath(locale, "/tools/compress-image/")}
            className={buttonVariants({ variant: "ghost", size: "sm" })}
          >
            {dictionary.queue.tools}
          </Link>
          <Link
            href={localePath(locale, "/formats/")}
            className={buttonVariants({ variant: "ghost", size: "sm" })}
          >
            {dictionary.nav.formats}
          </Link>
          <Link
            href={localePath(otherLocale, "/")}
            hrefLang={otherLocale}
            className={buttonVariants({ variant: "ghost", size: "sm" })}
          >
            {LOCALE_LABEL[otherLocale]}
          </Link>
          <ThemeToggle label={dictionary.nav.theme} />
        </nav>
      </div>
    </header>
  );
}

function ThemeToggle({ label }: { label: string }) {
  const { resolvedTheme, setTheme } = useTheme();

  // Both icons are always rendered and CSS picks which one is visible.
  //
  // The usual approach — a `mounted` flag set in an effect — exists because
  // the server cannot know the user's theme, so rendering the icon from state
  // would hydrate wrong. Deciding it in CSS sidesteps that entirely: there is
  // no hydration mismatch to paper over, no extra render pass, and the correct
  // icon is painted on the very first frame instead of flashing after mount.
  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={label}
      onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
    >
      <Moon className="dark:hidden" aria-hidden />
      <Sun className="hidden dark:block" aria-hidden />
    </Button>
  );
}

export function SiteFooter({ dictionary }: { dictionary: Dictionary }) {
  return (
    <footer className="mt-auto border-t border-border">
      <div className="mx-auto flex w-full max-w-5xl flex-col gap-1 px-4 py-8 text-xs text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
        <p>{dictionary.footer.tagline}</p>
        <p>{dictionary.footer.builtWith}</p>
      </div>
    </footer>
  );
}

/**
 * Shown only when the browser reports being offline. Conversions genuinely
 * keep working — the engines are cached — so the tone is reassuring, not an error.
 */
export function OfflineBanner({ message }: { message: string }) {
  const [isOffline, setIsOffline] = React.useState(false);

  React.useEffect(() => {
    const update = () => setIsOffline(!navigator.onLine);
    update();
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);

  if (!isOffline) return null;

  return (
    <p
      role="status"
      className="flex items-center justify-center gap-2 bg-accent px-4 py-2 text-center text-xs font-medium text-accent-foreground"
    >
      <WifiOff className="size-3.5" aria-hidden />
      {message}
    </p>
  );
}

"use client";

import { ThemeProvider as NextThemesProvider } from "next-themes";
import * as React from "react";

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      // Theme transitions on a page full of thumbnails cause a visible
      // repaint storm; the switch is snappier without them.
      disableTransitionOnChange
    >
      {children}
    </NextThemesProvider>
  );
}

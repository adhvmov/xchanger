import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Noto_Sans_Arabic } from "next/font/google";

import { ServiceWorkerRegistration } from "@/components/service-worker";
import { ThemeProvider } from "@/components/theme-provider";
import { SITE_URL } from "@/lib/i18n/config";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-sans-latin",
  subsets: ["latin"],
  display: "swap",
});

const geistMono = Geist_Mono({
  variable: "--font-mono-latin",
  subsets: ["latin"],
  display: "swap",
});

/**
 * Loaded alongside the Latin face rather than swapped in per-locale: the font
 * stack falls through to it for Arabic glyphs, so mixed-script UI (an Arabic
 * label next to a "PNG" badge) renders correctly without per-page font logic.
 */
const notoArabic = Noto_Sans_Arabic({
  variable: "--font-sans-arabic",
  subsets: ["arabic"],
  display: "swap",
});

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: {
    default: "OmniConvert — Convert files privately in your browser",
    template: "%s | OmniConvert",
  },
  description:
    "Free, private file converter. Convert images, documents, spreadsheets, audio, video and archives entirely in your browser. Your files never leave your device.",
  applicationName: "OmniConvert",
  manifest: "/manifest.webmanifest",
  appleWebApp: {
    capable: true,
    title: "OmniConvert",
    statusBarStyle: "black-translucent",
  },
  icons: {
    icon: [
      { url: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { url: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
    ],
    // iOS ignores the web manifest's icons entirely and reads this link.
    apple: [{ url: "/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
  openGraph: {
    type: "website",
    siteName: "OmniConvert",
    title: "OmniConvert — Convert files privately in your browser",
    description:
      "Convert images, documents, audio, video and more without uploading anything. 100% client-side.",
  },
  twitter: {
    card: "summary_large_image",
    title: "OmniConvert — Convert files privately in your browser",
    description:
      "Convert images, documents, audio, video and more without uploading anything. 100% client-side.",
  },
  robots: { index: true, follow: true },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#ffffff" },
    { media: "(prefers-color-scheme: dark)", color: "#0d1013" },
  ],
  width: "device-width",
  initialScale: 1,
  // The app is a tool, not a document — but clamping zoom entirely fails
  // WCAG 1.4.4, so pinch-zoom stays available.
  maximumScale: 5,
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html
      lang="en"
      dir="ltr"
      // next-themes writes the theme class here before paint; without this
      // React would warn about the server/client mismatch it deliberately causes.
      suppressHydrationWarning
      className={`${geistSans.variable} ${geistMono.variable} ${notoArabic.variable} h-full`}
    >
      <body className="flex min-h-full flex-col bg-background text-foreground">
        <ThemeProvider>{children}</ThemeProvider>
        <ServiceWorkerRegistration />
      </body>
    </html>
  );
}

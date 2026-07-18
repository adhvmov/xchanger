import type { MetadataRoute } from "next";

/**
 * Emitted as a static /manifest.webmanifest at build time.
 *
 * `display: standalone` plus the maskable icons are what make the installed
 * app look native rather than like a bookmarked tab.
 */
export const dynamic = "force-static";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "OmniConvert — private file converter",
    short_name: "OmniConvert",
    description:
      "Convert images, documents, spreadsheets, audio, video and archives entirely in your browser. Your files never leave your device.",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: "#0d1013",
    theme_color: "#0d1013",
    categories: ["utilities", "productivity"],
    lang: "en",
    dir: "ltr",
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      // Android crops adaptive icons to a circle, so the maskable set keeps
      // the mark inside the safe zone.
      {
        src: "/icons/icon-maskable-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "maskable",
      },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}

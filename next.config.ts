import withSerwistInit from "@serwist/next";
import type { NextConfig } from "next";

/**
 * OmniConvert is a 100% client-side converter, so the whole app ships as a
 * static export. That single choice drives most of what follows:
 *
 * - No server means no custom response headers, so we can never send
 *   COOP/COEP. That rules out SharedArrayBuffer, which is why the ffmpeg
 *   engine uses the single-threaded `@ffmpeg/core` build.
 * - `next/image`'s default loader needs a server, hence `unoptimized`.
 * - `trailingSlash` is pinned so dev and the exported `out/` agree on URLs;
 *   mismatched trailing slashes are the classic "works in dev, 404s in
 *   production" bug, and Tauri serves the exported files directly.
 */
const nextConfig: NextConfig = {
  output: "export",
  trailingSlash: true,
  images: {
    unoptimized: true,
  },
  reactStrictMode: true,
  typescript: {
    // Never let a type error slip into a build we call "green".
    ignoreBuildErrors: false,
  },
};

const withSerwist = withSerwistInit({
  swSrc: "src/app/sw.ts",
  swDest: "public/sw.js",
  // The service worker only gets in the way while iterating on conversions.
  disable: process.env.NODE_ENV === "development",
  exclude: [/\.map$/],
  /**
   * Fixes two problems with the generated precache manifest.
   *
   * 1. On Windows, serwist emits nested public/ assets with backslash
   *    separators ("/wasm\\magick.wasm"). That URL cannot be fetched, so
   *    service-worker installation dies with "Cache.put() encountered a
   *    network error" and the worker is stuck installing forever — the PWA
   *    silently never installs. `exclude` cannot work around it either, since
   *    the patterns are matched against these same mangled paths.
   *
   * 2. The engine binaries total ~60MB (ffmpeg-core.wasm alone is 32MB).
   *    Precaching them would download the lot during install on a visitor's
   *    first page view, defeating the lazy-loading the whole app is built
   *    around. They are runtime-cached on first actual use instead (see the
   *    /wasm/ rule in src/app/sw.ts), so offline support is unchanged once a
   *    user has actually run a conversion.
   */
  manifestTransforms: [
    (entries) => ({
      manifest: entries
        .map((entry) => ({ ...entry, url: entry.url.replace(/\\/g, "/") }))
        .filter((entry) => !entry.url.startsWith("/wasm/")),
      warnings: [],
    }),
  ],
});

export default withSerwist(nextConfig);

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
});

export default withSerwist(nextConfig);

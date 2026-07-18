import { defaultCache } from "@serwist/next/worker";
import type { PrecacheEntry, SerwistGlobalConfig } from "serwist";
import { CacheFirst, ExpirationPlugin, Serwist } from "serwist";

declare global {
  interface WorkerGlobalScope extends SerwistGlobalConfig {
    __SW_MANIFEST: (PrecacheEntry | string)[] | undefined;
  }
}

declare const self: ServiceWorkerGlobalScope;

/**
 * Precaching covers the app shell only. The WASM engines are deliberately
 * excluded from the precache manifest (see next.config.ts) — they are ~60MB,
 * and downloading them during install would stall activation and defeat the
 * lazy-loading the whole app is built around.
 *
 * Instead they are cached the first time a conversion actually needs one, by
 * the rule below. The net effect is the same offline story — once you have run
 * a conversion, that engine works on a plane — without taxing first load.
 */
const serwist = new Serwist({
  precacheEntries: self.__SW_MANIFEST,
  skipWaiting: true,
  clientsClaim: true,
  navigationPreload: true,
  runtimeCaching: [
    {
      matcher: ({ url }) => url.pathname.startsWith("/wasm/"),
      handler: new CacheFirst({
        cacheName: "omniconvert-engines",
        plugins: [
          new ExpirationPlugin({
            // A handful of engines; the cap only guards against stale copies
            // accumulating across deploys.
            maxEntries: 12,
            maxAgeSeconds: 60 * 60 * 24 * 60,
            purgeOnQuotaError: true,
          }),
        ],
      }),
      // These binaries are immutable per build, so revalidating is wasted
      // work — a new deploy ships a new URL.
      method: "GET",
    },
    ...defaultCache,
  ],
});

serwist.addEventListeners();

import type { MetadataRoute } from "next";

import { SITE_URL } from "@/lib/i18n/config";

export const dynamic = "force-static";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        // Engine binaries are large and carry no crawlable content; letting
        // bots pull a 32MB wasm file wastes crawl budget on both sides.
        disallow: ["/wasm/"],
      },
    ],
    sitemap: `${SITE_URL}/sitemap.xml`,
    host: SITE_URL,
  };
}

/**
 * Asserts the PWA is genuinely installable, not merely that a manifest is served.
 *
 * "Installs as a PWA" needs three things to actually be true: a manifest with
 * the required fields and icons, a service worker that *registers and takes
 * control* of the page, and a precache manifest inside that worker so the app
 * shell survives going offline. Serving /manifest.webmanifest with a 200 proves
 * none of them.
 *
 * Usage: node scripts/verify-pwa.mjs [baseUrl]
 */
import puppeteer from "puppeteer";

const BASE_URL = process.argv[2] ?? "http://localhost:4173";

const browser = await puppeteer.launch({
  headless: true,
  args: ["--no-sandbox"],
});
const page = await browser.newPage();

const checks = [];
const record = (name, ok, detail = "") => checks.push({ name, ok, detail });

try {
  await page.goto(BASE_URL, { waitUntil: "networkidle2" });

  // --- manifest -----------------------------------------------------------
  const manifest = await page.evaluate(async () => {
    const link = document.querySelector('link[rel="manifest"]');
    if (!link) return null;
    const response = await fetch(link.getAttribute("href"));
    return response.ok ? response.json() : null;
  });

  record("manifest is linked and parses", Boolean(manifest));
  if (manifest) {
    const required = ["name", "start_url", "display", "icons"];
    const missing = required.filter((key) => !manifest[key]);
    record(
      "manifest has the fields needed to install",
      missing.length === 0,
      missing.length ? `missing: ${missing.join(", ")}` : manifest.display,
    );

    const sizes = (manifest.icons ?? []).map((icon) => icon.sizes);
    record(
      "manifest declares a 512px icon",
      sizes.includes("512x512"),
      sizes.join(" "),
    );
    record(
      "manifest declares a maskable icon",
      (manifest.icons ?? []).some((icon) =>
        String(icon.purpose ?? "").includes("maskable"),
      ),
    );

    // An icon entry that 404s silently blocks installation in Chrome.
    const iconStatuses = await page.evaluate(
      async (icons) =>
        Promise.all(
          icons.map(async (icon) => {
            const response = await fetch(icon.src);
            return { src: icon.src, ok: response.ok };
          }),
        ),
      manifest.icons ?? [],
    );
    const brokenIcons = iconStatuses.filter((icon) => !icon.ok);
    record(
      "every manifest icon actually resolves",
      brokenIcons.length === 0,
      brokenIcons.map((i) => i.src).join(", "),
    );
  }

  // --- service worker -----------------------------------------------------
  const registered = await page
    .evaluate(async () => {
      if (!("serviceWorker" in navigator)) return false;
      const registration = await navigator.serviceWorker.ready;
      return Boolean(registration.active || registration.installing);
    })
    .catch(() => false);

  record("service worker registers and activates", registered);

  // A second load is where the worker actually controls the page: the first
  // visit registers it, and control is claimed from then on.
  await page.reload({ waitUntil: "networkidle2" });
  const controlled = await page.evaluate(
    () => Boolean(navigator.serviceWorker.controller),
  );
  record("service worker controls the page on reload", controlled);

  // --- precache -----------------------------------------------------------
  const sw = await page.evaluate(async () => {
    const response = await fetch("/sw.js");
    if (!response.ok) return null;
    const text = await response.text();
    return { size: text.length, hasManifest: /__SW_MANIFEST|precache/i.test(text) };
  });

  record("sw.js is served", Boolean(sw), sw ? `${sw.size} bytes` : "404");
  record("sw.js contains a precache manifest", Boolean(sw?.hasManifest));
} finally {
  await browser.close();
}

let failed = 0;
for (const check of checks) {
  if (!check.ok) failed += 1;
  console.log(
    `[${check.ok ? "PASS" : "FAIL"}] ${check.name}${check.detail ? ` — ${check.detail}` : ""}`,
  );
}

console.log(`\n${checks.length - failed}/${checks.length} passed`);
process.exit(failed > 0 ? 1 : 0);

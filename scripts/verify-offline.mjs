/**
 * Proves that conversions actually run offline.
 *
 * The engines are deliberately kept out of the service worker's precache (they
 * total ~60MB) and are instead runtime-cached by a CacheFirst rule on first
 * use. That makes "works offline" depend entirely on that rule firing — which
 * is a runtime behaviour no build step can confirm.
 *
 * There is a specific reason to doubt one path: the service worker only
 * intercepts fetches from contexts it controls. ImageMagick is fetched from our
 * own dedicated worker and pdf.js from the main thread, both controlled. But
 * @ffmpeg/ffmpeg spawns its own worker, and if that worker is created from a
 * blob URL it falls outside the service worker's scope — so its core may
 * bypass the cache entirely and only audio/video would fail offline.
 *
 * So: warm each engine online, go offline, reload (a fresh page load is the
 * real offline scenario), and convert again.
 *
 * Usage: node scripts/verify-offline.mjs [baseUrl] [fixturesDir]
 */
import { join, resolve } from "node:path";

import puppeteer from "puppeteer";

const BASE_URL = process.argv[2] ?? "http://localhost:4173";
const FIXTURES = resolve(process.argv[3] ?? "testdata");

/**
 * One case per engine family that owns its own WASM.
 *
 * The tool engines matter as much as the conversion ones here, and they load
 * their assets differently: tesseract's live under /wasm/tesseract/, but
 * jSquash's codecs are emitted by the bundler into /_next/static/. If the
 * service worker's rules miss either, the tool works online and 404s offline —
 * which is exactly the failure this suite exists to catch.
 */
const CASES = [
  { fixture: "sample.png", target: "tiff", engine: "ImageMagick" },
  { fixture: "tone.wav", target: "mp3", engine: "ffmpeg" },
  { fixture: "doc.pdf", target: "jpg", engine: "pdf.js" },
  { fixture: "table.csv", target: "json", engine: "pure JS (no WASM)" },
  { fixture: "sample.png", tool: "compress", engine: "jSquash (compress)" },
  {
    fixture: "sample.png",
    tool: "compress",
    engine: "jSquash AVIF",
    // AVIF's encoder is the largest codec, so it is the one most likely to be
    // skipped by the precache size limit and missed by the runtime rule.
    tweak: (page) =>
      page.evaluate(() => {
        const select = [...document.querySelectorAll("select")].find((s) =>
          [...s.options].some((o) => o.value === "avif"),
        );
        if (select) {
          select.value = "avif";
          select.dispatchEvent(new Event("change", { bubbles: true }));
        }
      }),
  },
  { fixture: "text-sample.png", tool: "ocr", engine: "tesseract (OCR)" },
];

const browser = await puppeteer.launch({
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const page = await browser.newPage();

/** Runs one conversion or tool through the real UI; resolves to an error or null. */
async function convert(fixture, { target, tool, tweak }) {
  const input = await page.waitForSelector('input[type="file"]', {
    timeout: 15_000,
  });
  await input.uploadFile(join(FIXTURES, fixture));
  await page.waitForSelector('select[id^="target-"]', { timeout: 15_000 });

  await page.evaluate((wanted) => {
    const select = document.querySelector('select[id^="target-"]');
    select.value = wanted;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  }, tool ? `tool:${tool}` : target);

  if (tweak) {
    // Open the options panel so tool settings mount before tweaking them.
    await page.evaluate(() => {
      [...document.querySelectorAll("button")]
        .find((b) => /options/i.test(b.textContent ?? ""))
        ?.click();
    });
    await new Promise((r) => setTimeout(r, 400));
    await tweak(page);
  }

  await page.evaluate(() => {
    const button = [...document.querySelectorAll("button")].find((b) =>
      /^(Convert to|Compress|Remove|Rotate|Add watermark|Extract|Split|Erase)/i.test(
        b.textContent?.trim() ?? "",
      ),
    );
    button.click();
  });

  try {
    await page.waitForFunction(
      () =>
        document.querySelector("a[download]") ||
        [...document.querySelectorAll(".text-destructive")].some(
          (el) => (el.textContent ?? "").trim().length > 8,
        ),
      { timeout: 180_000 },
    );
  } catch {
    return "timed out";
  }

  return page.evaluate(() => {
    if (document.querySelector("a[download]")) return null;
    return (
      [...document.querySelectorAll(".text-destructive")]
        .map((el) => el.textContent?.trim())
        .filter((t) => t && t !== "Failed")
        .join(" | ") || "unknown failure"
    );
  });
}

const results = [];

try {
  // --- warm every engine while online ------------------------------------
  await page.goto(BASE_URL, { waitUntil: "networkidle2" });
  // Let the service worker take control before anything is cached.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload({ waitUntil: "networkidle2" });

  for (const { fixture, engine, ...spec } of CASES) {
    const error = await convert(fixture, spec);
    console.log(
      `  online  ${engine.padEnd(20)} ${error ? `FAILED: ${error}` : "ok"}`,
    );
    if (error) {
      results.push({ engine, phase: "online", ok: false, detail: error });
    }
    await page.reload({ waitUntil: "networkidle2" });
  }

  // --- go offline and do it all again ------------------------------------
  console.log("\n  --- switching to offline ---\n");
  await page.setOfflineMode(true);
  // A fresh page load is the real offline scenario: it forces the app shell
  // out of cache and every engine to be re-fetched.
  await page.reload({ waitUntil: "domcontentloaded" });

  const shellLoaded = await page
    .waitForSelector('input[type="file"]', { timeout: 20_000 })
    .then(() => true)
    .catch(() => false);

  results.push({
    engine: "app shell",
    phase: "offline",
    ok: shellLoaded,
    detail: shellLoaded ? "loaded from cache" : "did not load",
  });

  if (shellLoaded) {
    for (const { fixture, engine, ...spec } of CASES) {
      const error = await convert(fixture, spec);
      results.push({
        engine,
        phase: "offline",
        ok: !error,
        detail: error ?? "converted",
      });
      await page.reload({ waitUntil: "domcontentloaded" }).catch(() => {});
      await page
        .waitForSelector('input[type="file"]', { timeout: 20_000 })
        .catch(() => {});
    }
  }
} finally {
  await browser.close();
}

console.log("");
let failed = 0;
for (const result of results) {
  if (!result.ok) failed += 1;
  console.log(
    `[${result.ok ? "PASS" : "FAIL"}] ${result.phase.padEnd(8)} ${result.engine.padEnd(20)} ${result.detail}`,
  );
}
console.log(`\n${results.length - failed}/${results.length} passed`);

// Informational: the point is to learn which engines survive offline, so a
// failure here reports rather than breaks the build.
process.exit(0);

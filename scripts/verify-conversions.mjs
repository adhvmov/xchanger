/**
 * End-to-end verification against the *built static export*, not the dev server.
 *
 * Dev hides the two failure modes that matter most here: worker chunk URLs and
 * WASM asset paths both resolve differently once the app is exported and served
 * as flat files. This drives the real UI in headless Chrome — picking files
 * through the actual file input, clicking the actual convert button — and
 * asserts each job reaches "Done" with a non-empty output.
 *
 * Usage: node scripts/verify-conversions.mjs [baseUrl]
 */
import { readdirSync } from "node:fs";
import { join, resolve } from "node:path";

import puppeteer from "puppeteer";

const BASE_URL = process.argv[2] ?? "http://localhost:4173";
const FIXTURES = resolve(process.argv[3] ?? "testdata");

/**
 * [fixture, target] pairs, optionally with `expectError` or `minBytes`.
 *
 * An expected error is a real assertion, not a skip: the generated clip has no
 * audio track, so asking for MP3 *should* fail — and it should fail with a
 * message that says why, rather than a generic one.
 */
const CASES = [
  ["sample.png", "jpg"],
  ["sample.png", "webp"],
  ["sample.png", "tiff"],
  ["sample.png", "pdf"],
  ["data.json", "yaml"],
  ["data.json", "xml"],
  ["table.csv", "json"],
  ["table.csv", "xlsx"],
  ["notes.md", "html"],
  ["notes.md", "pdf"],
  // mammoth is primarily a Node library with a separate browser entry point,
  // so these assert that the bundler resolved it correctly inside the worker.
  ["sample.docx", "html"],
  ["sample.docx", "pdf"],
  ["sample.docx", "md"],
  // Styled HTML through the visual PDF path — a text-only render would come
  // out around 1KB, so the size floor catches a silent regression to it.
  ["styled.html", "pdf", { minBytes: 20000 }],
  // Fidelity guards. A DOCX rendered by mammoth loses colour, fonts, sizes,
  // alignment and Word rules, and lands around 10KB; a faithful render is
  // several times that. The floor is what catches a silent regression to it.
  ["rich.docx", "pdf", { minBytes: 40000 }],
  ["rich.html", "pdf", { minBytes: 30000 }],
  // A 20-page document. One tall canvas would exceed the browser ceiling and
  // come back blank, so a small output here means chunked rendering broke.
  ["long.html", "pdf", { minBytes: 2_000_000 }],
  // Formats ImageMagick claims to read but its WASM build cannot decode at
  // all — these must go through the browser-native raster path.
  ["sample.svg", "png", { minBytes: 1000 }],
  ["sample.svg", "jpg"],
  ["sample.svg", "tiff"],
  ["sample.ico", "webp"],
  ["sample.ico", "png"],
  // Zipped-XML office formats.
  ["sample.odt", "html"],
  ["sample.odt", "pdf", { minBytes: 15000 }],
  ["sample.pptx", "html"],
  ["sample.pptx", "txt"],
  ["sample.odp", "html"],
  // Legacy OLE2 binaries genuinely cannot be read client-side. The assertion
  // is that the app says so *and* tells the user how to proceed.
  ["legacy.doc", null, { expectNoTargets: /save as \.docx/i }],
  ["legacy.ppt", null, { expectNoTargets: /save as \.pptx/i }],
  ["tone.wav", "mp3"],
  ["tone.wav", "flac"],
  ["doc.pdf", "jpg"],
  ["doc.pdf", "txt"],
  ["bundle.zip", "tar"],
  ["bundle.zip", "gz"],
  // Video is the slowest path by far; these run last so a timeout here
  // doesn't mask results from every other engine.
  ["clip.webm", "mp4"],
  ["clip.webm", "gif"],
  ["clip.webm", "mp3", { expectError: /has no audio track/i }],
];

const browser = await puppeteer.launch({
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});

const results = [];
let failures = 0;

try {
  console.log(`fixtures: ${readdirSync(FIXTURES).join(", ")}\n`);

  for (const [fixture, target, options = {}] of CASES) {
    const page = await browser.newPage();
    const consoleErrors = [];
    page.on("pageerror", (error) => consoleErrors.push(error.message));
    page.on("console", (message) => {
      if (message.type() === "error") consoleErrors.push(message.text());
    });

    try {
      await page.goto(BASE_URL, { waitUntil: "networkidle2", timeout: 30_000 });

      const input = await page.waitForSelector('input[type="file"]', {
        timeout: 10_000,
      });
      await input.uploadFile(join(FIXTURES, fixture));

      if (options.expectNoTargets) {
        // A recognised-but-unconvertible file offers no target at all. What
        // matters is that the UI explains *why* and what to do about it,
        // rather than showing a bare "unsupported".
        await page.waitForFunction(
          () => /can't be converted here/i.test(document.body.innerText),
          { timeout: 15_000 },
        );

        const message = await page.evaluate(() => {
          const line = document.body.innerText
            .split("\n")
            .find((l) => /can't be converted here/i.test(l));
          return line?.trim() ?? "";
        });

        if (!options.expectNoTargets.test(message)) {
          throw new Error(
            `expected guidance matching ${options.expectNoTargets}, got: ${message}`,
          );
        }

        results.push({
          case: `${fixture} -> (none)`,
          status: "PASS",
          detail: `explained: ${message.slice(0, 90)}…`,
        });
        continue;
      }

      // Wait for detection to finish and the job row to render.
      await page.waitForSelector("select#bulk-target", { timeout: 10_000 });

      // Choose the target format on the per-file selector.
      const selected = await page.evaluate((wanted) => {
        const select = document.querySelector('select[id^="target-"]');
        if (!select) return { ok: false, reason: "no target select" };
        const option = [...select.options].find((o) => o.value === wanted);
        if (!option) {
          return {
            ok: false,
            reason: `target "${wanted}" not offered; got: ${[...select.options].map((o) => o.value).join(",")}`,
          };
        }
        select.value = wanted;
        // React listens for the native input/change event, so dispatch it
        // rather than relying on the assignment alone.
        select.dispatchEvent(new Event("change", { bubbles: true }));
        return { ok: true };
      }, target);

      if (!selected.ok) throw new Error(selected.reason);

      // Click the primary convert button on the job row.
      await page.evaluate(() => {
        const buttons = [...document.querySelectorAll("button")];
        const convert = buttons.find((b) =>
          /^Convert to/i.test(b.textContent?.trim() ?? ""),
        );
        if (!convert) throw new Error("convert button not found");
        convert.click();
      });

      if (options.expectError) {
        // Wait for the job to reach a terminal state, then assert the message.
        await page.waitForFunction(
          () =>
            [...document.querySelectorAll(".text-destructive")].some(
              (el) => (el.textContent ?? "").trim().length > 8,
            ) || document.querySelector("a[download]"),
          { timeout: 120_000 },
        );

        const message = await page.evaluate(() =>
          [...document.querySelectorAll(".text-destructive")]
            .map((el) => el.textContent?.trim())
            .filter((text) => text && text !== "Failed")
            .join(" | "),
        );

        if (!options.expectError.test(message)) {
          throw new Error(
            `expected an error matching ${options.expectError}, got: ${message || "(success)"}`,
          );
        }

        results.push({
          case: `${fixture} -> ${target}`,
          status: "PASS",
          detail: `correctly rejected: ${message}`,
        });
        continue;
      }

      // A download link only appears once the job genuinely succeeded.
      await page.waitForSelector("a[download]", { timeout: 120_000 });

      const output = await page.evaluate(async () => {
        const link = document.querySelector("a[download]");
        const response = await fetch(link.href);
        const blob = await response.blob();
        return { name: link.getAttribute("download"), size: blob.size };
      });

      // A size floor is how a *silent quality* regression is caught. A styled
      // document rendered as flat text still "succeeds" and still produces a
      // downloadable PDF — it just throws away every colour and layout. Only
      // the byte count distinguishes that from a real render.
      const floor = options.minBytes ?? 8;
      if (!output.size || output.size < floor) {
        throw new Error(
          `output suspiciously small (${output.size} bytes, expected at least ${floor})`,
        );
      }

      results.push({
        case: `${fixture} -> ${target}`,
        status: "PASS",
        detail: `${output.name} (${output.size} bytes)`,
      });
    } catch (error) {
      failures += 1;
      // Collect every destructive-styled node, not just the first: the first
      // is the "Failed" status badge, and the actual message follows it.
      const errorText = await page
        .evaluate(() =>
          [...document.querySelectorAll(".text-destructive")]
            .map((el) => el.textContent?.trim())
            .filter((text) => text && text !== "Failed")
            .join(" | "),
        )
        .catch(() => "");

      results.push({
        case: `${fixture} -> ${target}`,
        status: "FAIL",
        detail: [error.message, errorText, consoleErrors.slice(0, 2).join(" | ")]
          .filter(Boolean)
          .join(" :: "),
      });
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
}

for (const result of results) {
  const mark = result.status === "PASS" ? "PASS" : "FAIL";
  console.log(`[${mark}] ${result.case.padEnd(26)} ${result.detail}`);
}

console.log(`\n${results.length - failures}/${results.length} passed`);
process.exit(failures > 0 ? 1 : 0);

/**
 * Verifies the tools (compress, edit, OCR, PDF operations) against the built
 * static export, driving the real UI.
 *
 * Several assertions here check *quality claims* rather than mere success,
 * because every one of these tools can fail silently in a way that still
 * produces a downloadable file:
 *
 *  - "lossless" compression that quietly altered pixels
 *  - background removal that removed nothing
 *  - OCR that returned empty or garbled text
 *  - a tool reaching for a CDN, which would break the privacy promise
 *
 * Usage: node scripts/verify-tools.mjs [baseUrl]
 */
import { readFileSync } from "node:fs";

import puppeteer from "puppeteer";

const BASE_URL = process.argv[2] ?? "http://127.0.0.1:4173";

const browser = await puppeteer.launch({
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});

const results = [];
const record = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log(`[${ok ? "PASS" : "FAIL"}] ${name.padEnd(30)} ${detail}`);
};

/** Runs one tool through the UI and returns the first output plus any leaks. */
async function runTool(fixture, tool, { tweak } = {}) {
  const page = await browser.newPage();
  const offOrigin = [];
  const errors = [];

  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => {
    const url = r.url();
    if (
      !url.startsWith(BASE_URL) &&
      !url.startsWith("data:") &&
      !url.startsWith("blob:")
    ) {
      offOrigin.push(url.slice(0, 120));
    }
  });

  try {
    await page.goto(BASE_URL, { waitUntil: "networkidle2" });
    const input = await page.waitForSelector('input[type="file"]');
    await input.uploadFile(`testdata/${fixture}`);
    await page.waitForSelector('select[id^="target-"]');

    const missing = await page.evaluate((toolId) => {
      const select = document.querySelector('select[id^="target-"]');
      const value = `tool:${toolId}`;
      if (![...select.options].some((o) => o.value === value)) {
        return `tool "${toolId}" not offered`;
      }
      select.value = value;
      select.dispatchEvent(new Event("change", { bubbles: true }));
      return null;
    }, tool);
    if (missing) throw new Error(missing);

    // Open options so tool settings mount before any tweak is applied.
    await page.evaluate(() => {
      [...document.querySelectorAll("button")]
        .find((b) => /options/i.test(b.textContent ?? ""))
        ?.click();
    });
    await new Promise((r) => setTimeout(r, 350));
    if (tweak) await tweak(page);

    await page.evaluate(() => {
      const run = [...document.querySelectorAll("button")].find((b) =>
        /^(Convert to|Compress|Remove|Rotate|Add watermark|Extract|Split|Erase)/i.test(
          (b.textContent ?? "").trim(),
        ),
      );
      if (!run) throw new Error("run button not found");
      run.click();
    });

    await page.waitForFunction(
      () =>
        document.querySelector("a[download]") ||
        [...document.querySelectorAll(".text-destructive")].some(
          (el) => (el.textContent ?? "").trim().length > 8,
        ),
      { timeout: 300000 },
    );

    const outcome = await page.evaluate(async () => {
      const links = [...document.querySelectorAll("a[download]")];
      if (links.length === 0) {
        return {
          ok: false,
          message: [...document.querySelectorAll(".text-destructive")]
            .map((el) => el.textContent?.trim())
            .filter((t) => t && t !== "Failed")
            .join(" | "),
        };
      }
      const blob = await fetch(links[0].href).then((r) => r.blob());
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = "";
      for (const b of bytes) binary += String.fromCharCode(b);
      return {
        ok: true,
        count: links.length,
        name: links[0].getAttribute("download"),
        size: blob.size,
        b64: btoa(binary),
      };
    });

    return { ...outcome, offOrigin, errors };
  } finally {
    await page.close();
  }
}

// ------------------------------------------------------------- basic runs

const BASIC = [
  ["sample.png", "compress", "compress png"],
  ["sample.png", "strip-metadata", "strip metadata"],
  ["sample.png", "transform", "rotate/flip"],
  ["sample.png", "watermark", "watermark"],
  ["doc.pdf", "pdf-rotate", "rotate pdf"],
  ["doc.pdf", "pdf-split", "split pdf"],
  ["doc.pdf", "pdf-extract", "extract pdf pages"],
  ["doc.pdf", "pdf-compress", "compress pdf"],
];

for (const [fixture, tool, label] of BASIC) {
  try {
    const out = await runTool(fixture, tool);
    if (!out.ok) {
      record(label, false, out.message);
      continue;
    }
    if (out.offOrigin.length > 0) {
      record(label, false, `off-origin: ${out.offOrigin[0]}`);
      continue;
    }
    record(
      label,
      out.size > 40,
      `${out.name} (${out.size} bytes${out.count > 1 ? `, ${out.count} files` : ""})`,
    );
  } catch (error) {
    record(label, false, error.message);
  }
}

// -------------------------------------------- lossless really is lossless

try {
  const page = await browser.newPage();
  await page.goto(BASE_URL, { waitUntil: "networkidle2" });
  const input = await page.waitForSelector('input[type="file"]');
  await input.uploadFile("testdata/sample.png");
  await page.waitForSelector('select[id^="target-"]');
  await page.evaluate(() => {
    const s = document.querySelector('select[id^="target-"]');
    s.value = "tool:compress";
    s.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await page.evaluate(() => {
    [...document.querySelectorAll("button")]
      .find((b) => (b.textContent ?? "").trim() === "Compress")
      ?.click();
  });
  await page.waitForSelector("a[download]", { timeout: 120000 });

  // The reference is injected from Node rather than served from public/, so
  // verification never leaves a test fixture in the shipped build.
  const referenceB64 = readFileSync("testdata/sample.png").toString("base64");

  const compare = await page.evaluate(async (b64) => {
    const link = document.querySelector("a[download]");
    const compressed = await fetch(link.href).then((r) => r.blob());
    const original = new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], {
      type: "image/png",
    });

    async function pixels(blob) {
      const bitmap = await createImageBitmap(blob);
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext("2d");
      ctx.drawImage(bitmap, 0, 0);
      const data = ctx.getImageData(0, 0, bitmap.width, bitmap.height);
      bitmap.close();
      return data;
    }

    const a = await pixels(original);
    const b = await pixels(compressed);
    if (a.width !== b.width || a.height !== b.height) {
      return { identical: false, reason: "dimensions changed" };
    }

    let differing = 0;
    for (let i = 0; i < a.data.length; i += 1) {
      if (a.data[i] !== b.data[i]) differing += 1;
    }
    return {
      identical: differing === 0,
      differing,
      before: original.size,
      after: compressed.size,
    };
  }, referenceB64);

  await page.close();

  if (compare.error) {
    record("lossless is pixel-identical", false, compare.error);
  } else {
    const saved = Math.round((1 - compare.after / compare.before) * 100);
    record(
      "lossless is pixel-identical",
      compare.identical && compare.after < compare.before,
      compare.identical
        ? `${compare.before} -> ${compare.after} bytes (${saved}% smaller), 0 pixels changed`
        : `${compare.differing} channel values changed`,
    );
  }
} catch (error) {
  record("lossless is pixel-identical", false, error.message);
}

// ------------------------------------------------ background truly removed

try {
  // A white-backed image, since the algorithm keys on a uniform border colour.
  const out = await runTool("text-sample.png", "remove-background");
  if (!out.ok) {
    record("background becomes transparent", false, out.message);
  } else {
    const page = await browser.newPage();
    await page.goto(BASE_URL, { waitUntil: "networkidle2" });
    const alpha = await page.evaluate(async (b64) => {
      const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
      const bitmap = await createImageBitmap(
        new Blob([bytes], { type: "image/png" }),
      );
      const canvas = new OffscreenCanvas(bitmap.width, bitmap.height);
      const ctx = canvas.getContext("2d");
      ctx.drawImage(bitmap, 0, 0);
      const { data, width, height } = ctx.getImageData(
        0,
        0,
        bitmap.width,
        bitmap.height,
      );
      bitmap.close();
      // The four corners are background by definition of the algorithm.
      const corners = [
        0,
        (width - 1) * 4,
        (height - 1) * width * 4,
        ((height - 1) * width + width - 1) * 4,
      ];
      return corners.map((i) => data[i + 3]);
    }, out.b64);
    await page.close();

    const allTransparent = alpha.every((a) => a === 0);
    record(
      "background becomes transparent",
      allTransparent,
      `corner alpha: ${alpha.join(",")}`,
    );
  }
} catch (error) {
  record("background becomes transparent", false, error.message);
}

// ------------------------------------------------------------ merge PDFs

/**
 * Merge is the only N-to-1 operation, so it runs through the store rather than
 * the dispatch path every other tool shares — which makes it the one feature
 * where a defect could hide behind ten passing tests.
 */
try {
  const page = await browser.newPage();
  await page.goto(BASE_URL, { waitUntil: "networkidle2" });
  const input = await page.waitForSelector('input[type="file"]');
  await input.uploadFile("testdata/doc.pdf", "testdata/merge-b.pdf");
  await page.waitForSelector('select[id^="target-"]');

  const clicked = await page.evaluate(() => {
    const button = [...document.querySelectorAll("button")].find((b) =>
      /merge pdf/i.test(b.textContent ?? ""),
    );
    if (!button) return false;
    button.click();
    return true;
  });

  if (!clicked) {
    record("merge PDFs", false, "Merge button not offered for two PDFs");
  } else {
    await page.waitForFunction(
      () =>
        [...document.querySelectorAll("a[download]")].some((a) =>
          /merged\.pdf/i.test(a.getAttribute("download") ?? ""),
        ),
      { timeout: 120000 },
    );

    const merged = await page.evaluate(async () => {
      const link = [...document.querySelectorAll("a[download]")].find((a) =>
        /merged\.pdf/i.test(a.getAttribute("download") ?? ""),
      );
      const blob = await fetch(link.href).then((r) => r.blob());
      const bytes = new Uint8Array(await blob.arrayBuffer());
      let binary = "";
      for (const b of bytes) binary += String.fromCharCode(b);
      return { size: blob.size, b64: btoa(binary) };
    });

    // Counting pages by grepping the raw bytes does not work — PDFs pack page
    // objects into compressed object streams — so the document is parsed.
    const { PDFDocument } = await import("pdf-lib");
    const doc = await PDFDocument.load(Buffer.from(merged.b64, "base64"), {
      ignoreEncryption: true,
    });
    const pages = doc.getPageCount();

    // Two 2-page documents must come out as four pages, not two.
    record(
      "merge PDFs",
      pages === 4,
      `merged.pdf (${merged.size} bytes, ${pages} pages)`,
    );
  }
  await page.close();
} catch (error) {
  record("merge PDFs", false, error.message);
}

// ------------------------------------------------------- OCR reads text

try {
  const out = await runTool("text-sample.png", "ocr");
  if (!out.ok) {
    record("OCR reads real text", false, out.message);
  } else {
    const text = Buffer.from(out.b64, "base64").toString("utf8");
    // Assert on content, not just that something came back.
    const found = /4471/.test(text) && /1,?250/.test(text);
    record(
      "OCR reads real text",
      found,
      found ? `read "${text.split("\n")[0].slice(0, 40)}…"` : `got: ${text.slice(0, 80)}`,
    );
    if (out.offOrigin.length > 0) {
      record("OCR stays same-origin", false, out.offOrigin[0]);
    } else {
      record("OCR stays same-origin", true, "no third-party requests");
    }
  }
} catch (error) {
  record("OCR reads real text", false, error.message);
}

await browser.close();

const failed = results.filter((r) => !r.ok).length;
console.log(`\n${results.length - failed}/${results.length} passed`);
process.exit(failed > 0 ? 1 : 0);

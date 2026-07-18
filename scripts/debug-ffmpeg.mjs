/** Focused probe for the ffmpeg engine, printing whatever the page reports. */
import { join, resolve } from "node:path";

import puppeteer from "puppeteer";

const BASE_URL = process.argv[2] ?? "http://localhost:4173";
const FIXTURES = resolve(process.argv[3] ?? "testdata");

const browser = await puppeteer.launch({
  headless: true,
  args: ["--no-sandbox", "--disable-dev-shm-usage"],
});
const page = await browser.newPage();

page.on("pageerror", (e) => console.log("[pageerror]", e.message));
page.on("console", (m) => console.log(`[console.${m.type()}]`, m.text()));
page.on("requestfailed", (r) =>
  console.log("[reqfail]", r.url(), r.failure()?.errorText),
);
page.on("response", (r) => {
  if (r.status() >= 400) console.log("[http]", r.status(), r.url());
});

await page.goto(BASE_URL, { waitUntil: "networkidle2" });

const input = await page.waitForSelector('input[type="file"]');
await input.uploadFile(join(FIXTURES, "tone.wav"));
await page.waitForSelector('select[id^="target-"]');

await page.evaluate(() => {
  const select = document.querySelector('select[id^="target-"]');
  console.log("offered targets:", [...select.options].map((o) => o.value).join(","));
  select.value = "mp3";
  select.dispatchEvent(new Event("change", { bubbles: true }));
});

await page.evaluate(() => {
  const button = [...document.querySelectorAll("button")].find((b) =>
    /^Convert to/i.test(b.textContent?.trim() ?? ""),
  );
  button.click();
});

// Poll the job row rather than waiting on a selector, so we can see the
// intermediate states and whatever error text lands.
for (let i = 0; i < 60; i += 1) {
  await new Promise((r) => setTimeout(r, 2000));
  const state = await page.evaluate(() => ({
    body: document.body.innerText.slice(0, 700),
    hasDownload: Boolean(document.querySelector("a[download]")),
  }));
  if (state.hasDownload) {
    console.log("\nSUCCESS: download link present");
    break;
  }
  if (/Failed/i.test(state.body)) {
    const errors = await page.evaluate(() =>
      [...document.querySelectorAll(".text-destructive")]
        .map((el) => el.textContent?.trim())
        .filter(Boolean),
    );
    console.log("\nFAILED. Error text:\n", errors.join("\n---\n"));
    break;
  }
  if (i % 5 === 0) console.log(`...waiting (${i * 2}s)`);
}

await browser.close();

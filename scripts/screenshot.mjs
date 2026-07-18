/** Captures screenshots of the built export for a quick visual check. */
import { join, resolve } from "node:path";

import puppeteer from "puppeteer";

const BASE_URL = process.argv[2] ?? "http://localhost:4173";
const OUT = resolve(process.argv[3] ?? ".");
const FIXTURES = resolve(process.argv[4] ?? "testdata");

const browser = await puppeteer.launch({
  headless: true,
  args: ["--no-sandbox"],
});

const shots = [
  { name: "home-dark.png", path: "/", theme: "dark", width: 1280, height: 900 },
  { name: "home-light.png", path: "/", theme: "light", width: 1280, height: 900 },
  {
    name: "pair-page.png",
    path: "/convert/heic-to-jpg/",
    theme: "dark",
    width: 1280,
    height: 1000,
  },
  { name: "arabic-rtl.png", path: "/ar/", theme: "dark", width: 1280, height: 900 },
  { name: "mobile.png", path: "/", theme: "dark", width: 390, height: 844 },
];

for (const shot of shots) {
  const page = await browser.newPage();
  await page.setViewport({ width: shot.width, height: shot.height });

  // next-themes reads this before paint, so setting it ahead of navigation
  // avoids capturing a flash of the wrong theme.
  await page.evaluateOnNewDocument((theme) => {
    localStorage.setItem("theme", theme);
  }, shot.theme);

  await page.goto(BASE_URL + shot.path, { waitUntil: "networkidle2" });
  await new Promise((r) => setTimeout(r, 900));
  await page.screenshot({ path: join(OUT, shot.name) });
  await page.close();
  console.log("captured", shot.name);
}

// One shot with a populated queue, which is the state that actually matters.
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 1000 });
await page.evaluateOnNewDocument(() => localStorage.setItem("theme", "dark"));
await page.goto(BASE_URL, { waitUntil: "networkidle2" });
const input = await page.waitForSelector('input[type="file"]');
await input.uploadFile(
  join(FIXTURES, "sample.png"),
  join(FIXTURES, "table.csv"),
  join(FIXTURES, "tone.wav"),
);
await page.waitForSelector('select[id^="target-"]');
await page.evaluate(() => {
  const button = [...document.querySelectorAll("button")].find((b) =>
    /Convert all$/i.test(b.textContent?.trim() ?? ""),
  );
  button?.click();
});
await new Promise((r) => setTimeout(r, 6000));
await page.screenshot({ path: join(OUT, "queue.png") });
console.log("captured queue.png");

await browser.close();

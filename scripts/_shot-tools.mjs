import puppeteer from "puppeteer";

const out = process.argv[2];
const browser = await puppeteer.launch({ headless: true, args: ["--no-sandbox"] });
const page = await browser.newPage();
await page.setViewport({ width: 1280, height: 1100 });
await page.evaluateOnNewDocument(() => localStorage.setItem("theme", "dark"));
await page.goto("http://127.0.0.1:4173/", { waitUntil: "networkidle2" });

const input = await page.waitForSelector('input[type="file"]');
await input.uploadFile("testdata/sample.png", "testdata/doc.pdf");
await page.waitForSelector('select[id^="target-"]');

// Put the first file on the compress tool and open its options.
await page.evaluate(() => {
  const selects = [...document.querySelectorAll('select[id^="target-"]')];
  selects[0].value = "tool:compress";
  selects[0].dispatchEvent(new Event("change", { bubbles: true }));
});
await new Promise((r) => setTimeout(r, 400));
await page.evaluate(() => {
  const buttons = [...document.querySelectorAll("button")].filter((b) =>
    /options/i.test(b.textContent ?? ""),
  );
  buttons[0]?.click();
});
await new Promise((r) => setTimeout(r, 500));

// Run it so the size-saved line appears.
await page.evaluate(() => {
  [...document.querySelectorAll("button")]
    .find((b) => (b.textContent ?? "").trim() === "Compress")
    ?.click();
});
await new Promise((r) => setTimeout(r, 4000));

await page.screenshot({ path: `${out}/tools-ui.png` });
console.log("captured tools-ui.png");

await browser.close();

import { chromium } from "/usr/local/lib/node_modules/playwright/index.mjs";
const browser = await chromium.launch();
const context = await browser.newContext();
for (const mode of ["seed", "launch", "launch"]) {
  const page = await context.newPage();
  await page.goto(`http://localhost:5199/?mode=${mode}`);
  await page.waitForFunction(() => window.result !== undefined, null, { timeout: 120000 });
  const [result, calls] = await page.evaluate(() => [window.result, window.calls]);
  if (mode === "launch") { console.log(JSON.stringify(result)); console.log(calls.join("\n")); console.log("-----"); }
  await page.close();
}
await browser.close();

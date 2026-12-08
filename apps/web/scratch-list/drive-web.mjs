import { chromium } from "/usr/local/lib/node_modules/playwright/index.mjs";
const runs = Number(process.env.RUNS ?? "20");
const together = process.env.TOGETHER === "1" ? "&together=1" : "";
const browser = await chromium.launch();
const context = await browser.newContext();
const visit = async (mode) => {
  const page = await context.newPage();
  page.on("console", (m) => { if (m.type() === "error") console.error("console:", m.text()); });
  await page.goto(`http://localhost:5199/?mode=${mode}${together}`);
  await page.waitForFunction(() => window.result !== undefined, null, { timeout: 120000 });
  const result = await page.evaluate(() => window.result);
  await page.close();
  return result;
};
console.log(JSON.stringify(await visit("seed")));
await visit("launch");
const launches = [];
for (let i = 0; i < runs; i += 1) launches.push(await visit("launch"));
if (launches[0].error) { console.log(launches[0].error); process.exit(1); }
const q = (values, p) => { const s = values.toSorted((a, b) => a - b); return s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)]; };
const line = (name, pick) => { const v = launches.map(pick); return `${name}: p50 ${q(v, 0.5).toFixed(1)} ms, p90 ${q(v, 0.9).toFixed(1)} ms, max ${Math.max(...v).toFixed(1)} ms`; };
console.log([
  `${runs} fresh tabs`,
  line("store open", (e) => e.open),
  line("plans restored, from before the open", (e) => e.plans),
  line("list drawn (plans and agents restored), from before the open", (e) => e.list),
  line("list drawn, after the open", (e) => e.list - e.open),
  line("with the cold reads restored too, after the open", (e) => e.cold - e.open),
  `rows restored: ${JSON.stringify(launches[0].rows)}`,
].join("\n"));
await browser.close();

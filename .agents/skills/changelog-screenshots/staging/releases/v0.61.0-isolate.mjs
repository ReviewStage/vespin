import { chromium } from "playwright";
import { transformSync } from "esbuild";
import { readFileSync } from "node:fs";
const [, , profile, shot, out, vw, vh, kind] = process.argv;
const src = readFileSync("/workspace/repository/apps/desktop/src/renderer/shot-steps.ts", "utf8").replace(/^const SHOT = .*$/m, `const SHOT = ${JSON.stringify(shot)};`);
const js = transformSync(src, { loader: "ts" }).code;
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: Number(vw), height: Number(vh) }, deviceScaleFactor: 5, colorScheme: "dark" });
page.on("pageerror", (e) => console.error("pageerror", e.message.slice(0, 300)));
await page.goto(`http://localhost:5199/app?fixture=${profile}`, { waitUntil: "commit", timeout: 180000 });
await page.waitForTimeout(500);
await page.addScriptTag({ content: js });
await page.waitForTimeout(45000);
if (kind === "machines" && !(await page.getByText("MacBook Pro").count())) { await page.getByText("Workspace machines", { exact: true }).first().click(); await page.waitForTimeout(5000); }
const box = await page.evaluate((kind) => {
  const leaf = (t) => [...document.querySelectorAll("span, div, p, a, button, label, h1, h2, h3")].find((e) => e.children.length === 0 && e.textContent?.trim() === t);
  const card = (t) => { let e = leaf(t); while (e && !(getComputedStyle(e).borderTopLeftRadius !== "0px" && e.getBoundingClientRect().width > 300)) e = e.parentElement; return e; };
  const union = (els) => { const r = els.map((e) => e.getBoundingClientRect()); return { x: Math.min(...r.map((b) => b.left)), y: Math.min(...r.map((b) => b.top)), r: Math.max(...r.map((b) => b.right)), b: Math.max(...r.map((b) => b.bottom)) }; };
  let u;
  if (kind === "machines") u = union([card("MacBook Pro"), card("fra-01")]);
  if (kind === "gateway") u = union([card("Custom base URL")]);
  if (kind === "setup") {
    const dean = leaf("Dean Stratakos"); let m = dean; while (m && !m.querySelector("img")) m = m.parentElement;
    const said = leaf("Put Thursday's release review on everyone's calendar, with the invitations demo first.");
    u = union([m.querySelector("img"), dean, said, card("Connect Google Calendar"), leaf("Asked you")].filter(Boolean));
  }
  return { x: u.x, y: u.y, width: u.r - u.x, height: u.b - u.y };
}, kind);
console.log(JSON.stringify(box));
const pad = 6;
await page.screenshot({ path: out, clip: { x: box.x - pad, y: box.y - pad, width: box.width + 2 * pad, height: box.height + 2 * pad } });
await browser.close();

import { mkdirSync } from "node:fs";
import type { chromium, Page } from "playwright";
import { serveWeb, stillPageScript, waitForAppReady } from "../polish/driver.ts";
import { loadPlaywright } from "../polish/playwright.ts";
import { WEB_ROOT } from "../polish/see-fixture.ts";

const OUT = "/tmp/shared/gh";

type Do = (page: Page) => Promise<void>;

const btn = (page: Page, name: string, nth = 0) =>
  page.getByRole("button", { name, exact: true }).nth(nth);

const edit: Do = (p) => btn(p, "Edit").click();
const open: Do = (p) => p.getByRole("button", { name: "Repositories", exact: true }).press("Enter");

const tick =
  (name: string): Do =>
  (p) =>
    p.getByRole("checkbox", { name }).first().click();

const search =
  (words: string): Do =>
  (p) =>
    p.getByRole("textbox", { name: "Search repositories" }).last().fill(words);

const searching = [edit, tick("docs"), search("notes"), tick("release-notes")];

const foldOpen: Do = (p) =>
  p.getByRole("button", { name: "stageinc's repositories" }).first().click();

const foldStage: Do = (p) =>
  p.getByRole("button", { name: "stageinc's repositories" }).first().click();

const shots: [string, string, Do[]][] = [
  ["0-today-1-viewing", "repos=few", [foldOpen]],
  ["0-today-2-edit", "repos=few", [edit]],
  [
    "0-today-3-add",
    "repos=few",
    [(p) => p.getByRole("button", { name: "Add repository" }).click()],
  ],
  ["0-today-4-many", "repos=many", []],
];

for (const d of ["a", "b", "c"]) {
  const pre = d === "c" ? [open] : [];

  if (d === "c") shots.push(["c-0-row", "mock=c&repos=few", []]);
  shots.push([`${d}-1-viewing`, `mock=${d}&repos=few`, [...pre]]);
  shots.push([`${d}-2-edit`, `mock=${d}&repos=few`, [...pre, edit]]);
  shots.push([`${d}-3-search`, `mock=${d}&repos=few`, [...pre, ...searching]]);
  shots.push([`${d}-4-many`, `mock=${d}&repos=many`, [...pre]]);
  shots.push([`${d}-5-many-edit`, `mock=${d}&repos=many`, [...pre, edit]]);
  shots.push([`${d}-6-member`, `mock=${d}&repos=member`, [...pre, edit]]);
}

const scroll =
  (top: number): Do =>
  (p) =>
    p.locator(".ui-settings-page").evaluate((e, y) => {
      e.scrollTop = y;
    }, top);

const last = (n: string) => shots.find(([s]) => s === n)?.[2];

last("a-5-many-edit")?.push(scroll(1100));

shots.push(["a-7-edit-scrolled", "mock=a&repos=few", [edit, scroll(5000)]]);

last("b-1-viewing")?.push(foldStage);

const wanted = shots.filter(
  ([n]) => process.argv.slice(2).length === 0 || process.argv.slice(2).some((w) => n.startsWith(w)),
);

mkdirSync(OUT, { recursive: true });

async function main() {
  const web = await serveWeb(WEB_ROOT);
  const browser = await loadPlaywright<{ chromium: typeof chromium }>().chromium.launch();

  async function shoot([name, params, acts]: (typeof shots)[number]) {
    const ctx = await browser.newContext({
      viewport: { width: 1280, height: 1000 },
      deviceScaleFactor: 2,
      colorScheme: "dark",
      reducedMotion: "reduce",
    });

    try {
      await ctx.addInitScript(stillPageScript("dark"));
      const page = await ctx.newPage();
      page.on("pageerror", (e: Error) => console.log(name, "PAGE ERROR", e.message));
      await page.clock.setFixedTime(new Date("2026-10-24T09:00:00Z"));
      page.setDefaultTimeout(4000);
      await page.goto(`${web.base}app?fixture=settings-integrations&${params}`, {
        timeout: 180000,
      });
      await waitForAppReady(page, []);
      await page.addStyleTag({ content: ".ui-toast-stack{display:none!important}" });
      await page
        .locator("main,section")
        .getByRole("button", { name: "GitHub", exact: true })
        .first()
        .press("Enter");
      await page.waitForTimeout(300);

      for (const act of acts) {
        await act(page);
        await page.waitForTimeout(200);
      }

      await page.mouse.move(640, 20);
      await page.waitForTimeout(500);
      await page.screenshot({ path: `${OUT}/${name}.png`, animations: "disabled", caret: "hide" });
      console.log("ok", name);

      return true;
    } catch (e) {
      console.log("FAIL", name, String(e).split("\n").slice(0, 3).join(" | "));

      return false;
    } finally {
      await ctx.close();
    }
  }

  const queue = [...wanted];
  const first = queue.shift();

  if (first && !(await shoot(first))) process.exit(1);
  await Promise.all(
    Array.from({ length: 6 }, async () => {
      for (let s = queue.shift(); s; s = queue.shift()) await shoot(s);
    }),
  );
  await browser.close();
  await web.stop();
  process.exit(0);
}

void main();

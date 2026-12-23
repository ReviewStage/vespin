import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";

const requireFromWeb = createRequire(new URL("../../apps/web/package.json", import.meta.url));

function resolvePlaywrightPath(): string {
  const candidates: ReadonlyArray<() => string> = [
    () => requireFromWeb.resolve("playwright"),
    () => {
      const root = spawnSync("npm", ["root", "-g"], { encoding: "utf8" }).stdout.trim();

      return requireFromWeb.resolve(path.join(root, "playwright"));
    },
  ];

  for (const resolve of candidates) {
    try {
      return resolve();
    } catch {}
  }

  throw new Error(
    "Playwright is not installed: run `./scripts/bootstrap.sh` or `npm install -g playwright && playwright install chromium`",
  );
}

export function loadPlaywright<Playwright>(): Playwright {
  const resolved = resolvePlaywrightPath();

  if (process.env.PLAYWRIGHT_BROWSERS_PATH === undefined) {
    const localBrowsers = path.join(
      path.dirname(resolved),
      "node_modules",
      "playwright-core",
      ".local-browsers",
    );

    if (existsSync(localBrowsers)) process.env.PLAYWRIGHT_BROWSERS_PATH = "0";
  }

  // SAFETY: the resolved playwright package's main export is the module each caller's `Playwright` names.
  return requireFromWeb(resolved) as Playwright;
}

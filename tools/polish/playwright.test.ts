import { spawnSync } from "node:child_process";
import { expect, it } from "vitest";

const LOAD = `
import { createRequire } from "node:module";
import { loadPlaywright } from ${JSON.stringify(new URL("./playwright.ts", import.meta.url).href)};
const requireFromWeb = createRequire(${JSON.stringify(new URL("../../apps/web/package.json", import.meta.url).href)});
process.stdout.write(String(loadPlaywright() === requireFromWeb("playwright")));
`;

it("loads the Playwright pinned in apps/web where Node finds no other copy", () => {
  const { NODE_PATH: _, ...env } = process.env;

  const { stdout, stderr } = spawnSync(process.execPath, ["--input-type=module", "--eval", LOAD], {
    env,
    encoding: "utf8",
  });

  expect({ stdout, stderr }).toEqual({ stdout: "true", stderr: "" });
});

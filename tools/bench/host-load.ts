import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const repositoryRoot = path.resolve(here, "../..");
const tsx = path.join(repositoryRoot, "node_modules/.bin/tsx");
const run = path.join(here, "host-load-run.ts");
const passed = process.argv.slice(2).filter((each) => each !== "--");

const ran = spawnSync(tsx, ["--expose-gc", run, ...passed], {
  cwd: repositoryRoot,
  stdio: "inherit",
});

process.exit(ran.status ?? 1);

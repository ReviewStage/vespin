import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import path from "node:path";
import { parseArgs } from "node:util";
import {
  commitsSince,
  git,
  prepareWorktrees,
  probeVersion,
  removeWorktrees,
  sweep,
} from "./commits.js";
import { pageHtml } from "./page.js";
import { pageData } from "./series.js";
import { TOKEN_KEY_VARIABLE, TOKEN_METHOD } from "./tokens.js";

const { values } = parseArgs({
  options: {
    since: { type: "string", default: "2026-11-07T00:00:00Z" },
    ref: { type: "string", default: "origin/main" },
    stride: { type: "string", default: "40" },
    workers: { type: "string", default: "4" },
    out: { type: "string" },
  },
});

const repo = realpathSync(git(process.cwd(), "rev-parse", "--show-toplevel").trim());
const out = path.resolve(repo, values.out ?? "artifacts/prompt-size");
const stride = Number(values.stride);
const workers = Number(values.workers);

if (!Number.isInteger(stride) || stride < 1) throw new Error("--stride takes a whole number");

if (!Number.isInteger(workers) || workers < 1) throw new Error("--workers takes a whole number");

const log = (line: string) => process.stdout.write(`${line}\n`);
const shas = commitsSince(repo, values.since, values.ref);

log(`${values.ref} is ${shas.at(-1)?.slice(0, 10)}; writing to ${out}`);

mkdirSync(out, { recursive: true });

const worktrees = prepareWorktrees(repo, path.join(out, "worktrees"), workers);

try {
  const swept = await sweep({
    repo,
    shas,
    worktrees,
    cache: path.join(out, "renders", probeVersion()),
    stride,
    log,
  });

  const data = await pageData({
    repo,
    sweep: swept,
    since: values.since,
    stride,
    tokenCache: path.join(out, "tokens.json"),
    now: new Date(),
  });

  writeFileSync(path.join(out, "data.json"), JSON.stringify(data));
  writeFileSync(path.join(out, "page.html"), pageHtml(data));

  const now = data.points.at(-1);

  const tokens =
    data.tokens === TOKEN_METHOD.COUNTED
      ? "tokens counted with count_tokens"
      : `tokens estimated from characters, since ${TOKEN_KEY_VARIABLE} is not set`;

  log(`${data.points.length} points, ${data.range.skipped} commits skipped, ${tokens}`);

  if (now !== undefined) {
    log(
      `now: coding agent prompt ${now.p.coder[0]}, Manager prompt ${now.p.manager[0]}, coding agent tools ${now.t.coder[0]}, Manager tools ${now.t.manager[0]}`,
    );
  }

  log(`page: ${path.join(out, "page.html")}`);
} finally {
  removeWorktrees(repo, worktrees);
}

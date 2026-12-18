import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { Option, Schema } from "effect";

const RenderedToolSchema = Schema.Struct({
  name: Schema.String,
  description: Schema.optionalKey(Schema.String),
  input_schema: Schema.Unknown,
  loaded: Schema.Boolean,
});

const WholeRenderedSchema = Schema.Struct({
  prompts: Schema.Record(Schema.String, Schema.String),
  tools: Schema.Record(Schema.String, Schema.Array(RenderedToolSchema)),
  withTask: Schema.Array(Schema.String),
});

export type RenderedTool = typeof RenderedToolSchema.Type;

export type WholeRendered = typeof WholeRenderedSchema.Type;

const decodeWhole = Schema.decodeUnknownOption(Schema.fromJsonString(WholeRenderedSchema));

export interface Sweep {
  readonly shas: readonly string[];
  readonly digests: ReadonlyMap<number, string>;
  readonly changes: readonly number[];
  readonly renderedPath: (sha: string) => string;
}

const FAILED = "FAIL";

const SKIPPED_DIRECTORIES = new Set(["node_modules", ".git", "artifacts"]);

const PROBE = path.join(import.meta.dirname, "probe.mjs");

const PROBE_IN_WORKTREE = "packages/service/src/__prompt_size_probe.mjs";

const RENDER_TIMEOUT_MS = 120_000;

const SOURCE_PATHS = [
  "packages/*/src/**",
  ":!**/*.test.ts",
  ":!**/*.test.tsx",
  ":!**/testing/**",
  ":!**/__tests__/**",
];

export function git(repo: string, ...args: string[]): string {
  return execFileSync("git", ["-C", repo, ...args], {
    encoding: "utf8",
    maxBuffer: 1 << 28,
    stdio: ["ignore", "pipe", "pipe"],
  });
}

export function commitsSince(repo: string, since: string, ref: string): string[] {
  const shas = git(
    repo,
    "rev-list",
    "--first-parent",
    "--reverse",
    `--since=${since}`,
    ref,
    "--",
    ...SOURCE_PATHS,
  )
    .split("\n")
    .filter((line) => line !== "");

  const head = git(repo, "rev-parse", ref).trim();

  return shas.at(-1) === head ? shas : [...shas, head];
}

function linkTarget(entry: string, repo: string, worktree: string): string {
  const real = realpathSync(entry);
  const inside = real.startsWith(`${repo}/`) && !real.slice(repo.length).includes("/node_modules/");

  return inside ? path.join(worktree, real.slice(repo.length)) : real;
}

function linkInto(source: string, target: string, repo: string, worktree: string): void {
  if (existsSync(target)) return;
  symlinkSync(linkTarget(source, repo, worktree), target);
}

function farmNodeModules(repo: string, worktree: string, relative: string): void {
  const source = path.join(repo, relative, "node_modules");
  const target = path.join(worktree, relative, "node_modules");

  if (existsSync(target)) return;
  mkdirSync(target, { recursive: true });

  for (const entry of readdirSync(source)) {
    const from = path.join(source, entry);

    if (entry.startsWith("@") && lstatSync(from).isDirectory()) {
      mkdirSync(path.join(target, entry));

      for (const scoped of readdirSync(from)) {
        linkInto(path.join(from, scoped), path.join(target, entry, scoped), repo, worktree);
      }
    } else {
      linkInto(from, path.join(target, entry), repo, worktree);
    }
  }
}

function nodeModulesDirectories(repo: string, relative = "."): string[] {
  const here = path.join(repo, relative);
  const entries = readdirSync(here, { withFileTypes: true });
  const found = entries.some((entry) => entry.name === "node_modules") ? [relative] : [];

  return [
    ...found,
    ...entries
      .filter((entry) => entry.isDirectory() && !SKIPPED_DIRECTORIES.has(entry.name))
      .flatMap((entry) => nodeModulesDirectories(repo, path.join(relative, entry.name))),
  ];
}

function hoistMissing(repo: string, worktree: string): void {
  const hoisted = path.join(repo, "node_modules/.pnpm/node_modules");
  const root = path.join(worktree, "node_modules");

  for (const entry of readdirSync(hoisted)) {
    const from = path.join(hoisted, entry);

    if (entry.startsWith("@")) {
      mkdirSync(path.join(root, entry), { recursive: true });

      for (const scoped of readdirSync(from)) {
        linkInto(path.join(from, scoped), path.join(root, entry, scoped), repo, worktree);
      }
    } else {
      linkInto(from, path.join(root, entry), repo, worktree);
    }
  }
}

export function prepareWorktrees(repo: string, directory: string, count: number): string[] {
  const head = git(repo, "rev-parse", "HEAD").trim();
  const directories = nodeModulesDirectories(repo);

  return Array.from({ length: count }, (_unused, index) => {
    const worktree = path.join(directory, `w${index}`);

    if (!existsSync(worktree)) {
      mkdirSync(directory, { recursive: true });
      git(repo, "worktree", "add", "--detach", worktree, head);
    }

    for (const relative of directories) farmNodeModules(repo, worktree, relative);
    hoistMissing(repo, worktree);

    return worktree;
  });
}

export function removeWorktrees(repo: string, worktrees: readonly string[]): void {
  for (const worktree of worktrees) git(repo, "worktree", "remove", "--force", worktree);
  git(repo, "worktree", "prune");
}

export function probeVersion(): string {
  return createHash("sha1").update(readFileSync(PROBE)).digest("hex").slice(0, 12);
}

function run(command: string, args: readonly string[], cwd: string, env: NodeJS.ProcessEnv) {
  return new Promise<string>((resolve) => {
    const child = spawn(command, args, { cwd, env, stdio: ["ignore", "ignore", "pipe"] });
    let stderr = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), RENDER_TIMEOUT_MS);

    child.stderr.on("data", (chunk: Buffer) => {
      stderr = (stderr + chunk.toString()).slice(-2000);
    });
    child.on("close", () => {
      clearTimeout(timer);
      resolve(stderr);
    });
  });
}

async function renderCommit(worktree: string, sha: string, out: string): Promise<void> {
  rmSync(out, { force: true });

  try {
    git(worktree, "checkout", "-q", "--detach", "--force", sha);
  } catch {
    writeFileSync(out, JSON.stringify({ crash: "checkout failed" }));

    return;
  }

  const probe = path.join(worktree, PROBE_IN_WORKTREE);
  copyFileSync(PROBE, probe);

  const stderr = await run(path.join(worktree, "node_modules/.bin/tsx"), [probe], worktree, {
    ...process.env,
    PROMPT_SIZE_OUT: out,
  });

  rmSync(probe, { force: true });

  if (!existsSync(out)) writeFileSync(out, JSON.stringify({ crash: stderr.slice(-600) }));
}

export function readWhole(file: string): Option.Option<WholeRendered> {
  if (!existsSync(file)) return Option.none();

  return decodeWhole(readFileSync(file, "utf8")).pipe(
    Option.filter((rendered) => Object.values(rendered.tools).some((list) => list.length > 0)),
  );
}

function digestOf(file: string): string {
  return Option.match(readWhole(file), {
    onNone: () => FAILED,
    onSome: (rendered) =>
      createHash("sha1")
        .update(JSON.stringify([rendered.prompts, rendered.tools]))
        .digest("hex"),
  });
}

export function isFailed(digest: string | undefined): boolean {
  return digest === FAILED;
}

export async function sweep(options: {
  readonly repo: string;
  readonly shas: readonly string[];
  readonly worktrees: readonly string[];
  readonly cache: string;
  readonly stride: number;
  readonly log: (line: string) => void;
}): Promise<Sweep> {
  const { shas, worktrees, cache, stride, log } = options;
  const renderedPath = (sha: string) => path.join(cache, `${sha}.json`);
  const digests = new Map<number, string>();

  mkdirSync(cache, { recursive: true });

  const shaAt = (index: number): string => {
    const sha = shas[index];

    if (sha === undefined) throw new Error(`no commit at ${index}`);

    return sha;
  };

  const renderAll = async (indexes: readonly number[]) => {
    const queue = indexes.filter((index) => !existsSync(renderedPath(shaAt(index))));
    let next = 0;

    await Promise.all(
      worktrees.map(async (worktree) => {
        while (next < queue.length) {
          const index = queue[next];
          next += 1;

          if (index !== undefined)
            await renderCommit(worktree, shaAt(index), renderedPath(shaAt(index)));
        }
      }),
    );

    for (const index of indexes) digests.set(index, digestOf(renderedPath(shaAt(index))));
  };

  const samples = [
    ...new Set([
      ...Array.from({ length: Math.ceil(shas.length / stride) }, (_unused, step) => step * stride),
      shas.length - 1,
    ]),
  ].sort((a, b) => a - b);

  log(`${shas.length} commits, ${samples.length} samples`);
  await renderAll(samples);

  const differs = (a: number, b: number) => digests.get(a) !== digests.get(b);

  let intervals = samples.slice(1).flatMap((end, at) => {
    const start = samples[at];

    return start !== undefined && differs(start, end) ? [[start, end] as const] : [];
  });

  for (let round = 0; ; round += 1) {
    const open = intervals.filter(([start, end]) => end - start > 1);
    log(`round ${round}: ${intervals.length} changed intervals, ${open.length} open`);

    if (open.length === 0) break;
    await renderAll([...new Set(open.map(([start, end]) => Math.floor((start + end) / 2)))]);

    intervals = intervals.flatMap(([start, end]) => {
      if (end - start <= 1) return [[start, end] as const];
      const middle = Math.floor((start + end) / 2);

      return [
        ...(differs(start, middle) ? [[start, middle] as const] : []),
        ...(differs(middle, end) ? [[middle, end] as const] : []),
      ];
    });
  }

  return {
    shas,
    digests,
    changes: intervals.map(([, end]) => end).sort((a, b) => a - b),
    renderedPath,
  };
}

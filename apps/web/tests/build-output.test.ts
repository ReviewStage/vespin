import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync } from "node:fs";
import { readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { REDIS_ENVIRONMENT } from "@repo/database/core/redis";
import { CLIENT_PLATFORM, clientHeaders } from "@repo/features/client-identity";
import { build, type Metafile } from "esbuild";
import { afterAll, test } from "vitest";
import {
  type EmittedFunction,
  emitBuildOutput,
  functionDirectory,
  functionEntryPath,
} from "../server/build-output";
import {
  bundledFunction,
  functionBundlePlan,
  nativeBinaryFiles,
  sharpPackageFiles,
} from "../server/function-bundles";
import {
  bundlePath,
  FUNCTION_BUNDLE_DIRECTORY,
  functionPublicPath,
  webFunctions,
} from "../server/function-layout";
import { apiRewrites } from "../server/function-rewrites";

const WEB = fileURLToPath(new URL("..", import.meta.url));

const LOAD_MODULE = "await import(process.argv[1]);";

const ANSWER_REQUEST =
  "const fn = await import(process.argv[1]); const answer = await fn.default.fetch(new Request(process.argv[2], { headers: JSON.parse(process.argv[3]) })); console.log(answer.status, await answer.text()); process.exit(0);";

const CLIENT = JSON.stringify(
  clientHeaders({ platform: CLIENT_PLATFORM.DESKTOP, version: "0.0.0-test" }),
);

const PLACEHOLDER_DATABASE_URL = "postgresql://isolation:load@127.0.0.1:5432/app";

const LOAD_ENVIRONMENT = { PATH: process.env.PATH ?? "" } as const;

const LOAD_CONCURRENCY = 4;

const COMMON_JS_FORMAT = "cjs";

const SPLIT_CHUNKS = join("chunks", "");

const NAMES_LOST_BEHIND_IMPORT =
  "const lost = []; for (const [chunk, source] of JSON.parse(process.argv[1])) { const built = await import(chunk).catch((error) => error); if (built instanceof Error) { lost.push(`${chunk}: ${built.message}`); continue; } if (source === null) continue; const names = Object.keys(await import(source)).filter((name) => !(name in built)); if (names.length > 0) lost.push(`${chunk} lost ${names.join(', ')}`); } console.log(JSON.stringify(lost));";

const execFileAsync = promisify(execFile);

interface EmittedTree {
  readonly outputDirectory: string;
  readonly functions: readonly EmittedFunction[];
  readonly paths: readonly string[];
  readonly metafile: Metafile;
  readonly outdir: string;
}

let emittedTree: Promise<EmittedTree> | undefined;

afterAll(async () => {
  const tree = await emittedTree;

  if (tree === undefined) return;
  await rm(tree.outdir, { recursive: true, force: true });
  await rm(tree.outputDirectory, { recursive: true, force: true });
});

function emitFromTask(): Promise<EmittedTree> {
  emittedTree ??= emitTree();

  return emittedTree;
}

async function emitTree(): Promise<EmittedTree> {
  const task = await functionBundlePlan(WEB);
  const outdir = mkdtempSync(join(tmpdir(), "function-bundles-"));
  const { metafile } = await build({ ...task.options, outdir, write: true });
  const nativeBinaries = await nativeBinaryFiles(metafile, WEB);
  const sharpFiles = await sharpPackageFiles(metafile, WEB);
  const outputDirectory = mkdtempSync(join(tmpdir(), "build-output-"));

  const functions: EmittedFunction[] = [
    ...(await Promise.all(
      task.functions.map(async (definition) => ({
        path: functionPublicPath(definition),
        maxDuration: definition.maxDuration,
        queueTopic: definition.queueTopic,
        ...(await bundledFunction(
          { metafile, web: WEB, outdir },
          join(outdir, relative(FUNCTION_BUNDLE_DIRECTORY, bundlePath(definition))),
          (output) => [...(nativeBinaries.get(output) ?? []), ...sharpFiles(output)],
        )),
      })),
    )),
  ];

  const paths = await emitBuildOutput({ outputDirectory, functions });

  return { outputDirectory, functions, paths, metafile, outdir };
}

function emitted(tree: EmittedTree, path: string): EmittedFunction {
  const fn = tree.functions.find((each) => each.path === path);
  assert.ok(fn, path);

  return fn;
}

test("every planned function and every rewrite lands on a .func, and a queue's consumer carries its trigger", {
  timeout: 180_000,
}, async () => {
  const { outputDirectory, paths } = await emitFromTask();
  const functions = await webFunctions(WEB);
  assert.deepEqual(paths, functions.map(functionPublicPath).sort());

  for (const rewrite of apiRewrites(functions)) {
    const destination = new URL(rewrite.dest, "http://localhost");
    assert.equal(
      existsSync(functionDirectory(outputDirectory, destination.pathname.slice(1))),
      true,
      rewrite.dest,
    );
  }

  for (const consumer of functions.filter((definition) => definition.queueTopic !== undefined)) {
    const path = functionPublicPath(consumer);

    const config = JSON.parse(
      await readFile(join(functionDirectory(outputDirectory, path), ".vc-config.json"), "utf8"),
    );

    assert.deepEqual(
      config.experimentalTriggers?.map((trigger: { type: string; topic: string }) => [
        trigger.type,
        trigger.topic,
      ]),
      [["queue/v2beta", consumer.queueTopic]],
      path,
    );
  }
});

test("every chunk behind import() loads, and a CommonJS module's keeps the names Node gives it", {
  timeout: 180_000,
}, async () => {
  const { metafile, outdir } = await emitFromTask();

  const chunks = Object.entries(metafile.outputs).flatMap(([output, { entryPoint }]) =>
    entryPoint !== undefined && relative(outdir, join(WEB, output)).startsWith(SPLIT_CHUNKS)
      ? [
          [
            join(WEB, output),
            metafile.inputs[entryPoint]?.format === COMMON_JS_FORMAT ? join(WEB, entryPoint) : null,
          ] as const,
        ]
      : [],
  );

  const checked = await execFileAsync(
    process.execPath,
    ["--input-type=module", "-e", NAMES_LOST_BEHIND_IMPORT, JSON.stringify(chunks)],
    { cwd: outdir, encoding: "utf8", env: LOAD_ENVIRONMENT },
  );

  assert.deepEqual(JSON.parse(checked.stdout), []);
});

test("each .func loads with nothing above it available", { timeout: 180_000 }, async () => {
  const tree = await emitFromTask();
  const { outputDirectory, paths } = tree;

  const pending = [...paths];

  const worker = async () => {
    for (let path = pending.shift(); path !== undefined; path = pending.shift()) {
      const loaded = await execFileAsync(
        process.execPath,
        [
          "--input-type=module",
          "-e",
          LOAD_MODULE,
          functionEntryPath(outputDirectory, emitted(tree, path)),
        ],
        { cwd: functionDirectory(outputDirectory, path), encoding: "utf8", env: LOAD_ENVIRONMENT },
      ).then(
        () => undefined,
        (error: { readonly stderr?: string }) => `${path}: ${error.stderr}`,
      );

      assert.equal(loaded, undefined);
    }
  };

  await Promise.all(Array.from({ length: LOAD_CONCURRENCY }, worker));
});

test("only the photo .func carries sharp", { timeout: 180_000 }, async () => {
  const { functions } = await emitFromTask();

  const carrying = functions
    .filter((fn) => fn.files?.some((file) => file.name.includes("node_modules/sharp/")))
    .map((fn) => fn.path);

  assert.deepEqual(carrying, ["api/manager-photo.js"]);
});

test("the default .func, loaded alone, lands the fallback's requests on the hosted oRPC router", {
  timeout: 180_000,
}, async () => {
  const tree = await emitFromTask();
  const { outputDirectory } = tree;
  const grouped = (await webFunctions(WEB)).find((definition) => definition.file === "default");
  assert.ok(grouped);
  const path = functionPublicPath(grouped);

  const answered = (query: string) => {
    const run = spawnSync(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        ANSWER_REQUEST,
        functionEntryPath(outputDirectory, emitted(tree, path)),
        `https://app.test/${path}?${query}`,
        CLIENT,
      ],
      {
        cwd: functionDirectory(outputDirectory, path),
        encoding: "utf8",
        env: {
          ...LOAD_ENVIRONMENT,
          DATABASE_URL: PLACEHOLDER_DATABASE_URL,
          [REDIS_ENVIRONMENT.URL]: "http://127.0.0.1:6379",
          [REDIS_ENVIRONMENT.TOKEN]: "redis-placeholder",
        },
      },
    );

    assert.equal(run.status, 0, run.stderr);

    return run.stdout.trim().split("\n").at(-1);
  };

  assert.equal(answered("route=orpc&route-path=models"), '401 {"error":"invalid-token"}');
  assert.equal(answered("route=orpc&route-path=nope"), '404 {"error":"not-found"}');
});

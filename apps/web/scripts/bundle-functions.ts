import { execFileSync, spawnSync } from "node:child_process";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { FUNCTION_DURATION_LIMIT_SECONDS } from "@repo/features/function-duration-limit";
import { build } from "esbuild";
import {
  BUILD_OUTPUT_DIRECTORY,
  type EmittedFunction,
  emitBuildOutput,
  HAND_WRITTEN_FUNCTIONS,
} from "../server/build-output.js";
import {
  type BundledFile,
  bundledFunction,
  bundlesReaching,
  commonJsDynamicImportChunks,
  FUNCTION_METAFILE,
  functionBundlePlan,
  localOnlyReach,
  profilerBinaryFiles,
  undeclaredImports,
} from "../server/function-bundles.js";
import {
  bundlePath,
  FUNCTION_BUNDLE_DIRECTORY,
  functionPublicPath,
} from "../server/function-layout.js";
import { workflowFunction } from "../server/workflow-bundle.js";
import { agentImageContext, hostImagePin, shippedBesideFunctions } from "./agent-image.js";

const WEB = join(import.meta.dirname, "..");

const AGENT_IMAGE_DIRECTORY_READERS = [
  join(WEB, "server", "native-agents.ts"),
  join(WEB, "server", "terminal", "function.ts"),
] as const;

const SENTRY = {
  ORG: "stage-review",
  PROJECT: "vespin-web",
  ENVIRONMENT: "vercel-production",
} as const;

const WORKFLOW_FUNCTION = {
  FILE: "workflows/flow",
  PATH: "api/workflows/flow.js",
} as const;

function sentryCli(args: readonly string[]): boolean {
  const result = spawnSync("sentry-cli", args, {
    stdio: "inherit",
    env: { ...process.env, SENTRY_ORG: SENTRY.ORG, SENTRY_PROJECT: SENTRY.PROJECT },
  });

  return result.status === 0;
}

function releaseCommits(release: string): readonly string[] {
  const owner = process.env.VERCEL_GIT_REPO_OWNER;
  const slug = process.env.VERCEL_GIT_REPO_SLUG;

  if (!owner || !slug) return [];
  const previous = process.env.VERCEL_GIT_PREVIOUS_SHA;
  const range = previous ? `${previous}..${release}` : release;

  return [
    "releases",
    "set-commits",
    release,
    "--commit",
    `${owner}/${slug}@${range}`,
    "--ignore-missing",
  ];
}

function deployUrl(): readonly string[] {
  const url = process.env.VERCEL_URL;

  return url ? ["--url", `https://${url}`] : [];
}

function sentryRelease(release: string, directory: string): void {
  const steps = [
    ["sourcemaps", "inject", directory],
    ["releases", "new", release],
    releaseCommits(release),
    ["sourcemaps", "upload", "--release", release, directory],
    ["releases", "finalize", release],
    ["deploys", "new", "--release", release, "--env", SENTRY.ENVIRONMENT, ...deployUrl()],
  ].filter((step) => step.length > 0);

  for (const step of steps) {
    if (sentryCli(step)) continue;
    console.warn(
      `warning: sentry-cli ${step.slice(0, 2).join(" ")} failed, so this build's Sentry release goes on without it`,
    );
  }
}

const release =
  process.env.SENTRY_AUTH_TOKEN && process.env.VERCEL_ENV === "production"
    ? process.env.VERCEL_GIT_COMMIT_SHA
    : undefined;

const agentImage = shippedBesideFunctions(await agentImageContext(), await hostImagePin());

const workflow = await workflowFunction(WEB);

const task = await functionBundlePlan(WEB);

const bundleDirectory = join(WEB, FUNCTION_BUNDLE_DIRECTORY);

await rm(bundleDirectory, { recursive: true, force: true });

const { metafile } = await build({
  ...task.options,
  entryPoints: [...task.options.entryPoints, { in: workflow.entry, out: WORKFLOW_FUNCTION.FILE }],
  sourcemap: release === undefined ? false : "external",
  metafile: true,
  write: true,
});

const undeclared = undeclaredImports(metafile, WEB, task.externalPackages);

if (undeclared.length > 0) {
  throw new Error(
    `bundled routes reach dependencies apps/web does not declare: ${undeclared.join(", ")}`,
  );
}

const localOnly = localOnlyReach(metafile, WEB);

if (localOnly.length > 0) {
  throw new Error(
    `bundled routes reach modules only the local server may carry: ${localOnly.join(", ")}`,
  );
}

const namelessChunks = commonJsDynamicImportChunks(metafile, WEB);

if (namelessChunks.length > 0) {
  throw new Error(
    `code splitting put CommonJS modules behind import(), whose chunks export only default and drop their named exports: ${namelessChunks.join(", ")}`,
  );
}

execFileSync(
  join(WEB, "..", "..", "scripts", "assert-production-bundles.sh"),
  Object.keys(metafile.outputs)
    .filter((output) => !output.endsWith(".map"))
    .map((output) => join(WEB, output)),
  { stdio: "inherit" },
);

await writeFile(join(WEB, FUNCTION_METAFILE), JSON.stringify(metafile));

if (release !== undefined) {
  sentryRelease(release, bundleDirectory);
  await Promise.all(
    Object.keys(metafile.outputs)
      .filter((output) => output.endsWith(".map"))
      .map((output) => rm(join(WEB, output), { force: true })),
  );
}

const shipsImage = new Set(
  AGENT_IMAGE_DIRECTORY_READERS.flatMap((reader) =>
    [...bundlesReaching(metafile, WEB, reader)].map((path) => join(WEB, path)),
  ),
);

const profilerBinary = await profilerBinaryFiles(metafile, WEB);

function besideOutput(output: string): readonly BundledFile[] {
  return [
    ...(shipsImage.has(output) ? agentImage : []),
    ...[profilerBinary.get(output)].filter((file) => file !== undefined),
  ];
}

for (const [file, output] of Object.entries(metafile.outputs).filter(
  ([path]) => !path.endsWith(".map"),
)) {
  // biome-ignore lint/suspicious/noConsole: a build script's output is its log — what it wrote, and how much of it.
  console.log(`bundled ${relative(WEB, file)} (${output.bytes} bytes)`);
}

async function emittedBundle(
  bundle: string,
  emitted: Omit<EmittedFunction, "contents" | "handler" | "files">,
): Promise<EmittedFunction> {
  return {
    ...emitted,
    ...(await bundledFunction(
      { metafile, web: WEB, outdir: bundleDirectory },
      bundle,
      besideOutput,
    )),
  };
}

const emitted = await emitBuildOutput({
  outputDirectory: join(WEB, BUILD_OUTPUT_DIRECTORY),
  functions: [
    ...(await Promise.all(
      task.functions.map((definition) =>
        emittedBundle(join(WEB, bundlePath(definition)), {
          path: functionPublicPath(definition),
          maxDuration: definition.maxDuration,
          queueTopic: definition.queueTopic,
        }),
      ),
    )),
    await emittedBundle(join(bundleDirectory, `${WORKFLOW_FUNCTION.FILE}.mjs`), {
      path: WORKFLOW_FUNCTION.PATH,
      maxDuration: FUNCTION_DURATION_LIMIT_SECONDS,
      trigger: workflow.trigger,
    }),
    ...(await Promise.all(
      HAND_WRITTEN_FUNCTIONS.map(async (fn) => ({
        path: fn.path,
        contents: await readFile(join(WEB, fn.source)),
        maxDuration: undefined,
      })),
    )),
  ],
});

// biome-ignore lint/suspicious/noConsole: a build script's output is its log — the tree it left for Vercel.
console.log(
  `emitted ${BUILD_OUTPUT_DIRECTORY} with ${emitted.length} functions: ${emitted.join(", ")}`,
);

import { execFileSync } from "node:child_process";
import { readFile, rm, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { FUNCTION_DURATION_LIMIT_SECONDS } from "@repo/features/function-duration-limit";
import { sentryEsbuildPlugin } from "@sentry/esbuild-plugin";
import { type BuildOptions, build, type Metafile } from "esbuild";
import {
  BUILD_OUTPUT_DIRECTORY,
  emitBuildOutput,
  HAND_WRITTEN_FUNCTIONS,
} from "../server/build-output.js";
import {
  bundlesReaching,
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

const AGENT_IMAGE_READER = join(
  WEB,
  "..",
  "..",
  "packages",
  "service",
  "src",
  "agents",
  "coder-host",
  "agent-image.ts",
);

const SITE_DIRECTORY = "dist";

const BUNDLES_PER_BUILD = 3;

function mergedMetafile(metafiles: readonly Metafile[]): Metafile {
  return {
    inputs: Object.assign({}, ...metafiles.map((metafile) => metafile.inputs)),
    outputs: Object.assign({}, ...metafiles.map((metafile) => metafile.outputs)),
  };
}

function withSentrySourceMaps(options: BuildOptions): BuildOptions {
  const authToken = process.env.SENTRY_AUTH_TOKEN;

  if (!authToken || process.env.VERCEL_ENV !== "production") return options;

  return {
    ...options,
    sourcemap: "external",
    plugins: [
      sentryEsbuildPlugin({
        org: "stage-review",
        project: "vespin-web",
        authToken,
        sourcemaps: {
          filesToDeleteAfterUpload: [join(WEB, FUNCTION_BUNDLE_DIRECTORY, "**/*.map")],
        },
        errorHandler: (error) => {
          console.warn(
            `warning: Sentry source-map upload failed, so the build goes on without it: ${error.message}`,
          );
        },
      }),
      ...(options.plugins ?? []),
    ],
  };
}

const WORKFLOW_FUNCTION = {
  FILE: "workflows/flow",
  PATH: "api/workflows/flow.js",
} as const;

const agentImage = shippedBesideFunctions(await agentImageContext(), await hostImagePin());

const workflow = await workflowFunction(WEB);

const task = await functionBundlePlan(WEB);

await rm(join(WEB, FUNCTION_BUNDLE_DIRECTORY), { recursive: true, force: true });

const metafiles: Metafile[] = [];

for (let start = 0; start < task.options.entryPoints.length; start += BUNDLES_PER_BUILD) {
  const entryPoints = task.options.entryPoints.slice(start, start + BUNDLES_PER_BUILD);

  const batch = await build({
    ...withSentrySourceMaps({ ...task.options, entryPoints }),
    metafile: true,
    write: true,
  });

  metafiles.push(batch.metafile);
}

const workflowBatch = await build({
  ...withSentrySourceMaps({
    ...task.options,
    entryPoints: [{ in: workflow.entry, out: WORKFLOW_FUNCTION.FILE }],
  }),
  metafile: true,
  write: true,
});

metafiles.push(workflowBatch.metafile);

const metafile = mergedMetafile(metafiles);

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

execFileSync(
  join(WEB, "..", "..", "scripts", "assert-production-bundles.sh"),
  Object.keys(metafile.outputs)
    .filter((output) => !output.endsWith(".map"))
    .map((output) => join(WEB, output)),
  { stdio: "inherit" },
);

await writeFile(join(WEB, FUNCTION_METAFILE), JSON.stringify(metafile));

const shipsImage = new Set(
  [...bundlesReaching(metafile, WEB, AGENT_IMAGE_READER)].map((path) => join(WEB, path)),
);

const profilerBinary = await profilerBinaryFiles(metafile, WEB);

const workflowBundle = join(WEB, FUNCTION_BUNDLE_DIRECTORY, `${WORKFLOW_FUNCTION.FILE}.js`);

const durationOf = new Map([
  ...task.functions.map(
    (definition) => [join(WEB, bundlePath(definition)), definition.maxDuration] as const,
  ),
  [workflowBundle, FUNCTION_DURATION_LIMIT_SECONDS] as const,
]);

function besideBundle(bundle: string) {
  return [
    ...(shipsImage.has(bundle) ? agentImage : []),
    ...[profilerBinary.get(bundle)].filter((file) => file !== undefined),
  ];
}

for (const [file, output] of Object.entries(metafile.outputs)) {
  const maxDuration = durationOf.get(join(WEB, file));
  // biome-ignore lint/suspicious/noConsole: a build script's output is its log — what it wrote, and how much of it.
  console.log(
    `bundled ${relative(WEB, file)} (${output.bytes} bytes${maxDuration === undefined ? "" : `, ${maxDuration}s`})`,
  );
}

const emitted = await emitBuildOutput({
  outputDirectory: join(WEB, BUILD_OUTPUT_DIRECTORY),
  staticDirectory: join(WEB, SITE_DIRECTORY),
  functions: [
    ...(await Promise.all(
      task.functions.map(async (definition) => ({
        path: functionPublicPath(definition),
        contents: await readFile(join(WEB, bundlePath(definition))),
        maxDuration: definition.maxDuration,
        queueTopic: definition.queueTopic,
        files: besideBundle(join(WEB, bundlePath(definition))),
      })),
    )),
    {
      path: WORKFLOW_FUNCTION.PATH,
      contents: await readFile(workflowBundle),
      maxDuration: FUNCTION_DURATION_LIMIT_SECONDS,
      trigger: workflow.trigger,
      files: besideBundle(workflowBundle),
    },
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

import { copyFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { HOST_RUNNER_PROFILER } from "../src/pins.ts";

const runner = join(import.meta.dirname, "..");
const profilingNode = createRequire(join(runner, "package.json")).resolve("@sentry/profiling-node");
const cpuProfiler = createRequire(profilingNode).resolve("@sentry/node-cpu-profiler");

await Promise.all(
  Object.values(HOST_RUNNER_PROFILER).map((profiler) =>
    copyFile(join(dirname(cpuProfiler), profiler), join(runner, "dist", profiler)),
  ),
);

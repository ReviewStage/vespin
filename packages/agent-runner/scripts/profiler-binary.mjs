import { copyFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { RUNNER_UNIT } from "../src/pins.ts";

const runner = join(import.meta.dirname, "..");
const profilingNode = createRequire(join(runner, "package.json")).resolve("@sentry/profiling-node");
const cpuProfiler = createRequire(profilingNode).resolve("@sentry/node-cpu-profiler");

await copyFile(
  join(dirname(cpuProfiler), RUNNER_UNIT.PROFILER),
  join(runner, "dist", RUNNER_UNIT.PROFILER),
);

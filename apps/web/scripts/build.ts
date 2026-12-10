import { type ChildProcess, spawn } from "node:child_process";
import { join } from "node:path";
import { createInterface } from "node:readline";
import type { Readable, Writable } from "node:stream";
import { BUILD_OUTPUT_DIRECTORY, emitStaticFiles } from "../server/build-output.js";

const WEB = join(import.meta.dirname, "..");

const SITE_DIRECTORY = "dist";

const STEP = {
  CLIENT: "client",
  SERVER: "server",
  PRERENDER: "prerender",
  RUNNER: "runner",
  RUNNER_SOURCE_MAPS: "runner-source-maps",
  FUNCTIONS: "functions",
} as const;

type StepName = (typeof STEP)[keyof typeof STEP];

interface Step {
  readonly name: StepName;
  readonly command: readonly [string, ...string[]];
  readonly after: readonly StepName[];
}

const STEPS: readonly Step[] = [
  {
    name: STEP.CLIENT,
    command: ["vite", "build", "--configLoader", "runner"],
    after: [],
  },
  {
    name: STEP.SERVER,
    command: [
      "vite",
      "build",
      "--configLoader",
      "runner",
      "--ssr",
      "src/entry-server.tsx",
      "--outDir",
      "dist-server",
    ],
    after: [STEP.CLIENT],
  },
  {
    name: STEP.PRERENDER,
    command: ["tsx", "scripts/prerender.ts"],
    after: [STEP.SERVER],
  },
  {
    name: STEP.RUNNER,
    command: ["pnpm", "--filter", "@repo/agent-runner", "build"],
    after: [STEP.CLIENT],
  },
  {
    name: STEP.RUNNER_SOURCE_MAPS,
    command: ["pnpm", "--filter", "@repo/agent-runner", "upload:source-maps"],
    after: [STEP.RUNNER],
  },
  {
    name: STEP.FUNCTIONS,
    command: ["tsx", "scripts/bundle-functions.ts"],
    after: [STEP.RUNNER],
  },
];

const STOP_SIGNALS = ["SIGINT", "SIGTERM"] as const;

const MILLISECONDS_PER_SECOND = 1000;

class StepFailed extends Error {
  readonly exitCode: number;

  constructor(name: StepName, exitCode: number, reason: string) {
    super(`[${name}] failed: ${reason}`);
    this.exitCode = exitCode;
  }
}

const running = new Set<ChildProcess>();

let firstFailure: StepFailed | undefined;

function stopRunning(): void {
  for (const child of running) {
    if (child.pid !== undefined) process.kill(-child.pid, "SIGTERM");
  }
}

function failure(error: StepFailed): StepFailed {
  firstFailure ??= error;

  return error;
}

function prefixLines(input: Readable, output: Writable, name: StepName): void {
  createInterface({ input, crlfDelay: Number.POSITIVE_INFINITY }).on("line", (line) => {
    output.write(`[${name}] ${line}\n`);
  });
}

function seconds(since: number): string {
  return ((performance.now() - since) / MILLISECONDS_PER_SECOND).toFixed(1);
}

function runStep(step: Step): Promise<void> {
  const [file, ...args] = step.command;
  const started = performance.now();

  return new Promise((resolve, reject) => {
    const child = spawn(file, args, {
      cwd: WEB,
      detached: true,
      stdio: ["ignore", "pipe", "pipe"],
    });

    running.add(child);
    prefixLines(child.stdout, process.stdout, step.name);
    prefixLines(child.stderr, process.stderr, step.name);
    child.on("error", (error) => {
      running.delete(child);
      reject(failure(new StepFailed(step.name, 1, error.message)));
    });
    child.on("close", (code, signal) => {
      running.delete(child);

      if (code === 0) {
        process.stdout.write(`[${step.name}] done in ${seconds(started)}s\n`);
        resolve();

        return;
      }

      reject(failure(new StepFailed(step.name, code ?? 1, signal ?? `exit code ${code}`)));
    });
  });
}

function scheduled(steps: readonly Step[]): readonly Promise<void>[] {
  const finished = new Map<StepName, Promise<void>>();

  for (const step of steps) {
    const after = step.after.map((name) => {
      const before = finished.get(name);

      if (before === undefined) throw new Error(`${step.name} runs after ${name}, listed later`);

      return before;
    });

    const run = Promise.all(after).then(() => runStep(step));

    run.catch(stopRunning);

    finished.set(step.name, run);
  }

  return [...finished.values()];
}

async function build(): Promise<void> {
  const started = performance.now();

  for (const signal of STOP_SIGNALS) {
    process.once(signal, () => {
      stopRunning();

      process.exit(1);
    });
  }

  await Promise.allSettled(scheduled(STEPS));

  if (firstFailure !== undefined) {
    console.error(firstFailure.message);
    process.exit(firstFailure.exitCode);
  }

  await emitStaticFiles(join(WEB, BUILD_OUTPUT_DIRECTORY), join(WEB, SITE_DIRECTORY));
  process.stdout.write(`built in ${seconds(started)}s\n`);
}

await build();

import { cp, mkdir, rm, symlink, writeFile } from "node:fs/promises";
import { basename, dirname, join, posix } from "node:path";

export const BUILD_OUTPUT_DIRECTORY = join(".vercel", "output");
const BUILD_OUTPUT_VERSION = 3;

const FUNCTION_RUNTIME = "nodejs24.x";
const FUNCTION_ENTRY = "index.mjs";
const FUNCTIONS_DIRECTORY = "functions";
const STATIC_DIRECTORY = "static";
const FUNCTION_DIRECTORY_SUFFIX = ".func";
const FUNCTION_CONFIG_FILE = ".vc-config.json";

const NODE_LAUNCHER = {
  launcherType: "Nodejs",
  shouldAddHelpers: true,
} as const;

const QUEUE_TRIGGER_TYPE = "queue/v2beta";

interface QueueTrigger {
  readonly type: typeof QUEUE_TRIGGER_TYPE;
  readonly topic: string;
  readonly consumer: string;
  readonly retryAfterSeconds?: number;
  readonly initialDelaySeconds?: number;
}

function consumerNameOf(path: string): string {
  let name = "";

  for (const character of path) {
    if (character === "_") name += "__";
    else if (character === "/") name += "_S";
    else if (character === ".") name += "_D";
    else if (/[A-Za-z0-9-]/u.test(character)) name += character;
    else name += `_${(character.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(2, "0")}`;
  }

  return name;
}

interface HandWrittenFunction {
  readonly source: string;
  readonly path: string;
}

export const HAND_WRITTEN_FUNCTIONS: readonly HandWrittenFunction[] = [
  { source: posix.join("server", "feedback.mjs"), path: posix.join("api", "feedback.mjs") },
];

export interface EmittedFunction {
  readonly path: string;
  readonly contents: Uint8Array | string;
  readonly maxDuration: number | undefined;
  readonly files?: readonly { readonly name: string; readonly contents: Uint8Array }[];
  readonly queueTopic?: string | undefined;
  /** A trigger set whole where the function consumes a queue on terms of its own, as the Workflow function consumes its runs' messages. */
  readonly trigger?: QueueTrigger | undefined;
}

interface FunctionConfig {
  readonly runtime: typeof FUNCTION_RUNTIME;
  readonly handler: typeof FUNCTION_ENTRY;
  readonly launcherType: typeof NODE_LAUNCHER.launcherType;
  readonly shouldAddHelpers: typeof NODE_LAUNCHER.shouldAddHelpers;
  readonly maxDuration?: number;
  readonly experimentalTriggers?: readonly QueueTrigger[];
}

export function functionDirectory(outputDirectory: string, path: string): string {
  return join(outputDirectory, FUNCTIONS_DIRECTORY, `${path}${FUNCTION_DIRECTORY_SUFFIX}`);
}

export function functionAliasPath(path: string): string {
  return path.slice(0, path.length - posix.extname(path).length);
}

function functionConfigPath(outputDirectory: string, path: string): string {
  return join(functionDirectory(outputDirectory, path), FUNCTION_CONFIG_FILE);
}

export function functionEntryPath(outputDirectory: string, path: string): string {
  return join(functionDirectory(outputDirectory, path), FUNCTION_ENTRY);
}

function functionConfig(fn: EmittedFunction): FunctionConfig {
  const config: FunctionConfig = {
    runtime: FUNCTION_RUNTIME,
    handler: FUNCTION_ENTRY,
    ...NODE_LAUNCHER,
    ...(fn.maxDuration === undefined ? undefined : { maxDuration: fn.maxDuration }),
  };

  if (fn.trigger !== undefined) return { ...config, experimentalTriggers: [fn.trigger] };

  if (fn.queueTopic === undefined) return config;

  const trigger: QueueTrigger = {
    type: QUEUE_TRIGGER_TYPE,
    topic: fn.queueTopic,
    consumer: consumerNameOf(fn.path),
  };

  return { ...config, experimentalTriggers: [trigger] };
}

interface BuildOutputInput {
  readonly outputDirectory: string;
  readonly functions: readonly EmittedFunction[];
  readonly staticDirectory?: string;
}

export async function emitBuildOutput(input: BuildOutputInput): Promise<readonly string[]> {
  await rm(input.outputDirectory, { recursive: true, force: true });
  await mkdir(input.outputDirectory, { recursive: true });
  await writeFile(
    join(input.outputDirectory, "config.json"),
    `${JSON.stringify({ version: BUILD_OUTPUT_VERSION }, null, 2)}\n`,
  );

  if (input.staticDirectory !== undefined) {
    await cp(input.staticDirectory, join(input.outputDirectory, STATIC_DIRECTORY), {
      recursive: true,
    });
  }

  for (const fn of input.functions) {
    const directory = functionDirectory(input.outputDirectory, fn.path);
    await mkdir(directory, { recursive: true });
    await writeFile(functionEntryPath(input.outputDirectory, fn.path), fn.contents);

    for (const file of fn.files ?? []) {
      await mkdir(dirname(join(directory, file.name)), { recursive: true });
      await writeFile(join(directory, file.name), file.contents);
    }

    await writeFile(
      functionConfigPath(input.outputDirectory, fn.path),
      `${JSON.stringify(functionConfig(fn), null, 2)}\n`,
    );
    const alias = functionDirectory(input.outputDirectory, functionAliasPath(fn.path));
    await mkdir(dirname(alias), { recursive: true });
    await symlink(basename(directory), alias, "dir");
  }

  return input.functions.map((fn) => fn.path).sort();
}

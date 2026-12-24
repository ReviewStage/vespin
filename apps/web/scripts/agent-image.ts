import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, posix, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { agyInstallScript } from "@repo/agent-runner/agy-install";
import { DEBIAN_ARCH, LINUX_ARCH, RUNNER_UNIT } from "@repo/agent-runner/pins";
import { RECORDING_CURSOR_SOURCE } from "@repo/service/agents/browser/recording-cursor";
import {
  AGENT_HOST_IMAGE_FILE,
  AGENT_RUNNER_FOLDER,
  PROVISION_FILE,
  PROVISION_FILES,
  PROVISION_FOLDER,
} from "@repo/service/agents/coder-host/agent-image";
import { Schema } from "effect";

const WEB = join(import.meta.dirname, "..");

const SHARED_PROVISION_FILES = [
  PROVISION_FILE.COMMON,
  PROVISION_FILE.GH_WRAPPER,
  PROVISION_FILE.DOCKER_WRAPPER,
  PROVISION_FILE.TMUX,
] as const;

const SOURCE = {
  DIRECTORY: join(WEB, "agent-image"),
  COMMITTED: ["Dockerfile", ...SHARED_PROVISION_FILES],
  PROVISION: { name: "provision.sh", source: "cloud-provision.sh" },
  HOST_PIN: join(WEB, "agent-image", "host-image.json"),
  RUNNER_DIST: join(WEB, "..", "..", "packages", "agent-runner", "dist"),
} as const;

const HOST_SOURCE = {
  DOCKERFILE: "host.Dockerfile",
  COMMITTED: ["provision.sh", ...SHARED_PROVISION_FILES],
} as const;

const HOST_FLAG = "--host";

const RUNNER_FILES = Object.values(RUNNER_UNIT).map((name) => ({
  name,
  inContext: posix.join(AGENT_RUNNER_FOLDER, name),
}));

const HOST_RUNNER_FILES = Object.values(LINUX_ARCH).flatMap((arch) =>
  Object.values(RUNNER_UNIT).map((name) => ({
    name,
    inContext: posix.join(AGENT_RUNNER_FOLDER, DEBIAN_ARCH[arch], name),
  })),
);

const TAG_DIGITS = 24;

export interface ContextFile {
  readonly name: string;
  readonly contents: Uint8Array;
}

interface RunnerFile {
  readonly name: string;
  readonly inContext: string;
}

function runnerFiles(files: readonly RunnerFile[]): Promise<readonly ContextFile[]> {
  return Promise.all(
    files.map(async ({ name, inContext }) => {
      const path = join(SOURCE.RUNNER_DIST, name);

      const contents = await readFile(path).catch(() => {
        throw new Error(
          `${relative(WEB, path)} is missing: run \`pnpm --filter @repo/agent-runner build\` first`,
        );
      });

      return { name: inContext, contents };
    }),
  );
}

function committedFiles(names: readonly string[]): Promise<readonly ContextFile[]> {
  return Promise.all(
    names.map(async (name) => ({ name, contents: await readFile(join(SOURCE.DIRECTORY, name)) })),
  );
}

function generatedFiles(): readonly ContextFile[] {
  return [
    { name: "cursor.js", contents: Buffer.from(RECORDING_CURSOR_SOURCE, "utf8") },
    { name: "agy-install.sh", contents: Buffer.from(agyInstallScript(), "utf8") },
  ];
}

export async function agentImageContext(): Promise<readonly ContextFile[]> {
  return [
    ...(await committedFiles(SOURCE.COMMITTED)),
    {
      name: SOURCE.PROVISION.name,
      contents: await readFile(join(SOURCE.DIRECTORY, SOURCE.PROVISION.source)),
    },
    ...(await runnerFiles(RUNNER_FILES)),
    ...generatedFiles(),
  ];
}

async function hostImageContext(): Promise<readonly ContextFile[]> {
  return [
    {
      name: "Dockerfile",
      contents: await readFile(join(SOURCE.DIRECTORY, HOST_SOURCE.DOCKERFILE)),
    },
    ...(await committedFiles(HOST_SOURCE.COMMITTED)),
    ...(await runnerFiles(HOST_RUNNER_FILES)),
    ...generatedFiles(),
  ];
}

function agentImageTag(context: readonly ContextFile[]): string {
  const digest = createHash("sha256");

  for (const file of context)
    digest.update(file.name).update("\0").update(file.contents).update("\0");

  return digest.digest("hex").slice(0, TAG_DIGITS);
}

function contextFile(context: readonly ContextFile[], name: string): ContextFile {
  const file = context.find((each) => each.name === name);

  if (file === undefined) throw new Error(`the image's context holds no ${name}`);

  return file;
}

const HostImagePinSchema = Schema.fromJsonString(
  Schema.Struct({
    image: Schema.String.check(
      Schema.isPattern(/^ghcr\.io\/[a-z0-9-]+\/agent-image@sha256:[0-9a-f]{64}$/u),
    ),
  }),
);

export async function hostImagePin(): Promise<string> {
  const pin = Schema.decodeUnknownSync(HostImagePinSchema)(await readFile(SOURCE.HOST_PIN, "utf8"));

  return pin.image;
}

export function shippedBesideFunctions(
  context: readonly ContextFile[],
  hostImage: string,
): readonly ContextFile[] {
  return [
    ...PROVISION_FILES.map((name) => ({
      name: posix.join(PROVISION_FOLDER, name),
      contents: contextFile(context, name).contents,
    })),
    { name: AGENT_HOST_IMAGE_FILE, contents: Buffer.from(`${hostImage}\n`, "utf8") },
    ...RUNNER_FILES.map(({ inContext }) => contextFile(context, inContext)),
  ];
}

async function stageImage(context: readonly ContextFile[], directory: string): Promise<string> {
  await Promise.all(
    context.map(async (file) => {
      const path = join(directory, file.name);
      await mkdir(dirname(path), { recursive: true });
      await writeFile(path, file.contents);
    }),
  );

  return agentImageTag(context);
}

const executedPath = process.argv[1];

if (executedPath && import.meta.url === pathToFileURL(executedPath).href) {
  const host = process.argv[2] === HOST_FLAG;
  const directory = process.argv[host ? 3 : 2];

  if (directory === undefined)
    throw new Error(`usage: tsx scripts/agent-image.ts [${HOST_FLAG}] <directory>`);
  const context = host ? await hostImageContext() : await agentImageContext();
  // biome-ignore lint/suspicious/noConsole: the tag is the script's answer, which CI reads off its output.
  console.log(await stageImage(context, directory));
}

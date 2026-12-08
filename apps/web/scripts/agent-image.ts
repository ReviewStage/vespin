import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, posix, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { agyInstallScript } from "@repo/agent-runner/agy-install";
import { LINUX_ARCH, type LinuxArch, runnerUnitFiles } from "@repo/agent-runner/pins";
import { RECORDING_CURSOR_SOURCE } from "@repo/service/agents/browser/recording-cursor";
import {
  AGENT_HOST_IMAGE_FILE,
  AGENT_RUNNER_FOLDER,
  PROVISION_FILES,
  PROVISION_FOLDER,
} from "@repo/service/agents/coder-host/agent-image";
import { Schema } from "effect";

const WEB = join(import.meta.dirname, "..");

const SOURCE = {
  DIRECTORY: join(WEB, "agent-image"),
  COMMITTED: ["Dockerfile", "provision.sh", "tmux.conf"],
  HOST_PIN: join(WEB, "agent-image", "host-image.json"),
  RUNNER_DIST: join(WEB, "..", "..", "packages", "agent-runner", "dist"),
} as const;

const DOCKER_ARCH: Readonly<Record<LinuxArch, string>> = {
  [LINUX_ARCH.X64]: "amd64",
  [LINUX_ARCH.ARM64]: "arm64",
};

const RUNNER_FILES = Object.values(LINUX_ARCH).flatMap((arch) =>
  runnerUnitFiles(arch).map((name) => ({
    name,
    inContext: posix.join(AGENT_RUNNER_FOLDER, DOCKER_ARCH[arch], name),
  })),
);

const SHIPPED_RUNNER_FILES = [...new Set(RUNNER_FILES.map(({ name }) => name))];

const TAG_DIGITS = 24;

export interface ContextFile {
  readonly name: string;
  readonly contents: Uint8Array;
}

export async function agentImageContext(): Promise<readonly ContextFile[]> {
  const runner = await Promise.all(
    RUNNER_FILES.map(async ({ name, inContext }) => {
      const path = join(SOURCE.RUNNER_DIST, name);

      const contents = await readFile(path).catch(() => {
        throw new Error(
          `${relative(WEB, path)} is missing: run \`pnpm --filter @repo/agent-runner build\` first`,
        );
      });

      return { name: inContext, contents };
    }),
  );

  const committed = await Promise.all(
    SOURCE.COMMITTED.map(async (name) => ({
      name,
      contents: await readFile(join(SOURCE.DIRECTORY, name)),
    })),
  );

  return [
    ...committed,
    ...runner,
    { name: "cursor.js", contents: Buffer.from(RECORDING_CURSOR_SOURCE, "utf8") },
    { name: "agy-install.sh", contents: Buffer.from(agyInstallScript(), "utf8") },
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
  const runner = SHIPPED_RUNNER_FILES.map((name) => {
    const inContext = RUNNER_FILES.find((each) => each.name === name)?.inContext;
    const file = context.find((each) => each.name === inContext);

    if (file === undefined) throw new Error(`the image's context holds no ${name}`);

    return { name: posix.join(AGENT_RUNNER_FOLDER, name), contents: file.contents };
  });

  return [
    ...PROVISION_FILES.map((name) => ({
      name: posix.join(PROVISION_FOLDER, name),
      contents: contextFile(context, name).contents,
    })),
    { name: AGENT_HOST_IMAGE_FILE, contents: Buffer.from(`${hostImage}\n`, "utf8") },
    ...runner,
  ];
}

async function stageAgentImage(directory: string): Promise<string> {
  const context = await agentImageContext();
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
  const directory = process.argv[2];

  if (directory === undefined) throw new Error("usage: tsx scripts/agent-image.ts <directory>");
  // biome-ignore lint/suspicious/noConsole: the tag is the script's answer, which CI reads off its output.
  console.log(await stageAgentImage(directory));
}

import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { RUNNER_UNIT } from "@repo/agent-runner/pins";
import type { DatabaseServices } from "@repo/database/core/query";
import type { ImageNotReady, Sandbox, SandboxRegistry, SandboxUnavailable } from "@repo/sandbox";
import { Context, Data, Effect, type Ref } from "effect";

export const AGENT_HOST_IMAGE_FILE = "host-image.txt";

export const AGENT_RUNNER_FOLDER = "agent-runner";

export const PROVISION_FOLDER = "provision";

export const PROVISION_FILE = {
  SCRIPT: "provision.sh",
  COMMON: "provision-common.sh",
  HARNESSES: "provision-harnesses.sh",
  GH_WRAPPER: "gh-wrapper.sh",
  DOCKER_WRAPPER: "docker-wrapper.sh",
  TMUX: "tmux.conf",
  CURSOR: "cursor.js",
  AGY_INSTALL: "agy-install.sh",
} as const;

export const PROVISION_FILES: readonly string[] = Object.values(PROVISION_FILE);

const PROVISION_HASH_DIGITS = 24;

export class AgentImageMissing extends Data.TaggedError("AgentImageMissing") {}

export interface ImageFile {
  readonly name: string;
  readonly contents: Uint8Array;
}

export interface Provision {
  readonly hash: string;
  readonly files: readonly ImageFile[];
}

export interface AgentSnapshotSource {
  readonly snapshotId: string;
}

export interface AgentImageFiles {
  readonly runner: Effect.Effect<readonly ImageFile[], AgentImageMissing>;
  readonly provision: Effect.Effect<Provision, AgentImageMissing>;
}

type FromBase = <A, E, R>(
  create: (from: AgentSnapshotSource) => Effect.Effect<A, E, R>,
) => Effect.Effect<A, E | SandboxUnavailable | ImageNotReady, R | Sandbox>;

export type AgentBaseSeam = <A, E, R>(
  create: (from: AgentSnapshotSource) => Effect.Effect<A, E, R>,
) => Effect.Effect<
  A,
  E | SandboxUnavailable | ImageNotReady,
  R | DatabaseServices | Sandbox | SandboxRegistry
>;

export interface AgentImageService extends AgentImageFiles {
  readonly base: (
    vcpus: number | undefined,
    published?: Ref.Ref<boolean>,
  ) => Effect.Effect<AgentSnapshotSource, SandboxUnavailable | ImageNotReady, Sandbox>;
  readonly baseGone: (snapshotId: string) => Effect.Effect<void, never, Sandbox>;
  readonly fromBase: (vcpus: number | undefined, published?: Ref.Ref<boolean>) => FromBase;
}

export class AgentImage extends Context.Service<AgentImage, AgentImageService>()("AgentImage") {}

function provisionHashOf(files: readonly ImageFile[]): string {
  const digest = createHash("sha256");

  for (const file of files) {
    digest.update(file.name).update("\0").update(file.contents).update("\0");
  }

  return digest.digest("hex").slice(0, PROVISION_HASH_DIGITS);
}

function memoized<A>(read: () => Promise<A>): () => Promise<A> {
  let held: Promise<A> | undefined;

  return () => {
    if (held !== undefined) return held;
    const reading = read();
    held = reading;
    reading.catch(() => {
      if (held === reading) held = undefined;
    });

    return reading;
  };
}

const filesIn = (directory: string, names: readonly string[]) =>
  memoized(() =>
    Promise.all(
      names.map(
        async (name): Promise<ImageFile> => ({
          name,
          contents: await readFile(join(directory, name)),
        }),
      ),
    ),
  );

const imageRead = <A>(read: () => Promise<A>) =>
  Effect.tryPromise({ try: read, catch: () => new AgentImageMissing() });

export function agentImageFilesAt(directory: string): AgentImageFiles {
  const runner = filesIn(join(directory, AGENT_RUNNER_FOLDER), Object.values(RUNNER_UNIT));
  const provision = filesIn(join(directory, PROVISION_FOLDER), PROVISION_FILES);

  return {
    runner: imageRead(runner),
    provision: Effect.map(imageRead(provision), (files) => ({
      hash: provisionHashOf(files),
      files,
    })),
  };
}

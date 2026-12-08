import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { LINUX_ARCH, type LinuxArch, runnerUnitFiles } from "@repo/agent-runner/pins";
import { Context, Data, Effect, Layer } from "effect";

export const AGENT_IMAGE_REPOSITORY = "agent-image";

export const AGENT_IMAGE_FILE = "agent-image.txt";

export const AGENT_HOST_IMAGE_FILE = "host-image.txt";

export const AGENT_RUNNER_FOLDER = "agent-runner";

export class AgentImageMissing extends Data.TaggedError("AgentImageMissing") {}

interface RunnerFile {
  readonly name: string;
  readonly contents: Uint8Array;
}

export interface AgentImageService {
  readonly reference: Effect.Effect<string, AgentImageMissing>;
  readonly hostReference: Effect.Effect<string, AgentImageMissing>;
  readonly runner: (arch: LinuxArch) => Effect.Effect<readonly RunnerFile[], AgentImageMissing>;
}

export class AgentImage extends Context.Service<AgentImage, AgentImageService>()("AgentImage") {}

const builtFile = (directory: string, file: string) =>
  Effect.tryPromise({
    try: () => readFile(join(directory, file)),
    catch: () => new AgentImageMissing(),
  });

const cachedRead = (directory: string, file: string) => Effect.cached(builtFile(directory, file));

const cachedRunner = (directory: string, arch: LinuxArch) =>
  Effect.cached(
    Effect.forEach(runnerUnitFiles(arch), (name) =>
      Effect.map(
        builtFile(join(directory, AGENT_RUNNER_FOLDER), name),
        (contents): RunnerFile => ({ name, contents }),
      ),
    ),
  );

export function agentImageFromDirectory(directory: string): Layer.Layer<AgentImage> {
  return Layer.effect(
    AgentImage,
    Effect.map(
      Effect.all([
        cachedRead(directory, AGENT_IMAGE_FILE),
        cachedRead(directory, AGENT_HOST_IMAGE_FILE),
        cachedRunner(directory, LINUX_ARCH.X64),
        cachedRunner(directory, LINUX_ARCH.ARM64),
      ]),
      ([reference, hostReference, x64, arm64]) => ({
        reference: Effect.map(reference, (bytes) => bytes.toString("utf8").trim()),
        hostReference: Effect.map(hostReference, (bytes) => bytes.toString("utf8").trim()),
        runner: (arch) => (arch === LINUX_ARCH.ARM64 ? arm64 : x64),
      }),
    ),
  );
}

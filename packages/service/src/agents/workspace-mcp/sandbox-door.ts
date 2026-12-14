import { SandboxUnavailable } from "@repo/sandbox";
import { Effect, type Layer } from "effect";
import type { HttpClient } from "effect/http";
import type { InboxSandboxDoor, SandboxSelfUpload } from "../coder-host/inbox-image.js";
import {
  AgentMachine,
  type AgentMachineService,
  type SelfUpload,
} from "../machine/agent-machine.js";
import type { AdmittedConversation } from "../sessions/admitted-conversation.js";

export const SANDBOX_DOOR_MAX_BYTES = 8 * 1024 * 1024;

export type SandboxDoorRunner<R = HttpClient.HttpClient> = <A, E>(
  effect: Effect.Effect<A, E, R>,
) => Promise<A>;

export interface AgentSandboxDoors {
  readonly files: InboxSandboxDoor;
}

function streamOf(bytes: Uint8Array): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

function selfUploadDoor(
  selfUpload: SelfUpload | undefined,
  ask: <A, E>(call: (machine: AgentMachineService) => Effect.Effect<A, E>) => Promise<A>,
): SandboxSelfUpload | undefined {
  if (selfUpload === undefined) return undefined;
  const run = <A, E>(effect: Effect.Effect<A, E>) => ask(() => effect);

  return {
    probe: async (path, headBytes) => (await run(selfUpload.probe(path, headBytes))) ?? null,
    upload: (path, upload) => run(selfUpload.upload(path, upload)),
    uploadPhoneCopy: (path, kind, upload) => run(selfUpload.uploadPhoneCopy(path, kind, upload)),
    uploadBurnedVideo: (path, marks, upload) =>
      run(selfUpload.uploadBurnedVideo(path, marks, upload)),
    uploadBurnedComparisonVideo: (options, upload) =>
      run(selfUpload.uploadBurnedComparisonVideo(options, upload)),
  };
}

export function agentSandboxDoors<R>(
  run: SandboxDoorRunner<R>,
  machine: Layer.Layer<AgentMachine, never, R>,
): (admitted: AdmittedConversation) => AgentSandboxDoors {
  const ask = <A, E>(call: (machine: AgentMachineService) => Effect.Effect<A, E>) =>
    run(Effect.flatMap(AgentMachine, call).pipe(Effect.provide(machine)));

  return (admitted) => {
    const sessionId = admitted.runtimeSessionId;
    const unfound = () => Promise.reject(new SandboxUnavailable({}));

    if (sessionId === undefined) return { files: unfound };

    return {
      files: async () => ({
        checkout: await ask((each) => each.checkoutPath(sessionId)),
        selfUpload: selfUploadDoor(await ask((each) => each.selfUpload(sessionId)), ask),
        readFile: async ({ path }: { readonly path: string }) => {
          const bytes = await ask((each) => each.readFile(sessionId, path, SANDBOX_DOOR_MAX_BYTES));

          return bytes === undefined ? null : streamOf(bytes);
        },
        phoneVideo: async ({ path }: { readonly path: string }) =>
          (await ask((each) => each.phoneVideo(sessionId, path))) ?? null,
        phoneAudio: async ({ path }: { readonly path: string }) =>
          (await ask((each) => each.phoneAudio(sessionId, path))) ?? null,
        burnedVideo: async ({ path, marks }) =>
          (await ask((each) => each.burnedVideo(sessionId, path, marks))) ?? null,
        renderRecordingGif: async (options) =>
          (await ask((each) => each.renderRecordingGif(sessionId, options))) ?? null,
        burnedComparisonVideo: async (options) =>
          (await ask((each) => each.burnedComparisonVideo(sessionId, options))) ?? null,
        renderComparisonGif: async (options) =>
          (await ask((each) => each.renderComparisonGif(sessionId, options))) ?? null,
        writeFile: (file: { readonly name: string; readonly contents: Uint8Array }) =>
          ask((each) => each.writeFile(sessionId, file)),
      }),
    };
  };
}

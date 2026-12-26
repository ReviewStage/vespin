import { SandboxUnavailable } from "@repo/sandbox";
import { Effect, type Layer } from "effect";
import type { HttpClient } from "effect/http";
import type { InboxSandboxDoor, SandboxSelfUpload } from "../coder-host/inbox-image.js";
import { AgentMachine, type SelfUpload, type SessionMachine } from "../machine/agent-machine.js";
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
  run: <A, E>(effect: Effect.Effect<A, E>) => Promise<A>,
): SandboxSelfUpload | undefined {
  if (selfUpload === undefined) return undefined;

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
  return (admitted) => {
    const sessionId = admitted.runtimeSessionId;
    const unfound = () => Promise.reject(new SandboxUnavailable({}));

    if (sessionId === undefined) return { files: unfound };

    const ask = <A, E>(call: (on: SessionMachine) => Effect.Effect<A, E>) =>
      run(
        AgentMachine.pipe(
          Effect.flatMap((each) => each.onSession(sessionId)),
          Effect.flatMap(call),
          Effect.provide(machine),
        ),
      );

    return {
      files: async () => ({
        checkout: await ask((on) => on.checkoutPath),
        selfUpload: selfUploadDoor(await ask((on) => on.selfUpload), run),
        readFile: async ({ path }: { readonly path: string }) => {
          const bytes = await ask((on) => on.readFile(path, SANDBOX_DOOR_MAX_BYTES));

          return bytes === undefined ? null : streamOf(bytes);
        },
        renderRecordingGif: async (options) =>
          (await ask((on) => on.renderRecordingGif(options))) ?? null,
        renderComparison: async (options) =>
          (await ask((on) => on.renderComparison(options))) ?? null,
        writeFile: (file) => ask((on) => on.writeFile(file)),
      }),
    };
  };
}

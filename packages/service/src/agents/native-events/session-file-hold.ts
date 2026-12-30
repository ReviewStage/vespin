import { recordAgentSandboxBeat } from "@repo/database/models/agent-sandbox-holds";
import { AGENT_SANDBOX_BEAT_KIND } from "@repo/database/schemas/agent-sandbox";
import { DateTime, Effect } from "effect";
import { withRecordedSandbox } from "../agent-sandbox-open.js";
import { recordedSandboxBeatReleased } from "../sandbox-use.js";
import { type RunnerEnded, sandboxAtRunnerIdle } from "./runner-events-app.js";

const SESSION_FILE_BEAT = { kind: AGENT_SANDBOX_BEAT_KIND.COPY, holder: "session-file" } as const;

type FilesUploading = Pick<RunnerEnded, "target" | "sessionId" | "launch">;

export const sandboxHeldForFiles = Effect.fn("web/sandboxHeldForFiles")(function* ({
  sessionId,
}: FilesUploading) {
  if (sessionId === undefined) return;
  const now = yield* DateTime.nowAsDate;
  yield* withRecordedSandbox(sessionId, (sandboxName) =>
    recordAgentSandboxBeat(sandboxName, SESSION_FILE_BEAT, now).pipe(
      Effect.catch((failure) =>
        Effect.logWarning(`a session's files did not hold their sandbox: ${failure._tag}`),
      ),
    ),
  );
});

export const sandboxLetGoOfFiles = Effect.fn("web/sandboxLetGoOfFiles")(function* (
  uploading: FilesUploading,
) {
  const { sessionId, launch } = uploading;

  if (sessionId === undefined) return;
  yield* withRecordedSandbox(sessionId, (sandboxName) =>
    recordedSandboxBeatReleased(sandboxName, SESSION_FILE_BEAT),
  );
  yield* sandboxAtRunnerIdle({ ...uploading, sequence: launch });
});

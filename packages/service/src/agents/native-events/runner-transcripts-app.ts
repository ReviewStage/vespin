import {
  RUNNER_TRANSCRIPTS,
  type RunnerTranscriptCall,
  RunnerTranscriptCallSchema,
  type RunnerTranscriptLoad,
  type RunnerTranscriptPage,
  type RunnerTranscriptSessions,
  type RunnerTranscriptSubkeys,
  rolloutSubpathContained,
} from "@repo/agent-runner/protocol";
import type { DatabaseServices } from "@repo/database/core/query";
import {
  appendSessionEntries,
  deleteSessionEntries,
  listSessionEntrySessions,
  listSessionEntrySubkeys,
  loadSessionEntries,
  loadSessionEntryPage,
} from "@repo/database/models/claude-session-entries";
import { FUNCTION_BODY_LIMIT_BYTES } from "@repo/features/request-body-limit";
import type { SandboxRegistry } from "@repo/sandbox";
import { HTTP_METHOD } from "@repo/wire";
import { Effect, Layer, Option, Schema } from "effect";
import { HttpRouter, HttpServerRequest, type HttpServerResponse } from "effect/http";
import { HOSTED_HTTP_STATUS } from "../../http/http.js";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedJsonResponse,
  hostedNotFoundRoute,
  hostedRefusing,
  hostedStoreOrUnavailable,
  parseJsonBytes,
  readBodyBytesEffect,
} from "../../http/http-effect.js";
import { ANY_METHOD, type WebRoutes } from "../../route.js";
import {
  restoredSessionEntries,
  writtenSessionEntries,
} from "../../storage/session-entry-blobs.js";
import {
  sessionFileKept,
  sessionFileRead,
  sessionFileUpload,
} from "../../storage/session-files.js";
import { type AdmittedRunner, admitRunnerRequest } from "../workspace-mcp/bearer.js";
import { sandboxHeldForFiles, sandboxLetGoOfFiles } from "./session-file-hold.js";

export const RUNNER_TRANSCRIPTS_PATH = "/api/agents/runner-transcripts";

const MAX_BODY_BYTES = FUNCTION_BODY_LIMIT_BYTES;

const decodeCall = Schema.decodeUnknownOption(RunnerTranscriptCallSchema);

function keptWhereRestored(call: RunnerTranscriptCall): boolean {
  if (call.call !== RUNNER_TRANSCRIPTS.CALL.APPEND) return true;
  const { projectKey, subpath } = call.key;

  return (
    projectKey !== RUNNER_TRANSCRIPTS.CODEX_PROJECT ||
    subpath === undefined ||
    rolloutSubpathContained(subpath)
  );
}

const answerOf = Effect.fn("web/runnerTranscriptAnswer")(function* (
  runner: AdmittedRunner,
  call: RunnerTranscriptCall,
) {
  const { target, launch, runtimeSessionId: sessionId } = runner;
  const { userId, conversationId } = target;

  switch (call.call) {
    case RUNNER_TRANSCRIPTS.CALL.APPEND:
      yield* appendSessionEntries(
        userId,
        conversationId,
        call.key,
        yield* writtenSessionEntries(call.entries),
      );

      return {};
    case RUNNER_TRANSCRIPTS.CALL.LOAD: {
      const stored = yield* loadSessionEntries(userId, conversationId, call.key);

      const entries = Option.isNone(stored) ? null : yield* restoredSessionEntries(stored.value);

      return { entries } satisfies RunnerTranscriptLoad;
    }

    case RUNNER_TRANSCRIPTS.CALL.LOAD_PAGE: {
      const page = yield* loadSessionEntryPage(userId, conversationId, call.key, call.after, {
        fromLatestCompaction: call.fromLatestCompaction === true,
      });

      return {
        entries: yield* restoredSessionEntries(page.entries),
        next: page.next,
      } satisfies RunnerTranscriptPage;
    }

    case RUNNER_TRANSCRIPTS.CALL.LIST_SESSIONS: {
      const sessions = yield* listSessionEntrySessions(userId, conversationId, call.projectKey);

      return { sessions } satisfies RunnerTranscriptSessions;
    }

    case RUNNER_TRANSCRIPTS.CALL.DELETE:
      yield* deleteSessionEntries(userId, conversationId, call.key);

      return {};
    case RUNNER_TRANSCRIPTS.CALL.LIST_SUBKEYS: {
      const subkeys = yield* listSessionEntrySubkeys(userId, conversationId, call.key);

      return { subkeys } satisfies RunnerTranscriptSubkeys;
    }

    case RUNNER_TRANSCRIPTS.CALL.READ_FILE:
      return yield* sessionFileRead({ userId, conversationId, key: call.key });
    case RUNNER_TRANSCRIPTS.CALL.UPLOAD_FILE:
      return yield* sessionFileUpload({ userId, conversationId, key: call.key });
    case RUNNER_TRANSCRIPTS.CALL.KEEP_FILE:
      return yield* sessionFileKept({ userId, conversationId, key: call.key }, call.fileId);
    case RUNNER_TRANSCRIPTS.CALL.HOLD_SANDBOX:
      yield* sandboxHeldForFiles({ target, sessionId, launch });

      return {};
    case RUNNER_TRANSCRIPTS.CALL.LET_SANDBOX_GO:
      yield* sandboxLetGoOfFiles({ target, sessionId, launch });

      return {};
  }
});

const runnerTranscriptsEndpoint = /* @__PURE__ */ Effect.fn("web/runnerTranscriptsEndpoint")(
  function* (): Effect.fn.Return<
    HttpServerResponse.HttpServerResponse,
    HostedRefusal,
    HttpServerRequest.HttpServerRequest | DatabaseServices | SandboxRegistry
  > {
    const incoming = yield* HttpServerRequest.HttpServerRequest;

    if (incoming.method !== HTTP_METHOD.POST) {
      return yield* Effect.fail(HOSTED_REFUSAL.METHOD_NOT_ALLOWED);
    }

    const request = yield* Effect.orDie(HttpServerRequest.toWeb(incoming));
    const { runner } = yield* admitRunnerRequest(request);
    const body = yield* readBodyBytesEffect(MAX_BODY_BYTES);
    const call = decodeCall(yield* parseJsonBytes(body));

    if (Option.isNone(call) || !keptWhereRestored(call.value)) {
      return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    }

    const answer = yield* hostedStoreOrUnavailable(answerOf(runner, call.value));

    return hostedJsonResponse(HOSTED_HTTP_STATUS.OK, answer);
  },
);

export function runnerTranscriptsApp(): WebRoutes<DatabaseServices | SandboxRegistry> {
  return Layer.mergeAll(
    HttpRouter.add(
      ANY_METHOD,
      RUNNER_TRANSCRIPTS_PATH,
      hostedRefusing(runnerTranscriptsEndpoint()),
    ),
    hostedNotFoundRoute,
  );
}

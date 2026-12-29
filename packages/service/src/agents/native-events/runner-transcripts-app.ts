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
import { savedSessionsHome } from "@repo/database/models/agent-forks";
import { type Agent, readAgentOfConversation } from "@repo/database/models/agent-store";
import {
  appendSessionEntries,
  deleteSessionEntries,
  listSessionEntrySessions,
  listSessionEntrySubkeys,
  loadSessionEntries,
  loadSessionEntryPage,
} from "@repo/database/models/claude-session-entries";
import {
  deleteUnusedForkCheckpoints,
  type ForkCheckpoint,
  publishForkCheckpoint,
} from "@repo/database/models/fork-checkpoints";
import { FUNCTION_BODY_LIMIT_BYTES } from "@repo/features/request-body-limit";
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
import { admitRunnerRequest } from "../workspace-mcp/bearer.js";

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

function projectOf(call: RunnerTranscriptCall): string {
  return call.call === RUNNER_TRANSCRIPTS.CALL.LIST_SESSIONS
    ? call.projectKey
    : call.key.projectKey;
}

const checkpointPublished = Effect.fnUntraced(function* (
  manager: Agent,
  checkpoint: ForkCheckpoint,
) {
  if (!(yield* publishForkCheckpoint(manager, checkpoint))) return;

  yield* deleteUnusedForkCheckpoints(manager).pipe(
    Effect.catch((failure) =>
      Effect.logWarning(`a Manager's unused checkpoints were not deleted: ${failure._tag}`),
    ),
  );
});

const answerOf = Effect.fn("web/runnerTranscriptAnswer")(function* (
  userId: string,
  conversationId: string,
  call: RunnerTranscriptCall,
) {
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

    case RUNNER_TRANSCRIPTS.CALL.SAVED: {
      const manager = yield* readAgentOfConversation(userId, conversationId);

      if (Option.isSome(manager)) {
        yield* checkpointPublished(manager.value, {
          version: call.key.sessionId,
          session: call.session,
        });
      }

      return {};
    }
  }
});

const runnerTranscriptsEndpoint = /* @__PURE__ */ Effect.fn("web/runnerTranscriptsEndpoint")(
  function* (): Effect.fn.Return<
    HttpServerResponse.HttpServerResponse,
    HostedRefusal,
    HttpServerRequest.HttpServerRequest | DatabaseServices
  > {
    const incoming = yield* HttpServerRequest.HttpServerRequest;

    if (incoming.method !== HTTP_METHOD.POST) {
      return yield* Effect.fail(HOSTED_REFUSAL.METHOD_NOT_ALLOWED);
    }

    const request = yield* Effect.orDie(HttpServerRequest.toWeb(incoming));
    const { target } = (yield* admitRunnerRequest(request)).runner;
    const body = yield* readBodyBytesEffect(MAX_BODY_BYTES);
    const call = decodeCall(yield* parseJsonBytes(body));

    if (Option.isNone(call) || !keptWhereRestored(call.value)) {
      return yield* Effect.fail(HOSTED_REFUSAL.INVALID_REQUEST);
    }

    const home =
      projectOf(call.value) === RUNNER_TRANSCRIPTS.AGY_PROJECT
        ? yield* hostedStoreOrUnavailable(savedSessionsHome(target))
        : target;

    const answer = yield* hostedStoreOrUnavailable(
      answerOf(home.userId, home.conversationId, call.value),
    );

    return hostedJsonResponse(HOSTED_HTTP_STATUS.OK, answer);
  },
);

export function runnerTranscriptsApp(): WebRoutes<DatabaseServices> {
  return Layer.mergeAll(
    HttpRouter.add(
      ANY_METHOD,
      RUNNER_TRANSCRIPTS_PATH,
      hostedRefusing(runnerTranscriptsEndpoint()),
    ),
    hostedNotFoundRoute,
  );
}

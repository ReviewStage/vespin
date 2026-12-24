import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { listPublishedAgentsById } from "@repo/database/models/agent-store";
import {
  listShownAgentPictures,
  type ShownPictureLine,
} from "@repo/database/models/conversation-pictures";
import { listPages } from "@repo/database/models/task-pages";
import { PAGE_OWNER } from "@repo/features/page-wire";
import { Effect, Option, Schema } from "effect";
import { Base64 } from "effect/encoding";
import { type AgentReadCall, callerUserId, callerWorkspaceId } from "../agents/agent-tools.js";
import { ACTION_RESULT_STATUS, type WireRecord } from "../core.js";
import { logStoreFailure } from "../http/store-failure.js";
import { attachmentBytes } from "../storage/attachment-bytes.js";
import type { BlobStoreFailure } from "../storage/blob-store.js";

export const SHOWN_PICTURE_BOUNDS = {
  MAX_PICTURES: 4,
  MAX_CANDIDATES: 16,
  MAX_TOTAL_BYTES: 2_000_000,
} as const;

export function shownPicturesWords(where: string): string {
  return (
    `The pictures the agent showed ${where} come back after the answer as image content, the ` +
    `newest ${SHOWN_PICTURE_BOUNDS.MAX_PICTURES} at most and ` +
    `${SHOWN_PICTURE_BOUNDS.MAX_TOTAL_BYTES / 1_000_000} MB together, each listed on pictures by ` +
    "its id and mediaType. "
  );
}

export interface McpPicture {
  readonly data: string;
  readonly mimeType: string;
}

export class PicturedAnswer {
  constructor(
    readonly answer: WireRecord,
    readonly pictures: readonly McpPicture[],
  ) {}
}

interface ShownCall {
  readonly messageId: string;
  readonly callId: string;
}

export interface ShownWithin {
  readonly calls?: readonly ShownCall[] | undefined;
}

const isAccepted = Schema.is(
  Schema.Struct({ status: Schema.Literal(ACTION_RESULT_STATUS.ACCEPTED) }),
);

const isTaskAnswer = Schema.is(
  Schema.Struct({
    status: Schema.Literal(ACTION_RESULT_STATUS.ACCEPTED),
    task: Schema.Struct({ id: Schema.String }),
  }),
);

const isTranscriptPage = Schema.is(
  Schema.Struct({
    transcript: Schema.Array(
      Schema.Struct({
        messageId: Schema.optionalKey(Schema.String),
        callId: Schema.optionalKey(Schema.String),
      }),
    ),
  }),
);

function quietly<A>(
  effect: Effect.Effect<A, StoreFailure | BlobStoreFailure, DatabaseServices>,
  fallback: A,
): Effect.Effect<A, never, DatabaseServices> {
  return effect.pipe(
    Effect.tapError(logStoreFailure),
    Effect.catch(() => Effect.succeed(fallback)),
  );
}

export const withTaskPages = (
  call: AgentReadCall,
  answer: WireRecord,
): Effect.Effect<WireRecord, never, DatabaseServices> => {
  if (!isTaskAnswer(answer)) return Effect.succeed(answer);
  const userId = callerUserId(call.caller);

  return quietly(
    Effect.gen(function* () {
      const pages = yield* listPages(yield* memberDb(userId), {
        kind: PAGE_OWNER.TASK,
        taskId: answer.task.id,
      });

      const agentIds = [...new Set(pages.flatMap((page) => page.shownBy?.agentId ?? []))];
      const agents = yield* listPublishedAgentsById(userId, agentIds);
      const names = new Map(agents.map(({ agent }) => [agent.id, agent.title ?? agent.model]));

      return {
        ...answer,
        pages: pages.map((page) => ({
          id: page.id,
          title: page.title,
          newestVersion: page.version,
          shownBy:
            page.shownBy === undefined
              ? null
              : { agentId: page.shownBy.agentId, name: names.get(page.shownBy.agentId) ?? null },
        })),
      };
    }),
    answer,
  );
};

export function transcriptWithin(
  answer: WireRecord,
  asked: { readonly worker?: string | undefined; readonly call?: ShownCall | undefined },
): ShownWithin | undefined {
  if (asked.worker !== undefined) return undefined;

  if (asked.call !== undefined) {
    return { calls: [{ messageId: asked.call.messageId, callId: asked.call.callId }] };
  }

  if (!isTranscriptPage(answer)) return undefined;

  return {
    calls: answer.transcript.flatMap(({ messageId, callId }) =>
      messageId === undefined || callId === undefined ? [] : [{ messageId, callId }],
    ),
  };
}

interface ReadPicture {
  readonly line: ShownPictureLine;
  readonly bytes: Uint8Array;
}

const readWithinBounds = (
  lines: readonly ShownPictureLine[],
): Effect.Effect<readonly ReadPicture[], never, DatabaseServices> =>
  Effect.gen(function* () {
    const read: ReadPicture[] = [];
    let total = 0;

    for (const line of lines) {
      if (read.length === SHOWN_PICTURE_BOUNDS.MAX_PICTURES) break;

      if (total + line.byteCount > SHOWN_PICTURE_BOUNDS.MAX_TOTAL_BYTES) continue;
      const bytes = yield* quietly(attachmentBytes(line.body), Option.none());

      if (Option.isNone(bytes)) continue;
      total += line.byteCount;
      read.push({ line, bytes: bytes.value });
    }

    return read;
  });

export const withShownPictures = (
  call: AgentReadCall,
  agentId: string,
  within: ShownWithin | undefined,
  answer: WireRecord,
): Effect.Effect<WireRecord | PicturedAnswer, never, DatabaseServices> => {
  if (within === undefined || !isAccepted(answer)) return Effect.succeed(answer);

  return quietly(
    Effect.gen(function* () {
      const lines = yield* listShownAgentPictures({
        userId: callerUserId(call.caller),
        organizationId: callerWorkspaceId(call.caller),
        agentId,
        ...(within.calls === undefined ? undefined : { calls: within.calls }),
        limit: SHOWN_PICTURE_BOUNDS.MAX_CANDIDATES,
      });

      const shown = yield* readWithinBounds(lines);

      if (shown.length === 0) return answer;

      return new PicturedAnswer(
        {
          ...answer,
          pictures: shown.map(({ line }) => ({ id: line.id, mediaType: line.contentType })),
        },
        shown.map(({ line, bytes }) => ({
          data: Base64.encode(bytes),
          mimeType: line.contentType,
        })),
      );
    }),
    answer,
  );
};

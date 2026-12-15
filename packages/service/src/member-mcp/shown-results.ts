import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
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

export interface ShownWithin {
  readonly messageIds?: readonly string[] | undefined;
  readonly callId?: string | undefined;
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
    transcript: Schema.Array(Schema.Struct({ messageId: Schema.optionalKey(Schema.String) })),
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
      const pages = yield* listPages(userId, { kind: PAGE_OWNER.TASK, taskId: answer.task.id });
      const agentIds = [...new Set(pages.flatMap((page) => page.shownBy?.agentId ?? []))];
      const agents = yield* listPublishedAgentsById(userId, agentIds);
      const titles = new Map(agents.map(({ agent }) => [agent.id, agent.title]));

      return {
        ...answer,
        pages: pages.map((page) => ({
          id: page.id,
          title: page.title,
          newestVersion: page.version,
          shownBy:
            page.shownBy === undefined
              ? null
              : { agentId: page.shownBy.agentId, name: titles.get(page.shownBy.agentId) ?? null },
        })),
      };
    }),
    answer,
  );
};

export function transcriptWithin(
  answer: WireRecord,
  asked: { readonly worker?: string | undefined; readonly call?: ShownWithin | undefined },
): ShownWithin | undefined {
  if (asked.worker !== undefined) return undefined;

  if (asked.call !== undefined) return asked.call;

  if (!isTranscriptPage(answer)) return undefined;

  return { messageIds: [...new Set(answer.transcript.flatMap((entry) => entry.messageId ?? []))] };
}

function boundedLines(lines: readonly ShownPictureLine[]): readonly ShownPictureLine[] {
  const kept: ShownPictureLine[] = [];
  let total = 0;

  for (const line of lines) {
    if (total + line.byteCount > SHOWN_PICTURE_BOUNDS.MAX_TOTAL_BYTES) continue;
    total += line.byteCount;
    kept.push(line);
  }

  return kept;
}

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
        ...(within.messageIds === undefined ? undefined : { messageIds: within.messageIds }),
        ...(within.callId === undefined ? undefined : { callId: within.callId }),
        limit: SHOWN_PICTURE_BOUNDS.MAX_PICTURES,
      });

      const read = yield* Effect.forEach(boundedLines(lines), (line) =>
        Effect.map(
          attachmentBytes(line.body),
          Option.map((bytes) => ({ line, bytes })),
        ),
      );

      const shown = read.flatMap((each) => (Option.isSome(each) ? [each.value] : []));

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

import {
  AGENT_CALL_FAILURE,
  type AgentInboxMessagedView,
  type AgentInboxStartFrom,
  type AgentInboxStartParams,
  agentInboxStartFromSchema,
  agentInboxStartParamsSchema,
} from "@repo/features/agent-view";
import { WRITE_UNTAKEN, writeUntakenOf } from "@repo/features/keyed-write";
import {
  type AnyWrite,
  anyWrite,
  type EntityPool,
  type FieldChange,
  fieldKind,
  type WriteDeclaration,
} from "@repo/sync";
import { Deferred, Effect, Option, Schema, type Scope, Stream } from "effect";
import type { AppInboxStartOut, AppInboxStartRefused } from "./app-state.js";

const INBOX_START_QUEUED = "agents.inboxStart";

const UNANSWERED = { failure: AGENT_CALL_FAILURE.UNANSWERED } as const;

const startOutSchema = Schema.Struct({
  ...agentInboxStartParamsSchema.fields,
  from: agentInboxStartFromSchema,
  at: Schema.Number,
});

type StartAsked = typeof startOutSchema.Type;

const decodeStart = Schema.decodeUnknownOption(startOutSchema);

const NO_ROW = fieldKind((row: { readonly id: string }) => row.id);

type InboxStartOut = AppInboxStartOut;

interface AppInboxStartsTold {
  readonly starts: readonly InboxStartOut[];
  readonly refused: readonly AppInboxStartRefused[];
}

export interface InboxStartsDependencies {
  readonly pool: EntityPool;
  readonly send: (request: AgentInboxStartParams) => Effect.Effect<AgentInboxMessagedView>;
  readonly confirm: (txid: string | undefined) => Effect.Effect<void>;
  readonly tell: (starts: AppInboxStartsTold) => void;
  readonly now: () => number;
}

export interface InboxStarts {
  readonly start: (
    params: AgentInboxStartParams & { readonly from: AgentInboxStartFrom },
  ) => Effect.Effect<AgentInboxMessagedView>;
  readonly queueable: AnyWrite;
  readonly watch: Effect.Effect<void, never, Scope.Scope>;
  readonly reset: Effect.Effect<void>;
}

function outOf(asked: StartAsked): InboxStartOut {
  return {
    key: asked.clientKey,
    itemId: asked.from.itemId,
    taskId: asked.from.taskId ?? null,
    text: asked.text,
    attachments: asked.attachments ?? [],
    at: asked.at,
  };
}

export function inboxStarts(dependencies: InboxStartsDependencies): InboxStarts {
  const { pool } = dependencies;

  const asked = new Map<
    string,
    { readonly out: InboxStartOut; readonly answer: Deferred.Deferred<AgentInboxMessagedView> }
  >();

  const refused = new Map<string, AppInboxStartRefused>();

  let told = "";

  const tellNow = () => {
    const out = new Map([...asked].map(([key, each]) => [key, each.out]));

    for (const entry of pool.queued()) {
      if (entry.name !== INBOX_START_QUEUED) continue;
      const kept = decodeStart(entry.input);

      if (Option.isSome(kept) && !out.has(kept.value.clientKey)) {
        out.set(kept.value.clientKey, outOf(kept.value));
      }
    }

    const starts = [...out.values()].toSorted((one, other) => one.at - other.at);
    const refusedNow = [...refused.values()];
    const keys = JSON.stringify([starts.map((each) => each.key), [...refused.keys()]]);

    if (keys === told) return;
    told = keys;
    dependencies.tell({ starts, refused: refusedNow });
  };

  const declaration: WriteDeclaration<
    { readonly id: string },
    FieldChange<{ readonly id: string }>,
    StartAsked,
    AgentInboxMessagedView
  > = {
    kind: NO_ROW,
    keys: () => [],
    change: () => () => ({}),
    send: (input) => {
      const { from: _from, at: _at, ...request } = input;

      return Effect.map(dependencies.send(request), (answer) => {
        if (!("failure" in answer)) return { answer, txid: answer.txid };

        if (writeUntakenOf(answer.cause) === WRITE_UNTAKEN.UNANSWERED) {
          return { refused: answer, unanswered: true as const };
        }

        if (!asked.has(input.clientKey)) {
          refused.set(input.clientKey, { ...outOf(input), failure: answer.failure });
          tellNow();
        }

        return { refused: answer };
      });
    },
    queue: {
      name: INBOX_START_QUEUED,
      input: startOutSchema,
      queued: () => UNANSWERED,
      holds: () => true,
    },
  };

  const start: InboxStarts["start"] = (params) =>
    Effect.gen(function* () {
      const key = params.clientKey;
      const standing = asked.get(key);

      if (standing !== undefined) return yield* Deferred.await(standing.answer);
      refused.delete(key);
      const input: StartAsked = { ...params, at: dependencies.now() };
      const answer = yield* Deferred.make<AgentInboxMessagedView>();
      asked.set(key, { out: outOf(input), answer });
      tellNow();

      return yield* pool.write(declaration, input).pipe(
        Effect.tap((written) =>
          "failure" in written ? Effect.void : dependencies.confirm(written.txid),
        ),
        Effect.tap((written) => Deferred.succeed(answer, written)),
        Effect.ensuring(
          Effect.andThen(
            Deferred.succeed(answer, UNANSWERED),
            Effect.sync(() => {
              asked.delete(key);
              tellNow();
            }),
          ),
        ),
      );
    });

  const watch = Effect.asVoid(
    Effect.forkScoped(Stream.runForEach(pool.queueMoves, () => Effect.sync(tellNow))),
  );

  const reset = Effect.sync(() => {
    refused.clear();
    tellNow();
  });

  return { start, queueable: anyWrite(declaration), watch, reset };
}

/**
 * inbox-starts.ts -- a new Inbox thread started from an item's box behind Instant surfaces: a write that may wait, kept across a relaunch under its client key, and the starts still out, each drawn beside the item it was pressed from.
 *
 * The service mints a thread's id as it starts it, so a start draws no row
 * of its own before it answers. It stands instead as a line at the end of
 * the thread it was pressed from, Sending, as a reply on its way does: the
 * host tells every window the starts still out (`InboxStartOut`), those
 * asked since launch and those a launch before kept waiting, which the pool
 * lays back from the store (`requeue`). The start is sent under its own
 * client key on every attempt, which the service starts one thread for
 * however many times it arrives, and a second ask under a key still out
 * joins the first rather than sending again. Its caller hears it only once
 * the service answered it (`QueuedWrite.holds`), the new thread then
 * carried by the account's reads, or refused, which the window draws as
 * Not delivered with why.
 */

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

/** The name a start waiting for the service is kept under on disk, which a launch lays it back by. */
const INBOX_START_QUEUED = "agents.inboxStart";

const UNANSWERED = { failure: AGENT_CALL_FAILURE.UNANSWERED } as const;

/** A start as it waits: what the window asked, the item it was pressed from, and when, so a launch draws it where and when it was pressed. */
const startOutSchema = Schema.Struct({
  ...agentInboxStartParamsSchema.fields,
  from: agentInboxStartFromSchema,
  at: Schema.Number,
});

type StartAsked = typeof startOutSchema.Type;

const decodeStart = Schema.decodeUnknownOption(startOutSchema);

/** A kind no start draws a row of, since a thread's id is the service's to mint. */
const NO_ROW = fieldKind((row: { readonly id: string }) => row.id);

/** A start still out, as a window draws it at the end of the thread it was pressed from. */
type InboxStartOut = AppInboxStartOut;

/** What the windows are told of the starts. */
interface AppInboxStartsTold {
  readonly starts: readonly InboxStartOut[];
  readonly refused: readonly AppInboxStartRefused[];
}

export interface InboxStartsDependencies {
  readonly pool: EntityPool;
  /** Sends the service's request, answering what it answered. */
  readonly send: (request: AgentInboxStartParams) => Effect.Effect<AgentInboxMessagedView>;
  /** Waits for the account's reads to carry a start the service took. */
  readonly confirm: (txid: string | undefined) => Effect.Effect<void>;
  /** Tells the windows the starts out now, oldest pressed first, and those laid back that the service refused since launch. */
  readonly tell: (starts: AppInboxStartsTold) => void;
  readonly now: () => number;
}

export interface InboxStarts {
  /** Starts the thread, drawn out beside the item it was pressed from until the service answers, its caller answered then. */
  readonly start: (
    params: AgentInboxStartParams & { readonly from: AgentInboxStartFrom },
  ) => Effect.Effect<AgentInboxMessagedView>;
  /** The start's declaration, as the pool lays a waiting one back by. */
  readonly queueable: AnyWrite;
  /** Tells the starts out each time the waiting writes move, for the caller's scope. */
  readonly watch: Effect.Effect<void, never, Scope.Scope>;
  /** Lets go of the refused starts told, as a sign-out does, so none reaches the next account. */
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

/** The starts, none out yet. */
export function inboxStarts(dependencies: InboxStartsDependencies): InboxStarts {
  const { pool } = dependencies;

  // Each start asked since launch and not yet answered, by its client key, and what its caller waits on.
  const asked = new Map<
    string,
    { readonly out: InboxStartOut; readonly answer: Deferred.Deferred<AgentInboxMessagedView> }
  >();

  // Each start laid back from a launch before that the service refused, by its client key, which no caller is left to hear.
  const refused = new Map<string, AppInboxStartRefused>();

  let told = "";

  /** The starts out now: those asked since launch, and those still waiting that a launch before kept. */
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

    // Note that the windows are told only as the starts out move, not each time another write waits or goes.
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

        // Note that a start laid back from a launch before has no caller to keep it as Not delivered, so the windows are told it, its words with it.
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

      // Note that a second ask under a key still out joins the first, so it is sent once.
      if (standing !== undefined) return yield* Deferred.await(standing.answer);
      // Note that one refused before and asked again, as Retry asks it, is out again rather than refused.
      refused.delete(key);
      const input: StartAsked = { ...params, at: dependencies.now() };
      const answer = yield* Deferred.make<AgentInboxMessagedView>();
      asked.set(key, { out: outOf(input), answer });
      tellNow();

      // Note that the line stands until the account's reads carry the thread it started, so it is never gone before the thread is drawn.
      // Note that a start cut off answers whoever joined it as unanswered, so none waits on it forever.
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

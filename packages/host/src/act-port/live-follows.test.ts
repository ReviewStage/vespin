import { expect, it } from "@effect/vitest";
import type { AgentSuggestion } from "@repo/features/agent-suggestion-live";
import { LIVE_READ } from "@repo/features/live-wire";
import { Deferred, Effect } from "effect";
import { vi } from "vitest";
import { ACT_KIND } from "../acts.js";
import { NO_AGENT_SUGGESTIONS } from "../app-state.js";
import { HOST_ACTS } from "../contract/index.js";
import { NOT_STORED } from "../held-kept.js";
import { heldSlice } from "../live-collection.js";
import { liveFollowProcedures } from "./live-follows.js";
import { testActPort } from "./testing.js";

const A = "agent-a";

const FIRST: readonly AgentSuggestion[] = [{ threadRoot: "root", text: "Merge it." }];

const SECOND: readonly AgentSuggestion[] = [{ threadRoot: "root", text: "Ship it." }];

const PANEL = { sender: undefined, panel: true };

const subject = (live: boolean) =>
  Effect.gen(function* () {
    const calls: string[] = [];
    const held = yield* Deferred.make<void>();
    const released = yield* Deferred.make<void>();

    const slice = yield* heldSlice<typeof LIVE_READ.AGENT_SUGGESTION, string>({
      slice: LIVE_READ.AGENT_SUGGESTION,
      empty: NO_AGENT_SUGGESTIONS,
      path: (agentId) => [agentId],
      gate: () => true,
      follow: () => Effect.never,
      tell: () => undefined,
      kept: NOT_STORED,
    });

    let listeners = 0;

    const port = testActPort(
      liveFollowProcedures(HOST_ACTS, {
        AGENTS_SUGGESTION_FOLLOW: {
          hold: ({ agentId }) =>
            Effect.acquireRelease(
              Effect.andThen(
                Effect.sync(() => void calls.push(`hold ${agentId}`)),
                Deferred.succeed(held, undefined),
              ),
              () =>
                Effect.andThen(
                  Effect.sync(() => void calls.push(`release ${agentId}`)),
                  Deferred.succeed(released, undefined),
                ),
            ),
          retry: ({ agentId }) => Effect.sync(() => void calls.push(`retry ${agentId}`)),
          ...(live && {
            live: ({ agentId }: { readonly agentId: string }) => {
              const read = slice.live(agentId);

              return {
                slice: read.slice,
                get read() {
                  return read.read;
                },
                subscribe: (listener: () => void) => {
                  const unsubscribe = read.subscribe(listener);
                  listeners += 1;

                  return () => {
                    listeners -= 1;
                    unsubscribe();
                  };
                },
              };
            },
          }),
        },
      }),
    );

    yield* Effect.addFinalizer(() => Effect.sync(port.close));
    const client = port.as(PANEL);

    const stream = yield* Effect.promise(() =>
      client[ACT_KIND.AGENTS_SUGGESTION_FOLLOW]({ agentId: A }),
    );

    return { calls, client, held, listening: () => listeners, released, slice, stream };
  });

it.effect("a follow yields the read it opens on, then each one laid at its key, until closed", () =>
  Effect.gen(function* () {
    const { calls, held, listening, released, slice, stream } = yield* subject(true);
    const next = Effect.promise(() => stream.next());

    const told = (rows: readonly AgentSuggestion[]) => ({
      done: false,
      value: { slice: LIVE_READ.AGENT_SUGGESTION, read: { rows } },
    });

    expect(yield* next).toEqual({
      done: false,
      value: { slice: LIVE_READ.AGENT_SUGGESTION, read: undefined },
    });
    yield* Deferred.await(held);
    slice.lay("agent-b", SECOND);
    slice.lay(A, FIRST);
    expect(yield* next).toEqual(told(FIRST));
    slice.lay(A, SECOND);
    expect(yield* next).toEqual(told(SECOND));
    expect(calls).toEqual([`hold ${A}`]);
    expect(listening()).toBe(1);

    yield* Effect.promise(async () => stream.return?.(undefined));
    yield* Deferred.await(released);
    expect(calls).toEqual([`hold ${A}`, `release ${A}`]);
    yield* Effect.promise(() => vi.waitFor(() => expect(listening()).toBe(0)));

    slice.lay(A, FIRST);
    expect(yield* next).toMatchObject({ done: true });
  }).pipe(Effect.scoped),
);

it.effect("a follow with no read of its key holds and retries, and yields nothing", () =>
  Effect.gen(function* () {
    const { calls, client, held, released, slice, stream } = yield* subject(false);
    const next = stream.next();
    yield* Deferred.await(held);
    slice.lay(A, FIRST);
    yield* Effect.promise(() => client[ACT_KIND.AGENTS_SUGGESTION_RETRY]({ agentId: A }));

    yield* Effect.promise(async () => stream.return?.(undefined));
    yield* Deferred.await(released);
    expect(yield* Effect.promise(() => next)).toMatchObject({ done: true });
    expect(calls).toEqual([`hold ${A}`, `retry ${A}`, `release ${A}`]);
  }).pipe(Effect.scoped),
);

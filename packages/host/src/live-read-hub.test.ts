import { expect, it } from "@effect/vitest";
import type { AgentSuggestion } from "@repo/features/agent-suggestion-live";
import { LIVE_READ } from "@repo/features/live-wire";
import { Effect } from "effect";
import { type AppAgentSuggestions, NO_AGENT_SUGGESTIONS } from "./app-state.js";
import { NOT_STORED } from "./held-kept.js";
import { heldSlice } from "./live-collection.js";
import { LiveReadGathering, liveReadHub } from "./live-read-hub.js";

const A = "agent-a";

const B = "agent-b";

const FIRST: readonly AgentSuggestion[] = [{ threadRoot: "root", text: "Merge it." }];

const SECOND: readonly AgentSuggestion[] = [{ threadRoot: "root", text: "Ship it." }];

const subject = Effect.gen(function* () {
  const { hub, gather } = liveReadHub();
  const told: AppAgentSuggestions[] = [];

  const slice = yield* heldSlice<typeof LIVE_READ.AGENT_SUGGESTION, string>({
    slice: LIVE_READ.AGENT_SUGGESTION,
    empty: NO_AGENT_SUGGESTIONS,
    path: (agentId) => [agentId],
    gate: () => true,
    follow: () => Effect.never,
    tell: (held) => void told.push(held),
    kept: NOT_STORED,
  }).pipe(Effect.provideService(LiveReadGathering, gather));

  return { hub, told, slice };
});

it.effect("a read laid at one key wakes that key's subscribers and no other's", () =>
  Effect.gen(function* () {
    const { slice, told } = yield* subject;
    const seen: unknown[] = [];
    let others = 0;
    const unsubscribe = slice.subscribeKey(A, () => seen.push(slice.readKey(A)));
    slice.subscribeKey(B, () => {
      others += 1;
    });

    expect(slice.readKey(A)).toBeUndefined();
    slice.lay(A, FIRST);
    expect(slice.readKey(A)).toEqual({ rows: FIRST });
    slice.lay(A, SECOND);

    expect(seen).toEqual([{ rows: FIRST }, { rows: SECOND }]);
    expect(others).toBe(0);
    expect(slice.readKey(B)).toBeUndefined();
    expect(told).toEqual([{ [A]: { rows: FIRST } }, { [A]: { rows: SECOND } }]);

    unsubscribe();
    slice.lay(A, FIRST);
    expect(seen).toHaveLength(2);
    expect(slice.readKey(A)).toEqual({ rows: FIRST });
  }).pipe(Effect.scoped),
);

it.effect("a slice's end wakes the keys that held a read, and leaves the rest asleep", () =>
  Effect.gen(function* () {
    const { slice } = yield* subject;
    const woken: string[] = [];
    slice.lay(A, FIRST);
    slice.subscribeKey(A, () => woken.push(A));
    slice.subscribeKey(B, () => woken.push(B));

    yield* slice.end;

    expect(woken).toEqual([A]);
    expect(slice.readKey(A)).toBeUndefined();
  }).pipe(Effect.scoped),
);

it.effect("the hub reads and follows a slice's key by its path", () =>
  Effect.gen(function* () {
    const { hub, slice } = yield* subject;
    const handle = hub.of(LIVE_READ.AGENT_SUGGESTION);
    let woken = 0;
    handle?.subscribeKey([A], () => {
      woken += 1;
    });

    slice.lay(A, FIRST);
    slice.lay(B, SECOND);

    expect(woken).toBe(1);
    expect(handle?.readKey([A])).toBe(slice.readKey(A));
    expect(hub.of(LIVE_READ.HOSTS)).toBeUndefined();
  }).pipe(Effect.scoped),
);

import { expect, it } from "@effect/vitest";
import type { AgentSuggestion } from "@repo/features/agent-suggestion-live";
import { LIVE_READ } from "@repo/features/live-wire";
import type { TaskSummary } from "@repo/features/task-wire";
import { NO_TASK_LIST } from "@repo/features/tasks-view";
import { Context, Effect } from "effect";
import { TestClock } from "effect/testing";
import { ACT_KIND } from "../acts.js";
import type { ActPortClient } from "../contract/index.js";
import type { InboxRowsSource } from "../inbox-rows.js";
import type { LiveReadAsked } from "../read-transport.js";
import { TEST_RUN } from "../testing/app-state.js";
import { AppStateStore, initialAppState, portTransport } from "./index.js";

const SUGGESTED: readonly AgentSuggestion[] = [{ threadRoot: "root", text: "Merge it." }];

const OFFLINE = { network: { online: false, reachable: false } };

const suggestionOf = (agentId: string) =>
  ({
    ids: [agentId],
    follow: {
      kind: ACT_KIND.AGENTS_SUGGESTION_FOLLOW,
      retry: ACT_KIND.AGENTS_SUGGESTION_RETRY,
      key: { agentId },
    },
  }) satisfies LiveReadAsked<typeof LIVE_READ.AGENT_SUGGESTION>;

const settled = Effect.promise(() => new Promise<void>((done) => setImmediate(done)));

const standing = Effect.gen(function* () {
  const calls: string[] = [];
  const reported: string[] = [];
  const ends = new Map<string, () => void>();
  const refused = new Set<string>();

  const state = new AppStateStore(initialAppState(TEST_RUN, false, []), Context.empty());

  const opened = (agentId: string): AsyncIteratorObject<never, undefined, unknown> => {
    const done = { done: true, value: undefined } as const;
    const ended = Promise.withResolvers<typeof done>();
    ends.set(agentId, () => ended.resolve(done));

    const stream: AsyncIteratorObject<never, undefined, unknown> = {
      next: () => ended.promise,
      return: async () => {
        calls.push(`release ${agentId}`);
        ended.resolve(done);

        return done;
      },
      [Symbol.asyncIterator]: () => stream,
      [Symbol.asyncDispose]: async () => undefined,
    };

    return stream;
  };

  // SAFETY: these reads open and retry an agent's suggestion alone.
  const acts = Object.assign({} as ActPortClient, {
    [ACT_KIND.AGENTS_SUGGESTION_FOLLOW]: async ({ agentId }: { agentId: string }) => {
      calls.push(`open ${agentId}`);

      return opened(agentId);
    },
    [ACT_KIND.AGENTS_SUGGESTION_RETRY]: async ({ agentId }: { agentId: string }) => {
      calls.push(`retry ${agentId}`);

      if (refused.has(agentId)) throw new Error("refused");
    },
  });

  // SAFETY: no case here reads the Inbox's rows.
  const inboxRows = {} as InboxRowsSource;

  const transport = yield* portTransport({
    acts,
    state,
    inboxRows,
    report: (message) => void reported.push(message),
  });

  yield* settled;

  return { calls, ends, inboxRows, refused, reported, state, transport };
});

const counted = () => {
  const heard = { times: 0 };

  return {
    heard,
    hear: () => {
      heard.times += 1;
    },
  };
};

it.effect("a live read wakes on its own key alone, until it is let go", () =>
  Effect.gen(function* () {
    const { state, transport } = yield* standing;
    const read = transport.liveRead(LIVE_READ.AGENT_SUGGESTION, suggestionOf("a"));
    const { heard, hear } = counted();
    const stop = read.subscribe(hear);
    expect(read.snapshot()).toBeUndefined();

    state.update({ [LIVE_READ.AGENT_SUGGESTION]: { b: { rows: SUGGESTED } } });
    yield* settled;
    expect(heard.times).toBe(0);

    const both = { a: { rows: SUGGESTED }, b: { rows: SUGGESTED } };
    state.update({ [LIVE_READ.AGENT_SUGGESTION]: both });
    yield* settled;
    expect(heard.times).toBe(1);
    expect(read.snapshot()).toEqual({ rows: SUGGESTED });
    expect(read.snapshot()).toBe(read.snapshot());

    stop();
    state.update({ [LIVE_READ.AGENT_SUGGESTION]: {} });
    yield* settled;
    expect(heard.times).toBe(1);
  }).pipe(Effect.scoped),
);

it.effect("readers of one key share its follow, let go with the last of them", () =>
  Effect.gen(function* () {
    const { calls, transport } = yield* standing;
    const { hear } = counted();
    const read = transport.liveRead(LIVE_READ.AGENT_SUGGESTION, suggestionOf("a"));
    yield* settled;
    expect(calls).toEqual([]);

    const stop = read.subscribe(hear);

    const stopOther = transport
      .liveRead(LIVE_READ.AGENT_SUGGESTION, suggestionOf("a"))
      .subscribe(hear);

    yield* settled;
    expect(calls).toEqual(["open a"]);

    stop();
    stop();
    yield* settled;
    expect(calls).toEqual(["open a"]);

    stopOther();
    yield* settled;
    expect(calls).toEqual(["open a", "release a"]);

    read.subscribe(hear);
    yield* settled;
    expect(calls).toEqual(["open a", "release a", "open a"]);
  }).pipe(Effect.scoped),
);

it.effect("a follow the host ended is opened again, and the transport's end lets it go", () =>
  Effect.gen(function* () {
    const { calls, ends } = yield* Effect.scoped(
      Effect.gen(function* () {
        const stood = yield* standing;
        stood.transport
          .liveRead(LIVE_READ.AGENT_SUGGESTION, suggestionOf("a"))
          .subscribe(() => undefined);
        yield* settled;
        stood.ends.get("a")?.();
        yield* settled;
        yield* TestClock.adjust("1 second");
        yield* settled;
        expect(stood.calls).toEqual(["open a", "release a", "open a"]);

        return stood;
      }),
    );

    yield* settled;
    expect(ends.size).toBe(1);
    expect(calls).toEqual(["open a", "release a", "open a", "release a"]);
  }),
);

it.effect("a read that rests, or names no follow, opens nothing", () =>
  Effect.gen(function* () {
    const { calls, transport } = yield* standing;

    const rests = transport.liveRead(LIVE_READ.AGENT_SUGGESTION, {
      ...suggestionOf("a"),
      rests: true,
    });

    const photos = transport.liveRead(LIVE_READ.WORKSPACE_PHOTOS, { ids: ["workspace-1"] });
    rests.subscribe(() => undefined)();
    photos.subscribe(() => undefined)();
    yield* Effect.promise(photos.retry);
    yield* settled;
    expect(calls).toEqual([]);
  }).pipe(Effect.scoped),
);

it.effect("a retry asks for the read's own key, and a refused one rejects", () =>
  Effect.gen(function* () {
    const { calls, refused, transport } = yield* standing;
    const read = transport.liveRead(LIVE_READ.AGENT_SUGGESTION, suggestionOf("a"));
    yield* Effect.promise(read.retry);
    expect(calls).toEqual(["retry a"]);

    refused.add("a");
    yield* Effect.promise(() => expect(read.retry()).rejects.toThrow("refused"));
  }).pipe(Effect.scoped),
);

it.effect("a listener that throws is reported, and the next one still hears", () =>
  Effect.gen(function* () {
    const { reported, state, transport } = yield* standing;
    const { heard, hear } = counted();

    const broken = () => {
      throw new Error("a broken screen");
    };

    const read = transport.liveRead(LIVE_READ.AGENT_SUGGESTION, suggestionOf("a"));

    for (const source of [read, transport.shell]) {
      source.subscribe(broken);
      source.subscribe(hear);
    }

    state.update({ ...OFFLINE, [LIVE_READ.AGENT_SUGGESTION]: { a: { rows: SUGGESTED } } });
    yield* settled;
    expect(heard.times).toBe(2);
    expect(reported).toEqual(Array(2).fill("a host read's listener failed: a broken screen"));
  }).pipe(Effect.scoped),
);

it.effect("the shell wakes for its own fields alone, beside the task list and Inbox's rows", () =>
  Effect.gen(function* () {
    const { inboxRows, state, transport } = yield* standing;
    const shell = transport.shell.snapshot();
    const { heard, hear } = counted();
    transport.shell.subscribe(hear);
    expect(transport.inboxRows).toBe(inboxRows);

    state.update({ [LIVE_READ.AGENT_SUGGESTION]: { a: { rows: SUGGESTED } } });
    yield* settled;
    expect(heard.times).toBe(0);
    expect(transport.shell.snapshot()).toBe(shell);

    state.update(OFFLINE);
    yield* settled;
    expect(heard.times).toBe(1);
    expect(transport.shell.snapshot().network.online).toBe(false);

    // SAFETY: the list files a task by its id alone.
    const task = { id: "task-1", name: "Invite links" } as TaskSummary;
    state.update({}, { ...NO_TASK_LIST, tasks: [task] });
    yield* settled;
    expect(transport.taskList.tasks.get("task-1")?.name).toBe("Invite links");
    expect(heard.times).toBe(1);
  }).pipe(Effect.scoped),
);

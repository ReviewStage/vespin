import { expect, it } from "@effect/vitest";
import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import type { AgentSuggestion } from "@repo/features/agent-suggestion-live";
import { LIVE_READ } from "@repo/features/live-wire";
import type { TaskSummary } from "@repo/features/task-wire";
import { NO_TASK_LIST } from "@repo/features/tasks-view";
import { Context, Effect } from "effect";
import { TestClock } from "effect/testing";
import { ACT_KIND } from "../acts.js";
import type { AppState } from "../app-state.js";
import type { ActPortClient, LiveReadEvent } from "../contract/index.js";
import type { InboxRowsSource } from "../inbox-rows.js";
import type { LiveReadAsked } from "../read-transport.js";
import { taskListFollowing } from "../task-list-following.js";
import { TEST_RUN } from "../testing/app-state.js";
import { AppStateStore, initialAppState, portTransport } from "./index.js";

const SUGGESTED: readonly AgentSuggestion[] = [{ threadRoot: "root", text: "Merge it." }];

const RESUGGESTED: readonly AgentSuggestion[] = [{ threadRoot: "root", text: "Ship it." }];

const suggestedEvent = (rows: readonly AgentSuggestion[] | undefined): LiveReadEvent => ({
  slice: LIVE_READ.AGENT_SUGGESTION,
  read: rows === undefined ? undefined : { rows },
});

const signedIn = (id: string): Pick<AppState, "account"> => ({
  account: {
    status: ACCOUNT_STATUS.SIGNED_IN,
    id,
    email: `${id}@example.com`,
    provider: "github",
  },
});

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

type PortTransportState = Parameters<typeof portTransport>[0]["state"];

const settled = Effect.promise(() => new Promise<void>((done) => setImmediate(done)));

const standingOver = (window?: PortTransportState) =>
  Effect.gen(function* () {
    const calls: string[] = [];
    const reported: string[] = [];
    const ends = new Map<string, () => void>();
    const refused = new Set<string>();
    const tells = new Map<string, (event: LiveReadEvent) => void>();

    const state = new AppStateStore(initialAppState(TEST_RUN, false, []), Context.empty());

    const opened = (agentId: string): AsyncIteratorObject<LiveReadEvent, undefined, unknown> => {
      const done = { done: true, value: undefined } as const;
      const ended = Promise.withResolvers<typeof done>();
      ends.set(agentId, () => ended.resolve(done));

      const waiting: LiveReadEvent[] = [];
      let arrived = Promise.withResolvers<void>();
      tells.set(agentId, (event) => {
        waiting.push(event);
        arrived.resolve();
      });

      const stream: AsyncIteratorObject<LiveReadEvent, undefined, unknown> = {
        next: async () => {
          if (waiting.length === 0) await Promise.race([arrived.promise, ended.promise]);
          arrived = Promise.withResolvers<void>();
          const value = waiting.shift();

          return value === undefined ? done : { done: false, value };
        },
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
      state: window ?? state,
      inboxRows,
      report: (message) => void reported.push(message),
    });

    yield* settled;

    return { calls, ends, inboxRows, refused, reported, state, tells, transport };
  });

const standing = standingOver();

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

it.effect("a stream that says what the app state held redraws nothing, and keeps its rows", () =>
  Effect.gen(function* () {
    const { state, tells, transport } = yield* standing;
    state.update({ [LIVE_READ.AGENT_SUGGESTION]: { a: { rows: SUGGESTED, kept: true } } });
    yield* settled;
    const read = transport.liveRead(LIVE_READ.AGENT_SUGGESTION, suggestionOf("a"));
    const { heard, hear } = counted();
    read.subscribe(hear);
    const drawn = read.snapshot();
    yield* settled;

    const rows = structuredClone(SUGGESTED);
    tells.get("a")?.({ slice: LIVE_READ.AGENT_SUGGESTION, read: { rows, kept: true } });
    yield* settled;
    expect(read.snapshot()).toBe(drawn);
    expect(heard.times).toBe(0);

    tells.get("a")?.(suggestedEvent(rows));
    yield* settled;
    expect(read.snapshot()).toEqual({ rows: SUGGESTED });
    expect(read.snapshot()?.rows).toBe(drawn?.rows);
    expect(heard.times).toBe(1);
  }).pipe(Effect.scoped),
);

it.effect("a streamed read reaches its own key's readers alone, with no app state written", () =>
  Effect.gen(function* () {
    const { state, tells, transport } = yield* standing;
    state.update({ [LIVE_READ.AGENT_SUGGESTION]: { a: { rows: SUGGESTED } } });
    yield* settled;
    const { version } = state.snapshot();
    const read = transport.liveRead(LIVE_READ.AGENT_SUGGESTION, suggestionOf("a"));
    const [one, late, other] = [counted(), counted(), counted()];
    const stop = read.subscribe(one.hear);
    transport.liveRead(LIVE_READ.AGENT_SUGGESTION, suggestionOf("b")).subscribe(other.hear);
    yield* settled;
    expect(read.snapshot()).toEqual({ rows: SUGGESTED });

    tells.get("a")?.(suggestedEvent(RESUGGESTED));
    yield* settled;
    expect(read.snapshot()).toEqual({ rows: RESUGGESTED });
    expect(one.heard.times).toBe(1);

    const again = transport.liveRead(LIVE_READ.AGENT_SUGGESTION, suggestionOf("a"));
    const stopAgain = again.subscribe(late.hear);
    expect(again.snapshot()).toBe(read.snapshot());

    tells.get("a")?.(suggestedEvent([...RESUGGESTED]));
    yield* settled;
    expect(one.heard.times).toBe(1);

    tells.get("a")?.(suggestedEvent(undefined));
    yield* settled;
    expect(read.snapshot()).toBeUndefined();
    expect([one.heard.times, late.heard.times, other.heard.times]).toEqual([2, 1, 0]);
    expect(state.snapshot().version).toBe(version);

    stop();
    expect(read.snapshot()).toBeUndefined();
    stopAgain();
    expect(read.snapshot()).toEqual({ rows: SUGGESTED });
  }).pipe(Effect.scoped),
);

it.effect("a read keeps the app state's rows where its follow streams another slice", () =>
  Effect.gen(function* () {
    const { state, tells, transport } = yield* standing;
    const read = transport.liveRead(LIVE_READ.AGENT_SUGGESTION, suggestionOf("a"));
    const { heard, hear } = counted();
    read.subscribe(hear);
    yield* settled;

    tells.get("a")?.({ slice: LIVE_READ.AGENT_ORIGINS, read: { rows: [] } });
    yield* settled;
    expect(heard.times).toBe(0);

    state.update({ [LIVE_READ.AGENT_SUGGESTION]: { a: { rows: SUGGESTED } } });
    yield* settled;
    expect(heard.times).toBe(1);
    expect(read.snapshot()).toEqual({ rows: SUGGESTED });
  }).pipe(Effect.scoped),
);

it.effect("a fixture run's read keeps the document's rows over its stream's", () =>
  Effect.gen(function* () {
    const { state, tells, transport } = yield* standing;
    state.update({
      run: { ...state.snapshot().run, fixtureMode: true },
      [LIVE_READ.AGENT_SUGGESTION]: { a: { rows: SUGGESTED } },
    });
    const read = transport.liveRead(LIVE_READ.AGENT_SUGGESTION, suggestionOf("a"));
    read.subscribe(() => undefined);
    yield* settled;
    tells.get("a")?.(suggestedEvent(undefined));
    yield* settled;
    expect(read.snapshot()).toEqual({ rows: SUGGESTED });
  }).pipe(Effect.scoped),
);

it.effect("another account opens a mounted follow again and drops what the last one streamed", () =>
  Effect.gen(function* () {
    const { calls, state, tells, transport } = yield* standing;
    state.update(signedIn("ada"));
    yield* settled;
    const read = transport.liveRead(LIVE_READ.AGENT_SUGGESTION, suggestionOf("a"));
    const { heard, hear } = counted();
    const stop = read.subscribe(hear);
    const stopOther = read.subscribe(() => undefined);
    yield* settled;
    const tellAda = tells.get("a");
    tellAda?.(suggestedEvent(SUGGESTED));
    yield* settled;
    expect(read.snapshot()).toEqual({ rows: SUGGESTED });

    state.update(OFFLINE);
    yield* settled;
    expect(calls).toEqual(["open a"]);

    state.update(signedIn("grace"));
    expect(read.snapshot()).toBeUndefined();
    yield* settled;
    expect(heard.times).toBe(2);
    expect([...calls].sort()).toEqual(["open a", "open a", "release a"]);

    tellAda?.(suggestedEvent(SUGGESTED));
    yield* settled;
    expect(read.snapshot()).toBeUndefined();

    tells.get("a")?.(suggestedEvent(RESUGGESTED));
    yield* settled;
    expect(read.snapshot()).toEqual({ rows: RESUGGESTED });

    stop();
    stopOther();
    yield* settled;
    expect(calls.filter((call) => call === "release a")).toHaveLength(2);
  }).pipe(Effect.scoped),
);

it.effect("a read closed in the window opens on its last rows, kept until its stream answers", () =>
  Effect.gen(function* () {
    const { state, tells, transport } = yield* standing;
    state.update(signedIn("ada"));
    yield* settled;
    const open = () => transport.liveRead(LIVE_READ.AGENT_SUGGESTION, suggestionOf("a"));
    const stop = open().subscribe(() => undefined);
    yield* settled;
    tells.get("a")?.(suggestedEvent(SUGGESTED));
    yield* settled;
    stop();

    const again = open();
    expect(again.snapshot()).toEqual({ rows: SUGGESTED, kept: true });

    const openOnNothing = Effect.gen(function* () {
      const stopOpened = again.subscribe(() => undefined);
      yield* settled;
      tells.get("a")?.(suggestedEvent(undefined));
      yield* settled;
      expect(again.snapshot()).toEqual({ rows: SUGGESTED, kept: true });

      return stopOpened;
    });

    (yield* openOnNothing)();
    expect(open().snapshot()).toEqual({ rows: SUGGESTED, kept: true });

    const stopAgain = yield* openOnNothing;
    tells.get("a")?.(suggestedEvent(RESUGGESTED));
    yield* settled;
    expect(again.snapshot()).toEqual({ rows: RESUGGESTED });

    tells.get("a")?.(suggestedEvent(undefined));
    yield* settled;
    expect(again.snapshot()).toBeUndefined();
    stopAgain();
    expect(open().snapshot()).toBeUndefined();
  }).pipe(Effect.scoped),
);

it.effect("a reopened read the host refuses shows the refusal in place of its last rows", () =>
  Effect.gen(function* () {
    const { tells, transport } = yield* standing;
    const read = transport.liveRead(LIVE_READ.AGENT_SUGGESTION, suggestionOf("a"));
    const stop = read.subscribe(() => undefined);
    yield* settled;
    tells.get("a")?.(suggestedEvent(SUGGESTED));
    yield* settled;
    stop();

    read.subscribe(() => undefined);
    yield* settled;
    tells.get("a")?.({ slice: LIVE_READ.AGENT_SUGGESTION, read: { failed: true } });
    yield* settled;
    expect(read.snapshot()).toEqual({ failed: true });
  }).pipe(Effect.scoped),
);

it.effect("a window keeps its last 32 closed reads, for the account that read them alone", () =>
  Effect.gen(function* () {
    const { state, tells, transport } = yield* standing;
    state.update(signedIn("ada"));
    yield* settled;
    const open = (id: string) => transport.liveRead(LIVE_READ.AGENT_SUGGESTION, suggestionOf(id));
    const ids = Array.from({ length: 33 }, (_, at) => `agent-${at}`);

    const closeWithRows = (id: string) =>
      Effect.gen(function* () {
        const stop = open(id).subscribe(() => undefined);
        yield* settled;
        tells.get(id)?.(suggestedEvent(SUGGESTED));
        yield* settled;
        stop();
      });

    for (const id of ids) yield* closeWithRows(id);

    const gone = () => ids.filter((id) => open(id).snapshot() === undefined);
    expect(gone()).toEqual(["agent-0"]);

    const reopened = open("agent-1");
    const stopReopened = reopened.subscribe(() => undefined);
    yield* closeWithRows("agent-0");
    yield* closeWithRows("agent-33");
    expect(reopened.snapshot()).toEqual({ rows: SUGGESTED, kept: true });

    stopReopened();
    expect(gone()).toEqual(["agent-2", "agent-3"]);

    state.update(signedIn("grace"));
    yield* settled;
    state.update(signedIn("ada"));
    yield* settled;
    expect(open("agent-32").snapshot()).toBeUndefined();
  }).pipe(Effect.scoped),
);

it.effect("a read closed after it failed over its rows opens on that failure", () =>
  Effect.gen(function* () {
    const { tells, transport } = yield* standing;
    const open = () => transport.liveRead(LIVE_READ.AGENT_SUGGESTION, suggestionOf("a"));
    const stop = open().subscribe(() => undefined);
    yield* settled;
    const read = { rows: SUGGESTED, kept: true, failed: true } as const;
    tells.get("a")?.({ slice: LIVE_READ.AGENT_SUGGESTION, read });
    yield* settled;
    stop();
    expect(open().snapshot()).toEqual(read);
  }).pipe(Effect.scoped),
);

it.effect("a window's own state and task list serve every read", () =>
  Effect.gen(function* () {
    let held = { ...initialAppState(TEST_RUN, false, []), version: 0 };
    const hearing = new Set<() => void>();
    const { collections } = taskListFollowing();

    const write = (patch: Partial<typeof held>) => {
      held = { ...held, ...patch, version: held.version + 1 };

      for (const hear of hearing) hear();
    };

    const { calls, tells, transport } = yield* standingOver({
      snapshot: () => held,
      subscribe: (hear) => {
        hearing.add(hear);

        return () => void hearing.delete(hear);
      },
      taskList: collections,
    });

    expect(transport.taskList).toBe(collections);
    const hearingUnread = hearing.size;
    const shell = counted();
    const stopShell = transport.shell.subscribe(shell.hear);
    const read = transport.liveRead(LIVE_READ.AGENT_SUGGESTION, suggestionOf("a"));
    const { heard, hear } = counted();
    const stop = read.subscribe(hear);

    write({ [LIVE_READ.AGENT_SUGGESTION]: { a: { rows: SUGGESTED } } });
    expect(read.snapshot()).toEqual({ rows: SUGGESTED });
    expect([heard.times, shell.heard.times]).toEqual([1, 0]);

    yield* settled;
    tells.get("a")?.(suggestedEvent(RESUGGESTED));
    yield* settled;
    expect(read.snapshot()).toEqual({ rows: RESUGGESTED });
    expect([heard.times, shell.heard.times]).toEqual([2, 0]);

    write(signedIn("ada"));
    yield* settled;
    expect(calls.filter((call) => call === "open a")).toHaveLength(2);
    expect(shell.heard.times).toBe(1);

    stop();
    stopShell();
    expect(hearing.size).toBe(hearingUnread);
  }).pipe(Effect.scoped),
);

it.effect("a window whose app state has not arrived reads and opens nothing until it does", () =>
  Effect.gen(function* () {
    let held: AppState | undefined;
    const hearing = new Set<() => void>();

    const { calls, reported, transport } = yield* standingOver({
      snapshot: () => held,
      subscribe: (hear) => {
        hearing.add(hear);

        return () => void hearing.delete(hear);
      },
      taskList: taskListFollowing().collections,
    });

    const read = transport.liveRead(LIVE_READ.AGENT_SUGGESTION, suggestionOf("a"));
    const { heard, hear } = counted();
    const stop = read.subscribe(hear);
    yield* settled;
    expect(read.snapshot()).toBeUndefined();
    expect(calls).toEqual([]);

    held = {
      ...initialAppState(TEST_RUN, false, []),
      ...signedIn("ada"),
      [LIVE_READ.AGENT_SUGGESTION]: { a: { rows: SUGGESTED } },
      version: 1,
    };

    for (const tell of hearing) tell();
    expect(read.snapshot()).toEqual({ rows: SUGGESTED });
    expect(heard.times).toBe(1);
    yield* settled;
    expect(calls).toEqual(["open a"]);
    expect(reported).toEqual([]);
    stop();
  }).pipe(Effect.scoped),
);

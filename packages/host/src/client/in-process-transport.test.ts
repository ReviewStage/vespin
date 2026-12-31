import { expect, it } from "@effect/vitest";
import type { AgentSuggestion } from "@repo/features/agent-suggestion-live";
import { LIVE_READ } from "@repo/features/live-wire";
import type { TaskSummary } from "@repo/features/task-wire";
import { NO_TASK_LIST } from "@repo/features/tasks-view";
import { Context, Effect } from "effect";
import { ACT_KIND } from "../acts.js";
import { NO_AGENT_SUGGESTIONS } from "../app-state.js";
import type { HostAssembly } from "../effect/host.js";
import { NOT_STORED } from "../held-kept.js";
import { heldSlice } from "../live-collection.js";
import { LiveReadGathering, liveReadHub } from "../live-read-hub.js";
import type { LiveReadAsked } from "../read-transport.js";
import { TEST_RUN } from "../testing/app-state.js";
import { AppStateStore, initialAppState } from "./app-state-store.js";
import { inProcessTransport } from "./in-process-transport.js";

const SUGGESTED: readonly AgentSuggestion[] = [{ threadRoot: "root", text: "Merge it." }];

const suggestionOf = (agentId: string) =>
  ({
    ids: [agentId],
    follow: {
      kind: ACT_KIND.AGENTS_SUGGESTION_FOLLOW,
      retry: ACT_KIND.AGENTS_SUGGESTION_RETRY,
      key: { agentId },
    },
  }) satisfies LiveReadAsked<typeof LIVE_READ.AGENT_SUGGESTION>;

const settled = Effect.repeat(Effect.yieldNow, { times: 20 });

const standing = (fixtureMode = false) =>
  Effect.gen(function* () {
    const { hub, gather } = liveReadHub();
    const reported: string[] = [];
    const calls: string[] = [];

    const state = new AppStateStore(
      initialAppState({ ...TEST_RUN, launch: { ...TEST_RUN.launch, fixtureMode } }, false, []),
      Context.empty(),
    );

    const slice = yield* heldSlice<typeof LIVE_READ.AGENT_SUGGESTION, string>({
      slice: LIVE_READ.AGENT_SUGGESTION,
      empty: NO_AGENT_SUGGESTIONS,
      path: (agentId) => [agentId],
      gate: () => true,
      follow: () => Effect.never,
      tell: () => undefined,
      kept: NOT_STORED,
    }).pipe(Effect.provideService(LiveReadGathering, gather));

    const acts: Partial<HostAssembly["acts"]> = {
      AGENTS_SUGGESTION_FOLLOW: {
        hold: ({ agentId }) =>
          Effect.acquireRelease(
            Effect.sync(() => void calls.push(`hold ${agentId}`)),
            () => Effect.sync(() => void calls.push(`release ${agentId}`)),
          ),
        retry: ({ agentId }) => Effect.sync(() => void calls.push(`retry ${agentId}`)),
      },
    };

    const transport = yield* inProcessTransport({
      assembly: {
        // SAFETY: these reads hold and retry an agent's suggestion alone.
        acts: acts as HostAssembly["acts"],
        liveReads: hub,
        // SAFETY: no case here reads the Inbox's rows.
        inboxRows: {} as HostAssembly["inboxRows"],
      },
      state,
      report: (message) => void reported.push(message),
    });

    yield* settled;

    return { calls, reported, slice, state, transport };
  });

it.effect("a live read holds its follow while heard, and wakes on its own key alone", () =>
  Effect.gen(function* () {
    const { calls, slice, transport } = yield* standing();
    const read = transport.liveRead(LIVE_READ.AGENT_SUGGESTION, suggestionOf("a"));
    let woken = 0;

    expect(read.snapshot()).toBeUndefined();

    const stop = read.subscribe(() => {
      woken += 1;
    });

    yield* settled;
    expect(calls).toEqual(["hold a"]);

    slice.lay("b", SUGGESTED);
    expect(woken).toBe(0);
    slice.lay("a", SUGGESTED);
    expect(woken).toBe(1);
    expect(read.snapshot()).toEqual({ rows: SUGGESTED });

    yield* Effect.promise(read.retry);
    stop();
    yield* settled;
    expect(calls).toEqual(["hold a", "retry a", "release a"]);

    slice.lay("a", []);
    expect(woken).toBe(1);
  }).pipe(Effect.scoped),
);

it.effect("a listener that throws is reported, and stops neither a lay nor the slice's end", () =>
  Effect.gen(function* () {
    const { reported, slice, state, transport } = yield* standing();
    const read = transport.liveRead(LIVE_READ.AGENT_SUGGESTION, suggestionOf("a"));

    const broken = () => {
      throw new Error("a broken screen");
    };

    let woken = 0;

    const hear = () => {
      woken += 1;
    };

    read.subscribe(broken);
    read.subscribe(hear);
    slice.lay("a", SUGGESTED);
    yield* slice.end;
    expect(woken).toBe(2);
    expect(read.snapshot()).toBeUndefined();

    transport.shell.subscribe(broken);
    transport.shell.subscribe(hear);
    state.update({ network: { online: false, reachable: false } });
    yield* settled;
    expect(woken).toBe(3);
    expect(reported).toEqual(Array(3).fill("a host read's listener failed: a broken screen"));
  }).pipe(Effect.scoped),
);

it.effect(
  "a read no held slice gathered is read from the document, as is a fixture's every read",
  () =>
    Effect.gen(function* () {
      const { state, transport } = yield* standing();
      const photo = { rows: { version: "1", url: "https://example.com/photo.png" } };
      const read = transport.liveRead(LIVE_READ.WORKSPACE_PHOTOS, { ids: ["workspace-1"] });
      const items = transport.liveRead(LIVE_READ.INBOX_ITEMS, { ids: [] });
      let woken = 0;

      const stop = read.subscribe(() => {
        woken += 1;
      });

      state.update({ network: { online: false, reachable: false } });
      yield* settled;
      expect(woken).toBe(0);

      state.update({ [LIVE_READ.WORKSPACE_PHOTOS]: { "workspace-1": photo } });
      yield* settled;
      expect(woken).toBe(1);
      expect(read.snapshot()).toEqual(photo);
      expect(items.snapshot()).toBe(state.snapshot()[LIVE_READ.INBOX_ITEMS]);
      stop();

      const fixture = yield* standing(true);
      fixture.state.update({ [LIVE_READ.AGENT_SUGGESTION]: { a: { rows: SUGGESTED } } });
      expect(
        fixture.transport.liveRead(LIVE_READ.AGENT_SUGGESTION, suggestionOf("a")).snapshot(),
      ).toEqual({ rows: SUGGESTED });
    }).pipe(Effect.scoped),
);

it.effect("the shell wakes for its own fields alone, and the task list follows the host's", () =>
  Effect.gen(function* () {
    const { state, transport } = yield* standing();
    const shell = transport.shell.snapshot();
    let woken = 0;
    transport.shell.subscribe(() => {
      woken += 1;
    });

    state.update({ [LIVE_READ.AGENT_SUGGESTION]: { a: { rows: SUGGESTED } } });
    yield* settled;
    expect(woken).toBe(0);
    expect(transport.shell.snapshot()).toBe(shell);

    state.update({ network: { online: false, reachable: false } });
    yield* settled;
    expect(woken).toBe(1);
    expect(transport.shell.snapshot().network.online).toBe(false);

    // SAFETY: the list files a task by its id alone.
    const task = { id: "task-1", name: "Invite links" } as TaskSummary;
    state.update({}, { ...NO_TASK_LIST, tasks: [task] });
    yield* settled;
    expect(transport.taskList.tasks.get("task-1")?.name).toBe("Invite links");
    expect(woken).toBe(1);

    state.update({}, NO_TASK_LIST);
    yield* settled;
    expect(transport.taskList.tasks.has("task-1")).toBe(false);
  }).pipe(Effect.scoped),
);

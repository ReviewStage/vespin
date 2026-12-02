import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { holderName } from "@repo/features/inbox-list-model";
import { INBOX_SEARCH_PLACE } from "@repo/features/inbox-service-search";
import { INBOX_STATUS, INBOX_WIRE_VERSION, type InboxItem } from "@repo/features/inbox-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import { listedAgentOf, taskSummaryOf } from "@repo/features/task-list-live";
import { TASKS_READ } from "@repo/features/tasks-view";
import { Context } from "effect";
import { describe, expect, it } from "vitest";
import type { AppStateSnapshot } from "./app-state.js";
import {
  answerKeeper,
  INBOX_FEED,
  type InboxHoldings,
  inboxFeedHolds,
  inboxGroupsIn,
  inboxHoldingsWithOlder,
  selectInboxBeyondFeed,
  selectInboxFeed,
  selectInboxHeldBeyondFeed,
  selectInboxHoldings,
  selectInboxStanding,
  shareAppState,
} from "./app-state-reads.js";
import { AppStateStore, initialAppState } from "./client/app-state-store.js";
import { HELD_STANDING } from "./held-read.js";
import { INBOX_ATTENTION, INBOX_REACH, INBOX_WHOLE, inboxHoldingsAt } from "./inbox-rows.js";
import { runModeFor } from "./run-mode.js";
import { agentListRow, planListRow } from "./testing/task-list-rows.js";

describe("shareAppState", () => {
  it("answers a reader's changed slice with the document's own nodes, not copies of them", () => {
    const kept = { id: "kept", title: "Kept" };
    const moved = { id: "moved", title: "Before" };
    const held = { tasks: [kept, moved] };
    const document = { tasks: [kept, { id: "moved", title: "After" }] };

    const shared = shareAppState(held, document);

    expect(shared).toBe(document);
    expect(shared.tasks).toBe(document.tasks);
  });

  it("keeps the held parts a fresh write left equal, and takes the parts it changed", () => {
    const kept = { id: "kept", title: "Kept" };
    const held = { tasks: [kept, { id: "moved", title: "Before" }] };
    const changed = { id: "moved", title: "After" };
    const write = { tasks: [{ id: "kept", title: "Kept" }, changed] };

    const shared = shareAppState(held, write);

    expect(shared).toEqual(write);
    expect(shared.tasks[0]).toBe(kept);
    expect(shared.tasks[1]).toBe(changed);
  });

  it("answers a list a row joined at its head with the document's own rows, not each row laid over its neighbor", () => {
    const by = { userId: "user-ada", name: "Ada" };
    const first = { id: "first", title: "First", sentBy: { ...by }, files: [] };
    const second = { id: "second", title: "Second", sentBy: { ...by }, files: [] };
    const joined = { id: "joined", title: "Joined", sentBy: { ...by }, files: [] };
    const document = { threads: [joined, first, second] };

    const shared = shareAppState({ threads: [first, second] }, document);

    expect(shared).toBe(document);
  });

  it("keeps a held row whose id repeats an earlier row's while another row changes", () => {
    const repeated = { id: "a", value: 2 };
    const held = [{ id: "a", value: 1 }, repeated, { id: "b" }];

    const shared = shareAppState(held, [{ id: "a", value: 1 }, { id: "a", value: 2 }, { id: "c" }]);

    expect(shared[1]).toBe(repeated);
  });
});

describe("answerKeeper", () => {
  it("answers the last answer again while a new one equals it, and the new one once it moves", () => {
    const keep = answerKeeper<{ readonly rows: readonly { readonly id: string }[] }>();
    const first = keep({ rows: [{ id: "a" }, { id: "b" }] });
    const same = keep({ rows: [{ id: "a" }, { id: "b" }] });
    const moved = keep({ rows: [{ id: "a" }, { id: "c" }] });

    expect(same).toBe(first);
    expect(moved.rows.map(({ id }) => id)).toEqual(["a", "c"]);
    expect(moved.rows[0]).toBe(first.rows[0]);
  });
});

describe("selectInboxHoldings", () => {
  const RUN = {
    launch: { captureOutput: undefined, profile: "idle", captureMode: false, fixtureMode: false },
    runMode: runModeFor({ capture: false, fixture: false }),
    appVersion: "1.2.3",
    packaged: true,
    platform: "ios",
  } as const;

  /** An open thread posted once and last changed at `updatedAt`. */
  const thread = (id: string, updatedAt: number): InboxItem => ({
    id,
    agentId: "agent-1",
    key: id,
    revision: 1,
    version: INBOX_WIRE_VERSION,
    title: id,
    needsReply: false,
    status: INBOX_STATUS.OPEN,
    postedAt: 1,
    updatedAt,
  });

  /** A launch's document with the feed's rows by task, whether they're the phone's kept ones, the tasks the account's read named, and the tasks kept beside the rows. */
  const documentWith = (
    byTask: Readonly<Record<string, readonly InboxItem[]>>,
    kept: boolean,
    named: readonly { readonly taskId: string }[],
    keptHolders: readonly string[] = [],
  ): AppStateSnapshot => {
    const launched = new AppStateStore(initialAppState(RUN, true, []), Context.empty()).snapshot();

    return {
      ...launched,
      window: { fullScreen: false },
      [LIVE_READ.INBOX_ITEMS]: {
        rows: { [INBOX_SCOPE_KIND.TASK]: byTask },
        ...(kept ? { kept: true } : undefined),
        ...(keptHolders.length === 0
          ? undefined
          : {
              keptHolders: keptHolders.map((id) => taskSummaryOf(planListRow(id, id), undefined)),
            }),
      },
      inbox: {
        ...launched.inbox,
        tasks: named.map(({ taskId }) => ({ taskId, items: 1, updatedAt: 1 })),
      },
    };
  };

  const byTask = {
    older: [thread("a", 100)],
    newer: [thread("b", 50), thread("c", 300)],
  };

  /** An older item as whole holdings hold it. */
  const asWhole = (item: InboxItem) => item;

  const taskIdsOf = (document: AppStateSnapshot) =>
    selectInboxHoldings(document).tasks.map(({ taskId }) => taskId);

  it("holds the kept rows' own tasks, the latest changed first, until the account's read names its tasks", () => {
    expect(taskIdsOf(documentWith(byTask, true, []))).toEqual(["newer", "older"]);
    expect(taskIdsOf(documentWith(byTask, true, [{ taskId: "older" }]))).toEqual(["older"]);
    expect(taskIdsOf(documentWith(byTask, false, []))).toEqual([]);
  });

  it("reads the feed's rows as still on their first read while the task list they're grouped under is read or drawn", () => {
    const listing = (listStatus: AppStateSnapshot["tasks"]["listStatus"]) => {
      const document = documentWith(byTask, true, []);

      return selectInboxFeed({ ...document, tasks: { ...document.tasks, listStatus } });
    };

    expect(listing(TASKS_READ.READING)).toBe(INBOX_FEED.READING);
    expect(listing(TASKS_READ.READY)).toBe(INBOX_FEED.ANSWERED);
  });

  /** `document` with its task list standing as `listStatus` says. */
  const withList = (
    document: AppStateSnapshot,
    listStatus: AppStateSnapshot["tasks"]["listStatus"],
  ): AppStateSnapshot => ({ ...document, tasks: { ...document.tasks, listStatus } });

  /** The tasks the Inbox groups `document`'s rows under, with none of the task list's own drawn. */
  const groupedUnder = (document: AppStateSnapshot) =>
    inboxGroupsIn(selectInboxHoldings(document), [], undefined, []).map(({ holder }) =>
      "task" in holder ? holder.task.id : holder.agent.id,
    );

  it("groups the kept rows under the tasks kept beside them while the task list is read, and under the list's own once it is drawn", () => {
    const kept = documentWith(byTask, true, [], ["older", "newer"]);

    expect(groupedUnder(withList(kept, TASKS_READ.READING))).toEqual(["newer", "older"]);
    expect(groupedUnder(withList(kept, TASKS_READ.READY))).toEqual([]);
  });

  it("reads the kept rows as answered while the task list is read only where the tasks kept beside them hold every one they stand on", () => {
    const feedOf = (keptHolders: readonly string[]) =>
      selectInboxFeed(withList(documentWith(byTask, true, [], keptHolders), TASKS_READ.READING));

    expect(feedOf(["older", "newer"])).toBe(INBOX_FEED.ANSWERED);
    expect(feedOf(["older"])).toBe(INBOX_FEED.READING);
  });

  it("stands the rows the device kept at once while the task list is read, an Inbox kept empty among them, and the service's rows over nothing kept as never read until it is drawn", () => {
    const standingOf = (document: AppStateSnapshot) =>
      selectInboxStanding(withList(document, TASKS_READ.READING));

    expect(standingOf(documentWith({}, true, []))).toBe(HELD_STANDING.KEPT);
    expect(standingOf(documentWith(byTask, false, []))).toBe(HELD_STANDING.NEVER);
    expect(selectInboxStanding(withList(documentWith(byTask, false, []), TASKS_READ.READY))).toBe(
      HELD_STANDING.LIVE,
    );
  });

  it("groups a Manager's threads, which stand on no task, under the Manager as the list names it, in its workspace alone", () => {
    const manager = listedAgentOf(
      {
        ...agentListRow("", 1),
        taskId: null,
        kind: AGENT_KIND.MANAGER,
        title: "Release manager",
        face: { character: MANAGER_FACE_CHARACTER.PLANET, color: MANAGER_FACE_COLOR.BLUE },
      },
      true,
      undefined,
    );

    const launched = documentWith(byTask, false, [{ taskId: "older" }]);

    const document: AppStateSnapshot = {
      ...launched,
      [LIVE_READ.INBOX_ITEMS]: {
        rows: {
          [INBOX_SCOPE_KIND.TASK]: byTask,
          agents: { [manager.id]: [thread("cut-the-release", 400)] },
        },
      },
    };

    const older = taskSummaryOf(planListRow("older", "Older"), undefined);

    const grouped = (workspaceId: string | undefined) =>
      inboxGroupsIn(selectInboxHoldings(document), [older], workspaceId, [manager]).map(
        ({ holder, items }) => [holderName(holder), items.map(({ id }) => id)],
      );

    expect(grouped(undefined)).toEqual([
      ["Older", ["a"]],
      ["Release manager", ["cut-the-release"]],
    ]);
    expect(grouped(manager.workspaceId)).toContainEqual(["Release manager", ["cut-the-release"]]);
    expect(grouped("another-workspace")).toEqual([]);
  });

  it("holds a Manager's thread the feed carries under its agent, so a screen waits on the list that names the agent rather than looking for it", () => {
    const launched = documentWith(byTask, false, [{ taskId: "older" }]);

    const document: AppStateSnapshot = {
      ...launched,
      [LIVE_READ.INBOX_ITEMS]: {
        rows: {
          [INBOX_SCOPE_KIND.TASK]: byTask,
          agents: { "manager-1": [thread("cut-the-release", 400)] },
        },
      },
    };

    expect(inboxFeedHolds(document, "cut-the-release")).toBe(true);
    expect(inboxFeedHolds(document, "elsewhere")).toBe(false);
  });

  it("lays the older items All read beside the feed's, the feed's copy of an item standing for it, and the tasks only older items stand on after the feed's, the latest changed first", () => {
    const live = selectInboxHoldings(documentWith(byTask, false, [{ taskId: "newer" }]));

    const settled = (id: string, updatedAt: number) => ({
      ...thread(id, updatedAt),
      status: INBOX_STATUS.CLOSED,
    });

    const merged = inboxHoldingsWithOlder(live, {
      [INBOX_SCOPE_KIND.TASK]: {
        newer: [settled("c", 10), settled("d", 20)],
        archived: [settled("e", 5)],
        finished: [settled("f", 30)],
      },
      agents: { "manager-1": [settled("g", 1)] },
    });

    expect(merged.tasks.map(({ taskId }) => taskId)).toEqual(["newer", "finished", "archived"]);
    expect([...merged.read].map(([taskId, items]) => [taskId, items.map(({ id }) => id)])).toEqual([
      ["older", ["a"]],
      ["newer", ["c", "b", "d"]],
      ["archived", ["e"]],
      ["finished", ["f"]],
    ]);
    expect(merged.read.get("newer")?.find(({ id }) => id === "c")?.status).toBe(INBOX_STATUS.OPEN);
    expect(merged.agents).toEqual({ "manager-1": [settled("g", 1)] });
  });

  it("answers what lies past the feed as the older items under All beside a place's found items, the older copy of an item standing, the very slice where one alone stands, and one object while neither moves", () => {
    const older = { [INBOX_SCOPE_KIND.TASK]: { archived: [thread("e", 5)] } };

    const found = {
      [INBOX_SCOPE_KIND.TASK]: {
        archived: [{ ...thread("e", 5), title: "found again" }, thread("h", 7)],
      },
    };

    const document: AppStateSnapshot = {
      ...documentWith(byTask, false, []),
      [LIVE_READ.INBOX_OLDER]: { rows: older },
      [LIVE_READ.INBOX_FOUND]: {
        [INBOX_SEARCH_PLACE.INBOX]: { rows: { query: "ledger", items: found } },
      },
    };

    const inbox = { older: true, place: INBOX_SEARCH_PLACE.INBOX } as const;
    const beyond = selectInboxBeyondFeed(document, inbox);

    expect(beyond?.[INBOX_SCOPE_KIND.TASK].archived?.map(({ id, title }) => [id, title])).toEqual([
      ["h", "h"],
      ["e", "e"],
    ]);
    expect(selectInboxBeyondFeed({ ...document }, inbox)).toBe(beyond);
    expect(selectInboxBeyondFeed(document, { ...inbox, older: false })).toBe(found);

    expect(
      selectInboxBeyondFeed(document, { older: true, place: INBOX_SEARCH_PLACE.EVERYTHING }),
    ).toBe(older);
  });

  it("holds a thread any place's search found for a screen that opens it by its id", () => {
    // A Manager's thread the Search tab found long settled, which neither the feed nor All's older pages hold, so its screen has nowhere else to read it from.
    const found = { ...thread("q", 1), status: INBOX_STATUS.CLOSED };

    const document: AppStateSnapshot = {
      ...documentWith(byTask, false, [{ taskId: "newer" }]),
      [LIVE_READ.INBOX_FOUND]: {
        [INBOX_SEARCH_PLACE.EVERYTHING]: {
          rows: {
            query: "ledger",
            items: { [INBOX_SCOPE_KIND.TASK]: {}, agents: { "manager-1": [found] } },
          },
        },
      },
    };

    expect(selectInboxHeldBeyondFeed(document)?.agents?.["manager-1"]).toEqual([found]);
  });

  it("lists the older items All read only at every item's reach, and counts none of them at any reach", () => {
    const live = selectInboxHoldings(documentWith(byTask, false, [{ taskId: "newer" }]));
    // An older thread the reader never read, which a count or the badge taking it would ask for attention on.
    const unread = { ...thread("x", 1), status: INBOX_STATUS.CLOSED, unread: true };
    const older = { [INBOX_SCOPE_KIND.TASK]: { archived: [unread] } };

    const idsOf = (holdings: InboxHoldings) =>
      [...holdings.read.values()].flatMap((items) => items.map(({ id }) => id));

    const all = inboxHoldingsAt(live, INBOX_WHOLE, older, asWhole);
    const attention = inboxHoldingsAt(live, INBOX_ATTENTION, older, asWhole);

    expect(idsOf(all.listed)).toContain("x");
    expect(all.listed.tasks.map(({ taskId }) => taskId)).toContain("archived");
    expect(idsOf(all.counted)).not.toContain("x");
    expect(idsOf(attention.listed)).not.toContain("x");
    expect(idsOf(attention.counted)).not.toContain("x");
  });

  it("draws an older thread on no task for a screen that opens it by its id, and counts it nowhere", () => {
    const live = selectInboxHoldings(documentWith(byTask, false, [{ taskId: "newer" }]));
    // A Manager's thread long settled, which no task's inbox holds, so its screen has nowhere else to read it from.
    const manager = { ...thread("m", 1), status: INBOX_STATUS.CLOSED };
    const other = { ...thread("n", 2), status: INBOX_STATUS.CLOSED };
    const older = { [INBOX_SCOPE_KIND.TASK]: {}, agents: { "manager-1": [manager, other] } };

    const opened = inboxHoldingsAt(live, { kind: INBOX_REACH.THREAD, thread: "m" }, older, asWhole);

    expect(opened.listed.agents).toEqual({ "manager-1": [manager] });
    expect(opened.counted.agents).toEqual({});
  });
});

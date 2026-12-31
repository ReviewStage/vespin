import assert from "node:assert/strict";
import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { PULL_REQUEST_PART } from "@repo/features/agent-view";
import type { ListedAgent } from "@repo/features/agent-wire";
import { INBOX_MESSAGE_AUTHOR } from "@repo/features/inbox-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { PULL_REQUEST_WRITE_OUTCOME } from "@repo/features/pull-request-write-wire";
import { COMMENT_SUBJECT } from "@repo/features/tasks-view";
import { type Collection, createCollection } from "@tanstack/react-db";
import { focusManager, onlineManager, QueryClient } from "@tanstack/react-query";
import { Effect, Scope } from "effect";
import { act, createElement, type ReactElement, type ReactNode, useEffect } from "react";
import { create, type ReactTestRenderer } from "react-test-renderer";
import {
  afterEach,
  beforeEach,
  expect,
  expectTypeOf,
  it,
  type Mock,
  onTestFinished,
  vi,
} from "vitest";
import { ACT_KIND } from "../acts.js";
import { type AppStateSnapshot, NO_DESCRIPTION_COMMENTS } from "../app-state.js";
import { appStateStore } from "../app-state-slices.js";
import { initialAppState } from "../client/app-state-store.js";
import { portTransport } from "../client/port-transport.js";
import type { ActPortClient } from "../contract/index.js";
import { HELD_STANDING, type HeldRead, heldValue } from "../held-read.js";
import type { InboxRowsSource } from "../inbox-rows.js";
import type { KeptNowRead } from "../kept-now.js";
import { POOL_INDEX, POOL_KIND, type PoolRow, type PoolRowsFollow } from "../pool-rows.js";
import { type ReadWindow, WINDOW_READ } from "../read-window.js";
import { taskListFollowing } from "../task-list-following.js";
import { TEST_RUN } from "../testing/app-state.js";
import {
  HostDataProvider,
  type HostDataProviderProps,
  type HostFollow,
  HostReadProvider,
  type LiveReadHeld,
  type LiveReadQuery,
  laterQuery,
  liveReadQuery,
  poolRowsQuery,
  pullRequestChangesQuery,
  pullRequestChaptersQuery,
  pullRequestViewedQuery,
  readerThreadsQuery,
  taskCommentsQuery,
  taskHistoryQuery,
  useActMutation,
  useAppState,
  useFollowHold,
  useHeld,
  useLiveRead,
  usePoolRows,
  useTaskListCollections,
  useTaskListGroupsRead,
  useTaskListRow,
  useTaskListRowsOf,
  useWindow,
} from "./index.js";

const THREAD_ID = "thread-1";

const UNUSED_QUERIES_STAY = 5 * 60_000;

const OTHER_THREAD_ID = "thread-2";

const KEPT = [message("m1", "Kept on this device")];

const LIVE = [...KEPT, message("m2", "Just arrived")];

const signedIn = (id: string): AppStateSnapshot["account"] => ({
  status: ACCOUNT_STATUS.SIGNED_IN,
  id,
  email: `${id}@example.com`,
  provider: "github",
});

const EMPTY: AppStateSnapshot = {
  ...initialAppState(TEST_RUN, false, []),
  account: signedIn("dana"),
  window: { fullScreen: false },
  version: 1,
};

function message(id: string, text: string): PoolRow {
  return {
    id,
    author: INBOX_MESSAGE_AUTHOR.AGENT,
    text,
    createdAt: 1_800_000_000_000,
    threadId: THREAD_ID,
  };
}

function withRows(
  state: AppStateSnapshot,
  threadId: string,
  read: { readonly rows?: readonly PoolRow[]; readonly kept?: true; readonly failed?: true },
): AppStateSnapshot {
  return {
    ...state,
    version: state.version + 1,
    [LIVE_READ.POOL_ROWS]: {
      [POOL_KIND.INBOX_MESSAGE]: { [POOL_INDEX.THREAD]: { [threadId]: read } },
    },
  };
}

const threadQuery = (threadId: string | undefined) =>
  poolRowsQuery(POOL_KIND.INBOX_MESSAGE, POOL_INDEX.THREAD, threadId);

const keptOnDevice: KeptNowRead = (state, follows) =>
  follows.reduce(
    (laid, follow) =>
      follow.kind === ACT_KIND.POOL_ROWS_FOLLOW && follow.key.value === THREAD_ID
        ? withRows(laid, THREAD_ID, { rows: KEPT, kept: true })
        : laid,
    state,
  );

function standing(over: Partial<HostDataProviderProps> = {}) {
  const appState = appStateStore((tell) => tell());
  appState.write(EMPTY);
  const following = taskListFollowing();
  const stops: Mock<() => void>[] = [];

  const follows: HostFollow = (open) => {
    void open();
    const stop = vi.fn<() => void>();
    stops.push(stop);

    return stop;
  };

  const followed = vi.fn<(key: PoolRowsFollow) => Promise<never>>(
    () => new Promise(() => undefined),
  );

  const retried = vi.fn<(key: PoolRowsFollow) => Promise<void>>(() => Promise.resolve());

  const acts: Partial<ActPortClient> = {
    [ACT_KIND.POOL_ROWS_FOLLOW]: followed,
    [ACT_KIND.POOL_ROWS_RETRY]: retried,
  };

  const props: HostDataProviderProps = {
    client: new QueryClient(),
    // SAFETY: these screens open and retry the pool's rows alone.
    acts: acts as ActPortClient,
    follows,
    appState,
    taskList: following.collections,
    ...over,
  };

  return {
    acts: props.acts,
    appState,
    following,
    followed,
    retried,
    stops,
    within: (...children: ReactNode[]) => createElement(HostDataProvider, props, ...children),
  };
}

let page: ReactTestRenderer | undefined;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
});

afterEach(() => {
  act(() => page?.unmount());
  page = undefined;
});

function draw(tree: ReactElement): void {
  act(() => {
    if (page === undefined) page = create(tree);
    else page.update(tree);
  });
}

it("refuses a read outside the provider", () => {
  const Reader = () => useAppState((state) => state.version) ?? null;
  vi.spyOn(console, "error").mockImplementation(() => undefined);

  expect(() => draw(createElement(Reader))).toThrow("outside `HostDataProvider`");
  page = undefined;
});

it("hands a screen the app's state, and draws it again only when its own slice moves", () => {
  const host = standing();
  const drawn: unknown[] = [];
  const selectOnline = (state: AppStateSnapshot) => ({ online: state.network.online });

  function Reader() {
    drawn.push(useAppState(selectOnline));

    return null;
  }

  draw(host.within(createElement(Reader)));
  act(() => host.appState.write({ ...EMPTY, version: 2 }));
  expect(drawn).toEqual([{ online: true }]);

  act(() =>
    host.appState.write({ ...EMPTY, version: 3, network: { online: false, reachable: false } }),
  );
  expect(drawn).toEqual([{ online: true }, { online: false }]);
});

function Thread({
  query,
  drawn,
}: {
  readonly query: LiveReadQuery<typeof LIVE_READ.POOL_ROWS>;
  readonly drawn: HeldRead<readonly PoolRow[]>[];
}) {
  drawn.push(useHeld(query));

  return null;
}

it("takes only a query its builder made", () => {
  const { key, asked } = threadQuery(THREAD_ID);

  expectTypeOf(threadQuery(THREAD_ID)).toExtend<LiveReadQuery<typeof LIVE_READ.POOL_ROWS>>();
  expectTypeOf({ key, asked }).not.toExtend<LiveReadQuery<typeof LIVE_READ.POOL_ROWS>>();
});

it("draws the rows this device kept on the first frame, then the host's", () => {
  const host = standing({ keptNow: keptOnDevice });
  const drawn: HeldRead<readonly PoolRow[]>[] = [];
  draw(host.within(createElement(Thread, { query: threadQuery(THREAD_ID), drawn })));

  expect(drawn[0]).toEqual({ standing: HELD_STANDING.KEPT, value: KEPT });

  act(() => host.appState.write(withRows(EMPTY, THREAD_ID, { rows: LIVE })));
  expect(drawn.at(-1)).toEqual({ standing: HELD_STANDING.LIVE, value: LIVE });

  drawn.length = 0;
  draw(host.within(createElement(Thread, { query: threadQuery(OTHER_THREAD_ID), drawn })));
  expect(new Set(drawn.map((held) => held.standing))).toEqual(new Set([HELD_STANDING.NEVER]));
});

it("lets go the rows kept for an account that left", () => {
  const keptNow = vi.fn<KeptNowRead>((state, follows) =>
    state.account.status === ACCOUNT_STATUS.SIGNED_IN && state.account.id === "dana"
      ? keptOnDevice(state, follows)
      : state,
  );

  const host = standing({ keptNow });
  const drawn: HeldRead<readonly PoolRow[]>[] = [];
  draw(host.within(createElement(Thread, { query: threadQuery(THREAD_ID), drawn })));
  expect(drawn.at(-1)?.standing).toBe(HELD_STANDING.KEPT);

  drawn.length = 0;
  act(() => host.appState.write({ ...EMPTY, version: 2, account: signedIn("sam") }));
  expect(drawn.at(-1)).toEqual({ standing: HELD_STANDING.NEVER });
});

it("reads nothing kept where the host hands no kept read", () => {
  const host = standing();
  const drawn: HeldRead<readonly PoolRow[]>[] = [];
  draw(host.within(createElement(Thread, { query: threadQuery(THREAD_ID), drawn })));

  expect(drawn).toEqual([{ standing: HELD_STANDING.NEVER }]);
});

it("hands back the task rows it drew before, once the read is cleared and laid anew unchanged", () => {
  vi.useFakeTimers();
  onTestFinished(() => void vi.useRealTimers());

  const host = standing({
    client: new QueryClient({ defaultOptions: { queries: { gcTime: UNUSED_QUERIES_STAY } } }),
  });

  const drawn: HeldRead<unknown>[] = [];

  const heldTask = () => ({
    rows: {
      task: {
        id: "task-1",
        workspaceId: "workspace-1",
        name: "Invite links",
        createdAt: 1,
        updatedAt: 2,
        repository: null,
        description: { body: "Send the invites.", assumptions: [] },
      },
    },
  });

  const write = (version: number, held: AppStateSnapshot[typeof LIVE_READ.HELD_TASK]) =>
    host.appState.write({ ...EMPTY, version, [LIVE_READ.HELD_TASK]: held });

  function Reader({ taskId }: { readonly taskId: string }) {
    drawn.push(useHeld(liveReadQuery(LIVE_READ.HELD_TASK, { ids: [taskId] })));

    return null;
  }

  write(2, { "task-1": heldTask() });
  draw(host.within(createElement(Reader, { taskId: "task-1" })));
  const first = drawn.at(-1);

  act(() => write(3, {}));
  expect(drawn.at(-1)).toEqual({ standing: HELD_STANDING.NEVER });
  act(() => vi.advanceTimersByTime(2 * UNUSED_QUERIES_STAY));
  draw(host.within(createElement(Reader, { taskId: "task-2" })));
  act(() => write(4, { "task-1": heldTask() }));
  draw(host.within(createElement(Reader, { taskId: "task-1" })));

  assert(first !== undefined && "value" in first);
  expect(heldValue(drawn.at(-1) ?? first)).toBe(first.value);
});

it("opens one follow for every screen on a read, and stops it as the last one leaves", () => {
  const host = standing();

  const thread = (key: string) =>
    createElement(Thread, { key, query: threadQuery(THREAD_ID), drawn: [] });

  draw(host.within(thread("one"), thread("two")));
  draw(host.within(thread("one"), thread("two")));

  expect(host.followed).toHaveBeenCalledTimes(1);
  expect(host.followed).toHaveBeenCalledWith({
    kind: POOL_KIND.INBOX_MESSAGE,
    index: POOL_INDEX.THREAD,
    value: THREAD_ID,
  });

  draw(host.within(thread("one")));
  expect(host.stops[0]).not.toHaveBeenCalled();

  draw(host.within());
  expect(host.stops[0]).toHaveBeenCalledTimes(1);

  draw(host.within(createElement(Thread, { query: threadQuery(undefined), drawn: [] })));
  expect(host.followed).toHaveBeenCalledTimes(1);
});

it("opens a follow of its own for a reader that shows more, and again for the next account", () => {
  const host = standing();

  const chat = (shows: number) =>
    poolRowsQuery(POOL_KIND.MESSAGE, POOL_INDEX.CHAT, "chat-1", shows);

  const reader = (key: string, shows: number) =>
    createElement(Thread, { key, query: chat(shows), drawn: [] });

  draw(host.within(reader("one", 10), reader("two", 40)));
  expect(host.followed.mock.calls.map(([key]) => "shows" in key && key.shows)).toEqual([10, 40]);

  draw(host.within(reader("one", 40), reader("two", 40)));
  expect(host.followed).toHaveBeenCalledTimes(2);
  expect(host.stops.map((stop) => stop.mock.calls.length)).toEqual([1, 0]);

  act(() => host.appState.write({ ...EMPTY, version: 2, account: signedIn("sam") }));
  expect(host.followed).toHaveBeenCalledTimes(3);
  expect(host.stops.map((stop) => stop.mock.calls.length)).toEqual([1, 1, 0]);
});

it("asks a failed read again by the follow's own key", async () => {
  const host = standing();
  host.appState.write(withRows(EMPTY, THREAD_ID, { failed: true }));
  let read: ReturnType<typeof useLiveRead<typeof LIVE_READ.POOL_ROWS>> | undefined;

  function Reader() {
    read = useLiveRead(threadQuery(THREAD_ID));

    return null;
  }

  draw(host.within(createElement(Reader)));
  expect(read?.held.standing).toBe(HELD_STANDING.NEVER_FAILED);

  await act(async () => read?.retry());
  expect(host.retried).toHaveBeenCalledWith(host.followed.mock.calls[0]?.[0]);
  expect(read?.retrying).toBe(false);
});

it("asks a page's failed comments again while offline, from a button that opens no follow", async () => {
  onlineManager.setOnline(false);
  onTestFinished(() => onlineManager.setOnline(true));
  const comments = { taskId: "task-1", pageId: "page-1" };
  const followed = vi.fn(() => new Promise<never>(() => undefined));
  const retried = vi.fn(() => Promise.resolve());

  const acts: Partial<ActPortClient> = {
    [ACT_KIND.TASKS_COMMENTS_FOLLOW]: followed,
    [ACT_KIND.TASKS_COMMENTS_RETRY]: retried,
  };

  // SAFETY: these readers open and retry a page's comments alone.
  const host = standing({ acts: acts as ActPortClient });

  host.appState.write({
    ...EMPTY,
    version: 2,
    [LIVE_READ.DESCRIPTION_COMMENTS]: {
      ...NO_DESCRIPTION_COMMENTS,
      [COMMENT_SUBJECT.PAGE]: { [comments.pageId]: { failed: true } },
    },
  });

  let standingNow: string | undefined;
  let retry: () => void = () => undefined;

  function Button() {
    retry = useLiveRead(taskCommentsQuery(comments.taskId, comments.pageId, { rests: true })).retry;

    return null;
  }

  function Comments() {
    standingNow = useHeld(taskCommentsQuery(comments.taskId, comments.pageId)).standing;

    return null;
  }

  draw(host.within(createElement(Button)));
  expect(followed).not.toHaveBeenCalled();

  draw(host.within(createElement(Button), createElement(Comments)));
  expect(standingNow).toBe(HELD_STANDING.NEVER_FAILED);
  expect(followed.mock.calls).toEqual([[comments]]);

  await act(async () => retry());
  expect(retried.mock.calls).toEqual([[comments]]);
});

it("follows and asks again a task's history by its task, and only reads it from a reader that rests", async () => {
  const followed = vi.fn(() => new Promise<never>(() => undefined));
  const retried = vi.fn(() => Promise.resolve());

  const acts: Partial<ActPortClient> = {
    [ACT_KIND.TASKS_HISTORY_FOLLOW]: followed,
    [ACT_KIND.TASKS_HISTORY_RETRY]: retried,
  };

  // SAFETY: these readers open and retry a task's history alone.
  const host = standing({ acts: acts as ActPortClient });
  const revisions = { revisions: [] };
  host.appState.write({
    ...EMPTY,
    version: 2,
    [LIVE_READ.HISTORY]: { "task-1": { rows: revisions } },
  });

  let newest: HeldRead<unknown> | undefined;
  let retry: () => void = () => undefined;

  function Newest() {
    newest = useHeld(taskHistoryQuery("task-1", { rests: true }));

    return null;
  }

  function History() {
    retry = useLiveRead(taskHistoryQuery("task-1")).retry;

    return null;
  }

  draw(host.within(createElement(Newest)));
  expect(newest).toEqual({ standing: HELD_STANDING.LIVE, value: revisions });
  expect(followed).not.toHaveBeenCalled();

  draw(host.within(createElement(Newest), createElement(History)));
  expect(followed.mock.calls).toEqual([[{ taskId: "task-1" }]]);

  await act(async () => retry());
  expect(retried.mock.calls).toEqual([[{ taskId: "task-1" }]]);
});

it("follows an account's threads once for every reader, only reads them from one that rests, and reads no other account's", async () => {
  const host = standing();
  const rows: readonly PoolRow[] = [];
  host.appState.write({
    ...EMPTY,
    version: 2,
    [LIVE_READ.POOL_ROWS]: {
      [POOL_KIND.MANAGER_THREAD]: { [POOL_INDEX.WHOLE]: { dana: { rows } } },
    },
  });

  const key = { kind: POOL_KIND.MANAGER_THREAD, index: POOL_INDEX.WHOLE, value: "dana" };
  let read: ReturnType<typeof useLiveRead<typeof LIVE_READ.POOL_ROWS>> | undefined;

  function Reader({
    accountId,
    rests,
  }: {
    readonly accountId: string | undefined;
    readonly rests?: true;
  }) {
    read = useLiveRead(readerThreadsQuery(accountId, rests && { rests }));

    return null;
  }

  draw(host.within(createElement(Reader, { accountId: undefined })));
  expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER });

  draw(host.within(createElement(Reader, { accountId: "dana", rests: true })));
  expect(read?.held).toEqual({ standing: HELD_STANDING.LIVE, value: rows });
  expect(host.followed).not.toHaveBeenCalled();

  await act(async () => read?.retry());
  expect(host.retried.mock.calls).toEqual([[key]]);

  draw(
    host.within(
      createElement(Reader, { accountId: "dana" }),
      createElement(Reader, { accountId: "dana" }),
    ),
  );
  expect(host.followed.mock.calls).toEqual([[key]]);

  draw(host.within(createElement(Reader, { accountId: "sam" })));
  expect(read?.held).toEqual({ standing: HELD_STANDING.NEVER });
  await act(async () => read?.retry());
  expect(host.followed.mock.calls).toEqual([[key], [{ ...key, value: "sam" }]]);
  expect(host.retried.mock.calls).toEqual([[key], [{ ...key, value: "sam" }]]);
});

it("follows the later list only for a signed-in account, reads no other account's, and asks a failed read again", async () => {
  const followed = vi.fn(() => new Promise<never>(() => undefined));
  const retried = vi.fn(() => Promise.resolve());

  const acts: Partial<ActPortClient> = {
    [ACT_KIND.LATER_FOLLOW]: followed,
    [ACT_KIND.LATER_RETRY]: retried,
  };

  // SAFETY: this reader opens and retries the later list alone.
  const host = standing({ acts: acts as ActPortClient });
  host.appState.write({ ...EMPTY, version: 2, [LIVE_READ.LATER]: { dana: { failed: true } } });
  let read: ReturnType<typeof useLiveRead<typeof LIVE_READ.LATER>> | undefined;

  function Reader({ accountId }: { readonly accountId: string | undefined }) {
    read = useLiveRead(laterQuery(accountId));

    return null;
  }

  draw(host.within(createElement(Reader, { accountId: undefined })));
  await act(async () => read?.retry());
  expect(read?.held.standing).toBe(HELD_STANDING.NEVER);
  expect(followed).not.toHaveBeenCalled();
  expect(retried).not.toHaveBeenCalled();

  draw(host.within(createElement(Reader, { accountId: "sam" })));
  expect(read?.held.standing).toBe(HELD_STANDING.NEVER);
  expect(followed).toHaveBeenCalledTimes(1);

  draw(host.within(createElement(Reader, { accountId: "dana" })));
  expect(read?.held.standing).toBe(HELD_STANDING.NEVER_FAILED);
  expect(followed).toHaveBeenCalledTimes(2);

  await act(async () => read?.retry());
  expect(retried).toHaveBeenCalledTimes(1);
});

it("reads and asks again a pull request's chapters at rest, while its follow is held apart", async () => {
  const key = { workspaceId: "acme", repository: "acme/web", number: 42 };
  const followed = vi.fn(() => new Promise<never>(() => undefined));
  const retried = vi.fn(() => Promise.resolve());

  const acts: Partial<ActPortClient> = {
    [ACT_KIND.CHAPTERS_REPOSITORY_FOLLOW]: followed,
    [ACT_KIND.CHAPTERS_REPOSITORY_RETRY]: retried,
  };

  // SAFETY: these readers open and retry a pull request's chapters alone.
  const host = standing({ acts: acts as ActPortClient });
  const chapters = { pullRequest: null };
  host.appState.write({
    ...EMPTY,
    version: 2,
    [LIVE_READ.REPOSITORY_PULL_REQUEST_CHAPTERS]: {
      acme: { "acme/web": { 42: { rows: chapters } } },
    },
  });

  let read: LiveReadHeld<unknown> | undefined;

  function Chapters() {
    read = useLiveRead(pullRequestChaptersQuery(key, { rests: true }));

    return null;
  }

  function Follow() {
    const hold = useFollowHold();
    useEffect(() => hold(pullRequestChaptersQuery(key)), [hold]);

    return null;
  }

  draw(host.within(createElement(Chapters)));
  expect(read?.held).toEqual({ standing: HELD_STANDING.LIVE, value: chapters });
  await act(async () => read?.retry());
  expect(retried.mock.calls).toEqual([[key]]);
  expect(followed).not.toHaveBeenCalled();

  draw(host.within(createElement(Chapters), createElement(Follow)));
  expect(followed.mock.calls).toEqual([[key]]);
});

it("asks a pull request's viewed marks again at rest, and follows them only while a hold stands", async () => {
  const key = { workspaceId: "acme", repository: "acme/web", number: 42 };
  const part = { part: PULL_REQUEST_PART.VIEWED, ...key };
  const followed = vi.fn(() => new Promise<never>(() => undefined));
  const retried = vi.fn(() => Promise.resolve());

  const acts: Partial<ActPortClient> = {
    [ACT_KIND.PULL_REQUESTS_PART_FOLLOW]: followed,
    [ACT_KIND.PULL_REQUESTS_PART_RETRY]: retried,
  };

  // SAFETY: these readers open and retry a pull request's viewed marks alone.
  const host = standing({ acts: acts as ActPortClient });
  const viewed = { outcome: PULL_REQUEST_WRITE_OUTCOME.DONE, files: [] };
  host.appState.write({
    ...EMPTY,
    version: 2,
    [LIVE_READ.REPOSITORY_PULL_REQUEST_VIEWED]: {
      acme: { "acme/web": { 42: { rows: viewed } } },
    },
  });

  let held: HeldRead<unknown> | undefined;
  let retry: () => void = () => undefined;

  function Marks() {
    ({ held, retry } = useLiveRead(pullRequestViewedQuery(key, { rests: true })));

    return null;
  }

  function Follow() {
    const hold = useFollowHold();
    useEffect(() => hold(pullRequestViewedQuery(key)), [hold]);

    return null;
  }

  draw(host.within(createElement(Marks)));
  expect(held).toEqual({ standing: HELD_STANDING.LIVE, value: viewed });
  await act(async () => retry());
  expect(retried.mock.calls).toEqual([[part]]);
  expect(followed).not.toHaveBeenCalled();

  draw(host.within(createElement(Marks), createElement(Follow)));
  expect(followed.mock.calls).toEqual([[part]]);
});

it("keeps a pool window's rows drawn while its read is laid again, and never for another pool", () => {
  const host = standing({ keptNow: keptOnDevice });
  const drawn: ReadWindow<PoolRow>[] = [];

  function Reader({ value }: { readonly value: string | undefined }) {
    drawn.push(usePoolRows(POOL_KIND.INBOX_MESSAGE, POOL_INDEX.THREAD, value));

    return null;
  }

  const transport = Effect.runSync(
    portTransport({
      acts: host.acts,
      state: {
        snapshot: host.appState.now,
        subscribe: (heard) => host.appState.hear(heard),
        taskList: host.following.collections,
      },
      // SAFETY: no screen here reads the Inbox's rows.
      inboxRows: {} as InboxRowsSource,
      report: (message) => expect.unreachable(message),
    }).pipe(Scope.provide(Scope.makeUnsafe())),
  );

  const read = (value: string | undefined) =>
    host.within(createElement(HostReadProvider, { transport }, createElement(Reader, { value })));

  draw(read(THREAD_ID));
  expect(drawn[0]).toEqual({ status: WINDOW_READ.ROWS, rows: KEPT, settled: false });

  act(() => host.appState.write(withRows(EMPTY, THREAD_ID, { rows: LIVE })));
  expect(drawn.at(-1)).toEqual({ status: WINDOW_READ.ROWS, rows: LIVE, settled: true });

  act(() => host.appState.write({ ...EMPTY, version: 3 }));
  expect(drawn.at(-1)).toEqual({ status: WINDOW_READ.ROWS, rows: LIVE, settled: false });

  drawn.length = 0;
  draw(read(OTHER_THREAD_ID));
  expect(new Set(drawn.map(({ status }) => status))).toEqual(new Set([WINDOW_READ.READING]));

  draw(read(undefined));
  expect(drawn.at(-1)).toEqual({ status: WINDOW_READ.READING });
});

const agent = (id: string, taskId: string): ListedAgent =>
  // SAFETY: these readers draw an agent's id and its task alone.
  ({ id, taskId }) as ListedAgent;

const byId = (one: ListedAgent, other: ListedAgent) => one.id.localeCompare(other.id);

const taskOf = (row: ListedAgent) => row.taskId;

it("draws the task list's rows by key and by group, and holds a window's query as its tab hides", () => {
  const held: unknown[] = [];

  const host = standing({
    useHiddenHold: (subject) => {
      if (subject !== undefined) held.push(subject);
    },
  });

  host.following.collections.agents.startSyncImmediate();
  host.following.write(1, {
    tasks: [],
    taskAgents: [agent("b", "task-1"), agent("a", "task-1"), agent("c", "task-2")],
  });

  const drawn: object[] = [];

  function Reader() {
    const { agents } = useTaskListCollections();
    const row = useTaskListRow(agents, "a");
    const rows = useTaskListRowsOf(agents, ["c", "gone", "b"]);
    const group = useTaskListGroupsRead(agents, taskOf, ["task-1"], byId);
    const window = useWindow((q) => q.from({ agent: agents }));

    drawn.push({
      row: row?.id,
      rows: rows.map(({ id }) => id),
      group: group.status === WINDOW_READ.ROWS ? group.rows.map(({ id }) => id) : group.status,
      window: window.status === WINDOW_READ.ROWS ? window.rows.length : window.status,
    });

    return null;
  }

  draw(host.within(createElement(Reader)));

  expect(drawn.at(-1)).toEqual({ row: "a", rows: ["c", "b"], group: ["a", "b"], window: 3 });
  expect(held.length).toBeGreaterThan(0);
});

it("keeps a window's rows through a query that is not ready, and never for the next account", () => {
  const host = standing();
  host.following.collections.agents.startSyncImmediate();
  host.following.write(1, { tasks: [], taskAgents: [agent("a", "task-1")] });

  const unread = createCollection<ListedAgent, string>({
    id: "agents-unread",
    getKey: ({ id }) => id,
    sync: { sync: () => undefined },
  });

  const drawn: ReadWindow<ListedAgent>[] = [];

  function Reader({ from }: { readonly from: Collection<ListedAgent, string> }) {
    drawn.push(useWindow((q) => q.from({ agent: from })));

    return null;
  }

  draw(host.within(createElement(Reader, { from: host.following.collections.agents })));
  expect(drawn.at(-1)).toMatchObject({ status: WINDOW_READ.ROWS, settled: true });

  draw(host.within(createElement(Reader, { from: unread })));
  expect(drawn.at(-1)).toMatchObject({ status: WINDOW_READ.ROWS, settled: false });

  act(() => host.appState.write({ ...EMPTY, version: 2, account: signedIn("sam") }));
  expect(drawn.at(-1)).toEqual({ status: WINDOW_READ.READING });
});

it("sends an act through the host's port as a mutation", async () => {
  const host = standing();
  let send: (() => Promise<void>) | undefined;
  const key = { kind: POOL_KIND.PAGE, index: POOL_INDEX.TASK, value: "task-1" } as const;

  function Reader() {
    const { mutateAsync } = useActMutation(ACT_KIND.POOL_ROWS_RETRY);
    send = () => mutateAsync(key);

    return null;
  }

  draw(host.within(createElement(Reader)));
  await act(async () => send?.());
  expect(host.retried).toHaveBeenCalledWith(key);
});

it("tells the queries when the app comes to the front, until the provider leaves", () => {
  let tell: (focused: boolean) => void = () => undefined;
  const stop = vi.fn<() => void>();

  const host = standing({
    onFocusChanged: (listener) => {
      tell = listener;

      return stop;
    },
  });

  draw(host.within());
  tell(false);
  expect(focusManager.isFocused()).toBe(false);
  tell(true);
  expect(focusManager.isFocused()).toBe(true);

  tell(false);
  act(() => page?.unmount());
  page = undefined;
  expect(stop).toHaveBeenCalledTimes(1);
  expect(focusManager.isFocused()).toBe(true);
});

it("reads and asks again a pull request's changes at rest, while its follow is held apart", async () => {
  const key = { workspaceId: "acme", repository: "acme/web", number: 42 };
  const part = { part: PULL_REQUEST_PART.CHANGES, ...key };
  const followed = vi.fn(() => new Promise<never>(() => undefined));
  const retried = vi.fn(() => Promise.resolve());

  const acts: Partial<ActPortClient> = {
    [ACT_KIND.PULL_REQUESTS_PART_FOLLOW]: followed,
    [ACT_KIND.PULL_REQUESTS_PART_RETRY]: retried,
  };

  // SAFETY: these readers open and retry a pull request's changes alone.
  const host = standing({ acts: acts as ActPortClient });
  const changes = { pullRequest: null };
  host.appState.write({
    ...EMPTY,
    version: 2,
    [LIVE_READ.REPOSITORY_PULL_REQUEST_CHANGES]: {
      acme: { "acme/web": { 42: { rows: changes } } },
    },
  });

  let held: HeldRead<unknown> | undefined;
  let retry: () => void = () => undefined;

  function Changes() {
    ({ held, retry } = useLiveRead(pullRequestChangesQuery(key, { rests: true })));

    return null;
  }

  function Follow() {
    const hold = useFollowHold();
    useEffect(() => hold(pullRequestChangesQuery(key)), [hold]);

    return null;
  }

  draw(host.within(createElement(Changes)));
  expect(held).toEqual({ standing: HELD_STANDING.LIVE, value: changes });
  await act(async () => retry());
  expect(retried.mock.calls).toEqual([[part]]);
  expect(followed).not.toHaveBeenCalled();

  draw(host.within(createElement(Changes), createElement(Follow)));
  expect(followed.mock.calls).toEqual([[part]]);
});

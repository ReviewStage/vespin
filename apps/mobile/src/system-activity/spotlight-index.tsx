/**
 * spotlight-index.tsx -- the chosen workspace's tasks and Inbox threads held in the app's Spotlight index while an account is signed in, built only while the app is out of front, where Spotlight is searched.
 *
 * The index is made anew at the first build of a launch, so nothing a
 * closed app missed stays, and each change after it is sent alone
 * (`@repo/features/ios-system-activity`'s `spotlightIndexKeeper`). Its reads
 * and its builds stand only while the app is out of front (`useAwayFromFront`):
 * Spotlight is searched only over the Home Screen or another app, and a build
 * reads every task and every thread's words, which in front stood on the JS
 * thread beside the member's taps each time the lists moved. Two things are
 * done at once in front, since neither builds: a sign-out empties the index,
 * and choosing another workspace lets the last one's items go.
 */

import type { InboxAnyHolder, InboxGroup } from "@repo/features/inbox-list-model";
import {
  type SpotlightItem,
  type SpotlightTask,
  spotlightIndexKeeper,
  spotlightItems,
} from "@repo/features/ios-system-activity";
import { TASK_LIVE_WINDOW_MILLIS } from "@repo/features/task-list-live";
import type { TaskSummary } from "@repo/features/task-wire";
import type { Workspace } from "@repo/features/workspace-wire";
import { selectInboxReader } from "@repo/host/app-state-reads";
import { WINDOW_READ, windowRows } from "@repo/host/read-window";
import { TASK_WINDOW } from "@repo/host/task-list-windows";
import type { Collection } from "@tanstack/react-db";
import { useQuery } from "@tanstack/react-query";
import { useEffect, useRef, useState } from "react";
import { useAwayFromFront } from "../away-from-front.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useTaskListCollections, useTaskListRowsSource } from "../host/host-provider.js";
import { useInboxGroupsRead } from "../inbox/inbox-groups.js";
import { useTaskWindowRead } from "../tasks/task-windows.js";
import { useTasksWorkspace } from "../tasks/use-tasks.js";
import { systemActivityModule } from "./system-activity-module.js";

/** Nothing read yet. */
const NONE: readonly never[] = [];

/**
 * How long a move of the lists waits before the index is built again, and
 * so how often at most. Note that the first build of each stretch away runs
 * at once, since iOS suspends the app a few seconds after it goes behind,
 * and only the moves after it wait, so lists moving every second build once
 * each pause.
 */
const SPOTLIGHT_SETTLE_MS = 2000;

/** What the chosen workspace's Spotlight items are built from, as the lists last answered. */
interface SpotlightReads {
  readonly workspace: Workspace;
  readonly groups: readonly InboxGroup<InboxAnyHolder>[];
  readonly readerId: string | undefined;
  readonly liveRows: readonly TaskSummary[];
}

/** Says on the console what the system did not take; the next build tries again. */
function refused(cause: unknown): void {
  console.error("The Spotlight index did not reach the system.", cause);
}

/** The keeper of the app's Spotlight index for this launch. */
const spotlightIndex = spotlightIndexKeeper(systemActivityModule, refused);

/** The chosen workspace's tasks as Spotlight lists them, read off the task list as they stand, in no order. */
function spotlightTasksOf(
  tasks: Collection<TaskSummary, string>,
  workspaceId: string,
): readonly SpotlightTask[] {
  const listed: SpotlightTask[] = [];

  for (const task of tasks.values()) {
    if (task.workspaceId !== workspaceId) continue;
    listed.push({
      id: task.id,
      name: task.name,
      status: task.status,
      workspaceId: task.workspaceId,
    });
  }

  return listed;
}

/** The tasks of a window as Spotlight lists them. */
function spotlightTasksOfRows(tasks: readonly TaskSummary[]): readonly SpotlightTask[] {
  return tasks.map((task) => ({
    id: task.id,
    name: task.name,
    status: task.status,
    workspaceId: task.workspaceId,
  }));
}

/** The workspace's tasks and Inbox threads as Spotlight finds them. */
function spotlightItemsOf(
  read: SpotlightReads,
  tasks: readonly SpotlightTask[],
): readonly SpotlightItem[] {
  const { workspace, groups, readerId } = read;
  const threads = groups.flatMap(({ holder, items }) => items.map((item) => ({ holder, item })));

  return spotlightItems({ workspace, tasks, threads, readerId });
}

/**
 * Builds the index from `workspace`'s lists once each has been read, at
 * once the first time and at most once each `SPOTLIGHT_SETTLE_MS` as they
 * move after; mounted only while the app is out of front (`SpotlightIndex`).
 * Note that nothing is built before the lists are read, since a build of
 * lists not read yet would take every item they lack out of the index. A
 * build reads the tasks only as it runs, off the task list as it then
 * stands, rather than through a live query, which at an account's size cost
 * the JS thread more than the build it fed; where the list is kept on disk,
 * which no build reads whole, they are the workspace's live list
 * (`TASK_WINDOW.LIVE`), read through its window.
 */
function SpotlightBuilder({ workspace }: { readonly workspace: Workspace }) {
  const collections = useTaskListCollections();
  const { stored } = useTaskListRowsSource();
  const inbox = useInboxGroupsRead(workspace.id);
  const [since] = useState(() => Date.now() - TASK_LIVE_WINDOW_MILLIS);

  const live = useTaskWindowRead(
    stored ? { kind: TASK_WINDOW.LIVE, workspaceId: workspace.id, since } : undefined,
  );

  const { data: readerId } = useQuery({ ...appStateQuery, select: selectInboxReader });
  const read = inbox.read && (!stored || live.status === WINDOW_READ.ROWS);
  const latest = useRef<SpotlightReads | undefined>(undefined);
  const built = useRef(false);
  const settling = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    if (!read) return undefined;
    latest.current = { workspace, groups: inbox.groups, readerId, liveRows: windowRows(live) };

    // Note that a build takes the lists as they stand when it runs, so a build already waiting takes every move since it was armed.
    const build = () => {
      settling.current = undefined;
      const lists = latest.current;

      if (lists === undefined) return;

      const tasks = stored
        ? spotlightTasksOfRows(lists.liveRows)
        : spotlightTasksOf(collections.tasks, lists.workspace.id);

      spotlightIndex(true, spotlightItemsOf(lists, tasks));
    };

    const arm = () => {
      if (settling.current === undefined) settling.current = setTimeout(build, SPOTLIGHT_SETTLE_MS);
    };

    if (built.current) arm();
    else {
      built.current = true;
      build();
    }

    // Note that the live window draws the builder again as it moves, which arms a build as any other move does.
    if (stored) return undefined;
    const moved = collections.tasks.subscribeChanges(arm, { includeInitialState: false });

    return () => moved.unsubscribe();
  }, [read, workspace, inbox.groups, readerId, collections.tasks, stored, live]);
  useEffect(() => () => clearTimeout(settling.current), []);

  return null;
}

/**
 * Holds the app's Spotlight index to the chosen workspace's lists while an
 * account is signed in, built only while the app is out of front
 * (`SpotlightBuilder`), and empties it at once when none is, a launch with
 * no account among it, since one signed out while the app was closed left
 * its items. Choosing another workspace lets the last one's items go at
 * once, and the new one's are built as the app next leaves the front.
 */
export function SpotlightIndex({ signedIn }: { readonly signedIn: boolean }) {
  const workspace = useTasksWorkspace();
  const workspaceId = workspace?.id;
  const away = useAwayFromFront();
  const chosenBefore = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!signedIn) spotlightIndex(false, NONE);
  }, [signedIn]);
  useEffect(() => {
    const before = chosenBefore.current;
    chosenBefore.current = workspaceId;

    if (signedIn && before !== undefined && workspaceId !== undefined && before !== workspaceId) {
      spotlightIndex(true, NONE);
    }
  }, [signedIn, workspaceId]);

  return signedIn && away && workspace !== undefined ? (
    <SpotlightBuilder workspace={workspace} />
  ) : null;
}

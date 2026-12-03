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

const NONE: readonly never[] = [];

const SPOTLIGHT_SETTLE_MS = 2000;

interface SpotlightReads {
  readonly workspace: Workspace;
  readonly groups: readonly InboxGroup<InboxAnyHolder>[];
  readonly readerId: string | undefined;
  readonly liveRows: readonly TaskSummary[];
}

function refused(cause: unknown): void {
  console.error("The Spotlight index did not reach the system.", cause);
}

const spotlightIndex = spotlightIndexKeeper(systemActivityModule, refused);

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

function spotlightTasksOfRows(tasks: readonly TaskSummary[]): readonly SpotlightTask[] {
  return tasks.map((task) => ({
    id: task.id,
    name: task.name,
    status: task.status,
    workspaceId: task.workspaceId,
  }));
}

function spotlightItemsOf(
  read: SpotlightReads,
  tasks: readonly SpotlightTask[],
): readonly SpotlightItem[] {
  const { workspace, groups, readerId } = read;
  const threads = groups.flatMap(({ holder, items }) => items.map((item) => ({ holder, item })));

  return spotlightItems({ workspace, tasks, threads, readerId });
}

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

    if (stored) return undefined;
    const moved = collections.tasks.subscribeChanges(arm, { includeInitialState: false });

    return () => moved.unsubscribe();
  }, [read, workspace, inbox.groups, readerId, collections.tasks, stored, live]);
  useEffect(() => () => clearTimeout(settling.current), []);

  return null;
}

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

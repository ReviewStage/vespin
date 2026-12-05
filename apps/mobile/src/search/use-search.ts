import type { AutomationSummary } from "@repo/features/automation-wire";
import { INBOX_SHOW, type InboxAnyHolder, type InboxListed } from "@repo/features/inbox-list-model";
import { INBOX_SEARCH_PLACE } from "@repo/features/inbox-service-search";
import {
  agentSearchSubject,
  automationSearchSubject,
  inboxSearchSubject,
  memberSearchSubject,
  rankedBySearch,
  SEARCH_FOUND_KIND,
  type SearchFoundKind,
  taskSearchSubject,
} from "@repo/features/search-found-model";
import {
  RECENT_WORDS,
  type RecentOpened,
  type RecentRow,
  recentRows,
} from "@repo/features/search-recent-model";
import type { TaskSummary } from "@repo/features/task-wire";
import { TASKS_READ, type TasksRead } from "@repo/features/tasks-view";
import { isManager } from "@repo/features/workspace-managers-model";
import type { WorkspaceMember } from "@repo/features/workspace-wire";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { HELD_STANDING } from "@repo/host/held-read";
import { type ReadWindow, WINDOW_READ, windowRows } from "@repo/host/read-window";
import { AGENT_WINDOW, TASK_WINDOW } from "@repo/host/task-list-windows";
import { useQuery } from "@tanstack/react-query";
import { useDeferredValue, useEffect, useMemo } from "react";
import { useWorkspaceAutomations } from "../automations/use-automations.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useWholeListRead } from "../host/host-provider.js";
import { useInboxShown } from "../inbox/inbox-shown.js";
import { useInboxListing } from "../inbox/use-inbox.js";
import { useHeldMembers } from "../member-pictures.js";
import {
  useAgentPullRequestsOf,
  useAgentWindowRead,
  useTaskWindow,
  useTaskWindowRead,
} from "../tasks/task-windows.js";
import {
  agentLine,
  type ReadListing,
  type TaskAgentLine,
  useTasksListing,
  useTasksWorkspace,
  useWaiting,
} from "../tasks/use-tasks.js";
import { forgetOpened, useRecentOpened } from "./recent-opened.js";

const NO_IDS: readonly string[] = [];

const TASKS_STILL_READING: ReadonlySet<TasksRead> = new Set([TASKS_READ.IDLE, TASKS_READ.READING]);

function selectListStatus(state: AppStateSnapshot): TasksRead {
  return state.tasks.listStatus;
}

function windowUnanswered(read: ReadWindow<unknown>): boolean {
  return read.status !== WINDOW_READ.ROWS || !read.settled;
}

function standIn(opened: RecentOpened, pending: boolean): RecentStandIn | undefined {
  return pending ? { keptName: opened.name ?? RECENT_WORDS.UNNAMED } : undefined;
}

export interface SearchFound {
  readonly tasks: readonly TaskSummary[];
  readonly inbox: readonly InboxListed<InboxAnyHolder>[];
  readonly agents: readonly TaskAgentLine[];
  readonly people: readonly WorkspaceMember[];
  readonly automations: readonly AutomationSummary[];
  readonly listing: ReadListing;
  readonly readerId: string | undefined;
  readonly current: boolean;
  readonly answered: string;
  readonly inboxReading: boolean;
  readonly inboxSearching: boolean;
  readonly tasksReading: boolean;
  readonly agentsReading: boolean;
  readonly tasksById: ReadonlyMap<string, TaskSummary>;
  readonly peopleReading: boolean;
  readonly automationsReading: boolean;
  readonly peopleUnread: (() => void) | undefined;
  readonly automationsUnread: (() => void) | undefined;
}

export function useSearchFound(typed: string): SearchFound {
  const query = useDeferredValue(typed);
  const listing = useTasksListing(query, { drawsTree: false });

  const inbox = useInboxListing({
    show: INBOX_SHOW.ALL,
    search: query,
    searchPlace: INBOX_SEARCH_PLACE.EVERYTHING,
  });

  const inboxShown = useInboxShown();
  const reading = useWholeListRead();
  const { data: listStatus } = useQuery({ ...appStateQuery, select: selectListStatus });
  const workspace = listing.workspace;
  const searching = reading && query.trim() !== "";

  const agentsRead = useAgentWindowRead(
    searching
      ? { kind: AGENT_WINDOW.WORKSPACE, workspaceId: workspace?.id, archived: false }
      : undefined,
  );

  const listedAgents = windowRows(agentsRead);

  const agentTaskIds = useMemo(
    () => [...new Set(listedAgents.flatMap(({ taskId }) => (taskId === null ? [] : [taskId])))],
    [listedAgents],
  );

  const listedTasks = useTaskWindow(
    agentTaskIds.length === 0 ? undefined : { kind: TASK_WINDOW.IDS, ids: agentTaskIds },
  );

  const pullRequests = useAgentPullRequestsOf(
    useMemo(() => listedAgents.map(({ id }) => id), [listedAgents]),
  );

  const waiting = useWaiting(workspace?.id);
  const members = useHeldMembers(workspace?.id);
  const automations = useWorkspaceAutomations(workspace?.id);

  const ranked = useMemo(() => {
    const tasksById = new Map(listedTasks.map((task) => [task.id, task]));

    const agents = listedAgents.filter(
      (agent) =>
        agent.archivedAt === undefined &&
        (agent.taskId !== null || isManager(agent)) &&
        (workspace === undefined || agent.workspaceId === workspace.id),
    );

    return {
      tasks: rankedBySearch(listing.found, query, (task) =>
        taskSearchSubject(task, workspace?.name),
      ),
      inbox: inboxShown
        ? rankedBySearch(inbox.listed, query, (listed) => inboxSearchSubject(listed, inbox.wordsOf))
        : [],
      agents: rankedBySearch(agents, query, (agent) =>
        agentSearchSubject(
          agent,
          agent.taskId === null ? undefined : tasksById.get(agent.taskId)?.name,
        ),
      ).map((agent) => agentLine(agent, waiting.byAgent, pullRequests)),
      people: rankedBySearch(members.members ?? [], query, memberSearchSubject),
      automations: rankedBySearch(automations.rows ?? [], query, automationSearchSubject),
      tasksById,
    };
  }, [
    listing.found,
    inbox.listed,
    inbox.wordsOf,
    inboxShown,
    listedTasks,
    listedAgents,
    pullRequests,
    members.members,
    automations.rows,
    workspace,
    waiting,
    query,
  ]);

  const inboxReading = inboxShown && inbox.held === HELD_STANDING.NEVER;
  const inboxSearching = inboxShown && inbox.searching;
  const peopleReading = members.members === undefined && !members.failed;
  const automationsReading = automations.rows === undefined && !automations.failed;
  const peopleUnread = members.members === undefined && members.failed ? members.retry : undefined;

  const automationsUnread =
    automations.rows === undefined && automations.failed ? automations.retry : undefined;

  const tasksReading = !reading || listStatus === undefined || TASKS_STILL_READING.has(listStatus);
  const agentsReading = tasksReading || (searching && agentsRead.status === WINDOW_READ.READING);

  return useMemo(
    () => ({
      ...ranked,
      listing,
      readerId: inbox.readerId,
      inboxReading,
      inboxSearching,
      tasksReading,
      agentsReading,
      peopleReading,
      automationsReading,
      peopleUnread,
      automationsUnread,
      current: query === typed,
      answered: query,
    }),
    [
      ranked,
      listing,
      inbox.readerId,
      inboxReading,
      inboxSearching,
      tasksReading,
      agentsReading,
      peopleReading,
      automationsReading,
      peopleUnread,
      automationsUnread,
      query,
      typed,
    ],
  );
}

interface RecentStandIn {
  readonly keptName: string;
}

type RecentFound = RecentRow<
  TaskSummary | RecentStandIn,
  InboxListed<InboxAnyHolder> | RecentStandIn,
  TaskAgentLine | RecentStandIn
>;

export const RECENT_STAND_IN = "standIn";

export interface RecentStandInRow {
  readonly kind: typeof RECENT_STAND_IN;
  readonly of: SearchFoundKind;
  readonly id: string;
  readonly name: string;
}

export type SearchRecentRow =
  | RecentRow<TaskSummary, InboxListed<InboxAnyHolder>, TaskAgentLine>
  | RecentStandInRow;

function standInRow(
  of: SearchFoundKind,
  id: string,
  { keptName }: RecentStandIn,
): RecentStandInRow {
  return { kind: RECENT_STAND_IN, of, id, name: keptName };
}

function searchRecentRow(found: RecentFound): SearchRecentRow {
  switch (found.kind) {
    case SEARCH_FOUND_KIND.TASKS:
      return "keptName" in found.row
        ? standInRow(found.kind, found.id, found.row)
        : { kind: found.kind, id: found.id, row: found.row };
    case SEARCH_FOUND_KIND.INBOX:
      return "keptName" in found.row
        ? standInRow(found.kind, found.id, found.row)
        : { kind: found.kind, id: found.id, row: found.row };
    case SEARCH_FOUND_KIND.AGENTS:
      return "keptName" in found.row
        ? standInRow(found.kind, found.id, found.row)
        : { kind: found.kind, id: found.id, row: found.row };
  }
}

export interface SearchRecent {
  readonly rows: readonly SearchRecentRow[];
  readonly listing: ReadListing;
  readonly readerId: string | undefined;
  readonly tasksById: ReadonlyMap<string, TaskSummary>;
}

export function useRecentStandIns(): readonly RecentStandInRow[] {
  const kept = useRecentOpened();
  const workspaceId = useTasksWorkspace()?.id;
  const inboxShown = useInboxShown();

  return useMemo(
    () =>
      recentRows<RecentStandIn, RecentStandIn, RecentStandIn>(kept, workspaceId, {
        task: (_id, opened) => standIn(opened, true),
        thread: (_id, opened) => standIn(opened, inboxShown),
        agent: (_id, opened) => standIn(opened, true),
      }).map(({ kind, id, row }) => standInRow(kind, id, row)),
    [kept, workspaceId, inboxShown],
  );
}

export function useSearchRecent(): SearchRecent {
  const kept = useRecentOpened();
  const inbox = useInboxListing({ show: INBOX_SHOW.ALL, search: "" });
  const inboxShown = useInboxShown();
  const reading = useWholeListRead();

  const recentIds = useMemo(() => {
    const ofKind = (kind: SearchFoundKind) =>
      kept.flatMap((opened) => (opened.kind === kind ? [opened.id] : []));

    return { tasks: ofKind(SEARCH_FOUND_KIND.TASKS), agents: ofKind(SEARCH_FOUND_KIND.AGENTS) };
  }, [kept]);

  const agentsRead = useAgentWindowRead(
    reading && recentIds.agents.length > 0
      ? { kind: AGENT_WINDOW.IDS, ids: recentIds.agents }
      : undefined,
  );

  const listedAgents = windowRows(agentsRead);

  const taskIds = useMemo(
    () => [
      ...new Set([
        ...recentIds.tasks,
        ...listedAgents.flatMap(({ taskId }) => (taskId === null ? [] : [taskId])),
      ]),
    ],
    [recentIds.tasks, listedAgents],
  );

  const tasksRead = useTaskWindowRead(
    reading && taskIds.length > 0 ? { kind: TASK_WINDOW.IDS, ids: taskIds } : undefined,
  );

  const listedTasks = windowRows(tasksRead);
  const listing = useTasksListing("", { drawsTree: false, shown: listedTasks });
  const workspace = listing.workspace;

  const pullRequests = useAgentPullRequestsOf(reading ? recentIds.agents : NO_IDS);
  const waiting = useWaiting(workspace?.id);
  const agentsPending = windowUnanswered(agentsRead);
  const tasksPending = windowUnanswered(tasksRead);
  const inboxPending = inbox.held === HELD_STANDING.NEVER;

  const archivedAgents = useMemo(
    () => listedAgents.flatMap((agent) => (agent.archivedAt === undefined ? [] : [agent.id])),
    [listedAgents],
  );

  useEffect(() => {
    if (archivedAgents.length > 0) forgetOpened(SEARCH_FOUND_KIND.AGENTS, archivedAgents);
  }, [archivedAgents]);

  const found = useMemo(() => {
    const tasksById = new Map(listedTasks.map((task) => [task.id, task]));
    const threadsById = new Map(inbox.listed.map((listed) => [listed.item.id, listed]));
    const agentsById = new Map(listedAgents.map((agent) => [agent.id, agent]));

    const rows = recentRows<
      TaskSummary | RecentStandIn,
      InboxListed<InboxAnyHolder> | RecentStandIn,
      TaskAgentLine | RecentStandIn
    >(kept, workspace?.id, {
      task: (id, opened) => tasksById.get(id) ?? standIn(opened, tasksPending),
      thread: (id, opened) =>
        inboxShown ? (threadsById.get(id) ?? standIn(opened, inboxPending)) : undefined,
      agent: (id, opened) => {
        const agent = agentsById.get(id);

        if (agent === undefined) return standIn(opened, agentsPending);

        return agent.archivedAt === undefined
          ? agentLine(agent, waiting.byAgent, pullRequests)
          : undefined;
      },
    });

    return { rows: rows.map(searchRecentRow), tasksById };
  }, [
    kept,
    workspace,
    listedTasks,
    inbox.listed,
    inboxShown,
    listedAgents,
    waiting,
    pullRequests,
    tasksPending,
    inboxPending,
    agentsPending,
  ]);

  return useMemo(
    () => ({ ...found, listing, readerId: inbox.readerId }),
    [found, listing, inbox.readerId],
  );
}

import type { AutomationSummary } from "@repo/features/automation-wire";
import { INBOX_SHOW, type InboxAnyHolder, type InboxListed } from "@repo/features/inbox-list-model";
import { INBOX_SEARCH_PLACE } from "@repo/features/inbox-service-search";
import type { OpenedMessageHit } from "@repo/features/message-search-model";
import type { MessageSearchSort } from "@repo/features/message-search-query";
import {
  agentSearchSubject,
  automationSearchSubject,
  inboxSearchSubject,
  memberSearchSubject,
  rankedBySearch,
  SEARCH_FOUND_KIND,
  type SearchFoundKind,
  searchDrawn,
} from "@repo/features/search-found-model";
import { type RecentRow, recentRows } from "@repo/features/search-recent-model";
import type { TaskSummary } from "@repo/features/task-wire";
import { TASKS_READ, type TasksRead } from "@repo/features/tasks-view";
import { isManager } from "@repo/features/workspace-managers-model";
import type { WorkspaceMember } from "@repo/features/workspace-wire";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { HELD_STANDING } from "@repo/host/held-read";
import { WINDOW_READ, windowRows } from "@repo/host/read-window";
import { AGENT_WINDOW, TASK_WINDOW } from "@repo/host/task-list-windows";
import { useQuery } from "@tanstack/react-query";
import { useDeferredValue, useMemo } from "react";
import { useWorkspaceAutomations } from "../automations/use-automations.js";
import { appStateQuery } from "../host/app-state-query.js";
import { useWholeListRead } from "../host/host-provider.js";
import { useInboxShown } from "../inbox/inbox-shown.js";
import { useInboxListing } from "../inbox/use-inbox.js";
import { useHeldMembers } from "../member-pictures.js";
import {
  useAgentPullRequestsOf,
  useAgentWindow,
  useAgentWindowRead,
  useTaskWindow,
} from "../tasks/task-windows.js";
import {
  agentLine,
  type ReadListing,
  type TaskAgentLine,
  useTasksListing,
  useWaiting,
} from "../tasks/use-tasks.js";
import { useRecentOpened } from "./recent-opened.js";
import { useMessageSearch } from "./use-message-search.js";

const NO_IDS: readonly string[] = [];

const TASKS_STILL_READING: ReadonlySet<TasksRead> = new Set([TASKS_READ.IDLE, TASKS_READ.READING]);

function selectListStatus(state: AppStateSnapshot): TasksRead {
  return state.tasks.listStatus;
}

export interface SearchFound {
  readonly tasks: readonly TaskSummary[];
  readonly inbox: readonly InboxListed<InboxAnyHolder>[];
  readonly agents: readonly TaskAgentLine[];
  readonly people: readonly WorkspaceMember[];
  readonly automations: readonly AutomationSummary[];
  readonly messages: readonly OpenedMessageHit[];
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
  readonly messagesReading: boolean;
  readonly peopleUnread: (() => void) | undefined;
  readonly automationsUnread: (() => void) | undefined;
  readonly messagesUnread: (() => void) | undefined;
}

export function useSearchFound(
  typed: string,
  sort: MessageSearchSort,
  messagesSearched: boolean,
): SearchFound {
  const query = useDeferredValue(typed);
  const listing = useTasksListing(query, { drawsTree: false, ranksFound: true });
  const messages = useMessageSearch(query, listing.workspace?.id, sort, messagesSearched);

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

  const waiting = useWaiting(workspace?.id);
  const members = useHeldMembers(workspace?.id);
  const automations = useWorkspaceAutomations(workspace?.id);

  const tasksById = useMemo(
    () => new Map(listedTasks.map((task) => [task.id, task])),
    [listedTasks],
  );

  const rankedAgents = useMemo(() => {
    const agents = listedAgents.filter(
      (agent) =>
        agent.archivedAt === undefined &&
        (agent.taskId !== null || isManager(agent)) &&
        (workspace === undefined || agent.workspaceId === workspace.id),
    );

    return rankedBySearch(agents, query, (agent) =>
      agentSearchSubject(
        agent,
        agent.taskId === null ? undefined : tasksById.get(agent.taskId)?.name,
      ),
    );
  }, [listedAgents, tasksById, workspace, query]);

  const pullRequests = useAgentPullRequestsOf(
    useMemo(() => searchDrawn(rankedAgents).map(({ id }) => id), [rankedAgents]),
  );

  const agents = useMemo(
    () => rankedAgents.map((agent) => agentLine(agent, waiting.byAgent, pullRequests)),
    [rankedAgents, waiting, pullRequests],
  );

  const inboxFound = useMemo(
    () =>
      inboxShown
        ? rankedBySearch(inbox.listed, query, (listed) => inboxSearchSubject(listed, inbox.wordsOf))
        : [],
    [inboxShown, inbox.listed, inbox.wordsOf, query],
  );

  const people = useMemo(
    () => rankedBySearch(members.members ?? [], query, memberSearchSubject),
    [members.members, query],
  );

  const automationsFound = useMemo(
    () => rankedBySearch(automations.rows ?? [], query, automationSearchSubject),
    [automations.rows, query],
  );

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
      tasks: listing.found,
      inbox: inboxFound,
      agents,
      people,
      automations: automationsFound,
      messages: messages.hits,
      tasksById,
      listing,
      readerId: inbox.readerId,
      inboxReading,
      inboxSearching,
      tasksReading,
      agentsReading,
      peopleReading,
      automationsReading,
      messagesReading: messages.reading,
      peopleUnread,
      automationsUnread,
      messagesUnread: messages.unread,
      current: query === typed,
      answered: query,
    }),
    [
      inboxFound,
      agents,
      people,
      automationsFound,
      tasksById,
      listing,
      inbox.readerId,
      inboxReading,
      inboxSearching,
      tasksReading,
      agentsReading,
      peopleReading,
      automationsReading,
      messages,
      peopleUnread,
      automationsUnread,
      query,
      typed,
    ],
  );
}

export type SearchRecentRow = RecentRow<TaskSummary, InboxListed<InboxAnyHolder>, TaskAgentLine>;

export interface SearchRecent {
  readonly rows: readonly SearchRecentRow[];
  readonly listing: ReadListing;
  readonly readerId: string | undefined;
  readonly tasksById: ReadonlyMap<string, TaskSummary>;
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

  const listedAgents = useAgentWindow(
    reading && recentIds.agents.length > 0
      ? { kind: AGENT_WINDOW.IDS, ids: recentIds.agents }
      : undefined,
  );

  const taskIds = useMemo(
    () => [
      ...new Set([
        ...recentIds.tasks,
        ...listedAgents.flatMap(({ taskId }) => (taskId === null ? [] : [taskId])),
      ]),
    ],
    [recentIds.tasks, listedAgents],
  );

  const listedTasks = useTaskWindow(
    reading && taskIds.length > 0 ? { kind: TASK_WINDOW.IDS, ids: taskIds } : undefined,
  );

  const listing = useTasksListing("", { drawsTree: false, shown: listedTasks });
  const workspace = listing.workspace;

  const pullRequests = useAgentPullRequestsOf(reading ? recentIds.agents : NO_IDS);
  const waiting = useWaiting(workspace?.id);

  const found = useMemo(() => {
    const tasksById = new Map(listedTasks.map((task) => [task.id, task]));
    const threadsById = new Map(inbox.listed.map((listed) => [listed.item.id, listed]));
    const agentsById = new Map(listedAgents.map((agent) => [agent.id, agent]));

    const rows = recentRows(kept, workspace?.id, {
      task: (id) => tasksById.get(id),
      thread: (id) => (inboxShown ? threadsById.get(id) : undefined),
      agent: (id) => {
        const agent = agentsById.get(id);

        return agent === undefined || agent.archivedAt !== undefined
          ? undefined
          : agentLine(agent, waiting.byAgent, pullRequests);
      },
    });

    return { rows, tasksById };
  }, [kept, workspace, listedTasks, inbox.listed, inboxShown, listedAgents, waiting, pullRequests]);

  return useMemo(
    () => ({ ...found, listing, readerId: inbox.readerId }),
    [found, listing, inbox.readerId],
  );
}

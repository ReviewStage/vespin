import {
  AGENT_KIND,
  type AgentKind,
  type AgentSummary,
  type ListedAgent,
} from "@repo/features/agent-wire";
import { descriptionSections } from "@repo/features/description-sections";
import {
  holderRepository,
  holderTask,
  holderWorkspaceId,
  type InboxAnyHolder,
} from "@repo/features/inbox-list-model";
import type { MentionHolder } from "@repo/features/mention-holder";
import type { MentionPlace } from "@repo/features/mention-link";
import type { CatalogModel } from "@repo/features/models-wire";
import type { PagePlace } from "@repo/features/page-wire";
import { sectionAnchors } from "@repo/features/section-anchor";
import type { TaskSummary } from "@repo/features/task-wire";
import { renamedTask, type TaskNames } from "@repo/features/tasks-model";
import { TASKS_READ } from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import type { TaskListCollections } from "@repo/host/task-list-following";
import {
  queryOptions,
  skipToken,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { askAct } from "../act.js";
import { actMutation } from "../act-mutations.js";
import type { MentionNode } from "../description-editor/contract.js";
import { heldTaskQuery } from "../live-reads.js";
import type { LinkDrawer } from "../markdown-message.js";
import { QUERY_ROOT } from "../query-keys.js";
import {
  useAgentPending,
  useTaskListCollections,
  useTaskListRow,
  useTaskListRowAs,
} from "../task-list-collections.js";
import { AGENTS_LISTED } from "../use-app-state.js";
import { agentActor, agentName } from "./agent-model.js";
import { type MentionDoors, mentionLinkDrawer, type OpenFileLines } from "./mention-chip.js";
import type {
  MentionAgentsReader,
  MentionableAgent,
  MentionablePullRequest,
} from "./mention-picker.js";
import { type AgentsControl, agentsNow, type HeldAgents } from "./use-agents.js";
import { useOpenTask } from "./use-open-link.js";
import type { FileReads } from "./use-side-panel.js";
import { useAgentsListed, workspaceAgentsNow } from "./use-workspace-agents.js";
import { workspaceAgentSearchQueryOptions } from "./workspace-agent-search.js";

export interface TaskMentionsValue {
  readonly holder: MentionHolder | undefined;
  readonly taskName: string;
  readonly workspace: string;
  readonly repository: string | null;
  readonly everyRepository?: boolean | undefined;
  readonly workspaceId?: string | undefined;
  readonly text: () => string;
  readonly askText?: (() => void) | undefined;
  readonly agents?: readonly MentionableAgent[] | undefined;
  readonly readAgents?: MentionAgentsReader | undefined;
  readonly pullRequests?: readonly MentionablePullRequest[] | undefined;
  readonly doors: MentionDoors;
}

const TaskMentionsContext = createContext<TaskMentionsValue | undefined>(undefined);

type MentionBox = (mention: MentionNode) => void;

type MentionBoxStand = (
  update: (standing: MentionBox | undefined) => MentionBox | undefined,
) => void;

const MentionBoxContext = createContext<MentionBox | undefined>(undefined);
const MentionStandContext = createContext<MentionBoxStand | undefined>(undefined);

export function TaskMentions({
  value,
  children,
}: {
  value: TaskMentionsValue | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const [box, stand] = useState<MentionBox | undefined>(undefined);

  return (
    <TaskMentionsContext value={value}>
      <MentionStandContext value={stand}>
        <MentionBoxContext value={box}>{children}</MentionBoxContext>
      </MentionStandContext>
    </TaskMentionsContext>
  );
}

export function useTaskMentions(): TaskMentionsValue | undefined {
  return useContext(TaskMentionsContext);
}

const NO_ANCHORS: ReadonlySet<string> = new Set();

const OPEN_NOTHING = (): void => undefined;

const SAVED_TEXT_FRESH_MS = 60_000;

export interface TasklessPlace {
  readonly workspace: string;
  readonly workspaceId: string;
  readonly repository: string | null;
  readonly everyRepository: boolean;
}

function tasklessMentions(
  place: TasklessPlace,
  onOpenTask: MentionDoors["onOpenTask"],
  readAgents?: MentionAgentsReader,
  onOpenFile?: MentionDoors["onOpenFile"],
): TaskMentionsValue {
  const { workspace, workspaceId, repository, everyRepository } = place;

  return {
    holder: undefined,
    taskName: "",
    workspace,
    workspaceId,
    repository,
    everyRepository,
    text: () => "",
    readAgents,
    pullRequests: undefined,
    doors: {
      holder: undefined,
      place: { workspace, repository },
      anchors: NO_ANCHORS,
      onOpenTask,
      onOpenFile,
    },
  };
}

export interface MentionNaming {
  readonly typedNames: TaskNames;
  readonly models: readonly CatalogModel[] | undefined;
}

export function useTasklessMentions(
  place: TasklessPlace,
  naming: MentionNaming,
  onOpenTask: MentionDoors["onOpenTask"],
  onOpenFile?: MentionDoors["onOpenFile"],
): TaskMentionsValue;
export function useTasklessMentions(
  place: TasklessPlace | undefined,
  naming: MentionNaming,
  onOpenTask: MentionDoors["onOpenTask"],
  onOpenFile?: MentionDoors["onOpenFile"],
): TaskMentionsValue | undefined;
export function useTasklessMentions(
  place: TasklessPlace | undefined,
  naming: MentionNaming,
  onOpenTask: MentionDoors["onOpenTask"],
  onOpenFile?: MentionDoors["onOpenFile"],
): TaskMentionsValue | undefined {
  const readAgents = useMentionAgentsReader(place?.workspaceId, naming.typedNames, naming.models);
  const workspace = place?.workspace;
  const workspaceId = place?.workspaceId;
  const repository = place?.repository ?? null;
  const everyRepository = place?.everyRepository === true;

  return useMemo(
    () =>
      workspace === undefined || workspaceId === undefined
        ? undefined
        : tasklessMentions(
            { workspace, workspaceId, repository, everyRepository },
            onOpenTask,
            readAgents,
            onOpenFile,
          ),
    [workspace, workspaceId, repository, everyRepository, onOpenTask, readAgents, onOpenFile],
  );
}

export type SharedOpenFile = (
  path: string,
  lines: OpenFileLines | undefined,
  reads: FileReads,
) => void;

interface SharedMentions {
  readonly workspaceId: string | undefined;
  readonly readAgents: MentionAgentsReader | undefined;
  readonly models: readonly CatalogModel[] | undefined;
  readonly me: string | undefined;
  readonly slugOf: (workspaceId: string) => string;
  readonly onOpenTask: MentionDoors["onOpenTask"];
  readonly onOpenFile: SharedOpenFile | undefined;
}

interface WorkspaceSlug {
  readonly id: string;
  readonly slug?: string | undefined;
}

const SharedMentionsContext = createContext<SharedMentions | undefined>(undefined);

export function SharedMentionsProvider({
  workspace,
  workspaces,
  naming,
  me,
  onOpenTask,
  onOpenFile,
  children,
}: {
  workspace: WorkspaceSlug | undefined;
  workspaces: readonly WorkspaceSlug[];
  naming: MentionNaming;
  me: string | undefined;
  onOpenTask: MentionDoors["onOpenTask"];
  onOpenFile?: SharedOpenFile | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const workspaceId = workspace?.id;
  const listedSlug = workspace?.slug;
  const { models } = naming;
  const readAgents = useMentionAgentsReader(workspaceId, naming.typedNames, models);

  const value = useMemo<SharedMentions>(
    () => ({
      workspaceId,
      readAgents,
      models,
      me,
      slugOf: (id) =>
        (id === workspaceId ? listedSlug : undefined) ??
        workspaces.find((each) => each.id === id)?.slug ??
        id,
      onOpenTask,
      onOpenFile,
    }),
    [workspaceId, listedSlug, readAgents, models, me, workspaces, onOpenTask, onOpenFile],
  );

  return <SharedMentionsContext value={value}>{children}</SharedMentionsContext>;
}

export function AgentPlaceMentions({
  agent,
  children,
}: {
  agent: {
    readonly workspaceId: string;
    readonly repository: string | null;
    readonly kind?: AgentKind | undefined;
  };
  children: ReactNode;
}): React.JSX.Element {
  const shared = useContext(SharedMentionsContext);
  const { workspaceId, repository } = agent;
  const everyRepository = agent.kind === AGENT_KIND.MANAGER;

  const value = useMemo(
    () =>
      shared === undefined
        ? undefined
        : tasklessMentions(
            { workspace: shared.slugOf(workspaceId), workspaceId, repository, everyRepository },
            shared.onOpenTask,
            shared.workspaceId === workspaceId ? shared.readAgents : undefined,
            shared.onOpenFile === undefined || repository === null
              ? undefined
              : (path, lines) =>
                  shared.onOpenFile?.(path, lines, {
                    place: { workspaceId, repository },
                    repository,
                  }),
          ),
    [shared, workspaceId, repository, everyRepository],
  );

  if (value === undefined) return <>{children}</>;

  return <TaskMentions value={value}>{children}</TaskMentions>;
}

function listedTaskAgents(
  collections: Pick<TaskListCollections, "agents" | "agentPullRequests">,
  taskId: string,
  models: readonly CatalogModel[] | undefined,
  me: string | undefined,
): HeldAgents {
  const own = () => collections.agents.toArray.filter((agent) => agent.taskId === taskId);

  return {
    models,
    me,
    get agents() {
      return own().filter((agent) => agent.archivedAt === undefined);
    },
    get archived() {
      return own().filter((agent) => agent.archivedAt !== undefined);
    },
    get pullRequests() {
      return new Map(
        collections.agentPullRequests.toArray
          .filter((each) => each.taskId === taskId)
          .map((each) => [each.agentId, each.pullRequest]),
      );
    },
  };
}

function TaskPlaceMentions({
  task,
  children,
}: {
  task: TaskSummary;
  children: ReactNode;
}): React.JSX.Element {
  const shared = useContext(SharedMentionsContext);
  const collections = useTaskListCollections();
  const [asked, setAsked] = useState(false);
  const text = useSavedDescriptionText(task, asked);
  const askText = useCallback(() => setAsked(true), []);

  const value = useMemo(
    () =>
      shared === undefined
        ? undefined
        : heldTaskMentions(
            task,
            shared.slugOf(task.workspaceId),
            text,
            {
              agents: listedTaskAgents(collections, task.id, shared.models, shared.me),
              readAgents: shared.workspaceId === task.workspaceId ? shared.readAgents : undefined,
            },
            {
              onOpenTask: shared.onOpenTask,
              onOpenFile:
                shared.onOpenFile === undefined
                  ? undefined
                  : (path, lines) =>
                      shared.onOpenFile?.(path, lines, {
                        place: { taskId: task.id },
                        repository: task.repository,
                      }),
            },
            asked ? undefined : askText,
          ),
    [shared, collections, task, text, asked, askText],
  );

  if (value === undefined) return <>{children}</>;

  return <TaskMentions value={value}>{children}</TaskMentions>;
}

function kindOf(agent: Pick<ListedAgent, "kind"> | undefined): AgentKind | undefined {
  return agent?.kind;
}

export function HolderPlaceMentions({
  holder,
  children,
}: {
  holder: InboxAnyHolder;
  children: ReactNode;
}): React.JSX.Element {
  const task = holderTask(holder);
  const { agents } = useTaskListCollections();
  const kind = useTaskListRowAs(agents, "agent" in holder ? holder.agent.id : undefined, kindOf);

  if (task !== undefined) return <TaskPlaceMentions task={task}>{children}</TaskPlaceMentions>;

  return (
    <AgentPlaceMentions
      agent={{
        workspaceId: holderWorkspaceId(holder),
        repository: holderRepository(holder),
        kind,
      }}
    >
      {children}
    </AgentPlaceMentions>
  );
}

export function PagePlaceMentions({
  place,
  children,
}: {
  place: PagePlace;
  children: ReactNode;
}): React.JSX.Element {
  const shared = useContext(SharedMentionsContext) !== undefined;
  const { tasks, agents } = useTaskListCollections();
  const task = useTaskListRow(tasks, shared && "taskId" in place ? place.taskId : undefined);
  const agentId = shared && "agentId" in place ? place.agentId : undefined;
  const agent = useTaskListRow(agents, agentId);
  useAgentPending(agentId);

  if (task !== undefined) return <TaskPlaceMentions task={task}>{children}</TaskPlaceMentions>;

  if (agent !== undefined) return <AgentPlaceMentions agent={agent}>{children}</AgentPlaceMentions>;

  return <>{children}</>;
}

const NO_AGENTS: readonly MentionableAgent[] = [];

const NO_AGENTS_HELD: readonly AgentSummary[] = [];

interface TaskHolding {
  readonly agents: HeldAgents;
  readonly readAgents: MentionAgentsReader | undefined;
}

function heldTaskMentions(
  task: Pick<TaskSummary, "id" | "name" | "repository">,
  workspace: string,
  text: string | undefined,
  { agents, readAgents }: TaskHolding,
  doors: Pick<
    MentionDoors,
    "onOpenTask" | "onOpenFile" | "onOpenTurnChanges" | "agentOf" | "pullRequestOf"
  >,
  askText?: () => void,
): TaskMentionsValue {
  const holder = { taskId: task.id };
  const { repository } = task;

  return {
    holder,
    taskName: task.name,
    workspace,
    repository,
    text: () => text ?? "",
    askText,
    get agents() {
      const held = agentsNow(agents);

      return (held.agents ?? NO_AGENTS_HELD).map((agent) => {
        const name = agentName(agent, held.models);

        return { id: agent.id, name, actor: agentActor(agent, name), summary: agent };
      });
    },
    readAgents,
    get pullRequests() {
      return mentionablePullRequests(agentsNow(agents));
    },
    doors: {
      ...doors,
      holder: text === undefined ? undefined : holder,
      place: { workspace, repository },
      anchors:
        text === undefined
          ? NO_ANCHORS
          : new Set(sectionAnchors(descriptionSections(text).map((section) => section.heading))),
    },
  };
}

function newestRevisionQueryOptions(taskId: string | undefined, savedAt: number | undefined) {
  return queryOptions({
    queryKey: [QUERY_ROOT.TASK_NEWEST_REVISION, taskId, savedAt],
    queryFn:
      taskId === undefined || savedAt === undefined ? skipToken : () => newestRevisionText(taskId),
    staleTime: SAVED_TEXT_FRESH_MS,
    retry: false,
  });
}

async function newestRevisionText(taskId: string): Promise<string | null> {
  const page = await askAct(ACT_KIND.TASKS_REVISIONS, { taskId });

  if (!("revisions" in page)) return null;
  const newest = page.revisions[0];

  if (newest === undefined) return "";
  const answer = await askAct(ACT_KIND.TASKS_REVISION, { taskId, seq: newest.seq });

  return "revision" in answer ? answer.revision.description.body : null;
}

function useSavedDescriptionText(
  task: Pick<TaskSummary, "id" | "updatedAt"> | undefined,
  asked = true,
): string | undefined {
  const held = useQuery({ ...heldTaskQuery(task?.id), enabled: false }).data;
  const openText = held !== undefined && "task" in held ? held.task.description.body : undefined;
  const reading = openText === undefined && asked ? task?.id : undefined;
  const savedAt = task?.updatedAt;

  const revision = useQuery({
    ...newestRevisionQueryOptions(reading, savedAt),
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === reading ? previous : undefined,
  });

  if (openText !== undefined) return openText;

  return reading === undefined ? undefined : (revision.data ?? undefined);
}

type HeldTaskDoors = Pick<
  MentionDoors,
  "onOpenTask" | "onOpenFile" | "onOpenTurnChanges" | "agentOf" | "pullRequestOf"
>;

export function useHeldTaskMentions(
  task: Pick<TaskSummary, "id" | "name" | "repository" | "workspaceId"> | undefined,
  workspace: string | undefined,
  text: string | undefined,
  held: Omit<TaskHolding, "readAgents">,
  naming: MentionNaming,
  doors: HeldTaskDoors,
): TaskMentionsValue | undefined {
  const readAgents = useMentionAgentsReader(task?.workspaceId, naming.typedNames, naming.models);
  const { agents } = held;
  const { onOpenTask, onOpenFile, onOpenTurnChanges, agentOf, pullRequestOf } = doors;

  return useMemo(
    () =>
      task === undefined || workspace === undefined
        ? undefined
        : heldTaskMentions(
            task,
            workspace,
            text,
            { agents, readAgents },
            { onOpenTask, onOpenFile, onOpenTurnChanges, agentOf, pullRequestOf },
          ),
    [
      task,
      workspace,
      text,
      agents,
      readAgents,
      onOpenTask,
      onOpenFile,
      onOpenTurnChanges,
      agentOf,
      pullRequestOf,
    ],
  );
}

function mentionablePullRequests(
  agents: Pick<AgentsControl, "agents" | "archived" | "models" | "pullRequests">,
): readonly MentionablePullRequest[] {
  const held = [...(agents.agents ?? []), ...(agents.archived ?? [])];
  const offered = new Set<string>();

  return held.flatMap((agent) => {
    const pullRequest = agents.pullRequests.get(agent.id);

    if (pullRequest === undefined || offered.has(pullRequest.url)) return [];
    offered.add(pullRequest.url);

    return [{ ...pullRequest, agent: agentName(agent, agents.models) }];
  });
}

export function mentionableAgent(
  agent: AgentSummary,
  names: Pick<ReadonlyMap<string, string>, "get">,
  models: readonly CatalogModel[] | undefined,
): MentionableAgent {
  const name = agentName(agent, models);

  return {
    id: agent.id,
    name,
    actor: agentActor(agent, name),
    ...(agent.taskId === null
      ? undefined
      : { task: { id: agent.taskId, name: names.get(agent.taskId) } }),
    archived: agent.archivedAt !== undefined,
    summary: agent,
  };
}

function useMentionAgentsReader(
  workspaceId: string | undefined,
  typedNames: TaskNames,
  models: readonly CatalogModel[] | undefined,
): MentionAgentsReader | undefined {
  const queryClient = useQueryClient();
  const { mutate: refreshTasks } = useMutation(actMutation(ACT_KIND.TASKS_REFRESH));
  const collections = useTaskListCollections();
  const listed = useAgentsListed();
  const listFailed = workspaceId !== undefined && listed === AGENTS_LISTED.FAILED;
  const naming = useRef({ typedNames, models });
  naming.current = { typedNames, models };

  const read = useCallback<MentionAgentsReader>(
    (words) => {
      if (workspaceId === undefined) return Promise.resolve(NO_AGENTS);

      const offered = (agents: readonly AgentSummary[]) => {
        const names = {
          get: (taskId: string) => {
            const task = collections.tasks.get(taskId);

            return task === undefined
              ? undefined
              : renamedTask(task, naming.current.typedNames).name;
          },
        };

        return agents.map((agent) => mentionableAgent(agent, names, naming.current.models));
      };

      if (words === undefined) {
        if (listFailed) {
          refreshTasks();

          return Promise.reject(new Error(TASKS_READ.FAILED));
        }

        const newest = workspaceAgentsNow(collections, listed, workspaceId, null);

        return Promise.resolve(
          newest !== undefined && "agents" in newest ? offered(newest.agents) : NO_AGENTS,
        );
      }

      return queryClient
        .fetchQuery(workspaceAgentSearchQueryOptions(workspaceId, words, { includeArchived: true }))
        .then((answer) => {
          if ("failure" in answer) throw new Error(answer.failure);

          return offered(answer.agents);
        });
    },
    [queryClient, refreshTasks, collections, workspaceId, listed, listFailed],
  );

  return workspaceId === undefined ? undefined : read;
}

export interface MentionedTask {
  readonly taskId: string;
  readonly place: MentionPlace;
  readonly anchors: ReadonlySet<string>;
}

export function useMentionDoors(task?: MentionedTask): MentionDoors {
  const page = useContext(TaskMentionsContext)?.doors;
  const openTask = useOpenTask();

  const windowDoors = useMemo<MentionDoors>(
    () => ({
      holder: task === undefined ? undefined : { taskId: task.taskId },
      place: task?.place ?? { workspace: "", repository: null },
      anchors: task?.anchors ?? NO_ANCHORS,
      onOpenTask: openTask ?? OPEN_NOTHING,
      onOpenFile: undefined,
    }),
    [openTask, task],
  );

  return page ?? windowDoors;
}

export function useMentionLink(task?: MentionedTask): LinkDrawer {
  const doors = useMentionDoors(task);

  return useMemo(() => mentionLinkDrawer(doors), [doors]);
}

export function useMentionBox(receive: MentionBox | undefined): void {
  const stand = useContext(MentionStandContext);
  const latest = useRef(receive);
  latest.current = receive;
  const takes = receive !== undefined;
  useEffect(() => {
    if (stand === undefined || !takes) return;
    const taking: MentionBox = (mention) => latest.current?.(mention);
    stand(() => taking);

    return () => stand((standing) => (standing === taking ? undefined : standing));
  }, [stand, takes]);
}

export function useMentionDrop(): ((mention: MentionNode) => void) | undefined {
  return useContext(MentionBoxContext);
}

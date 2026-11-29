import type { AgentSummary } from "@repo/features/agent-wire";
import { descriptionSections } from "@repo/features/description-sections";
import {
  holderRepository,
  holderTask,
  holderWorkspaceId,
  type InboxAnyHolder,
} from "@repo/features/inbox-list-model";
import type { MentionHolder } from "@repo/features/mention-holder";
import { type MentionPlace, sectionAnchors } from "@repo/features/mention-link";
import type { CatalogModel } from "@repo/features/models-wire";
import type { TaskSummary } from "@repo/features/task-wire";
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
import { useTaskListCollections } from "../task-list-collections.js";
import { AGENTS_LISTED } from "../use-app-state.js";
import { agentActor, agentName } from "./agent-model.js";
import { type MentionDoors, mentionLinkDrawer } from "./mention-chip.js";
import type {
  MentionAgentsReader,
  MentionableAgent,
  MentionablePage,
  MentionablePullRequest,
} from "./mention-picker.js";
import { type AgentsControl, agentsNow, type HeldAgents } from "./use-agents.js";
import { useOpenTask } from "./use-open-link.js";
import { useAgentsListed, workspaceAgentsNow } from "./use-workspace-agents.js";
import { workspaceAgentSearchQueryOptions } from "./workspace-agent-search.js";

/**
 * task-mentions.tsx -- what a task's page hands every place on it that picks or draws a mention: the task, its saved text, and what opening a mention does.
 *
 * The description's own words draw their mentions through the document
 * (`description-body.tsx`); an agent's message box on the same page picks them with
 * `@` (`agent-composer.tsx`), the task's pages and agents among them, and its transcript draws the ones a message
 * holds as chips (`transcript-blocks.tsx`). Those stand far from the task's
 * page in the tree, so the page hands them this, as it hands them its skills
 * (`skill-chip.tsx`'s `SkillFiles`). A place off a task's page reads nothing,
 * picks no mention, and draws a mention's link as words.
 *
 * New task's composer hands what a place no task holds offers through
 * `tasklessMentions`: its workspace's repository's files once one is chosen
 * on its chip (`new-task-composer.tsx`), its skills, and the servers, with
 * no description's sections, since there is no task; an automation's
 * prompt hands the same. Each
 * hands the workspace's coding agents too, the newest as the task list
 * carries them and those words name as the service finds them, through
 * `useMentionAgentsReader`, each named by its task.
 *
 * Every place reads them through one of three hooks, so none wires its own:
 * a task's page through `useHeldTaskMentions`; a place no task holds, New
 * task's composer, an automation's prompt, and a Manager's own page, through
 * `useTasklessMentions`; and the Inbox's box on a thread through
 * `useHolderMentions`, which is the other two by what holds the thread. It
 * hands what the thread's holder's own page does: for a task, what the
 * task's page does (`heldTaskMentions`), off that page: the description's
 * sections as last saved (`useSavedDescriptionText`), and the pages,
 * agents, and pull requests the Inbox holds of the task; for a Manager or
 * any agent on no task, what its own page does (`tasklessMentions`).
 * The Inbox feed's cards and thread tabs, many drawn at once, read none of
 * these: each wraps its box in `HolderPlaceMentions`, the same two built
 * from one source the feed holds (`SharedMentionsProvider`), its
 * workspace's agents read once for every card, a task's own agents and
 * pull requests as the task list carries them, and its description read
 * only once its `@` list first opens (`askText`), so a card mounting reads
 * nothing.
 *
 * The page also carries a mention made elsewhere on it into the agent's
 * message box drawn there: the box drawn now takes it in (`useMentionBox`),
 * and a File tab's ⌥⌘K hands it the lines picked (`useMentionDrop`), which
 * it offers only while a box stands to take them. The page draws one
 * agent's tab at a time, so the box drawn is the current agent's.
 */

/** A task's page's mentions: what holds them, its text as saved, and the doors its chips open through. */
export interface TaskMentionsValue {
  /** The task whose page it is; none for a place no task holds. */
  readonly holder: MentionHolder | undefined;
  readonly taskName: string;
  /** The slug of the task's workspace, which a mention of it is written under. */
  readonly workspace: string;
  /** The task's repository, `owner/name`; null before one is chosen. */
  readonly repository: string | null;
  /** The id of the workspace whose installation the repository is read through, where no task names it. */
  readonly workspaceId?: string | undefined;
  readonly text: () => string;
  /** Asks for the description's words, which `text` answers once they land: a place that reads them only once an `@` list first opens, as a feed card's box does; none where they are at hand. */
  readonly askText?: (() => void) | undefined;
  /** The pages agents showed on the task, which an `@` offers; none where no task holds the place. */
  readonly pages?: readonly MentionablePage[] | undefined;
  /** The task's coding agents, which an `@` offers first; none off a task. */
  readonly agents?: readonly MentionableAgent[] | undefined;
  /** Reads the workspace's coding agents, which an `@` offers after the task's own. */
  readonly readAgents?: MentionAgentsReader | undefined;
  /** The pull requests the task's agents published, which an `@` offers; none elsewhere. */
  readonly pullRequests?: readonly MentionablePullRequest[] | undefined;
  readonly doors: MentionDoors;
}

const TaskMentionsContext = createContext<TaskMentionsValue | undefined>(undefined);

/** What takes in a mention made elsewhere on the page: the agent's message box drawn there. */
type MentionBox = (mention: MentionNode) => void;

/** The door a box takes its place on the page through. */
type MentionBoxStand = (
  update: (standing: MentionBox | undefined) => MentionBox | undefined,
) => void;

/**
 * The box standing on the page, if one is, and apart from it the door a box
 * takes its place through. Note that they are two, because every box reads
 * the door and only a File tab reads the box, and a box taking its place as
 * its task opens would otherwise draw every box again, and all under it.
 */
const MentionBoxContext = createContext<MentionBox | undefined>(undefined);
const MentionStandContext = createContext<MentionBoxStand | undefined>(undefined);

/**
 * Hands every place under it the task's page's mentions. Note that the text
 * is the description's saved words, never an open editor's, because the agent is
 * handed the sections of the description as saved, and a section the box offered
 * that the send cannot find would reach the agent as gone. None hands
 * nothing, as no page does, so an owner whose mentions come and go keeps
 * what it draws under them mounted.
 */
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

/** The task's page's mentions; nothing off a task's page. */
export function useTaskMentions(): TaskMentionsValue | undefined {
  return useContext(TaskMentionsContext);
}

/** The anchors of no task. */
const NO_ANCHORS: ReadonlySet<string> = new Set();

/** What a press on a task's chip does with no opener at hand, as in a test of one surface: nothing. */
const OPEN_NOTHING = (): void => undefined;

/** A place no task holds, as New task's composer and an automation's prompt are: its workspace's slug, which a mention is written under, its id, which its repository is read through, and the repository, null where none is chosen yet. */
export interface TasklessPlace {
  readonly workspace: string;
  readonly workspaceId: string;
  readonly repository: string | null;
}

/**
 * The mentions of a place no task holds, as New task's composer and an
 * automation's prompt are: its repository's files and folders, its skills,
 * and the servers, and no description's sections nor pages; a task or a
 * section a message names opens through `onOpenTask`, and a file through
 * `onOpenFile` where the place has a panel to open it in, as an agent on
 * no task's page does, else on GitHub. A place of no repository offers the
 * rest all the same.
 */
export function tasklessMentions(
  place: TasklessPlace,
  onOpenTask: MentionDoors["onOpenTask"],
  readAgents?: MentionAgentsReader,
  onOpenFile?: MentionDoors["onOpenFile"],
): TaskMentionsValue {
  const { workspace, workspaceId, repository } = place;

  return {
    holder: undefined,
    taskName: "",
    workspace,
    workspaceId,
    repository,
    text: () => "",
    pages: undefined,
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

/** What names the workspace's agents an `@` offers: the tasks the window lists, which name each agent's task, and the models, which name its tab. */
export interface MentionNaming {
  readonly tasks: readonly { readonly id: string; readonly name: string }[];
  readonly models: readonly CatalogModel[] | undefined;
}

/**
 * The mentions of a place no task holds, read the one way for every such
 * place: its workspace's agents through `useMentionAgentsReader`, and the
 * rest through `tasklessMentions`, kept while the place says the same.
 * None where no place is known yet.
 */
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
  const readAgents = useMentionAgentsReader(place?.workspaceId, naming.tasks, naming.models);
  const workspace = place?.workspace;
  const workspaceId = place?.workspaceId;
  const repository = place?.repository ?? null;

  return useMemo(
    () =>
      workspace === undefined || workspaceId === undefined
        ? undefined
        : tasklessMentions(
            { workspace, workspaceId, repository },
            onOpenTask,
            readAgents,
            onOpenFile,
          ),
    [workspace, workspaceId, repository, onOpenTask, readAgents, onOpenFile],
  );
}

/**
 * What every place drawn among many shares for its `@`, as the Inbox
 * feed's cards and its thread tabs do, a task's and an agent on no task's
 * alike: the reader of one workspace's agents, read once for them all, the
 * models that name them, the reader, the slug each workspace's links are
 * written under, and what opening a task or a section does. Note that a
 * card reads nothing of its own as it mounts, so a feed of many cards costs
 * one reader, and each list reads only while it stands open.
 */
export interface SharedMentions {
  /** The workspace whose agents `readAgents` reads. */
  readonly workspaceId: string | undefined;
  readonly readAgents: MentionAgentsReader | undefined;
  readonly models: readonly CatalogModel[] | undefined;
  /** The reader, whose own agents a task's list names as theirs. */
  readonly me: string | undefined;
  /** The slug a workspace's links are written under, by its id; its id until the workspaces are read. */
  readonly slugOf: (workspaceId: string) => string;
  readonly onOpenTask: MentionDoors["onOpenTask"];
}

/** A workspace as a link is written under it: its slug, or its id until it is read. */
interface WorkspaceSlug {
  readonly id: string;
  readonly slug?: string | undefined;
}

const SharedMentionsContext = createContext<SharedMentions | undefined>(undefined);

/** Hands the places under it one shared source of their mentions (`HolderPlaceMentions`, `AgentPlaceMentions`). */
export function SharedMentionsProvider({
  workspace,
  workspaces,
  naming,
  me,
  onOpenTask,
  children,
}: {
  /** The workspace the places list, whose agents are read. */
  workspace: WorkspaceSlug | undefined;
  /** The account's other workspaces, whose slugs a place of one of them is written under. */
  workspaces: readonly WorkspaceSlug[];
  naming: MentionNaming;
  me: string | undefined;
  onOpenTask: MentionDoors["onOpenTask"];
  children: ReactNode;
}): React.JSX.Element {
  const workspaceId = workspace?.id;
  const listedSlug = workspace?.slug;
  const { models } = naming;
  const readAgents = useMentionAgentsReader(workspaceId, naming.tasks, models);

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
    }),
    [workspaceId, listedSlug, readAgents, models, me, workspaces, onOpenTask],
  );

  return <SharedMentionsContext value={value}>{children}</SharedMentionsContext>;
}

/**
 * Hands the places under it what an agent on no task's own page offers an
 * `@` (`tasklessMentions`), its repository's files, its skills, the
 * servers, its workspace's people, and its agents, read through the shared
 * source above it, so a box of a Manager's thread off the Manager's page
 * offers what the page's own box does. Its files open on GitHub, since no
 * File tab stands beside it. Under no shared source it hands what stands
 * above it, as a Manager's own page does.
 */
export function AgentPlaceMentions({
  agent,
  children,
}: {
  agent: { readonly workspaceId: string; readonly repository: string | null };
  children: ReactNode;
}): React.JSX.Element {
  const shared = useContext(SharedMentionsContext);
  const { workspaceId, repository } = agent;

  const value = useMemo(
    () =>
      shared === undefined
        ? undefined
        : tasklessMentions(
            { workspace: shared.slugOf(workspaceId), workspaceId, repository },
            shared.onOpenTask,
            // Note that the shared reader reads one workspace's agents, so an agent of another offers none rather than the wrong ones.
            shared.workspaceId === workspaceId ? shared.readAgents : undefined,
          ),
    [shared, workspaceId, repository],
  );

  // Note that under no shared source the page's own mentions stand as they are, its box's place on the page among them.
  if (value === undefined) return <>{children}</>;

  return <TaskMentions value={value}>{children}</TaskMentions>;
}

/**
 * A task's agents and their pull requests as the task list carries them,
 * read at the call, as an `@` list reads them when it opens: so a place
 * reads nothing of its own for them, and a step of a turn hands it nothing
 * new.
 */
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

/**
 * Hands the places under it what a task's own page offers an `@`
 * (`heldTaskMentions`), off that page and read through the shared source
 * above it, so a feed card's box on a thread of the task offers what the
 * Inbox's box on it does, at no read of its own as the card mounts: its
 * workspace's people, tasks, and agents, its repository's files, its own
 * agents and their pull requests as the task list carries them, and its
 * description's sections, read only once its `@` list first opens
 * (`askText`). No pages, which only a read of the task holds. Its files
 * open on GitHub, since no File tab stands beside it. Under no shared
 * source it hands what stands above it, as a Manager's page's Inbox tab
 * does.
 */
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
              pages: undefined,
              agents: listedTaskAgents(collections, task.id, shared.models, shared.me),
              // Note that the shared reader reads one workspace's agents, so a task of another offers none rather than the wrong ones.
              readAgents: shared.workspaceId === task.workspaceId ? shared.readAgents : undefined,
            },
            { onOpenTask: shared.onOpenTask, onOpenFile: undefined },
            asked ? undefined : askText,
          ),
    [shared, collections, task, text, asked, askText],
  );

  if (value === undefined) return <>{children}</>;

  return <TaskMentions value={value}>{children}</TaskMentions>;
}

/**
 * Hands the places under it what the page of the thread's holder offers an
 * `@`, through the shared source above it: a task's (`TaskPlaceMentions`)
 * or an agent on no task's (`AgentPlaceMentions`), so every card of the
 * feed offers its holder's mentions the one way.
 */
export function HolderPlaceMentions({
  holder,
  children,
}: {
  holder: InboxAnyHolder;
  children: ReactNode;
}): React.JSX.Element {
  const task = holderTask(holder);

  if (task !== undefined) return <TaskPlaceMentions task={task}>{children}</TaskPlaceMentions>;

  return (
    <AgentPlaceMentions
      agent={{ workspaceId: holderWorkspaceId(holder), repository: holderRepository(holder) }}
    >
      {children}
    </AgentPlaceMentions>
  );
}

/** The agents of no read. */
const NO_AGENTS: readonly MentionableAgent[] = [];

/** The agents of a task not read yet. */
const NO_AGENTS_HELD: readonly AgentSummary[] = [];

/** What a place holds of a task beside its description's words: the pages agents showed on it, its agents as read, and the reader of the workspace's. */
interface TaskHolding {
  readonly pages: readonly MentionablePage[] | undefined;
  /** The task's agents, the open task's read as they stand when an `@` list reads them (`agentsNow`). */
  readonly agents: HeldAgents;
  readonly readAgents: MentionAgentsReader | undefined;
}

/**
 * The mentions of a task, as its page hands them and the Inbox's box on a
 * thread of the task does: the description and its sections, read off `text`, its
 * saved words; the pages agents showed on it; its standing agents, offered
 * first; the workspace's, through `readAgents`; and the pull requests its
 * agents published; `askText` where the words are read only once asked
 * for. Note that the value is built with getters, so it is never spread,
 * which would read them. While `text` is unread no chip of the
 * thread is judged against the description's sections, since none would be found
 * and each would be drawn gone.
 */
function heldTaskMentions(
  task: Pick<TaskSummary, "id" | "name" | "repository">,
  workspace: string,
  text: string | undefined,
  { pages, agents, readAgents }: TaskHolding,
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
    pages,
    // Note that the agents and their pull requests are read as an `@` list reads them, so a step of a turn hands the place no new value.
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

/**
 * The words of a task's newest revision as saved by `savedAt`, which a
 * save moves, so a revision read under one stamp never goes stale: read
 * through the version history's acts, the page then the revision. A read
 * refused answers none, so no chip is judged against sections never read,
 * and a description with no revision yet answers no words.
 */
function newestRevisionQueryOptions(taskId: string | undefined, savedAt: number | undefined) {
  return queryOptions({
    queryKey: [QUERY_ROOT.TASK_NEWEST_REVISION, taskId, savedAt],
    queryFn:
      taskId === undefined || savedAt === undefined ? skipToken : () => newestRevisionText(taskId),
    staleTime: Number.POSITIVE_INFINITY,
    retry: false,
  });
}

/** The words of the task's newest revision; none where a read was refused, and no words where it has no revision yet. */
async function newestRevisionText(taskId: string): Promise<string | null> {
  const page = await askAct(ACT_KIND.TASKS_REVISIONS, { taskId });

  if (!("revisions" in page)) return null;
  const newest = page.revisions[0];

  if (newest === undefined) return "";
  const answer = await askAct(ACT_KIND.TASKS_REVISION, { taskId, seq: newest.seq });

  return "revision" in answer ? answer.revision.description.body : null;
}

/**
 * The saved words of a task's description for a place off its page, as the
 * Inbox's box on a thread of the task offers its sections: a description's the host
 * holds for a window that opened it, else its newest revision's, read through the
 * version history's acts and again once a save moves the task's stamp,
 * the words last read standing meanwhile; none until first read, or where
 * the read failed. A description with no revision yet has no words to offer.
 * A place that offers them only once asked (`askText`) reads no revision
 * until `asked`, the host's held words standing all the same.
 */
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
    // Note that the words last read stand while a save's are read, and only the same task's.
    placeholderData: (previous, previousQuery) =>
      previousQuery?.queryKey[1] === reading ? previous : undefined,
  });

  if (openText !== undefined) return openText;

  return reading === undefined ? undefined : (revision.data ?? undefined);
}

/** The doors a task's chips open through, as its page or a place off it hands them. */
type HeldTaskDoors = Pick<
  MentionDoors,
  "onOpenTask" | "onOpenFile" | "onOpenTurnChanges" | "agentOf" | "pullRequestOf"
>;

/**
 * The mentions of a task, read the one way wherever they are offered: its
 * page, and the Inbox's box on a thread of it (`useHolderMentions`). The
 * workspace's agents are read through `useMentionAgentsReader` and the rest
 * through `heldTaskMentions`, kept while what they are made of stands, so a
 * page handing steady doors draws nothing under it again. None until the
 * task and the workspace its mentions are written under are known.
 */
export function useHeldTaskMentions(
  task: Pick<TaskSummary, "id" | "name" | "repository" | "workspaceId"> | undefined,
  workspace: string | undefined,
  text: string | undefined,
  held: Omit<TaskHolding, "readAgents">,
  naming: MentionNaming,
  doors: HeldTaskDoors,
): TaskMentionsValue | undefined {
  const readAgents = useMentionAgentsReader(task?.workspaceId, naming.tasks, naming.models);
  const { pages, agents } = held;
  const { onOpenTask, onOpenFile, onOpenTurnChanges, agentOf, pullRequestOf } = doors;

  return useMemo(
    () =>
      task === undefined || workspace === undefined
        ? undefined
        : heldTaskMentions(
            task,
            workspace,
            text,
            { pages, agents, readAgents },
            { onOpenTask, onOpenFile, onOpenTurnChanges, agentOf, pullRequestOf },
          ),
    [
      task,
      workspace,
      text,
      pages,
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

/**
 * What the Inbox's box on a thread offers an `@`, whatever holds the
 * thread: a task's thread what the task's page does (`heldTaskMentions`),
 * its description's sections as last saved; a thread on no task, a
 * Manager's, what the agent's own page does (`tasklessMentions`), its
 * repository's files where it works on one, its skills, the servers, and
 * the workspace's agents. Either is read under `workspace`, the slug the
 * thread's links are written under; none until a thread is chosen.
 */
export function useHolderMentions(
  holder: InboxAnyHolder | undefined,
  workspace: string | undefined,
  held: Omit<TaskHolding, "readAgents">,
  naming: MentionNaming,
  doors: Pick<MentionDoors, "onOpenTask" | "onOpenFile">,
): TaskMentionsValue | undefined {
  const task = holderTask(holder);
  const text = useSavedDescriptionText(task);
  const ofTask = useHeldTaskMentions(task, workspace, text, held, naming, doors);
  const repository = holder === undefined ? null : holderRepository(holder);

  // Note that a thread on no task names a file only where its agent works on a repository, as its own page does.
  const ofAgent = useTasklessMentions(
    holder === undefined || task !== undefined || workspace === undefined
      ? undefined
      : { workspace, workspaceId: holderWorkspaceId(holder), repository },
    naming,
    doors.onOpenTask,
    repository === null ? undefined : doors.onOpenFile,
  );

  return task === undefined ? ofAgent : ofTask;
}

/**
 * The task's pull requests as an `@` list offers them: each its agents
 * published, as far as the window has read them, in the order the agents
 * were started, an archived agent's among them, labeled by its agent's
 * tab's name; a pull request two agents published is offered once, under
 * the first.
 */
export function mentionablePullRequests(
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

/** One agent of the workspace's list as a menu offers it: by its tab's name, wearing its tile, with its task named from `names`, the tasks' names by id. */
export function mentionableAgent(
  agent: AgentSummary,
  names: ReadonlyMap<string, string>,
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

/**
 * Reads the workspace's coding agents as an `@` list offers them: the
 * newest as the task list carries them at the call (`workspaceAgentsNow`), archived
 * ones left out, or those the service finds the words name, archived ones
 * among them, each by its tab's name, wearing its tile, with its task
 * named from `tasks`, the tasks the window lists, archived ones among
 * them; none where no workspace is known, and a rejection where the list
 * or the search failed, which a list says it could not read rather than
 * that no agent matches. A read of the newest while the task list failed
 * asks the host to read it again, as the list's own Try again does. The
 * reader stands for as long as what it reads by does, so a list keeps what
 * it read, and moves as the task list first carries the workspace's agents
 * or fails, so a list open before then reads them again.
 */
export function useMentionAgentsReader(
  workspaceId: string | undefined,
  tasks: readonly { readonly id: string; readonly name: string }[],
  models: readonly CatalogModel[] | undefined,
): MentionAgentsReader | undefined {
  const queryClient = useQueryClient();
  const { mutate: refreshTasks } = useMutation(actMutation(ACT_KIND.TASKS_REFRESH));
  const collections = useTaskListCollections();
  const listed = useAgentsListed();
  const listFailed = workspaceId !== undefined && listed === AGENTS_LISTED.FAILED;
  // Note that the names are read as each read answers, and the newest agents at the call, so the reader stands, and its holder is not drawn again, while the window's lists move.
  const naming = useRef({ tasks, models });
  naming.current = { tasks, models };

  const read = useCallback<MentionAgentsReader>(
    (words) => {
      if (workspaceId === undefined) return Promise.resolve(NO_AGENTS);

      const offered = (agents: readonly AgentSummary[]) => {
        const names = new Map(naming.current.tasks.map((task) => [task.id, task.name]));

        return agents.map((agent) => mentionableAgent(agent, names, naming.current.models));
      };

      if (words === undefined) {
        if (listFailed) {
          // Note that the refresh is quiet whatever comes back, since no person pressed for it, and needs no invalidation: the lists it reads again land through app state.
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
    // Note that the reader is made again as the list first carries the agents or fails (`listed`), so a list open before then reads them again.
    [queryClient, refreshTasks, collections, workspaceId, listed, listFailed],
  );

  return workspaceId === undefined ? undefined : read;
}

/** A task a place off its page draws the words of, as the description's version history does: its id, where its mentions are written, and its sections' anchors as they stand. */
export interface MentionedTask {
  readonly taskId: string;
  readonly place: MentionPlace;
  readonly anchors: ReadonlySet<string>;
}

/**
 * The doors a mention's chip opens through where it is drawn: the task's
 * page's, or, off one, the window's own: a task or a section opened by the
 * window's opener, and no file, since no File tab stands there. A place
 * off the page drawing one description's words, as its version history does,
 * names the task, so a file of its repository is still the file and a
 * section the description no longer holds is drawn gone; with none, as in the
 * workspace's Inbox, no repository is at hand, so a GitHub page is drawn as
 * GitHub's, but for a file's or a folder's, drawn as that file or folder of
 * the repository its address names (`mention-chip.tsx`'s `linkChip`).
 */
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

/** What draws a link in Markdown drawn here as its mention's chip, through the doors `useMentionDoors` hands for the task given. */
export function useMentionLink(task?: MentionedTask): LinkDrawer {
  const doors = useMentionDoors(task);

  return useMemo(() => mentionLinkDrawer(doors), [doors]);
}

/** Makes the agent's message box the one a mention made elsewhere on the page is laid into, for as long as it is drawn; none where the box takes none, as an Inbox answer's. */
export function useMentionBox(receive: MentionBox | undefined): void {
  const stand = useContext(MentionStandContext);
  const latest = useRef(receive);
  latest.current = receive;
  const takes = receive !== undefined;
  useEffect(() => {
    if (stand === undefined || !takes) return;
    const taking: MentionBox = (mention) => latest.current?.(mention);
    // Note that a box is set as a function's answer, since the box is itself a function.
    stand(() => taking);

    return () => stand((standing) => (standing === taking ? undefined : standing));
  }, [stand, takes]);
}

/** Hands a mention to the agent's message box drawn on the page; nothing while no box stands there, or off a task's page. */
export function useMentionDrop(): ((mention: MentionNode) => void) | undefined {
  return useContext(MentionBoxContext);
}

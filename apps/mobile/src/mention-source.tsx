// mention-source.tsx -- the app's one workspace-wide source of what an `@` offers (the workspace's people, agents, tasks, threads, automations and machines), read once for every composer rather than by each box, and only while a box's field holds the keyboard or an `@` is being typed in it.

import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import { automationTriggerText } from "@repo/features/automation-list-model";
import { DEVICE_PLATFORM_NAME } from "@repo/features/device-platform";
import { type InboxRow, inboxRowsOf } from "@repo/features/inbox-digest";
import { inboxLineKind } from "@repo/features/inbox-list-model";
import {
  LINK_DESTINATION,
  type LinkDestination,
  linkWorkspaceStep,
} from "@repo/features/link-grammar";
import { LIVE_READ } from "@repo/features/live-wire";
import { MENTION_FROM } from "@repo/features/mention-kind";
import {
  agentCandidate,
  automationCandidate,
  MENTION_OFFER_KIND,
  type MentionCandidate,
  type MentionOfferFrom,
  personCandidate,
  taskCandidate,
  threadCandidate,
} from "@repo/features/mention-offer";
import { agentName } from "@repo/features/model-label";
import type { TaskSummary } from "@repo/features/task-wire";
import { taskKey } from "@repo/features/workspace-key";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectInboxHoldings, selectWorkspaces } from "@repo/host/app-state-reads";
import { INBOX_WHOLE, inboxHoldingsOfRows } from "@repo/host/inbox-rows";
import { AGENT_WINDOW, TASK_WINDOW } from "@repo/host/task-list-windows";
import {
  CHIP_MARK,
  type ChipMark,
  INBOX_LINE_LOOK,
  type SharedAgentMention,
  type SharedThreadMention,
  type WorkspaceMentions,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import {
  createContext,
  type ReactNode,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { useWorkspaceAutomations } from "./automations/use-automations.js";
import { appStateQuery } from "./host/app-state-query.js";
import { useInboxRows } from "./inbox/inbox-rows.js";
import { useMemberMachines } from "./member-machines.js";
import { useListedMembers } from "./member-pictures.js";
import { useAgentWindow, useTaskWindow } from "./tasks/task-windows.js";
import { useModelCatalog } from "./tasks/use-start.js";

/** The workspace's one source as a box reads it: its rows, the entity and mark each row wears, and what a box reads off it of its own task. */
export interface WorkspaceMentionsRead {
  readonly rows: WorkspaceMentions;
  /** The entity each agent's, task's and person's row names, by the link a pick writes, whose chip's mark its row wears. */
  readonly named: ReadonlyMap<string, LinkDestination>;
  /** The mark a thread's row wears, its ask's, by the link a pick writes. */
  readonly marks: ReadonlyMap<string, ChipMark>;
  /** The workspace's tasks as the list draws them, by id, whose repository, followers and name a box on one reads. */
  readonly tasks: ReadonlyMap<string, TaskSummary>;
  /** Each agent's name as its row names it, by id, as a pull request names who opened it. */
  readonly agentNames: ReadonlyMap<string, string>;
  readonly workspaceName: string | undefined;
}

/** What the source read, held until a box asks for its rows, which are built then, once each time what is read moves. */
interface SourceReads {
  readonly workspaceId: string;
  readonly step: string;
  readonly workspaceName: string | undefined;
  readonly members: ReturnType<typeof useListedMembers>;
  readonly agents: ReturnType<typeof useAgentWindow>;
  readonly tasks: readonly TaskSummary[];
  readonly threads: Readonly<Record<string, readonly InboxRow[]>> | undefined;
  readonly automations: ReturnType<typeof useWorkspaceAutomations>["rows"];
  readonly machines: ReturnType<typeof useMemberMachines>;
  readonly models: NonNullable<ReturnType<typeof useModelCatalog>>["models"] | undefined;
}

/** What the source holds: what it read last, and the rows built from it once a box asked. */
interface HeldReads {
  readonly reads: SourceReads | undefined;
  readonly built: WorkspaceMentionsRead | undefined;
}

/** The door every box reads the source through: what it wants read, a listener for what lands, and the rows as they stand. */
interface MentionSourceStore {
  readonly want: (box: symbol, workspaceId: string | undefined) => void;
  readonly subscribe: (listener: () => void) => () => void;
  readonly read: () => WorkspaceMentionsRead | undefined;
}

const MentionSourceContext = createContext<MentionSourceStore | undefined>(undefined);

/** No thread read, while no box wants the source. */
const selectNoThreads = (): undefined => undefined;

/** The account's Inbox threads by the task holding them, as the host holds them. */
const selectThreads = (state: AppStateSnapshot) =>
  state[LIVE_READ.INBOX_ITEMS].rows?.[INBOX_SCOPE_KIND.TASK];

/** The entity an agent's, a task's, or a person's row names by its id, whose chip's mark the row wears. */
const ROW_DESTINATION = {
  [MENTION_OFFER_KIND.AGENT]: (agentId: string) => ({ kind: LINK_DESTINATION.AGENT, agentId }),
  [MENTION_OFFER_KIND.TASK]: (taskId: string) => ({ kind: LINK_DESTINATION.TASK, taskId }),
  [MENTION_OFFER_KIND.PERSON]: (userId: string) => ({ kind: LINK_DESTINATION.PERSON, userId }),
} as const;

/** Each agent's, task's and person's row's entity, by the link a pick writes. */
function namedOf(rows: readonly MentionCandidate[]): ReadonlyMap<string, LinkDestination> {
  return new Map(
    rows.flatMap((row): [string, LinkDestination][] =>
      row.kind === MENTION_OFFER_KIND.AGENT ||
      row.kind === MENTION_OFFER_KIND.TASK ||
      row.kind === MENTION_OFFER_KIND.PERSON
        ? [[row.target, ROW_DESTINATION[row.kind](row.id)]]
        : [],
    ),
  );
}

/** The workspace's rows built from what the source read: its agents not archived, its tasks, people, threads newest changed first, automations and machines. */
function mentionsOf(reads: SourceReads): WorkspaceMentionsRead {
  const { workspaceId, step, workspaceName } = reads;
  const marks = new Map<string, ChipMark>();

  const ownAgents = reads.agents.filter(
    (agent) => agent.workspaceId === workspaceId && agent.archivedAt === undefined,
  );

  // Note that an agent with no title is named by its model as the catalog calls it, as the panel's rows name it, so a pick writes the name the desktop's would.
  const agentNames = new Map(ownAgents.map((agent) => [agent.id, agentName(agent, reads.models)]));

  const agents = ownAgents.map(
    (agent): SharedAgentMention => ({
      ...agentCandidate({ id: agent.id, name: agentNames.get(agent.id) ?? "" }, step),
      taskId: agent.taskId ?? undefined,
      archived: false,
    }),
  );

  const ownTasks = reads.tasks.filter((task) => task.workspaceId === workspaceId);
  const tasks = new Map(ownTasks.map((task) => [task.id, task]));

  const keyOf = (number: number | undefined) =>
    workspaceName === undefined || number === undefined
      ? undefined
      : taskKey(workspaceName, number);

  const taskRows = ownTasks.map((task) => taskCandidate(task, keyOf(task.number), step));

  const threads = Object.entries(reads.threads ?? {})
    .flatMap(([holderTaskId, items]) => {
      const holder = tasks.get(holderTaskId)?.name;

      return holder === undefined ? [] : items.map((item) => ({ item, holder, holderTaskId }));
    })
    .sort((one, other) => other.item.updatedAt - one.item.updatedAt)
    .map(({ item, holder, holderTaskId }): SharedThreadMention => {
      const row = threadCandidate(item, holder, step);
      // Note that a thread wears what its last line asks, as its Inbox row does, and a plain message keeps the thread's glyph.
      const look = INBOX_LINE_LOOK[inboxLineKind(item)];

      if (look !== undefined) {
        marks.set(row.target, { kind: CHIP_MARK.GLYPH, glyph: look.symbol, tone: look.tone });
      }

      return { ...row, holderTaskId };
    });

  const people = reads.members.map((member) => personCandidate(member, member.you, step));

  // The kinds whose rows are still on their way, which Browse keeps in place until they land.
  const unread: readonly [MentionOfferFrom, boolean][] = [
    [MENTION_FROM.AUTOMATIONS, reads.automations === undefined],
    [MENTION_FROM.MACHINES, reads.machines === undefined],
  ];

  const rows: WorkspaceMentions = {
    workspaceId,
    step,
    agents,
    tasks: taskRows,
    people,
    threads,
    automations: (reads.automations ?? []).map((automation) =>
      automationCandidate(
        automation,
        automationTriggerText(automation.trigger, automation.repositories ?? []),
        step,
      ),
    ),
    machines: (reads.machines ?? []).map((machine) => ({
      id: machine.id,
      name: machine.name,
      ownerId: machine.userId,
      terms: [
        reads.members.find((member) => member.userId === machine.userId)?.name,
        DEVICE_PLATFORM_NAME[machine.platform],
      ].filter((term) => term !== undefined),
    })),
    readerId: reads.members.find((member) => member.you)?.userId,
    pending: new Set(unread.flatMap(([from, waits]) => (waits ? [from] : []))),
  };

  return {
    rows,
    named: namedOf([...agents, ...taskRows, ...people]),
    marks,
    tasks,
    agentNames,
    workspaceName,
  };
}

/** What the source reads of the workspace `workspaceId`; none while no box wants it, when it reads nothing. */
function useSourceReads(workspaceId: string | undefined): SourceReads | undefined {
  const workspaces = useQuery({ ...appStateQuery, select: selectWorkspaces }).data;
  const step = workspaces === undefined ? undefined : linkWorkspaceStep(workspaceId, workspaces);
  const workspaceName = workspaces?.find(({ id }) => id === workspaceId)?.name;
  const members = useListedMembers(workspaceId);
  const automations = useWorkspaceAutomations(workspaceId).rows;
  const machines = useMemberMachines(workspaceId);

  // Note that the workspace's agents not archived and its tasks are what it offers, each a window of the list.
  const agents = useAgentWindow(
    workspaceId === undefined
      ? undefined
      : { kind: AGENT_WINDOW.WORKSPACE, workspaceId, archived: false },
  );

  const tasks = useTaskWindow(
    workspaceId === undefined ? undefined : { kind: TASK_WINDOW.WORKSPACE, workspaceId },
  );

  const held = useQuery({
    ...appStateQuery,
    select: workspaceId === undefined ? selectNoThreads : selectThreads,
  }).data;

  const told = useQuery({ ...appStateQuery, select: selectInboxHoldings }).data;

  // Note that where the account's database keeps the Inbox, its threads are read from there, every one, only while a box wants the source.
  const keptRows = useInboxRows(
    workspaceId !== undefined && told?.stored === true ? INBOX_WHOLE : undefined,
  );

  // Note that each thread is read as its row, the digest its Inbox row draws its mark from: as kept where the account's database keeps the Inbox, and taken from its whole item otherwise.
  const threads = useMemo(
    (): Readonly<Record<string, readonly InboxRow[]>> | undefined =>
      told?.stored === true
        ? Object.fromEntries(inboxHoldingsOfRows(keptRows ?? [], told).read)
        : held === undefined
          ? undefined
          : Object.fromEntries(
              Object.entries(held).map(([holder, items]) => [holder, inboxRowsOf(items)]),
            ),
    [told, keptRows, held],
  );

  const models = useModelCatalog()?.models;

  return useMemo(
    () =>
      workspaceId === undefined || step === undefined
        ? undefined
        : {
            workspaceId,
            step,
            workspaceName,
            members,
            agents,
            tasks,
            threads,
            automations,
            machines,
            models,
          },
    [
      workspaceId,
      step,
      workspaceName,
      members,
      agents,
      tasks,
      threads,
      automations,
      machines,
      models,
    ],
  );
}

/**
 * The app's one source of what an `@` offers, which every composer reads
 * (`useMentionSource`): a feed's cards and a thread's page, an agent's,
 * a description's and New task's alike. It reads the workspace the newest
 * box wanting it names, from the moment that box's field takes the keyboard,
 * so its kinds stand read when the `@` is typed, and nothing at all while no
 * box wants it, so a card scrolled past costs nothing. Its rows are built
 * only as a box asks for them, once each time what is read moves.
 */
export function MentionSourceProvider({ children }: { readonly children: ReactNode }) {
  const wants = useRef(new Map<symbol, string>());
  const [wanted, setWanted] = useState<string | undefined>(undefined);
  const reads = useSourceReads(wanted);
  const listeners = useRef(new Set<() => void>());
  const held = useRef<HeldReads>({ reads: undefined, built: undefined });

  useEffect(() => {
    held.current = { reads, built: undefined };

    for (const listener of listeners.current) listener();
  }, [reads]);

  const store = useMemo(
    (): MentionSourceStore => ({
      want: (box, workspaceId) => {
        wants.current.delete(box);

        if (workspaceId !== undefined) wants.current.set(box, workspaceId);

        // Note that the newest box to want the source names what it reads, since one field holds the keyboard at a time.
        setWanted([...wants.current.values()].at(-1));
      },
      subscribe: (listener) => {
        listeners.current.add(listener);

        return () => listeners.current.delete(listener);
      },
      read: () => {
        const now = held.current;

        if (now.built === undefined && now.reads !== undefined) {
          held.current = { reads: now.reads, built: mentionsOf(now.reads) };
        }

        return held.current.built;
      },
    }),
    [],
  );

  return <MentionSourceContext value={store}>{children}</MentionSourceContext>;
}

/**
 * The workspace `workspaceId`'s rows an `@` offers, from the app's one
 * source: wanted while `reading` (the box's field holds the keyboard or an
 * `@` is typed), and handed only while `asking` (an `@` is typed), so a box
 * that is not asking is drawn again by nothing the source reads. None
 * while the source reads another workspace or has yet to read this one.
 */
export function useMentionSource(
  workspaceId: string | undefined,
  reading: boolean,
  asking: boolean,
): WorkspaceMentionsRead | undefined {
  const store = useContext(MentionSourceContext);

  if (store === undefined) throw new Error("A composer read mentions outside their source.");

  const [box] = useState(() => Symbol("mention-box"));
  const wanted = reading ? workspaceId : undefined;

  useEffect(() => store.want(box, wanted), [store, box, wanted]);
  useEffect(() => () => store.want(box, undefined), [store, box]);

  const read = useSyncExternalStore(store.subscribe, () => (asking ? store.read() : undefined));

  return read?.rows.workspaceId === workspaceId ? read : undefined;
}

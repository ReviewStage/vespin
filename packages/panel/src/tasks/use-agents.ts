import type { AgentPermissionMode } from "@repo/features/agent-approval-wire";
import { type AgentFork, continueFork, forkStart } from "@repo/features/agent-fork-model";
import {
  ARCHIVE_NOT_READY,
  CLEAR_FAILED,
  continueRefusalNote,
  DELETE_FAILED,
  STOP_FAILED,
  STOP_NOTHING_YET,
  startRefusalNote,
} from "@repo/features/agent-refusal-words";
import { agentAtWork } from "@repo/features/agent-status";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import {
  type AgentChangesPeople,
  type AgentCredentialSource,
  type AgentPullRequest,
  type AgentRunsOnRequest,
  type AgentSummary,
  CONTEXT_WINDOW,
  isUploadedAttachment,
  type ListedAgent,
  type MessageAttachment,
} from "@repo/features/agent-wire";
import { ATTACHMENT_REFUSAL } from "@repo/features/attachment-bounds";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { FAILURE_REASON, type Failure } from "@repo/features/failure-remedy";
import type { ManagerFace } from "@repo/features/manager-face";
import { messageLinksIn } from "@repo/features/message-preview-wire";
import { choiceRequest } from "@repo/features/model-effort";
import type {
  CatalogModel,
  MacOffer,
  ModelChoice,
  ModelProvider,
  TeammateMac,
} from "@repo/features/models-wire";
import { SENTRY_SEND_SPAN } from "@repo/features/sentry-tracing";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import type { TranscriptReader } from "@repo/features/transcript-copy";
import { ACT_KIND } from "@repo/host/acts";
import type { PortActPayload } from "@repo/host/contract";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import type { TaskListCollections } from "@repo/host/task-list-following";
import { listenToGroups, type RowHeard, rowKeysInGroup } from "@repo/host/task-list-row-readers";
import { STATUS_TONE } from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { ACTION_RESULT_STATUS, type ActionResult } from "@repo/wire";
import { type Collection, eq, useLiveQuery } from "@tanstack/react-db";
import {
  mutationOptions,
  type QueryClient,
  useIsMutating,
  useMutation,
  useQueryClient,
} from "@tanstack/react-query";
import { Duration, Effect } from "effect";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useOfferedModels, useOfferedModelsQuery } from "../account-choices.js";
import {
  type ActedResult,
  type ActResult,
  type AgentActAnswer,
  askAct,
  sendAct,
  type Unreached,
  unreachedAs,
} from "../act.js";
import { actMutation, sendMutation } from "../act-mutations.js";
import {
  DRAFT_PLACE,
  type Draft,
  type NewAgentDraftStanding,
  type NewAgentPlace,
  useDraftWriter,
  useNewAgentDraftStanding,
} from "../composer-drafts.js";
import type { ShownFailure } from "../failure-report.js";
import { retryLiveRead } from "../live-reads.js";
import { useMutationCalls } from "../mutation-calls.js";
import { QUERY_ROOT } from "../query-keys.js";
import type { RenameTerms } from "../rename-write.js";
import { rendererFork } from "../renderer-runtime.js";
import { useMadePer, useSteadyDoor, useSteadyDoors } from "../steady-door.js";
import {
  useTaskListCollections,
  useTaskListRow,
  useTaskListRowAs,
} from "../task-list-collections.js";
import { useToast } from "../toast.js";
import { toastChip } from "../toast-chip.js";
import {
  type LocalWrite,
  pressLocal,
  pressRows,
  ROW_WRITE,
  type RowDoors,
  toastOnlyUndo,
  withdrawUndo,
} from "../undo-stack.js";
import type { CallWhenStarted } from "../voice-call.js";
import type { ApprovalAnswerWriter, PermissionModeWriter } from "./agent-approvals.js";
import {
  agentName,
  archivedManyWords,
  archiveWords,
  RENAME_FAILED,
  RETRY_FAILED,
  SERVERS_FAILED,
  START_FAILED_AWAY,
  START_NEEDS_TASK,
} from "./agent-model.js";
import {
  agentMessagesQueryOptions,
  agentPageQueryOptions,
  repositorySkillsQueryOptions,
} from "./agent-reads.js";
import type { HeldStart } from "./manager-agent-start.js";
import { type BoxHeld, type HeldUpdate, heldUpdateOver, joinedAhead } from "./refused-send.js";
import { keptSkills } from "./repository-skills.js";
import type { SkillSource } from "./skill-picker.js";
import type { MessageSender, MessageUnsender } from "./use-agent-composer.js";
import type { ChoiceWriter } from "./use-agent-model.js";
import { useListedPullRequests } from "./use-agent-pull-request.js";
import type { ServersWriter } from "./use-agent-servers.js";
import type { InboxAnswerer, InboxImageReader, InboxMessenger } from "./use-task-inbox.js";

type StartFailure = Failure & { readonly cause?: unknown };

const agentUnreached = unreachedAs(AGENT_CALL_FAILURE.UNANSWERED);

export interface AgentRenameAsk {
  readonly agentId: string;
  readonly title: string;
}

export function agentRenameMutation(send: (asked: AgentRenameAsk) => Promise<AgentActAnswer>) {
  return mutationOptions({ mutationKey: [ACT_KIND.AGENTS_RENAME], mutationFn: send });
}

type AgentDeleteAnswer =
  | ActResult<typeof ACT_KIND.AGENTS_DELETE>
  | Unreached<typeof AGENT_CALL_FAILURE.UNANSWERED>;

function startRefusalOf(
  refused: Parameters<typeof startRefusalNote>[0],
  taskId: string,
  attachments: readonly MessageAttachment[],
): StartFailure {
  const uploads = attachments.filter(isUploadedAttachment);

  if (refused.failure !== AGENT_CALL_FAILURE.UPLOAD_NOT_KEPT || uploads.length === 0) {
    return { ...startRefusalNote(refused, taskId), cause: refused };
  }

  return {
    reason: FAILURE_REASON.OTHER,
    text: uploads.map((file) => ATTACHMENT_REFUSAL.NOT_UPLOADED(file.name)).join(" "),
    cause: refused,
  };
}

function deleteAnswered(answer: AgentDeleteAnswer): ActedResult {
  if (!("failure" in answer)) return { status: ACTION_RESULT_STATUS.ACCEPTED };
  const notReady = answer.failure === AGENT_CALL_FAILURE.AGENT_NOT_READY;

  return {
    status: ACTION_RESULT_STATUS.REJECTED,
    reason: notReady ? ARCHIVE_NOT_READY : DELETE_FAILED,
    cause: answer,
  };
}

export function agentDeleteMutation(send: (agentId: string) => Promise<AgentDeleteAnswer>) {
  return mutationOptions({
    mutationKey: [ACT_KIND.AGENTS_DELETE],
    mutationFn: (agentId: string) => send(agentId).then(deleteAnswered),
  });
}

type AgentDeleteMutation = ReturnType<typeof agentDeleteMutation>;

type AgentRenameMutation = ReturnType<typeof agentRenameMutation>;

export const AGENT_RENAME_TERMS = {
  ask: (agentId: string, title: string): AgentRenameAsk => ({ agentId, title }),
  asked: ({ agentId, title }: AgentRenameAsk) => ({ subjectId: agentId, name: title }),
  refused: (answer: AgentActAnswer) => "failure" in answer,
} satisfies RenameTerms<AgentActAnswer, AgentRenameAsk>;

const NO_KEYWORDS: readonly string[] = [];

interface AgentPlace {
  readonly id: string;
  readonly archivedAt?: number | undefined;
  readonly status: AgentSummary["status"];
}

function taskOfAgent(agent: ListedAgent): string | null {
  return agent.taskId;
}

function placesOf(agents: Collection<ListedAgent, string>, taskId: string): readonly AgentPlace[] {
  return [...rowKeysInGroup(agents, taskOfAgent, taskId)]
    .flatMap((key) => {
      const agent = agents.get(key);

      return agent === undefined ? [] : [agent];
    })
    .sort((one, other) => one.createdAt - other.createdAt || one.id.localeCompare(other.id))
    .map(({ id, archivedAt, status }) => ({ id, archivedAt, status }));
}

function samePlaces(
  one: readonly AgentPlace[] | undefined,
  other: readonly AgentPlace[] | undefined,
): boolean {
  if (one === undefined || other === undefined) return one === other;

  return (
    one.length === other.length &&
    one.every(
      (place, at) =>
        place.id === other[at]?.id &&
        place.archivedAt === other[at]?.archivedAt &&
        place.status === other[at]?.status,
    )
  );
}

interface HeldPlaces {
  readonly agents: Collection<ListedAgent, string>;
  readonly taskId: string | undefined;
  readonly revision: number;
  readonly places: readonly AgentPlace[] | undefined;
}

const LISTEN_TO_NO_TASK = (): (() => void) => () => {};

function useAgentPlaces(
  { agents }: TaskListCollections,
  taskId: string | undefined,
): readonly AgentPlace[] | undefined {
  const revision = useRef(0);
  const held = useRef<HeldPlaces | undefined>(undefined);

  const read = useCallback(() => {
    const was = held.current;

    if (was?.agents === agents && was.taskId === taskId && was.revision === revision.current) {
      return was.places;
    }

    const now = taskId === undefined ? undefined : placesOf(agents, taskId);
    const places = was !== undefined && samePlaces(was.places, now) ? was.places : now;
    held.current = { agents, taskId, revision: revision.current, places };

    return places;
  }, [agents, taskId]);

  const subscribe = useCallback(
    (heard: RowHeard) => {
      revision.current += 1;

      if (taskId === undefined) return LISTEN_TO_NO_TASK();

      return listenToGroups(agents, taskOfAgent, (touched) => {
        if (!touched.has(taskId)) return;
        revision.current += 1;
        heard();
      });
    },
    [agents, taskId],
  );

  return useSyncExternalStore(subscribe, read, read);
}

function useAgentRows(
  collections: TaskListCollections,
  taskId: string | undefined,
): readonly AgentSummary[] | undefined {
  return useLiveQuery((q) =>
    taskId === undefined
      ? undefined
      : q
          .from({ agent: collections.agents })
          .where(({ agent }) => eq(agent.taskId, taskId))
          .orderBy(({ agent }) => agent.createdAt)
          .orderBy(({ agent }) => agent.id),
  ).data;
}

function useStanding<Row extends { readonly id: string }>(
  taskId: string | undefined,
  listed: readonly Row[] | undefined,
  held: readonly Row[] | undefined,
): readonly Row[] | undefined {
  const carried = useRef({ subject: taskId, ids: new Set<string>() });

  if (carried.current.subject !== taskId) carried.current = { subject: taskId, ids: new Set() };

  for (const agent of listed ?? []) carried.current.ids.add(agent.id);

  return useMemo(() => {
    if (listed === undefined) return held;
    const arriving = held?.filter((agent) => !carried.current.ids.has(agent.id)) ?? [];

    return arriving.length === 0 ? listed : [...listed, ...arriving];
  }, [listed, held]);
}

interface TaskAgentRows {
  readonly taskId: string | undefined;
  readonly followed: boolean;
  readonly held: readonly AgentSummary[] | undefined;
}

type ListedRows = "agents" | "archived" | "pullRequests";

export type TaskAgentsControl = Omit<AgentsControl, ListedRows> & {
  readonly rows: TaskAgentRows;
  readonly rowNow: (agentId: string) => AgentSummary | undefined;
  readonly pullRequestNow: (agentId: string) => AgentPullRequest | undefined;
  readonly archivedIds: readonly string[] | undefined;
  readonly workingIds: readonly string[] | undefined;
};

const NO_ROWS: Pick<AgentsControl, ListedRows> = {
  agents: undefined,
  archived: undefined,
  pullRequests: new Map(),
};

export interface HeldTaskAgents {
  readonly control: TaskAgentsControl;
  readonly modelsRead: ModelsRead;
}

export function placeAgents(
  control: TaskAgentsControl,
  rows: Pick<AgentsControl, ListedRows> = NO_ROWS,
): AgentsControl {
  const {
    rows: _rows,
    archivedIds: _archived,
    workingIds: _working,
    rowNow: _rowNow,
    pullRequestNow: _pullRequestNow,
    ...acts
  } = control;

  return { ...acts, ...rows };
}

export type HeldAgents = Pick<AgentsControl, ListedRows | "models" | "me"> | TaskAgentsControl;

export type AgentsSource = AgentsControl | TaskAgentsControl;

type ListedAgents = Pick<AgentsControl, ListedRows | "models" | "me">;

export function agentsNow(control: HeldAgents): ListedAgents {
  if (!("rows" in control)) return control;

  const rowsOf = (ids: readonly string[] | undefined) =>
    ids?.flatMap((agentId) => control.rowNow(agentId) ?? []);

  const agents = rowsOf(control.agentIds);
  const archived = rowsOf(control.archivedIds);

  const pullRequests = new Map(
    [...(agents ?? []), ...(archived ?? [])].flatMap((agent) => {
      const pullRequest = control.pullRequestNow(agent.id);

      return pullRequest === undefined ? [] : [[agent.id, pullRequest] as const];
    }),
  );

  return { agents, archived, pullRequests, models: control.models, me: control.me };
}

export function useTaskAgent(
  control: HeldAgents | undefined,
  agentId: string | undefined,
): AgentSummary | undefined {
  const collections = useTaskListCollections();
  const task = control !== undefined && "rows" in control ? control : undefined;
  const listed = useTaskListRow(collections.agents, task === undefined ? undefined : agentId);

  if (control === undefined || agentId === undefined) return undefined;

  if (!("rows" in control)) {
    return (
      control.agents?.find((each) => each.id === agentId) ??
      control.archived?.find((each) => each.id === agentId)
    );
  }

  const { rows } = control;

  if (rows.followed && listed !== undefined && listed.taskId === rows.taskId) return listed;

  return rows.held?.find((each) => each.id === agentId);
}

export function useTaskAgentName(
  control: TaskAgentsControl,
  agentId: string | undefined,
): string | undefined {
  const collections = useTaskListCollections();
  const { rows, models } = control;

  const listed = useTaskListRowAs(collections.agents, agentId, (row) =>
    row === undefined || !rows.followed || row.taskId !== rows.taskId
      ? undefined
      : agentName(row, models),
  );

  const held = rows.held?.find((agent) => agent.id === agentId);

  return listed ?? (held === undefined ? undefined : agentName(held, models));
}

export function useTaskAgentsFor(
  control: AgentsSource,
  agentId: string | undefined,
): AgentsControl {
  const collections = useTaskListCollections();
  const own = useTaskAgent("rows" in control ? control : undefined, agentId);
  const task = "rows" in control ? control : undefined;

  const ownPullRequest = useTaskListRow(
    collections.agentPullRequests,
    task === undefined ? undefined : agentId,
  )?.pullRequest;

  return useMemo(() => {
    if (!("rows" in control)) return control;
    const now = agentsNow(control);

    const withOwn = (rows: readonly AgentSummary[] | undefined) =>
      own === undefined ? rows : rows?.map((each) => (each.id === own.id ? own : each));

    const pullRequests = new Map(now.pullRequests);

    if (own !== undefined && ownPullRequest !== undefined) pullRequests.set(own.id, ownPullRequest);

    return placeAgents(control, {
      agents: withOwn(now.agents),
      archived: withOwn(now.archived),
      pullRequests,
    });
  }, [control, own, ownPullRequest]);
}

export function useTaskPullRequestsOf(
  control: AgentsSource,
): ReadonlyMap<string, AgentPullRequest> {
  const collections = useTaskListCollections();
  const taskId = "rows" in control ? control.rows.taskId : undefined;

  const { data: listed } = useLiveQuery((q) =>
    taskId === undefined
      ? undefined
      : q
          .from({ listed: collections.agentPullRequests })
          .where(({ listed }) => eq(listed.taskId, taskId)),
  );

  const pullRequests = useListedPullRequests(listed, taskId);

  return "rows" in control ? pullRequests : control.pullRequests;
}

export interface AgentIdsOf {
  readonly standing: readonly string[] | undefined;
  readonly archived: readonly string[] | undefined;
}

export function agentIdsOf(control: AgentsSource): AgentIdsOf {
  if (!("rows" in control)) {
    return {
      standing: control.agents?.map((agent) => agent.id),
      archived: control.archived?.map((agent) => agent.id),
    };
  }

  const pending = control.start.pending?.key;

  return {
    standing:
      pending === undefined
        ? control.agentIds
        : control.agentIds?.filter((agentId) => agentId !== pending),
    archived: control.archivedIds,
  };
}

export type ListedAgentPlace = Pick<
  AgentSummary,
  | "id"
  | "createdAt"
  | "title"
  | "status"
  | "archivedAt"
  | "startedBy"
  | "startedByAgentId"
  | "from"
  | "continuedBy"
  | "turn"
>;

interface ListedAgentPlaceDraft {
  id: string;
  createdAt: number;
  title: AgentSummary["title"];
  status: AgentSummary["status"];
  archivedAt?: number;
  startedBy?: NonNullable<AgentSummary["startedBy"]>;
  startedByAgentId?: string;
  from?: NonNullable<AgentSummary["from"]>;
  continuedBy?: NonNullable<AgentSummary["continuedBy"]>;
  turn?: NonNullable<AgentSummary["turn"]>;
}

function listedPlaceOf(picked: {
  readonly id: string;
  readonly createdAt: number;
  readonly title: AgentSummary["title"];
  readonly status: AgentSummary["status"];
  readonly archivedAt?: number | undefined;
  readonly startedBy?: AgentSummary["startedBy"] | undefined;
  readonly startedByAgentId?: string | undefined;
  readonly from?: AgentSummary["from"] | undefined;
  readonly continuedBy?: AgentSummary["continuedBy"] | undefined;
  readonly turn?: AgentSummary["turn"] | undefined;
}): ListedAgentPlace {
  const place: ListedAgentPlaceDraft = {
    id: picked.id,
    createdAt: picked.createdAt,
    title: picked.title,
    status: picked.status,
  };

  if (picked.archivedAt !== undefined) place.archivedAt = picked.archivedAt;

  if (picked.startedBy !== undefined) place.startedBy = picked.startedBy;

  if (picked.startedByAgentId !== undefined) place.startedByAgentId = picked.startedByAgentId;

  if (picked.from !== undefined) place.from = picked.from;

  if (picked.continuedBy !== undefined) place.continuedBy = picked.continuedBy;

  if (picked.turn !== undefined) place.turn = picked.turn;

  return place;
}

export interface ListedAgentPlaces {
  readonly agents: readonly ListedAgentPlace[] | undefined;
  readonly archived: readonly ListedAgentPlace[] | undefined;
}

export function useListedAgentPlaces(control: AgentsSource): ListedAgentPlaces {
  const collections = useTaskListCollections();
  const rows = "rows" in control ? control.rows : undefined;
  const taskId = rows?.taskId;

  const { data: listed } = useLiveQuery((q) =>
    taskId === undefined
      ? undefined
      : q
          .from({ agent: collections.agents })
          .where(({ agent }) => eq(agent.taskId, taskId))
          .orderBy(({ agent }) => agent.createdAt)
          .orderBy(({ agent }) => agent.id)
          .select(({ agent }) => ({
            id: agent.id,
            createdAt: agent.createdAt,
            title: agent.title,
            status: agent.status,
            archivedAt: agent.archivedAt,
            startedBy: agent.startedBy,
            startedByAgentId: agent.startedByAgentId,
            from: agent.from,
            turn: agent.turn,
          })),
  );

  const places = useMemo(() => listed?.map(listedPlaceOf), [listed]);

  const standing = useStanding<ListedAgentPlace>(
    taskId,
    rows?.followed === true ? places : undefined,
    rows?.held,
  );

  return useMemo(() => {
    if (!("rows" in control)) return { agents: control.agents, archived: control.archived };

    return {
      agents: standing?.filter((agent) => agent.archivedAt === undefined),
      archived: standing?.filter((agent) => agent.archivedAt !== undefined),
    };
  }, [control, standing]);
}

export function useTaskAgents(control: AgentsSource): AgentsControl {
  const collections = useTaskListCollections();
  const rows = "rows" in control ? control.rows : undefined;
  const taskId = rows?.taskId;
  const listed = useAgentRows(collections, taskId);
  const standing = useStanding(taskId, rows?.followed === true ? listed : undefined, rows?.held);

  const pullRequests = useTaskPullRequestsOf(control);

  return useMemo(() => {
    if (!("rows" in control)) return control;

    return placeAgents(control, {
      agents: standing?.filter((agent) => agent.archivedAt === undefined),
      archived: standing?.filter((agent) => agent.archivedAt !== undefined),
      pullRequests,
    });
  }, [control, standing, pullRequests]);
}

const MODELS_READ_BOUND_MS = 15_000;

/** @public */
export interface ArchivePress {
  readonly asked?: true;
}

export interface ArchiveAsk extends ArchivePress {
  readonly agentId: string;
  readonly archived: boolean;
}

export function agentArchiveMutation(run: (asked: ArchiveAsk) => Promise<ActedResult>) {
  return mutationOptions({ mutationKey: [ROW_WRITE.AGENT_ARCHIVE.kind], mutationFn: run });
}

type AgentArchiveMutation = ReturnType<typeof agentArchiveMutation>;

export interface ArchiveManyAsk extends ArchivePress {
  readonly agentIds: readonly string[];
  readonly archived: boolean;
}

export function agentsArchiveMutation(
  run: (asked: ArchiveManyAsk) => Promise<readonly ActedResult[]>,
) {
  return mutationOptions({ mutationKey: [ROW_WRITE.AGENT_ARCHIVE.kind], mutationFn: run });
}

type AgentsArchiveMutation = ReturnType<typeof agentsArchiveMutation>;

export interface HeldPeople {
  readonly url: string;
  readonly people: AgentChangesPeople;
}

interface DraftAgentStart {
  readonly draftId: string;
  readonly choice: ModelChoice | undefined;
  readonly disabledServers?: readonly string[] | undefined;
  readonly runsOn?: AgentRunsOnRequest | undefined;
  readonly permissionMode?: AgentPermissionMode | undefined;
}

/** @public */
export interface PromptAgentStart extends DraftAgentStart {
  readonly prompt: string;
  readonly attachments: readonly MessageAttachment[];
}

/** @public */
export interface BlankAgentStart extends DraftAgentStart {
  readonly call: CallWhenStarted;
}

/** @public */
export interface ForkAgentStart extends DraftAgentStart {
  readonly fork: AgentFork;
  readonly words: string;
  readonly attachments: readonly MessageAttachment[];
}

export interface AgentsControl {
  me: string | undefined;
  agents: readonly AgentSummary[] | undefined;
  archived: readonly AgentSummary[] | undefined;
  onRetryList: () => void;
  agentIds: readonly string[] | undefined;
  heldIds: readonly string[] | undefined;
  models: readonly CatalogModel[] | undefined;
  modelsFailed: boolean;
  macs: readonly MacOffer[] | undefined;
  teammateMacs: readonly TeammateMac[] | undefined;
  readModels: () => void;
  draft: StandingDraft | undefined;
  onNewDraft: () => string;
  onForkDraft: (fork: AgentFork) => string;
  onContinueDraft: (
    sourceId: string,
    words: string,
    attachments: readonly MessageAttachment[],
  ) => string;
  onDropFork: () => void;
  onDraftChange: (
    change: Partial<
      Pick<AgentDraft, "choice" | "disabledServers" | "runsOn" | "permissionMode" | "refused">
    >,
  ) => void;
  onHandDraft: (taskId: string, handed: HandedDraft) => void;
  onDraftHeld: HeldUpdate;
  onDiscardDraft: (draftId: string) => void;
  startPrompt: (start: PromptAgentStart) => Promise<StartFailure | undefined>;
  startBlank: (start: BlankAgentStart) => Promise<StartFailure | undefined>;
  startFork: (start: ForkAgentStart) => Promise<StartFailure | undefined>;
  continueAgent: AgentContinuer | undefined;
  start: {
    available: boolean;
    busy: boolean;
    onPress: (choice?: ModelChoice) => Promise<StartFailure | undefined>;
    pending?: StartingAgent | undefined;
  };
  onStop: (agentId: string) => Promise<boolean>;
  onRewind: (agentId: string, messageId: string) => Promise<AgentActAnswer>;
  onUnsend: MessageUnsender;
  onClear: (agentId: string) => Promise<boolean>;
  onMessage: MessageSender;
  onRetry: (agentId: string, words: string) => Promise<boolean>;
  onChoose: ChoiceWriter;
  onSwitchServers: ServersWriter;
  onPermissionMode: PermissionModeWriter;
  onFace: (agentId: string, face: ManagerFace) => Promise<AgentActAnswer>;
  onInstructions: (agentId: string, instructions: string) => Promise<AgentActAnswer>;
  onCredentialSource: (
    agentId: string,
    credentialSource: AgentCredentialSource,
  ) => Promise<AgentActAnswer>;
  onAnswerApproval: ApprovalAnswerWriter;
  onOpenIntegrations: () => void;
  onOpenApiKeys: (provider: ModelProvider | undefined) => void;
  archiving: boolean;
  rename: RenameTerms<AgentActAnswer, AgentRenameAsk> & { readonly options: AgentRenameMutation };
  onArchive: (agentId: string, archived: boolean, how?: ArchivePress) => Promise<ActedResult>;
  archiveAgent: AgentArchiveMutation;
  archiveAgents: AgentsArchiveMutation;
  deleteAgent: AgentDeleteMutation;
  readAgent: (agentId: string) => Promise<AgentSummary | undefined>;
  readTranscript: TranscriptReader;
  pullRequests: ReadonlyMap<string, AgentPullRequest>;
  keywords: readonly string[];
  readSkills: SkillSource | undefined;
  answerInbox: InboxAnswerer;
  messageInbox: InboxMessenger;
  readInboxImage: InboxImageReader;
}

export interface StandingDraft {
  readonly id: string;
  readonly holdsWords: boolean;
  readonly choice: ModelChoice | undefined;
  readonly disabledServers?: readonly string[] | undefined;
  readonly fork?: AgentFork | undefined;
  readonly runsOn?: AgentRunsOnRequest | undefined;
  readonly permissionMode?: AgentPermissionMode | undefined;
  readonly refused?: StartFailure | undefined;
}

type DraftChoices = Omit<StandingDraft, "holdsWords">;

export interface AgentDraft extends DraftChoices {
  readonly prompt: string;
  readonly attachments: readonly MessageAttachment[];
}

function taskDraft(
  held: DraftChoices | undefined,
  kept: NewAgentDraftStanding | undefined,
): StandingDraft | undefined {
  const id = held?.id ?? kept?.place.draftId;

  if (id === undefined) return undefined;

  return {
    id,
    holdsWords: kept?.holdsWords === true,
    choice: held?.choice,
    ...serversOf(held?.disabledServers),
    ...forkOf(held === undefined ? kept?.place.fork : held.fork),
    ...runsOnOf(held?.runsOn),
    ...pickedModeOf(held?.permissionMode),
    ...(held?.refused === undefined ? undefined : { refused: held.refused }),
  };
}

/** @public */
export interface HandedDraft {
  readonly id: string;
  readonly prompt: string;
  readonly attachments: readonly MessageAttachment[];
  readonly choice: ModelChoice | undefined;
  readonly disabledServers?: readonly string[] | undefined;
  readonly permissionMode?: AgentPermissionMode | undefined;
  readonly refused: StartFailure;
}

function forkOf(fork: AgentFork | undefined): { readonly fork?: AgentFork } {
  return fork === undefined ? {} : { fork };
}

function pickedModeOf(permissionMode: AgentPermissionMode | undefined): {
  readonly permissionMode?: AgentPermissionMode;
} {
  return permissionMode === undefined ? {} : { permissionMode };
}

function serversOf(disabledServers: readonly string[] | undefined): {
  readonly disabledServers?: readonly string[];
} {
  return disabledServers === undefined ? {} : { disabledServers };
}

function runsOnOf(runsOn: AgentRunsOnRequest | undefined): {
  readonly runsOn?: AgentRunsOnRequest;
} {
  return runsOn === undefined ? {} : { runsOn };
}

const NOTHING_CARRIED: BoxHeld = { text: "", attachments: [] };

/** @public */
export interface StartingAgent {
  readonly key: string;
  readonly model: string | undefined;
}

const DRAFT_CLOSED = "Draft closed";

interface ClosedDraft {
  readonly on: string;
  readonly choices: DraftChoices;
  readonly words: Pick<Draft, "text" | "attachments">;
}

function choicesOf(draft: StandingDraft): DraftChoices {
  const { id, choice, disabledServers, fork, runsOn, permissionMode, refused } = draft;

  return {
    id,
    choice,
    ...serversOf(disabledServers),
    ...forkOf(fork),
    ...runsOnOf(runsOn),
    ...pickedModeOf(permissionMode),
    ...(refused === undefined ? undefined : { refused }),
  };
}

export function holdsNothing(draft: StandingDraft): boolean {
  return (
    !draft.holdsWords &&
    draft.fork === undefined &&
    draft.choice === undefined &&
    draft.disabledServers === undefined &&
    draft.runsOn === undefined &&
    draft.permissionMode === undefined &&
    draft.refused === undefined
  );
}

function closedDraft(
  on: string,
  draft: StandingDraft,
  words: ClosedDraft["words"],
): ClosedDraft | undefined {
  if (!draft.holdsWords) return undefined;

  return {
    on,
    choices: choicesOf(draft),
    words,
  };
}

interface DraftDoors {
  readonly taskId: string | undefined;
  readonly draft: StandingDraft | undefined;
  readonly wordsOf: (draftId: string) => ClosedDraft["words"];
  readonly letGo: (draftId: string) => void;
  readonly restore: (closed: ClosedDraft) => void;
}

function sameWords(held: ClosedDraft["words"], words: ClosedDraft["words"]): boolean {
  return held.text === words.text && held.attachments.length === words.attachments.length;
}

const DRAFT_CLOSING = {
  words: DRAFT_CLOSED,
  act: ({ letGo }, { choices }) => letGo(choices.id),
  undo: ({ restore }, closed) => restore(closed),
  holds: ({ taskId, draft }, { on, choices }) => on === taskId && draft?.id !== choices.id,
  undone: ({ taskId, draft, wordsOf }, { on, choices, words }) =>
    on === taskId && draft?.id === choices.id && sameWords(wordsOf(draft.id), words),
} satisfies LocalWrite<DraftDoors, ClosedDraft>;

interface PendingStart {
  taskId: string;
  key: string;
  choice: ModelChoice | undefined;
}

type AgentContinuer = (
  agentId: string,
  note?: string,
  attachments?: readonly MessageAttachment[],
  choice?: ModelChoice,
) => Promise<Failure | undefined>;

interface PendingContinue {
  on: string;
  key: string;
  note: string | undefined;
  attachments: readonly MessageAttachment[];
  choice: ModelChoice | undefined;
}

function sameFiles(a: readonly MessageAttachment[], b: readonly MessageAttachment[]): boolean {
  return a.length === b.length && a.every((file, index) => file === b[index]);
}

export function readAgentById(
  queryClient: QueryClient,
  agentId: string,
): Promise<AgentSummary | undefined> {
  return queryClient.fetchQuery(agentPageQueryOptions(agentId)).then(
    (answer) => {
      if ("failure" in answer) return undefined;

      const {
        automationId,
        origin: _origin,
        workspaceId: _workspaceId,
        repository: _repository,
        ...agent
      } = answer.agent;

      return automationId === null ? agent : { ...agent, automationId };
    },
    () => undefined,
  );
}

function sameChoice(a: ModelChoice | undefined, b: ModelChoice | undefined): boolean {
  return (
    a?.model === b?.model &&
    a?.effort === b?.effort &&
    (a?.contextWindow === CONTEXT_WINDOW.STANDARD) ===
      (b?.contextWindow === CONTEXT_WINDOW.STANDARD)
  );
}

export const MODELS_READ = {
  UNREAD: "unread",
  READING: "reading",
  READ: "read",
  FAILED: "failed",
} as const;

type ModelsReadState = (typeof MODELS_READ)[keyof typeof MODELS_READ];

export interface ModelsRead {
  readonly state: ModelsReadState;
  readonly generation: number;
}

export function useAgents(input: {
  taskId: string | undefined;
  settledTaskId: string | undefined;
  repository: string | null;
  agentsFollowed: boolean;
  list?: { readonly failed: boolean; readonly onRetry: () => void } | undefined;
  onOpenIntegrations: () => void;
  me?: string | undefined;
  onOpenApiKeys: (provider: ModelProvider | undefined) => void;
  onStarted: (agentId: string) => void;
  onDraftRestored?: (on: string, draftId: string) => void;
  keywords?: readonly string[];
  mintKey?: () => string;
}): HeldTaskAgents {
  const { taskId, settledTaskId, repository } = input;
  const queryClient = useQueryClient();

  const { mutateAsync: sendStart, isPending: starting } = useMutation(
    sendMutation(ACT_KIND.AGENTS_START, () => SENTRY_SEND_SPAN.AGENT_START),
  );

  const { mutateAsync: sendStop } = useMutationCalls(actMutation(ACT_KIND.AGENTS_STOP));
  const { mutateAsync: sendRewind } = useMutationCalls(actMutation(ACT_KIND.AGENTS_REWIND));
  const { mutateAsync: sendUnsend } = useMutationCalls(actMutation(ACT_KIND.AGENTS_UNSEND));
  const { mutateAsync: sendClear } = useMutationCalls(actMutation(ACT_KIND.AGENTS_CLEAR));

  const { mutateAsync: sendMessage } = useMutationCalls(
    sendMutation(ACT_KIND.AGENTS_MESSAGE, () => SENTRY_SEND_SPAN.AGENT_SEND),
  );

  const { mutateAsync: sendChoice } = useMutationCalls(actMutation(ACT_KIND.AGENTS_CHOOSE));
  const { mutateAsync: sendServers } = useMutationCalls(actMutation(ACT_KIND.AGENTS_SERVERS));

  const { mutateAsync: sendPermissionMode } = useMutationCalls(
    actMutation(ACT_KIND.AGENTS_PERMISSION_MODE),
  );

  const { mutateAsync: sendFace } = useMutationCalls(actMutation(ACT_KIND.AGENTS_FACE));

  const { mutateAsync: sendManagerChange } = useMutationCalls(
    actMutation(ACT_KIND.AGENTS_MANAGER_CHANGE),
  );

  const { mutateAsync: sendApprovalAnswer } = useMutationCalls(
    actMutation(ACT_KIND.AGENTS_ANSWER_APPROVAL),
  );

  const { mutateAsync: sendArchive } = useMutationCalls(actMutation(ROW_WRITE.AGENT_ARCHIVE.kind));

  const { mutateAsync: sendInboxAnswer } = useMutationCalls(
    actMutation(ACT_KIND.AGENTS_INBOX_ANSWER),
  );

  const { mutateAsync: sendInboxMessage } = useMutationCalls(
    actMutation(ACT_KIND.AGENTS_INBOX_MESSAGE),
  );

  const archiving = useIsMutating({ mutationKey: [ROW_WRITE.AGENT_ARCHIVE.kind] }) > 0;
  const mintKey = input.mintKey ?? (() => crypto.randomUUID());
  const { held: offered } = useOfferedModels();
  const modelsQuery = useOfferedModelsQuery();
  const modelsAsked = useRef(modelsQuery);
  modelsAsked.current = modelsQuery;
  const offeredModels = heldValue(offered);
  const offeredFailed = offered.standing === HELD_STANDING.NEVER_FAILED;

  const [modelsRead, setModelsRead] = useState<ModelsRead>({
    state: MODELS_READ.UNREAD,
    generation: 0,
  });

  const modelsGeneration = useRef(0);
  const [drafts, setDrafts] = useState<ReadonlyMap<string, DraftChoices>>(new Map());
  const heldDraft = taskId === undefined ? undefined : drafts.get(taskId);
  const keptDraft = useNewAgentDraftStanding(taskId, heldDraft?.id);
  const writer = useDraftWriter();
  const draft = taskId === undefined ? undefined : taskDraft(heldDraft, keptDraft);

  const [started, setStarted] = useState<{ taskId: string; agent: AgentSummary } | undefined>(
    undefined,
  );

  const pending = useRef<PendingStart | undefined>(undefined);
  const heldBlank = useRef<HeldStart | undefined>(undefined);

  const [pressed, setPressed] = useState<{ taskId: string; starting: StartingAgent } | undefined>(
    undefined,
  );

  const continues = useRef(new Map<string, PendingContinue>());
  const toast = useToast();

  const failed = useCallback(
    (words: string, failure: ShownFailure) =>
      toast({
        words,
        tone: STATUS_TONE.DANGER,
        failure,
      }),
    [toast],
  );

  const limitReached = useCallback(
    (words: string) =>
      toast({
        words,
        tone: STATUS_TONE.ATTENTION,
        glyph: GLYPH.TIME,
      }),
    [toast],
  );

  const latest = useRef(input);
  latest.current = input;

  const seed = useMemo(() => (started === undefined ? undefined : [started.agent]), [started]);
  const held = taskId !== undefined && started?.taskId === taskId ? seed : undefined;
  const collections = useTaskListCollections();
  const places = useAgentPlaces(collections, taskId);
  const listed = input.agentsFollowed ? places : undefined;

  if (started !== undefined && listed?.some((agent) => agent.id === started.agent.id) === true) {
    setStarted(undefined);
  }

  const standing = useStanding<AgentPlace>(taskId, listed, held);

  const pullRequestNow = useCallback(
    (agentId: string) => collections.agentPullRequests.get(agentId)?.pullRequest,
    [collections],
  );

  const rowOf = useMadePer(
    taskId,
    () =>
      (agentId: string): AgentSummary | undefined => {
        const listed = collections.agents.get(agentId);

        return listed !== undefined && listed.taskId === taskId
          ? listed
          : held?.find((agent) => agent.id === agentId);
      },
    [collections, taskId, held],
  );

  const agents = useMemo(
    () => standing?.filter((agent) => agent.archivedAt === undefined),
    [standing],
  );

  const pressedHere = pressed?.taskId === taskId ? pressed?.starting : undefined;

  const agentIds = useMemo(() => {
    const ids = agents?.map((agent) => agent.id);

    return pressedHere === undefined ? ids : [...(ids ?? []), pressedHere.key];
  }, [agents, pressedHere]);

  const archivedIds = useMemo(
    () => standing?.flatMap((agent) => (agent.archivedAt === undefined ? [] : [agent.id])),
    [standing],
  );

  const workingIds = useMemo(
    () => agents?.flatMap((agent) => (agentAtWork(agent.status) ? [agent.id] : [])),
    [agents],
  );

  const rows = useMemo(
    () => ({ taskId, followed: input.agentsFollowed, held }),
    [taskId, input.agentsFollowed, held],
  );

  const { list } = input;
  const retryList = list?.onRetry;

  const onRetryList = useCallback(() => {
    if (list?.failed === true) retryList?.();
  }, [list?.failed, retryList]);

  const settleModels = useCallback((generation: number, state: ModelsReadState) => {
    setModelsRead((was) =>
      was.generation === generation &&
      (state === MODELS_READ.READ || was.state === MODELS_READ.READING)
        ? { state, generation }
        : was,
    );
  }, []);

  const [modelsLanded, setModelsLanded] = useState(0);
  const stopModelsRead = useRef<(() => void) | undefined>(undefined);

  useEffect(() => () => stopModelsRead.current?.(), []);

  const readModels = useCallback(() => {
    modelsGeneration.current += 1;
    const generation = modelsGeneration.current;
    setModelsRead({ state: MODELS_READ.READING, generation });
    stopModelsRead.current?.();

    stopModelsRead.current = rendererFork(
      Effect.all(
        [
          Effect.promise(() =>
            retryLiveRead(modelsAsked.current).then(
              () => true,
              () => false,
            ),
          ).pipe(
            Effect.andThen((answered) =>
              Effect.sync(() =>
                answered
                  ? setModelsLanded(generation)
                  : settleModels(generation, MODELS_READ.FAILED),
              ),
            ),
          ),
          Effect.sleep(Duration.millis(MODELS_READ_BOUND_MS)).pipe(
            Effect.andThen(Effect.sync(() => settleModels(generation, MODELS_READ.FAILED))),
          ),
        ],
        { concurrency: "unbounded", discard: true },
      ),
    );
  }, [settleModels]);

  useEffect(() => {
    if (modelsLanded === 0) return;

    if (offeredModels !== undefined) settleModels(modelsLanded, MODELS_READ.READ);
    else if (offeredFailed) settleModels(modelsLanded, MODELS_READ.FAILED);
  }, [modelsLanded, offeredModels, offeredFailed, settleModels]);

  const askStart = (
    on: string,
    asked: Omit<PortActPayload<typeof ACT_KIND.AGENTS_START>, "taskId">,
  ): Promise<AgentActAnswer> => {
    const where = on === taskId ? { taskId: on } : undefined;

    return sendStart({ ...where, ...asked }).catch(agentUnreached);
  };

  const landed = (on: string, agent: AgentSummary) => {
    if (latest.current.taskId !== on) return;
    setStarted({ taskId: on, agent });
    latest.current.onStarted(agent.id);
  };

  const pressStart = async (choice?: ModelChoice): Promise<StartFailure | undefined> => {
    if (taskId === undefined || starting) return undefined;
    const held = pending.current;

    const key =
      held !== undefined && held.taskId === taskId && sameChoice(held.choice, choice)
        ? held.key
        : mintKey();

    pending.current = { taskId, key, choice };
    setPressed({ taskId, starting: { key, model: choice?.model } });
    latest.current.onStarted(key);

    const answer = await askStart(taskId, {
      idempotencyKey: key,
      ...(choice === undefined ? undefined : choiceRequest(choice)),
    });

    setPressed((was) => (was?.starting.key === key ? undefined : was));

    if ("failure" in answer) {
      if (answer.failure !== AGENT_CALL_FAILURE.UNANSWERED) pending.current = undefined;

      return { ...startRefusalNote(answer, taskId), cause: answer };
    }

    pending.current = undefined;
    landed(taskId, answer.agent);

    return undefined;
  };

  const continueAgent: AgentContinuer = async (sourceId, note, attachments = [], choice) => {
    if (taskId === undefined) return undefined;
    const held = continues.current.get(sourceId);
    const carried = note !== undefined || attachments.length > 0 ? (note ?? "") : undefined;

    const key =
      held !== undefined &&
      held.on === taskId &&
      held.note === carried &&
      sameFiles(held.attachments, attachments) &&
      sameChoice(held.choice, choice)
        ? held.key
        : mintKey();

    continues.current.set(sourceId, {
      on: taskId,
      key,
      note: carried,
      attachments,
      choice,
    });

    const forgetPress = () => {
      if (continues.current.get(sourceId)?.key === key) continues.current.delete(sourceId);
    };

    const answer = await askStart(taskId, {
      idempotencyKey: key,
      from: { agentId: sourceId },
      ...(carried === undefined ? undefined : { note: carried }),
      ...(attachments.length === 0 ? undefined : { attachments }),
      ...(choice === undefined ? undefined : choiceRequest(choice)),
    });

    if ("failure" in answer) {
      if (answer.failure !== AGENT_CALL_FAILURE.UNANSWERED) forgetPress();
      const refused = continueRefusalNote(answer, taskId);

      const shown = {
        surface: FAILURE_SURFACE.AGENT_START,
        cause: answer,
        about: { agentId: sourceId },
      };

      const away = latest.current.taskId !== taskId;

      if (answer.failure === AGENT_CALL_FAILURE.AGENT_PLAN_LIMIT_REACHED) {
        if (away) limitReached(refused.text);
      } else if (away) failed(START_FAILED_AWAY, shown);

      return refused;
    }

    forgetPress();
    landed(taskId, answer.agent);

    return undefined;
  };

  const withDraft = (on: string, next: DraftChoices | undefined) =>
    setDrafts((was) => {
      const held = new Map(was);

      if (next === undefined) held.delete(on);
      else held.set(on, next);

      return held;
    });

  const dropHeld = (on: string, draftId: string) =>
    setDrafts((was) => {
      if (was.get(on)?.id !== draftId) return was;
      const held = new Map(was);
      held.delete(on);

      return held;
    });

  const letGo = (draftId: string) => {
    for (const [on, held] of drafts) if (held.id === draftId) dropHeld(on, draftId);
    writer.drop((place) => place.kind === DRAFT_PLACE.NEW_AGENT && place.draftId === draftId);
  };

  const wordsOf = (draftId: string): ClosedDraft["words"] => {
    const kept = writer.heldAt(
      (place) => place.kind === DRAFT_PLACE.NEW_AGENT && place.draftId === draftId,
    );

    return { text: kept?.text ?? "", attachments: kept?.attachments ?? [] };
  };

  const onNewDraft = (): string => {
    if (draft !== undefined) return draft.id;
    const id = mintKey();

    if (taskId !== undefined) {
      withDraft(taskId, { id, choice: undefined });
    }

    return id;
  };

  const wordsPlace = (on: string, id: string, fork: AgentFork | undefined): NewAgentPlace => ({
    kind: DRAFT_PLACE.NEW_AGENT,
    taskId: on,
    draftId: id,
    ...forkOf(fork),
  });

  const moveWords = (
    on: string,
    id: string,
    fork: AgentFork | undefined,
    carried: BoxHeld = NOTHING_CARRIED,
  ) => {
    const standing = draft === undefined ? NOTHING_CARRIED : wordsOf(draft.id);

    const moved = joinedAhead(standing, carried);

    if (draft !== undefined) {
      const was = draft.id;
      writer.drop((place) => place.kind === DRAFT_PLACE.NEW_AGENT && place.draftId === was);
    }

    writer.update(wordsPlace(on, id, fork), (kept) => ({ ...kept, ...moved }));
  };

  const onForkDraft = (fork: AgentFork): string => {
    const id = mintKey();

    if (taskId === undefined) return id;
    const source = rowOf(fork.agentId);
    moveWords(taskId, id, fork);
    withDraft(taskId, {
      id,
      choice: undefined,
      disabledServers: source?.disabledServers ?? [],
      fork,
    });

    return id;
  };

  const onContinueDraft = (
    sourceId: string,
    words: string,
    attachments: readonly MessageAttachment[],
  ): string => {
    const joins = draft?.fork?.agentId === sourceId && draft.fork.messageId === undefined;
    const adds = words.trim() !== "" || attachments.length > 0;
    const id = joins && !adds ? draft.id : mintKey();

    if (taskId === undefined) return id;
    const source = rowOf(sourceId);
    const fork = continueFork(sourceId);
    moveWords(taskId, id, fork, { text: words.trim(), attachments });
    withDraft(taskId, {
      id,
      choice: joins ? draft.choice : undefined,
      disabledServers: joins ? draft.disabledServers : (source?.disabledServers ?? []),
      fork,
      ...runsOnOf(joins ? draft.runsOn : undefined),
      ...pickedModeOf(joins ? draft.permissionMode : undefined),
    });

    return id;
  };

  const onDropFork = () => {
    if (draft === undefined) return;

    if (taskId === undefined) {
      letGo(draft.id);

      return;
    }

    const { fork } = draft;

    const source = fork === undefined ? undefined : rowOf(fork.agentId);

    const disabledServers =
      draft.disabledServers ?? (fork === undefined ? undefined : (source?.disabledServers ?? []));

    moveWords(taskId, draft.id, undefined);
    withDraft(taskId, {
      id: draft.id,
      choice: draft.choice,
      ...serversOf(disabledServers),
      ...runsOnOf(draft.runsOn),
      ...pickedModeOf(draft.permissionMode),
    });
  };

  const writeWords = (next: (was: Draft) => Draft) => {
    if (taskId === undefined || draft === undefined) return;
    writer.update(wordsPlace(taskId, draft.id, draft.fork), next);
  };

  const onDraftChange = (
    choices: Partial<
      Pick<AgentDraft, "choice" | "disabledServers" | "runsOn" | "permissionMode" | "refused">
    >,
  ) => {
    if (taskId === undefined || draft === undefined || Object.keys(choices).length === 0) return;
    withDraft(taskId, {
      id: draft.id,
      choice: draft.choice,
      disabledServers: draft.disabledServers,
      ...(draft.fork === undefined ? undefined : { fork: draft.fork }),
      ...runsOnOf(draft.runsOn),
      ...pickedModeOf(draft.permissionMode),
      ...(draft.refused === undefined ? undefined : { refused: draft.refused }),
      ...choices,
    });
  };

  const onHandDraft = (on: string, handed: HandedDraft) => {
    writer.update(wordsPlace(on, handed.id, undefined), (was) => ({
      ...was,
      text: handed.prompt,
      attachments: handed.attachments,
    }));
    withDraft(on, {
      id: handed.id,
      choice: handed.choice,
      disabledServers: handed.disabledServers,
      ...pickedModeOf(handed.permissionMode),
      refused: handed.refused,
    });
  };

  const onDraftHeld = heldUpdateOver(writeWords);

  const onDiscardDraft = (draftId: string) => {
    const closed =
      taskId === undefined || draft?.id !== draftId
        ? undefined
        : closedDraft(taskId, draft, wordsOf(draftId));

    if (closed === undefined) {
      letGo(draftId);

      return;
    }

    undoable.current.set(closed.choices.id, closed.on);
    pressLocal(DRAFT_CLOSING, () => draftDoors.current, closed, closed.choices.id);
  };

  const undoable = useRef(new Map<string, string>());
  useEffect(() => {
    for (const [subject, on] of undoable.current) {
      if (on === settledTaskId) continue;
      withdrawUndo(subject);
      undoable.current.delete(subject);
    }
  }, [settledTaskId]);
  useEffect(
    () => () => {
      for (const subject of undoable.current.keys()) withdrawUndo(subject);
      undoable.current.clear();
    },
    [],
  );

  const restoreDraft = (closed: ClosedDraft) => {
    const { on, choices, words } = closed;
    const standing = draft?.id === choices.id ? undefined : draft;
    const keeps = standing !== undefined && !holdsNothing(standing);
    const id = keeps ? mintKey() : choices.id;

    if (keeps) {
      moveWords(on, id, standing.fork, words);
      withDraft(on, { ...choicesOf(standing), id });
    } else {
      if (standing !== undefined) letGo(standing.id);
      writer.update(wordsPlace(on, id, choices.fork), (was) => ({
        ...was,
        ...words,
      }));
      withDraft(on, choices);
    }

    latest.current.onDraftRestored?.(on, id);
  };

  const draftDoors = useRef<DraftDoors>({ taskId, draft, wordsOf, letGo, restore: restoreDraft });
  draftDoors.current = { taskId, draft, wordsOf, letGo, restore: restoreDraft };

  const landDraft = (on: string, draftId: string, agent: AgentSummary) => {
    dropHeld(on, draftId);
    writer.drop((place) => place.kind === DRAFT_PLACE.NEW_AGENT && place.draftId === draftId);
    landed(on, agent);
  };

  const startPrompt = async ({
    draftId,
    prompt,
    choice,
    attachments,
    disabledServers,
    runsOn,
    permissionMode,
  }: PromptAgentStart): Promise<StartFailure | undefined> => {
    if (taskId === undefined) return { reason: FAILURE_REASON.OTHER, text: START_NEEDS_TASK };

    const answer = await askStart(taskId, {
      idempotencyKey: draftId,
      prompt,
      ...(attachments.length === 0 ? undefined : { attachments }),
      ...serversOf(disabledServers),
      ...(choice === undefined ? undefined : choiceRequest(choice)),
      ...runsOnOf(runsOn),
      ...pickedModeOf(permissionMode),
    });

    if ("failure" in answer) return startRefusalOf(answer, taskId, attachments);
    landDraft(taskId, draftId, answer.agent);

    return undefined;
  };

  const startBlank = async ({
    draftId,
    choice,
    disabledServers,
    runsOn,
    permissionMode,
    call,
  }: BlankAgentStart): Promise<StartFailure | undefined> => {
    if (taskId === undefined) {
      call(undefined);

      return { reason: FAILURE_REASON.OTHER, text: START_NEEDS_TASK };
    }

    const request = {
      blank: true,
      ...serversOf(disabledServers),
      ...(choice === undefined ? undefined : choiceRequest(choice)),
      ...runsOnOf(runsOn),
      ...pickedModeOf(permissionMode),
    };

    const sentRequest = JSON.stringify({ taskId, draftId, request });

    const held =
      heldBlank.current?.sentRequest === sentRequest
        ? heldBlank.current
        : { sentRequest, key: mintKey() };

    heldBlank.current = held;

    const answer = await askStart(taskId, { idempotencyKey: held.key, ...request });

    const unanswered = "failure" in answer && answer.failure === AGENT_CALL_FAILURE.UNANSWERED;

    if (!unanswered && heldBlank.current === held) heldBlank.current = undefined;

    if ("failure" in answer) {
      call(undefined);

      return { ...startRefusalNote(answer, taskId), cause: answer };
    }

    landDraft(taskId, draftId, answer.agent);
    call({ agentId: answer.agent.id, taskId });

    return undefined;
  };

  const startFork = async (start: ForkAgentStart): Promise<StartFailure | undefined> => {
    if (taskId === undefined) return { reason: FAILURE_REASON.OTHER, text: START_NEEDS_TASK };

    const answer = await askStart(taskId, forkStart(start));

    if ("failure" in answer) return startRefusalOf(answer, taskId, start.attachments);
    landDraft(taskId, start.draftId, answer.agent);

    return undefined;
  };

  const onStop = async (agentId: string): Promise<boolean> => {
    const answer = await sendStop({ agentId }).catch(agentUnreached);

    if ("failure" in answer) {
      failed(STOP_FAILED, {
        surface: FAILURE_SURFACE.AGENT_STOP,
        cause: answer,
        about: { agentId },
      });

      return false;
    }

    if (agentAtWork(answer.agent.status)) {
      toast({
        words: STOP_NOTHING_YET,
        tone: STATUS_TONE.ATTENTION,
      });

      return false;
    }

    return true;
  };

  const onRetry = async (agentId: string, words: string): Promise<boolean> => {
    const answer = await sendMessage({
      agentId,
      text: words,
      clientKey: crypto.randomUUID(),
      retry: true,
    }).catch(agentUnreached);

    const took = !("failure" in answer);

    if (!took) {
      failed(RETRY_FAILED, {
        surface: FAILURE_SURFACE.AGENT_SEND,
        cause: answer,
        about: { agentId },
      });
    }

    return took;
  };

  const onRewind = useCallback(
    (agentId: string, messageId: string): Promise<AgentActAnswer> =>
      sendRewind({ agentId, messageId }).catch(agentUnreached),
    [sendRewind],
  );

  const onClear = async (agentId: string): Promise<boolean> => {
    const answer = await sendClear({ agentId }).catch(agentUnreached);

    if (!("failure" in answer)) return true;
    failed(CLEAR_FAILED, {
      surface: FAILURE_SURFACE.AGENT_CLEAR,
      cause: answer,
      about: { agentId },
    });

    return false;
  };

  const onMessage = useCallback<MessageSender>(
    (agentId, message) => sendMessage({ agentId, ...message }),
    [sendMessage],
  );

  const onUnsend = useCallback<MessageUnsender>(
    (agentId, lineId) => sendUnsend({ agentId, lineId }),
    [sendUnsend],
  );

  const onChoose = useCallback<ChoiceWriter>(
    (agentId, choice) => sendChoice({ agentId, ...choiceRequest(choice) }).catch(agentUnreached),
    [sendChoice],
  );

  const onPermissionMode = useCallback<PermissionModeWriter>(
    (agentId, permissionMode) =>
      sendPermissionMode({ agentId, permissionMode }).catch(agentUnreached),
    [sendPermissionMode],
  );

  const onFace = useCallback(
    (agentId: string, face: ManagerFace) => sendFace({ agentId, face }).catch(agentUnreached),
    [sendFace],
  );

  const onInstructions = useCallback(
    (agentId: string, instructions: string) =>
      sendManagerChange({ agentId, instructions }).catch(agentUnreached),
    [sendManagerChange],
  );

  const onCredentialSource = useCallback(
    (agentId: string, credentialSource: AgentCredentialSource) =>
      sendManagerChange({ agentId, credentialSource }).catch(agentUnreached),
    [sendManagerChange],
  );

  const onAnswerApproval = useCallback<ApprovalAnswerWriter>(
    (agentId, approvalId, request) =>
      sendApprovalAnswer({ agentId, approvalId, ...request }).catch(agentUnreached),
    [sendApprovalAnswer],
  );

  const switches = useRef(new Map<string, number>());

  const onSwitchServers = useCallback<ServersWriter>(
    async (agentId, disabledServers) => {
      const change = (switches.current.get(agentId) ?? 0) + 1;
      switches.current.set(agentId, change);

      const answer: AgentActAnswer = await sendServers({
        agentId,
        disabledServers,
      }).catch(agentUnreached);

      if ("failure" in answer && switches.current.get(agentId) === change) {
        failed(SERVERS_FAILED, {
          surface: FAILURE_SURFACE.AGENT_SERVERS,
          cause: answer,
          about: { agentId },
        });
      }

      return answer;
    },
    [sendServers, failed],
  );

  const renameOptions = useMemo(
    () => agentRenameMutation((asked) => sendAct(ACT_KIND.AGENTS_RENAME, asked)),
    [],
  );

  const rename = {
    ...AGENT_RENAME_TERMS,
    options: renameOptions,
    onRefused: (
      answer: AgentActAnswer | undefined,
      error: Error | null,
      { subjectId }: { readonly subjectId: string },
    ) =>
      failed(RENAME_FAILED, {
        surface: FAILURE_SURFACE.AGENT_RENAME,
        cause: answer ?? error,
        about: { agentId: subjectId },
      }),
  };

  const listedNow = (): readonly AgentSummary[] => collections.agents.toArray;

  const agentDoors: RowDoors<readonly AgentSummary[], typeof ROW_WRITE.AGENT_ARCHIVE.kind> = {
    rows: listedNow,
    send: sendArchive,
  };

  const archiveRows = async (
    agentIds: readonly string[],
    archived: boolean,
    asked: true | undefined,
  ): Promise<readonly ActedResult[]> => {
    const drawn = agentIds.every(
      (agentId) => ROW_WRITE.AGENT_ARCHIVE.read(listedNow(), agentId) !== undefined,
    );

    const pressed = pressRows(
      ROW_WRITE.AGENT_ARCHIVE,
      agentDoors,
      agentIds.map((id) => ({ id, after: { archived } })),
    );

    const words = archiveWords(archived);

    const answers = await Promise.all(
      agentIds.map(
        (agentId): Promise<AgentActAnswer> =>
          sendAct(ROW_WRITE.AGENT_ARCHIVE.kind, { agentId, archived }).catch(agentUnreached),
      ),
    );

    const results = answers.map((answer): ActedResult => {
      if (!("failure" in answer)) return { status: ACTION_RESULT_STATUS.ACCEPTED };
      const notReady = answer.failure === AGENT_CALL_FAILURE.AGENT_NOT_READY;

      return {
        status: ACTION_RESULT_STATUS.REJECTED,
        reason: notReady ? ARCHIVE_NOT_READY : words.refused,
        cause: answer,
      };
    });

    const kept = agentIds.filter((_, at) => results[at]?.status === ACTION_RESULT_STATUS.ACCEPTED);

    if (kept.length === 0) return results;
    const done = archivedManyWords(kept.length, archived);

    const unarchive = () =>
      void archiveManyNow
        .current({ agentIds: kept, archived: !archived })
        .then((undone) => sayRefusals(undone, kept));

    const said =
      asked || !drawn
        ? toastOnlyUndo(done, unarchive)
        : pressed.keep(done, (id) => kept.includes(id));

    const one = kept.length === 1 ? listedNow().find((agent) => agent.id === kept[0]) : undefined;

    if (said !== undefined) {
      const glyph = archived ? GLYPH.ARCHIVE : GLYPH.UNARCHIVE;
      toast(
        one === undefined
          ? { ...said, glyph }
          : {
              ...said,
              glyph,
              words: words.named,
              chip: toastChip(ENTITY_KIND.AGENT, agentName(one)),
            },
      );
    }

    return results;
  };

  const runArchiveOne = useSteadyDoor(({ agentId, archived, asked }: ArchiveAsk) =>
    archiveRows([agentId], archived, asked).then(
      ([result]) =>
        result ?? { status: ACTION_RESULT_STATUS.REJECTED, reason: archiveWords(archived).refused },
    ),
  );

  const runArchiveMany = useSteadyDoor(({ agentIds, archived, asked }: ArchiveManyAsk) =>
    archiveRows(agentIds, archived, asked),
  );

  const archiveAgent = useMemo(() => agentArchiveMutation(runArchiveOne), [runArchiveOne]);
  const archiveAgents = useMemo(() => agentsArchiveMutation(runArchiveMany), [runArchiveMany]);

  const { mutateAsync: archive } = useMutationCalls(archiveAgent);

  const onArchive = (
    agentId: string,
    archived: boolean,
    how: ArchivePress = {},
  ): Promise<ActedResult> => archive({ agentId, archived, ...how });

  const { mutateAsync: archiveMany } = useMutationCalls(archiveAgents);
  const archiveManyNow = useRef(archiveMany);
  archiveManyNow.current = archiveMany;

  const deleteAgent = useMemo(
    () =>
      agentDeleteMutation((agentId) =>
        sendAct(ACT_KIND.AGENTS_DELETE, { agentId }).catch(agentUnreached),
      ),
    [],
  );

  const sayRefusals = (results: readonly ActionResult[], agentIds: readonly string[]) => {
    const at = results.findIndex((result) => result.status !== ACTION_RESULT_STATUS.ACCEPTED);
    const result = results[at];
    const agentId = agentIds[at];

    if (result === undefined || result.status === ACTION_RESULT_STATUS.ACCEPTED) return;
    failed(result.reason, {
      surface: FAILURE_SURFACE.AGENT_ARCHIVE,
      cause: result,
      about: agentId === undefined ? undefined : { agentId },
    });
  };

  const readAgent = useCallback(
    (named: string) => readAgentById(queryClient, named),
    [queryClient],
  );

  const readTranscript = useCallback<TranscriptReader>(
    (params) => queryClient.fetchQuery(agentMessagesQueryOptions(params)),
    [queryClient],
  );

  const answerInbox = useCallback<InboxAnswerer>(
    (params) => sendInboxAnswer(params),
    [sendInboxAnswer],
  );

  const messageInbox = useCallback<InboxMessenger>(
    (params) =>
      sendInboxMessage(params).then((answer) => {
        if (messageLinksIn(params.text).length > 0) {
          void queryClient.invalidateQueries({ queryKey: [QUERY_ROOT.MESSAGE_PREVIEW] });
        }

        return answer;
      }),
    [sendInboxMessage, queryClient],
  );

  const readSkills = useMadePer(
    taskId,
    () =>
      taskId === undefined
        ? undefined
        : keptSkills(() =>
            queryClient.fetchQuery(repositorySkillsQueryOptions({ taskId: taskId })),
          ),
    [queryClient, taskId, repository],
  );

  const steadyStartPrompt = useSteadyDoor(startPrompt);
  const steadyStartFork = useSteadyDoor(startFork);
  const steadyStartBlank = useSteadyDoor(startBlank);
  const steadyContinueAgent = useSteadyDoor(continueAgent);

  const readInboxImage = useCallback<InboxImageReader>(
    (params) => askAct(ACT_KIND.AGENTS_INBOX_ATTACHMENT, params),
    [],
  );

  const control: TaskAgentsControl = useSteadyDoors({
    rows,
    rowNow: rowOf,
    pullRequestNow,
    archivedIds,
    workingIds,
    agentIds,
    heldIds: standing?.map((agent) => agent.id),
    draft,
    onNewDraft,
    onForkDraft,
    onContinueDraft,
    onDropFork,
    onDraftChange,
    onHandDraft,
    onDraftHeld,
    onDiscardDraft,
    startPrompt: steadyStartPrompt,
    startFork: steadyStartFork,
    startBlank: steadyStartBlank,
    onRetryList,
    models: offeredModels?.models,
    modelsFailed: offeredFailed || modelsRead.state === MODELS_READ.FAILED,
    macs: offeredModels === undefined ? undefined : (offeredModels.macs ?? []),
    teammateMacs: offeredModels?.teammateMacs,
    readModels,
    continueAgent: taskId === undefined ? undefined : steadyContinueAgent,
    start: {
      available: taskId !== undefined,
      busy: starting,
      onPress: pressStart,
      pending: pressedHere,
    },
    onStop,
    onRewind,
    onUnsend,
    onClear,
    onMessage,
    onRetry,
    onChoose,
    onSwitchServers,
    onPermissionMode,
    onFace,
    onInstructions,
    onCredentialSource,
    onAnswerApproval,
    onOpenIntegrations: () => latest.current.onOpenIntegrations(),
    me: input.me,
    onOpenApiKeys: (provider) => latest.current.onOpenApiKeys(provider),
    archiving,
    archiveAgent,
    archiveAgents,
    rename,
    onArchive,
    deleteAgent,
    readAgent,
    readTranscript,
    keywords: input.keywords ?? NO_KEYWORDS,
    readSkills,
    answerInbox,
    messageInbox,
    readInboxImage,
  });

  return { control, modelsRead };
}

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
import { type DraftSuggestion, sentOf } from "@repo/features/suggestion-model";
import type { TranscriptReader } from "@repo/features/transcript-copy";
import { ACT_KIND } from "@repo/host/acts";
import type { PortActPayload } from "@repo/host/contract";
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
import { useOfferedModels } from "../account-choices.js";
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
  type KeptDraft,
  type NewAgentPlace,
  useDraftWriter,
  useNewAgentDraft,
} from "../composer-drafts.js";
import type { ShownFailure } from "../failure-report.js";
import { modelsRetryMutation } from "../live-reads.js";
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
  TOAST_ONLY_UNDO,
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
import { type HeldUpdate, heldUpdateOver } from "./refused-send.js";
import { keptSkills } from "./repository-skills.js";
import type { SkillSource } from "./skill-picker.js";
import { useSuggestionSender } from "./suggestion-send.js";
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
  draft: AgentDraft | undefined;
  onNewDraft: () => string;
  onForkDraft: (fork: AgentFork) => string;
  onContinueDraft: (
    sourceId: string,
    words: string,
    attachments: readonly MessageAttachment[],
  ) => string;
  onSuggestDraft: (
    suggestion: DraftSuggestion,
    words: string,
    choice: ModelChoice | undefined,
  ) => string;
  onDropFork: () => void;
  onDraftChange: (
    change: Partial<
      Pick<AgentDraft, "choice" | "disabledServers" | "runsOn" | "permissionMode" | "refused">
    >,
  ) => void;
  onHandDraft: (taskId: string, handed: HandedDraft) => void;
  onTaskStarted: (taskId: string, agent: AgentSummary) => void;
  onDraftHeld: HeldUpdate;
  onDiscardDraft: (draftId: string) => void;
  startPrompt: (
    draftId: string,
    prompt: string,
    choice: ModelChoice | undefined,
    attachments: readonly MessageAttachment[],
    disabledServers?: readonly string[] | undefined,
    runsOn?: AgentRunsOnRequest,
    permissionMode?: AgentPermissionMode,
  ) => Promise<StartFailure | undefined>;
  startBlank: (
    draftId: string,
    choice: ModelChoice | undefined,
    disabledServers: readonly string[] | undefined,
    runsOn: AgentRunsOnRequest | undefined,
    permissionMode: AgentPermissionMode | undefined,
    call: CallWhenStarted,
  ) => Promise<StartFailure | undefined>;
  startFork: (
    draftId: string,
    fork: AgentFork,
    words: string,
    choice: ModelChoice | undefined,
    attachments: readonly MessageAttachment[],
    disabledServers?: readonly string[] | undefined,
    runsOn?: AgentRunsOnRequest,
    permissionMode?: AgentPermissionMode,
  ) => Promise<StartFailure | undefined>;
  startSuggestion: (
    draftId: string,
    suggestion: DraftSuggestion,
    words: string,
    choice: ModelChoice | undefined,
    attachments: readonly MessageAttachment[],
    disabledServers?: readonly string[] | undefined,
    runsOn?: AgentRunsOnRequest,
    permissionMode?: AgentPermissionMode,
  ) => Promise<StartFailure | undefined>;
  continueAgent: AgentContinuer | undefined;
  start: {
    available: boolean;
    busy: boolean;
    onPress: (choice?: ModelChoice) => Promise<StartFailure | undefined>;
    pending?: StartingAgent | undefined;
  };
  onStop: (agentId: string) => Promise<boolean>;
  onRewind: (agentId: string, messageId: string, restoreFiles?: boolean) => Promise<AgentActAnswer>;
  onUnsend: MessageUnsender;
  onClear: (agentId: string) => Promise<boolean>;
  onMessage: MessageSender;
  onRetry: (agentId: string, words: string) => Promise<boolean>;
  onChoose: ChoiceWriter;
  onSwitchServers: ServersWriter;
  onPermissionMode: PermissionModeWriter;
  onFace: (agentId: string, face: ManagerFace) => Promise<AgentActAnswer>;
  onInstructions: (agentId: string, instructions: string) => Promise<AgentActAnswer>;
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

export interface AgentDraft {
  readonly id: string;
  readonly prompt: string;
  readonly attachments: readonly MessageAttachment[];
  readonly choice: ModelChoice | undefined;
  readonly disabledServers?: readonly string[] | undefined;
  readonly fork?: AgentFork | undefined;
  readonly suggestion?: DraftSuggestion | undefined;
  readonly runsOn?: AgentRunsOnRequest | undefined;
  readonly permissionMode?: AgentPermissionMode | undefined;
  readonly refused?: StartFailure | undefined;
}

type DraftChoices = Pick<
  AgentDraft,
  | "id"
  | "choice"
  | "disabledServers"
  | "fork"
  | "suggestion"
  | "runsOn"
  | "permissionMode"
  | "refused"
>;

function taskDraft(
  held: DraftChoices | undefined,
  kept: KeptDraft<NewAgentPlace> | undefined,
): AgentDraft | undefined {
  const id = held?.id ?? kept?.place.draftId;

  if (id === undefined) return undefined;

  return {
    id,
    prompt: kept?.text ?? "",
    attachments: kept?.attachments ?? [],
    choice: held?.choice,
    ...serversOf(held?.disabledServers),
    ...forkOf(held === undefined ? kept?.place.fork : held.fork),
    ...suggestionOf(held === undefined ? kept?.place.suggestion : held.suggestion),
    ...runsOnOf(held?.runsOn),
    ...pickedModeOf(held?.permissionMode),
    ...(held?.refused === undefined ? undefined : { refused: held.refused }),
  };
}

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

function suggestionOf(suggestion: DraftSuggestion | undefined): {
  readonly suggestion?: DraftSuggestion;
} {
  return suggestion === undefined ? {} : { suggestion };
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

const NOTHING_CARRIED: Pick<Draft, "text" | "attachments"> = { text: "", attachments: [] };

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

function choicesOf(draft: AgentDraft): DraftChoices {
  const { id, choice, disabledServers, fork, suggestion, runsOn, permissionMode, refused } = draft;

  return {
    id,
    choice,
    ...serversOf(disabledServers),
    ...forkOf(fork),
    ...suggestionOf(suggestion),
    ...runsOnOf(runsOn),
    ...pickedModeOf(permissionMode),
    ...(refused === undefined ? undefined : { refused }),
  };
}

function holdsNoWords(draft: AgentDraft): boolean {
  return draft.prompt === "" && draft.attachments.length === 0;
}

export function holdsNothing(draft: AgentDraft): boolean {
  return (
    holdsNoWords(draft) &&
    draft.fork === undefined &&
    draft.suggestion === undefined &&
    draft.choice === undefined &&
    draft.disabledServers === undefined &&
    draft.runsOn === undefined &&
    draft.permissionMode === undefined &&
    draft.refused === undefined
  );
}

function closedDraft(on: string, draft: AgentDraft): ClosedDraft | undefined {
  if (holdsNoWords(draft)) return undefined;

  return {
    on,
    choices: choicesOf(draft),
    words: { text: draft.prompt, attachments: draft.attachments },
  };
}

interface DraftDoors {
  readonly taskId: string | undefined;
  readonly draft: AgentDraft | undefined;
  readonly letGo: (draftId: string) => void;
  readonly restore: (closed: ClosedDraft) => void;
}

function holdsWords(draft: AgentDraft, words: ClosedDraft["words"]): boolean {
  return draft.prompt === words.text && draft.attachments.length === words.attachments.length;
}

const DRAFT_CLOSING = {
  words: DRAFT_CLOSED,
  unmasked: () => true,
  act: ({ letGo }, { choices }) => letGo(choices.id),
  undo: ({ restore }, closed) => restore(closed),
  holds: ({ taskId, draft }, { on, choices }) => on === taskId && draft?.id !== choices.id,
  undone: ({ taskId, draft }, { on, choices, words }) =>
    on === taskId && draft?.id === choices.id && holdsWords(draft, words),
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
  const sendSuggestion = useSuggestionSender();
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

  const { mutateAsync: sendInstructions } = useMutationCalls(
    actMutation(ACT_KIND.AGENTS_INSTRUCTIONS),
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
  const offered = useOfferedModels();

  const [modelsRead, setModelsRead] = useState<ModelsRead>({
    state: MODELS_READ.UNREAD,
    generation: 0,
  });

  const modelsGeneration = useRef(0);
  const [drafts, setDrafts] = useState<ReadonlyMap<string, DraftChoices>>(new Map());
  const heldDraft = taskId === undefined ? undefined : drafts.get(taskId);
  const keptDraft = useNewAgentDraft(taskId, heldDraft?.id);
  const writer = useDraftWriter();
  const draft = taskId === undefined ? undefined : taskDraft(heldDraft, keptDraft);

  const [started, setStarted] = useState<{ taskId: string; agent: AgentSummary } | undefined>(
    undefined,
  );

  const pending = useRef<PendingStart | undefined>(undefined);

  const [pressed, setPressed] = useState<{ taskId: string; starting: StartingAgent } | undefined>(
    undefined,
  );

  const continues = useRef(new Map<string, PendingContinue>());
  const toast = useToast();

  const failed = useCallback(
    (words: string, failure: ShownFailure) =>
      toast({
        replayUnmasked: true,
        words,
        tone: STATUS_TONE.DANGER,
        failure,
      }),
    [toast],
  );

  const limitReached = useCallback(
    (words: string) =>
      toast({
        replayUnmasked: true,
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
  const standing = useStanding<AgentPlace>(taskId, input.agentsFollowed ? places : undefined, held);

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
  const { mutateAsync: retryModels } = useMutationCalls(modelsRetryMutation());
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
            retryModels().then(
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
  }, [retryModels, settleModels]);

  useEffect(() => {
    if (modelsLanded === 0) return;

    if (offered.data !== undefined) settleModels(modelsLanded, MODELS_READ.READ);
    else if (offered.isError) settleModels(modelsLanded, MODELS_READ.FAILED);
  }, [modelsLanded, offered.data, offered.isError, settleModels]);

  const askStart = (
    on: string,
    asked: Omit<PortActPayload<typeof ACT_KIND.AGENTS_START>, "taskId">,
  ): Promise<AgentActAnswer> => {
    const where = on === taskId ? { taskId: on } : undefined;

    return sendStart({ ...where, ...asked }).catch(agentUnreached);
  };

  const landed = (on: string, agent: Pick<AgentSummary, "id">) => {
    if (latest.current.taskId !== on) return;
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

  const onNewDraft = (): string => {
    if (draft !== undefined) return draft.id;
    const id = mintKey();

    if (taskId !== undefined) {
      withDraft(taskId, { id, choice: undefined });
    }

    return id;
  };

  const wordsPlace = (
    on: string,
    id: string,
    fork: AgentFork | undefined,
    suggestion?: DraftSuggestion,
  ): NewAgentPlace => ({
    kind: DRAFT_PLACE.NEW_AGENT,
    taskId: on,
    draftId: id,
    ...forkOf(fork),
    ...suggestionOf(suggestion),
  });

  const moveWords = (
    on: string,
    id: string,
    fork: AgentFork | undefined,
    carried: Pick<Draft, "text" | "attachments"> = NOTHING_CARRIED,
    suggestion?: DraftSuggestion,
  ) => {
    const text = [draft?.prompt ?? "", carried.text].filter((each) => each !== "").join("\n\n");
    const attachments = [...(draft?.attachments ?? []), ...carried.attachments];

    if (draft !== undefined) {
      const was = draft.id;
      writer.drop((place) => place.kind === DRAFT_PLACE.NEW_AGENT && place.draftId === was);
    }

    writer.update(wordsPlace(on, id, fork, suggestion), (kept) => ({ ...kept, text, attachments }));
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

  const onSuggestDraft = (
    suggestion: DraftSuggestion,
    words: string,
    choice: ModelChoice | undefined,
  ): string => {
    if (draft?.suggestion?.buttonId === suggestion.buttonId) return draft.id;
    const id = mintKey();

    if (taskId === undefined) return id;
    const brief = { text: words.trim(), attachments: [] };

    if (draft?.suggestion === undefined) {
      moveWords(taskId, id, undefined, brief, suggestion);
    } else {
      onDiscardDraft(draft.id);
      writer.update(wordsPlace(taskId, id, undefined, suggestion), (kept) => ({
        ...kept,
        ...brief,
      }));
    }

    withDraft(taskId, { id, choice, suggestion });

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
    writer.update(wordsPlace(taskId, draft.id, draft.fork, draft.suggestion), next);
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
      ...suggestionOf(draft.suggestion),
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

  const onTaskStarted = (on: string, agent: AgentSummary) => {
    setStarted({ taskId: on, agent });
  };

  const onDraftHeld = heldUpdateOver(writeWords);

  const onDiscardDraft = (draftId: string) => {
    const closed =
      taskId === undefined || draft?.id !== draftId ? undefined : closedDraft(taskId, draft);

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
      const suggestion =
        choices.suggestion === undefined ||
        choices.suggestion.buttonId === standing.suggestion?.buttonId
          ? standing.suggestion
          : undefined;

      const { suggestion: _standing, ...rest } = choicesOf(standing);
      moveWords(on, id, standing.fork, words, suggestion);
      withDraft(on, { ...rest, ...suggestionOf(suggestion), id });
    } else {
      if (standing !== undefined) letGo(standing.id);
      writer.update(wordsPlace(on, id, choices.fork, choices.suggestion), (was) => ({
        ...was,
        ...words,
      }));
      withDraft(on, choices);
    }

    latest.current.onDraftRestored?.(on, id);
  };

  const draftDoors = useRef<DraftDoors>({ taskId, draft, letGo, restore: restoreDraft });
  draftDoors.current = { taskId, draft, letGo, restore: restoreDraft };

  const startPrompt = async (
    draftId: string,
    prompt: string,
    choice: ModelChoice | undefined,
    attachments: readonly MessageAttachment[],
    disabledServers?: readonly string[] | undefined,
    runsOn?: AgentRunsOnRequest,
    permissionMode?: AgentPermissionMode,
  ): Promise<StartFailure | undefined> => {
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
    dropHeld(taskId, draftId);
    writer.drop((place) => place.kind === DRAFT_PLACE.NEW_AGENT && place.draftId === draftId);
    landed(taskId, answer.agent);

    return undefined;
  };

  const startBlank = async (
    draftId: string,
    choice: ModelChoice | undefined,
    disabledServers: readonly string[] | undefined,
    runsOn: AgentRunsOnRequest | undefined,
    permissionMode: AgentPermissionMode | undefined,
    call: CallWhenStarted,
  ): Promise<StartFailure | undefined> => {
    if (taskId === undefined) {
      call(undefined);

      return { reason: FAILURE_REASON.OTHER, text: START_NEEDS_TASK };
    }

    const answer = await askStart(taskId, {
      idempotencyKey: crypto.randomUUID(),
      blank: true,
      ...serversOf(disabledServers),
      ...(choice === undefined ? undefined : choiceRequest(choice)),
      ...runsOnOf(runsOn),
      ...pickedModeOf(permissionMode),
    });

    if ("failure" in answer) {
      call(undefined);

      return { ...startRefusalNote(answer, taskId), cause: answer };
    }

    dropHeld(taskId, draftId);
    writer.drop((place) => place.kind === DRAFT_PLACE.NEW_AGENT && place.draftId === draftId);
    landed(taskId, answer.agent);
    call({ agentId: answer.agent.id, taskId });

    return undefined;
  };

  const startFork = async (
    draftId: string,
    fork: AgentFork,
    words: string,
    choice: ModelChoice | undefined,
    attachments: readonly MessageAttachment[],
    disabledServers?: readonly string[] | undefined,
    runsOn?: AgentRunsOnRequest,
    permissionMode?: AgentPermissionMode,
  ): Promise<StartFailure | undefined> => {
    if (taskId === undefined) return { reason: FAILURE_REASON.OTHER, text: START_NEEDS_TASK };

    const asked = forkStart({
      draftId,
      fork,
      words,
      attachments,
      choice,
      disabledServers,
      runsOn,
      permissionMode,
    });

    const answer = await askStart(taskId, asked);

    if ("failure" in answer) return startRefusalOf(answer, taskId, attachments);
    dropHeld(taskId, draftId);
    writer.drop((kept) => kept.kind === DRAFT_PLACE.NEW_AGENT && kept.draftId === draftId);
    landed(taskId, answer.agent);

    return undefined;
  };

  const startSuggestion = async (
    draftId: string,
    suggestion: DraftSuggestion,
    words: string,
    choice: ModelChoice | undefined,
    attachments: readonly MessageAttachment[],
    disabledServers?: readonly string[] | undefined,
    runsOn?: AgentRunsOnRequest,
    permissionMode?: AgentPermissionMode,
  ): Promise<StartFailure | undefined> => {
    if (taskId === undefined) return { reason: FAILURE_REASON.OTHER, text: START_NEEDS_TASK };

    const result = await sendSuggestion(
      {
        agentId: suggestion.agentId,
        buttonId: suggestion.buttonId,
        sent: sentOf(
          suggestion,
          words,
          attachments,
          choice,
          disabledServers,
          runsOn,
          permissionMode,
        ),
      },
      true,
      taskId,
    );

    if ("failure" in result) return result.failure;
    dropHeld(taskId, draftId);
    writer.drop((kept) => kept.kind === DRAFT_PLACE.NEW_AGENT && kept.draftId === draftId);
    landed(taskId, { id: result.reached });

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
        replayUnmasked: true,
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
    (agentId: string, messageId: string, restoreFiles = false): Promise<AgentActAnswer> =>
      sendRewind({
        agentId,
        messageId,
        ...(restoreFiles ? { restoreFiles: true } : undefined),
      }).catch(agentUnreached),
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
      sendInstructions({ agentId, instructions }).catch(agentUnreached),
    [sendInstructions],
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
        ? toastOnlyUndo(TOAST_ONLY_UNDO.AGENT_ARCHIVE, done, unarchive)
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
  const steadyStartSuggestion = useSteadyDoor(startSuggestion);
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
    onSuggestDraft,
    onDropFork,
    onDraftChange,
    onHandDraft,
    onTaskStarted,
    onDraftHeld,
    onDiscardDraft,
    startPrompt: steadyStartPrompt,
    startFork: steadyStartFork,
    startBlank: steadyStartBlank,
    startSuggestion: steadyStartSuggestion,
    onRetryList,
    models: offered.data?.models,
    modelsFailed: offered.isError || modelsRead.state === MODELS_READ.FAILED,
    macs: offered.data === undefined ? undefined : (offered.data.macs ?? []),
    teammateMacs: offered.data?.teammateMacs,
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

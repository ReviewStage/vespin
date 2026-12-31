import { BOOT_PHASE } from "@repo/features/agent-boot";
import {
  AGENT_CALL_FAILURE,
  type AgentAgentAnswer,
  type AgentStartParams,
  agentStartParamsSchema,
} from "@repo/features/agent-view";
import { AGENT_BRIEF, AGENT_KIND, type AgentSummary } from "@repo/features/agent-wire";
import type { InboxReader } from "@repo/features/inbox-writes";
import { WRITE_UNTAKEN, writeUntakenOf } from "@repo/features/keyed-write";
import type { ManagerCreateRequest } from "@repo/features/manager-wire";
import type { EntityPool, FieldChange, QueuedWrite, WriteDeclaration } from "@repo/sync";
import { Effect } from "effect";
import { isChosenId } from "./message-writes.js";
import { AGENT, PLAN } from "./task-list-collections.js";
import type { AgentRow } from "./task-list-rows.js";
import { TASK_RECORD } from "./task-record-kept.js";

type ListedAgentHome = AgentSummary & {
  readonly workspaceId?: string | undefined;
  readonly repository?: string | null | undefined;
};

export interface AgentStartDependencies {
  readonly agentListed: (agentId: string) => ListedAgentHome | undefined;
  readonly pool: EntityPool;
  readonly reader: () => InboxReader | undefined;
  readonly now: () => number;
}

type AgentWrite<Input> = WriteDeclaration<AgentRow, FieldChange<AgentRow>, Input, AgentAgentAnswer>;

interface Minted {
  readonly id?: string | undefined;
  readonly idempotencyKey: string;
}

function mintedId({ id, idempotencyKey }: Minted): string | undefined {
  return id ?? (isChosenId(idempotencyKey) ? idempotencyKey : undefined);
}

function withMintedId<Request extends Minted>(request: Request): Request {
  const id = mintedId(request);

  return id === undefined ? request : { ...request, id };
}

type StartingFields = Pick<
  AgentRow,
  "id" | "taskId" | "workspaceId" | "repository" | "model" | "effort" | "title" | "brief"
> &
  Partial<AgentRow>;

function startingRow(
  fields: StartingFields,
  starter: InboxReader | undefined,
  now: number,
): AgentRow {
  return {
    contextWindow: null,
    starterId: starter?.userId ?? "",
    starterName: starter?.name ?? null,
    automationId: null,
    automationName: null,
    archivedAt: null,
    archivedBy: null,
    archiverName: null,
    disabledServers: null,
    published: null,
    startedFrom: null,
    source: null,
    fromMessage: null,
    originRun: null,
    pinnedAt: null,
    pinPosition: null,
    createdAt: now,
    turnId: null,
    turnStatus: null,
    cancelRequested: null,
    queuedAt: null,
    startedAt: null,
    settledAt: null,
    turnSessionEnded: null,
    awaitingLineAt: null,
    bootPhase: BOOT_PHASE.STARTING,
    pending: true,
    ...fields,
  };
}

function landedRow({ pending: _pending, ...row }: AgentRow, agent: AgentSummary): AgentRow {
  return {
    ...row,
    model: agent.model,
    effort: agent.effort,
    title: agent.title,
    personalName: agent.personalName ?? null,
    createdAt: agent.createdAt,
  };
}

function startWrite<Input extends Minted>(
  rowOf: (input: Input) => AgentRow | undefined,
  send: (input: Input) => Effect.Effect<AgentAgentAnswer>,
  queue?: QueuedWrite<Input, AgentAgentAnswer>,
): AgentWrite<Input> {
  return {
    kind: AGENT,
    keys: (input) => {
      const id = mintedId(input);

      return id === undefined ? [] : [id];
    },
    change: (input) => {
      const row = rowOf(input);

      return row === undefined ? () => ({}) : { made: row };
    },
    send: (input) =>
      Effect.map(send(withMintedId(input)), (answered) => {
        if (!("agent" in answered)) {
          return writeUntakenOf(answered.cause) === WRITE_UNTAKEN.UNANSWERED
            ? { refused: answered, unanswered: true as const }
            : { refused: answered };
        }

        const { agent, txid } = answered;
        const row = rowOf(input);

        if (row === undefined) return { answer: answered, txid };

        if (agent.id !== row.id) return { answer: answered, txid, settled: true as const };
        const landed = { made: landedRow(row, agent) };

        return { answer: answered, txid, standsAs: landed, taken: landed };
      }),
    ...(queue === undefined ? undefined : { queue }),
  };
}

export function agentStarted(
  { agentListed, pool, reader, now }: AgentStartDependencies,
  name: string,
  send: (start: AgentStartParams) => Effect.Effect<AgentAgentAnswer>,
): AgentWrite<AgentStartParams> {
  return startWrite(
    (start) => {
      const id = mintedId(start);
      const source = start.from === undefined ? undefined : agentListed(start.from.agentId);
      const taskId = start.taskId ?? source?.taskId ?? null;

      const task =
        taskId === null ? undefined : (pool.row(PLAN, taskId) ?? pool.row(TASK_RECORD, taskId));

      const workspaceId = task?.workspaceId ?? source?.workspaceId;

      if (id === undefined || workspaceId === undefined) return undefined;

      return startingRow(
        {
          id,
          taskId,
          workspaceId,
          repository: source?.repository ?? task?.repository ?? null,
          model: start.model ?? source?.model ?? "",
          effort: start.effort ?? source?.effort ?? "",
          contextWindow: start.contextWindow ?? null,
          title: start.title ?? null,
          brief: start.blank === true ? AGENT_BRIEF.BLANK : AGENT_BRIEF.PROMPT,
          disabledServers: start.disabledServers ?? null,
          ...(start.permissionMode === undefined
            ? undefined
            : { permissionMode: start.permissionMode }),
        },
        reader(),
        now(),
      );
    },
    send,
    {
      name,
      input: agentStartParamsSchema,
      queued: () => ({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
      holds: () => true,
    },
  );
}

export function managerCreated(
  { reader, now }: Pick<AgentStartDependencies, "reader" | "now">,
  send: (request: ManagerCreateRequest) => Effect.Effect<AgentAgentAnswer>,
): AgentWrite<ManagerCreateRequest> {
  return startWrite((request) => {
    const id = mintedId(request);

    return id === undefined
      ? undefined
      : startingRow(
          {
            id,
            taskId: null,
            workspaceId: request.workspaceId,
            repository: null,
            model: request.model,
            effort: request.effort,
            title: request.name,
            kind: AGENT_KIND.MANAGER,
            brief: AGENT_BRIEF.BLANK,
            ...(request.personalName ? { personalName: request.personalName } : undefined),
            ...(request.face === undefined ? undefined : { face: request.face }),
            ...(request.privateTo === undefined ? undefined : { isPrivate: true }),
          },
          reader(),
          now(),
        );
  }, send);
}

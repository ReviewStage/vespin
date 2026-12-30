import type { FromMessage, ListedAgent, OriginRun } from "./agent-wire.js";
import type { ManagerChatLiveMessage } from "./manager-chat-live.js";
import type { TaskSummary } from "./task-wire.js";

export const ORIGIN_WORDS = {
  TITLE: "Origin",
  CREATED: "Created",
  FROM_LABEL: "From",
  OPEN_MESSAGE: "Open the message",
  FROM: "from",
  VIA: "via",
  WROTE_TO: "wrote to",
  STARTED: "started",
  IN: "in",
  OPENED: "opened this pull request",
  CHAT_WITH: "Chat with",
  THREAD_WITH: "Thread with",
} as const;

export type OriginAgent = Pick<
  ListedAgent,
  | "id"
  | "taskId"
  | "createdAt"
  | "startedByAgentId"
  | "startedBy"
  | "automationId"
  | "automationName"
  | "fromMessage"
  | "originRun"
>;

export const ORIGIN_ROOT = {
  MESSAGE: "message",
  AUTOMATION: "automation",
  PERSON: "person",
} as const;

export type OriginRoot =
  | { readonly kind: typeof ORIGIN_ROOT.MESSAGE; readonly from: FromMessage }
  | {
      readonly kind: typeof ORIGIN_ROOT.AUTOMATION;
      readonly automationId: string;
      readonly name: string | undefined;
      readonly started: string;
      readonly at: number;
    }
  | {
      readonly kind: typeof ORIGIN_ROOT.PERSON;
      readonly userId: string;
      readonly name: string;
      readonly started: string;
      readonly at: number;
    };

interface OriginStart {
  readonly by: string;
  readonly agentId: string;
  readonly taskId: string | undefined;
  readonly at: number;
}

export interface OriginTrail {
  readonly root: OriginRoot | undefined;
  readonly starts: readonly OriginStart[];
  readonly via: string | undefined;
  readonly opener: string;
  readonly openerTaskId?: string | undefined;
  readonly missing: string | undefined;
}

export type OriginTask = Pick<
  TaskSummary,
  "id" | "createdAt" | "origin" | "fromMessage" | "originRun"
>;

interface OriginChain {
  readonly chain: readonly OriginAgent[];
  readonly missing: string | undefined;
}

function chainOf(
  leaf: OriginAgent,
  rowOf: (agentId: string) => OriginAgent | undefined,
): OriginChain {
  const chain: OriginAgent[] = [leaf];
  const seen = new Set([leaf.id]);
  let parentId = leaf.startedByAgentId;

  while (parentId !== undefined && !seen.has(parentId)) {
    const parent = rowOf(parentId);

    if (parent === undefined) return { chain, missing: parentId };
    const run = chain[0]?.originRun;
    chain.unshift(parent);
    seen.add(parent.id);

    if (run !== undefined && parent.originRun?.runId !== run.runId) break;
    parentId = parent.startedByAgentId;
  }

  return { chain, missing: undefined };
}

function runRootOf(run: OriginRun, started: string): OriginRoot {
  return {
    kind: ORIGIN_ROOT.AUTOMATION,
    automationId: run.automationId,
    name: run.name,
    started,
    at: run.firedAt,
  };
}

function rootOf(top: OriginAgent, chain: readonly OriginAgent[]): OriginRoot | undefined {
  const caused = chain.findLast(
    ({ originRun, fromMessage }) => originRun !== undefined || fromMessage !== undefined,
  );

  if (caused?.originRun !== undefined) return runRootOf(caused.originRun, top.id);

  const asked = chain.find((agent) => agent.fromMessage !== undefined)?.fromMessage;

  if (asked !== undefined) return { kind: ORIGIN_ROOT.MESSAGE, from: asked };

  if (top.automationId !== undefined) {
    return {
      kind: ORIGIN_ROOT.AUTOMATION,
      automationId: top.automationId,
      name: top.automationName,
      started: top.id,
      at: top.createdAt,
    };
  }

  if (top.startedBy === undefined) return undefined;

  return {
    kind: ORIGIN_ROOT.PERSON,
    userId: top.startedBy.userId,
    name: top.startedBy.name,
    started: top.id,
    at: top.createdAt,
  };
}

export function originTrailOf(
  leaf: OriginAgent,
  rowOf: (agentId: string) => OriginAgent | undefined,
): OriginTrail {
  const { chain, missing } = chainOf(leaf, rowOf);
  const top = chain[0] ?? leaf;

  const starts = chain.slice(1).map(
    (agent, at): OriginStart => ({
      by: chain[at]?.id ?? top.id,
      agentId: agent.id,
      taskId: agent.taskId ?? undefined,
      at: agent.createdAt,
    }),
  );

  return {
    root: missing === undefined ? rootOf(top, chain) : undefined,
    starts:
      missing === undefined
        ? starts
        : [
            { by: missing, agentId: top.id, taskId: top.taskId ?? undefined, at: top.createdAt },
            ...starts,
          ],
    via: leaf.startedByAgentId,
    opener: leaf.id,
    missing,
  };
}

function taskRootOf(task: OriginTask, creatorId: string): OriginRoot | undefined {
  if (task.fromMessage !== undefined) {
    return { kind: ORIGIN_ROOT.MESSAGE, from: task.fromMessage };
  }

  return task.originRun === undefined ? undefined : runRootOf(task.originRun, creatorId);
}

export function taskOriginTrailOf(
  task: OriginTask,
  rowOf: (agentId: string) => OriginAgent | undefined,
): OriginTrail | undefined {
  const creatorId = task.origin?.agentId ?? task.fromMessage?.agentId;

  if (creatorId === undefined) return undefined;
  const leaf = rowOf(creatorId);

  if (leaf === undefined) {
    return {
      root: taskRootOf(task, creatorId),
      starts: [],
      via: creatorId,
      opener: creatorId,
      missing: creatorId,
    };
  }

  const walked = originTrailOf(leaf, rowOf);

  const sameMessage =
    task.fromMessage !== undefined &&
    walked.root?.kind === ORIGIN_ROOT.MESSAGE &&
    walked.root.from.agentId === task.fromMessage.agentId &&
    walked.root.from.chatId === task.fromMessage.chatId;

  const sameRun = task.originRun !== undefined && leaf.originRun?.runId === task.originRun.runId;

  const root = sameRun ? walked.root : (taskRootOf(task, leaf.id) ?? walked.root);

  const otherCause =
    task.fromMessage === undefined
      ? task.originRun !== undefined && !sameRun
      : walked.root?.kind === ORIGIN_ROOT.MESSAGE && !sameMessage;

  const starts = otherCause ? [] : walked.starts;

  const openerTaskId =
    leaf.taskId !== null && leaf.taskId !== task.id && starts.length === 0
      ? leaf.taskId
      : undefined;

  return {
    ...walked,
    root,
    starts,
    via: leaf.id,
    ...(openerTaskId === undefined ? undefined : { openerTaskId }),
  };
}

export interface OriginLineStep {
  readonly agentId: string;
  readonly taskId: string | undefined;
}

function firstSteps(trail: OriginTrail): readonly OriginLineStep[] {
  const { root, starts } = trail;
  const started = starts.map(({ agentId, taskId }): OriginLineStep => ({ agentId, taskId }));

  if (root?.kind === ORIGIN_ROOT.MESSAGE) return started;

  if (root !== undefined) return [{ agentId: root.started, taskId: undefined }, ...started];
  const first = starts[0];

  return first === undefined ? [] : [{ agentId: first.by, taskId: undefined }, ...started];
}

export function originLineOf(trail: OriginTrail): readonly OriginLineStep[] {
  const steps = firstSteps(trail);

  if (steps.length === 0) return [{ agentId: trail.opener, taskId: trail.openerTaskId }];

  return steps.map((step) =>
    step.agentId === trail.opener && step.taskId === undefined
      ? { agentId: step.agentId, taskId: trail.openerTaskId }
      : step,
  );
}

export interface SlackOrigin {
  readonly fromSlack: boolean;
  readonly href: string | undefined;
}

export function slackOriginOf(
  from: Pick<FromMessage, "slackAuthor">,
  message:
    | Pick<ManagerChatLiveMessage, "slackWritten" | "slackMessageUrl" | "slackThreadUrl">
    | undefined,
): SlackOrigin {
  const href = message?.slackMessageUrl ?? message?.slackThreadUrl;

  const fromSlack =
    from.slackAuthor !== undefined || message?.slackWritten === true || href !== undefined;

  return { fromSlack, href };
}

export interface TaskRequester {
  readonly name: string;
  readonly userId?: string | undefined;
  readonly slack?: boolean | undefined;
}

export function taskRequesterOf(
  task: Pick<TaskSummary, "createdBy" | "ownerId" | "fromMessage">,
  nameOf: (userId: string) => string | undefined,
): TaskRequester | undefined {
  const { fromMessage, ownerId, createdBy } = task;

  if (fromMessage?.slackAuthor !== undefined) {
    return { name: fromMessage.slackAuthor.name, slack: true };
  }

  const requesterId = fromMessage?.requesterUserId;

  if (requesterId !== undefined) {
    const name =
      nameOf(requesterId) ?? (createdBy?.userId === requesterId ? createdBy.name : undefined);

    return name === undefined ? undefined : { name, userId: requesterId };
  }

  if (ownerId !== undefined) {
    const name = nameOf(ownerId);

    if (name !== undefined) return { name, userId: ownerId };
  }

  if (createdBy !== undefined) {
    return { name: nameOf(createdBy.userId) ?? createdBy.name, userId: createdBy.userId };
  }

  return undefined;
}

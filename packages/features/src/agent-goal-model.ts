import { MESSAGE_ROLE } from "@repo/wire";
import {
  GOAL_ASK,
  GOAL_EVENT,
  type GoalAsk,
  type GoalNotice,
  goalAskOf,
} from "@repo/wire/ui-messages";
import { AGENT_PART, agentPart, agentParts, arrivedParts, placedMessages } from "./agent-parts.js";
import { runtimeModelRule } from "./agent-runtime-models.js";
import {
  AGENT_RUNTIME,
  AGENT_SENDER,
  type AgentRuntime,
  type AgentTranscriptMessage,
} from "./agent-wire.js";
import { GOAL_REACH, type GoalReach, HARNESS_SPEC } from "./harness-spec.js";
import { leadingCommand, SLASH_COMMAND } from "./slash-command.js";
import { opensTurn } from "./voice-call-lines.js";

export const AGENT_GOAL_STATE = {
  ACTIVE: "active",
  PAUSED: "paused",
  MET: "met",
  IMPOSSIBLE: "impossible",
  BUDGET_LIMITED: "budget_limited",
} as const;

type AgentGoalState = (typeof AGENT_GOAL_STATE)[keyof typeof AGENT_GOAL_STATE];

export function goalReachOf(runtime: AgentRuntime | undefined): GoalReach {
  if (runtime === undefined) return GOAL_REACH.SETS;

  return runtime === AGENT_RUNTIME.RETIRED ? GOAL_REACH.NONE : HARNESS_SPEC[runtime].goal;
}

export function runsGoal(runtime: AgentRuntime | undefined): boolean {
  return goalReachOf(runtime) !== GOAL_REACH.NONE;
}

export function goalRefusalWords(
  runtime: AgentRuntime | undefined,
  text: string,
): string | undefined {
  if (runsGoal(runtime) || leadingCommand(text)?.name !== SLASH_COMMAND.GOAL) return undefined;

  return `${runtimeModelRule(runtime).name} agents don't run goals.`;
}

export interface AgentGoal {
  readonly condition: string;
  readonly state: AgentGoalState;
  readonly setAt: number | undefined;
  readonly turns: number;
  readonly tokens: number | null;
  readonly tokenBudget: number | null;
  readonly reason: string | null;
  readonly ended?: true;
}

export const GOAL_ASK_WAIT_MS = 30_000;

interface GoalAsked {
  readonly ask: GoalAsk;
  readonly sentAt: number | undefined;
}

export function goalSettled(goal: AgentGoal): boolean {
  return (
    goal.state === AGENT_GOAL_STATE.MET ||
    goal.state === AGENT_GOAL_STATE.IMPOSSIBLE ||
    goal.state === AGENT_GOAL_STATE.BUDGET_LIMITED
  );
}

function settledState(event: GoalNotice["event"]): AgentGoalState | undefined {
  switch (event) {
    case GOAL_EVENT.MET:
      return AGENT_GOAL_STATE.MET;
    case GOAL_EVENT.IMPOSSIBLE:
      return AGENT_GOAL_STATE.IMPOSSIBLE;
    case GOAL_EVENT.BUDGET_LIMITED:
      return AGENT_GOAL_STATE.BUDGET_LIMITED;
    default:
      return undefined;
  }
}

const FEEDBACK_SPLIT = "]: ";

function ofGoal(notice: GoalNotice, condition: string): GoalNotice | undefined {
  if (notice.condition === condition) return notice;

  if (notice.event !== GOAL_EVENT.NOT_MET || notice.reason === null) return undefined;
  const said = `${notice.condition}${FEEDBACK_SPLIT}${notice.reason}`;
  const head = `${condition}${FEEDBACK_SPLIT}`;

  return said.startsWith(head)
    ? { ...notice, condition, reason: said.slice(head.length) }
    : undefined;
}

function developersLine(message: AgentTranscriptMessage): boolean {
  const kind = message.sentBy?.kind;

  return kind === undefined || kind === AGENT_SENDER.MEMBER || kind === AGENT_SENDER.FORMER;
}

export function goalConditions(messages: readonly AgentTranscriptMessage[]): ReadonlySet<string> {
  const conditions = new Set<string>();

  for (const message of messages) {
    for (const part of agentParts(message)) {
      if (part.kind === AGENT_PART.GOAL && part.notice.event !== GOAL_EVENT.NOT_MET) {
        conditions.add(part.notice.condition);
      }
    }
  }

  return conditions;
}

function goalVerdict(notice: GoalNotice, conditions: ReadonlySet<string>): GoalNotice | undefined {
  for (const condition of conditions) {
    const own = ofGoal(notice, condition);

    if (own !== undefined) return own;
  }

  return undefined;
}

const GOAL_NOTICE_WORDS = {
  [GOAL_EVENT.SET]: "Goal set.",
  [GOAL_EVENT.NOT_MET]: "Goal not met yet",
  [GOAL_EVENT.MET]: "Goal met",
  [GOAL_EVENT.IMPOSSIBLE]: "Goal blocked",
  [GOAL_EVENT.PAUSED]: "Goal paused. The agent stops after this turn.",
  [GOAL_EVENT.RESUMED]: "Goal resumed",
  [GOAL_EVENT.BUDGET_LIMITED]: "Goal stopped at its token budget",
  [GOAL_EVENT.CLEARED]: "Goal cleared",
} as const satisfies Record<GoalNotice["event"], string>;

const GOAL_TRAILS: ReadonlySet<GoalNotice["event"]> = new Set([
  GOAL_EVENT.MET,
  GOAL_EVENT.PAUSED,
  GOAL_EVENT.RESUMED,
  GOAL_EVENT.CLEARED,
]);

export const GOAL_NOTICE_LOOK = {
  TRAIL: "trail",
  CARD: "card",
} as const;

export type GoalNoticeShown =
  | {
      readonly look: typeof GOAL_NOTICE_LOOK.TRAIL;
      readonly event: GoalNotice["event"];
      readonly words: string;
    }
  | {
      readonly look: typeof GOAL_NOTICE_LOOK.CARD;
      readonly event: GoalNotice["event"];
      readonly words: string;
      readonly reason: string | null;
      readonly turn: string | undefined;
    };

export function goalNoticeShown(
  stored: GoalNotice,
  conditions: ReadonlySet<string>,
): GoalNoticeShown | undefined {
  const notice = stored.event === GOAL_EVENT.NOT_MET ? goalVerdict(stored, conditions) : stored;

  if (notice === undefined || notice.event === GOAL_EVENT.SET) return undefined;
  const words = GOAL_NOTICE_WORDS[notice.event];

  if (GOAL_TRAILS.has(notice.event)) {
    return { look: GOAL_NOTICE_LOOK.TRAIL, event: notice.event, words };
  }

  return {
    look: GOAL_NOTICE_LOOK.CARD,
    event: notice.event,
    words,
    reason: notice.reason,
    turn: notice.turns === null ? undefined : `Turn ${notice.turns}`,
  };
}

function moved(
  goal: AgentGoal | undefined,
  notice: GoalNotice,
  message: AgentTranscriptMessage,
): AgentGoal | undefined {
  const counted = {
    ...(notice.tokens === null ? undefined : { tokens: notice.tokens }),
    ...(notice.tokenBudget === null ? undefined : { tokenBudget: notice.tokenBudget }),
  };

  if (notice.event === GOAL_EVENT.SET) {
    return {
      condition: notice.condition,
      state: AGENT_GOAL_STATE.ACTIVE,
      setAt: message.startedAt ?? message.sentAt,
      turns: notice.turns ?? 1,
      tokens: null,
      tokenBudget: null,
      reason: null,
      ...counted,
    };
  }

  if (goal === undefined) return goal;

  if (notice.event === GOAL_EVENT.CLEARED) return undefined;
  const own = ofGoal(notice, goal.condition);

  if (own === undefined) return goal;

  const at = { ...goal, ...counted, turns: own.turns ?? goal.turns };

  switch (own.event) {
    case GOAL_EVENT.NOT_MET:
      return { ...at, turns: own.turns ?? goal.turns + 1, reason: own.reason };
    case GOAL_EVENT.PAUSED:
      return { ...at, state: AGENT_GOAL_STATE.PAUSED };
    case GOAL_EVENT.RESUMED:
      return { ...at, state: AGENT_GOAL_STATE.ACTIVE };
    default:
      return {
        ...at,
        state: settledState(own.event) ?? goal.state,
        reason: own.reason ?? goal.reason,
      };
  }
}

function takenUp(notice: GoalNotice, message: AgentTranscriptMessage): AgentGoal | undefined {
  if (notice.event === GOAL_EVENT.CLEARED || notice.event === GOAL_EVENT.NOT_MET) return undefined;

  const standing: AgentGoal = {
    condition: notice.condition,
    state: AGENT_GOAL_STATE.ACTIVE,
    setAt: undefined,
    turns: 0,
    tokens: null,
    tokenBudget: null,
    reason: null,
  };

  return moved(standing, notice, message);
}

function lineText(message: AgentTranscriptMessage): string {
  return message.parts
    .flatMap((stored) => {
      const part = agentPart(stored);

      return part.kind === AGENT_PART.TEXT ? [part.text] : [];
    })
    .join("\n");
}

const lineAsks = new WeakMap<AgentTranscriptMessage, GoalAsk | null>();

function lineAsk(message: AgentTranscriptMessage): GoalAsk | undefined {
  const held = lineAsks.get(message);

  if (held !== undefined) return held ?? undefined;
  const ask = goalAskOf(lineText(message));

  lineAsks.set(message, ask ?? null);

  return ask;
}

const EVERY_CONTROL: ReadonlySet<GoalAsk["kind"]> = new Set([
  GOAL_ASK.PAUSE,
  GOAL_ASK.RESUME,
  GOAL_ASK.CLEAR,
]);

const CONTROLS: Record<GoalReach, ReadonlySet<GoalAsk["kind"]>> = {
  [GOAL_REACH.NONE]: EVERY_CONTROL,
  [GOAL_REACH.SETS]: new Set([GOAL_ASK.CLEAR]),
  [GOAL_REACH.PAUSES]: EVERY_CONTROL,
};

function controlAsk(ask: GoalAsk | undefined, reach: GoalReach): boolean {
  return ask !== undefined && CONTROLS[reach].has(ask.kind);
}

export function goalControlWords(text: string, reach: GoalReach = GOAL_REACH.PAUSES): boolean {
  return controlAsk(goalAskOf(text), reach);
}

function goalControlLine(
  message: AgentTranscriptMessage,
  reach: GoalReach,
  starterId: string | undefined,
): boolean {
  const sender = message.sentBy?.userId;

  return (
    message.role === MESSAGE_ROLE.USER &&
    developersLine(message) &&
    (reach !== GOAL_REACH.PAUSES ||
      sender === undefined ||
      starterId === undefined ||
      sender === starterId) &&
    controlAsk(lineAsk(message), reach)
  );
}

const CONTROL_MOVES: Partial<Record<GoalAsk["kind"], GoalNotice["event"]>> = {
  [GOAL_ASK.PAUSE]: GOAL_EVENT.PAUSED,
  [GOAL_ASK.RESUME]: GOAL_EVENT.RESUMED,
  [GOAL_ASK.CLEAR]: GOAL_EVENT.CLEARED,
};

export function goalControlLines(
  messages: readonly AgentTranscriptMessage[],
  reach: GoalReach = GOAL_REACH.PAUSES,
  starterId?: string,
): ReadonlySet<string> {
  const ids = new Set<string>();
  const byId = new Map(messages.map((message) => [message.id, message]));

  for (const [at, message] of messages.entries()) {
    if (message.role !== MESSAGE_ROLE.USER) continue;
    const ask = lineAsk(message);
    const move = ask === undefined ? undefined : CONTROL_MOVES[ask.kind];

    const bare = message.parts.every((part) => agentPart(part).kind === AGENT_PART.TEXT);

    if (move === undefined || !bare || !goalControlLine(message, reach, starterId)) continue;
    const journal = message.arrivedIn?.journalId;
    const turn = journal === undefined ? messages[at + 1] : byId.get(journal);

    const answered =
      turn?.role === MESSAGE_ROLE.ASSISTANT &&
      agentParts(turn).some((part) => part.kind === AGENT_PART.GOAL && part.notice.event === move);

    if (answered) ids.add(message.id);
  }

  return ids;
}

function askTaken(ask: GoalAsk, reach: GoalReach): boolean {
  return ask.kind === GOAL_ASK.SET || ask.kind === GOAL_ASK.NONE || CONTROLS[reach].has(ask.kind);
}

function goalAsked(goal: AgentGoal | undefined, asked: GoalAsked): AgentGoal | undefined {
  const { ask } = asked;

  switch (ask.kind) {
    case GOAL_ASK.SET:
      return {
        condition: ask.objective,
        state: AGENT_GOAL_STATE.ACTIVE,
        setAt: asked.sentAt,
        turns: 1,
        tokens: null,
        tokenBudget: null,
        reason: null,
      };
    case GOAL_ASK.PAUSE:
      return goal?.state === AGENT_GOAL_STATE.ACTIVE
        ? { ...goal, state: AGENT_GOAL_STATE.PAUSED }
        : goal;
    case GOAL_ASK.RESUME:
      return goal?.state === AGENT_GOAL_STATE.PAUSED
        ? { ...goal, state: AGENT_GOAL_STATE.ACTIVE }
        : goal;
    case GOAL_ASK.CLEAR:
      return undefined;
    case GOAL_ASK.NONE:
      return goal;
  }
}

export interface GoalRead {
  readonly goal: AgentGoal | undefined;
  readonly asked: GoalAsked | undefined;
}

const goalReads = new WeakMap<
  readonly AgentTranscriptMessage[],
  Map<boolean, Map<GoalReach, GoalRead>>
>();

function goalReadOf(
  messages: readonly AgentTranscriptMessage[],
  older: boolean,
  reach: GoalReach,
): GoalRead {
  let goal: AgentGoal | undefined;
  let asked: GoalAsked | undefined;

  const seen = (line: AgentTranscriptMessage) => {
    if (!developersLine(line)) return;
    const ask = lineAsk(line);

    if (goal !== undefined && goalSettled(goal) && !controlAsk(ask, reach)) goal = undefined;

    if (ask !== undefined && ask.kind !== GOAL_ASK.NONE && askTaken(ask, reach)) {
      asked = { ask, sentAt: line.sentAt };
    }
  };

  for (const { message, arrived } of placedMessages(messages)) {
    if (message.role === MESSAGE_ROLE.USER) {
      if (reach === GOAL_REACH.SETS && goal !== undefined && opensTurn(message)) {
        goal = { ...goal, ended: true };
      }

      seen(message);
      continue;
    }

    for (const part of arrivedParts(message, arrived)) {
      if (part.kind === AGENT_PART.ARRIVED) seen(part.line);

      if (part.kind === AGENT_PART.SESSION_CLEARED) {
        goal = undefined;
        asked = undefined;
      }

      if (part.kind !== AGENT_PART.GOAL) continue;
      const notice = part.notice;

      if (
        notice.event === GOAL_EVENT.NOT_MET &&
        (goal === undefined || ofGoal(notice, goal.condition) === undefined)
      ) {
        continue;
      }

      asked = undefined;
      goal =
        goal === undefined && older && notice.event !== GOAL_EVENT.SET
          ? takenUp(notice, message)
          : moved(goal, notice, message);
    }
  }

  return { goal, asked };
}

export function readGoal(
  messages: readonly AgentTranscriptMessage[],
  older = false,
  reach: GoalReach = GOAL_REACH.PAUSES,
): GoalRead {
  const ofOlder = goalReads.get(messages) ?? new Map<boolean, Map<GoalReach, GoalRead>>();
  const ofReach = ofOlder.get(older) ?? new Map<GoalReach, GoalRead>();
  const held = ofReach.get(reach);

  if (held !== undefined) return held;
  const read = goalReadOf(messages, older, reach);

  ofReach.set(reach, read);
  ofOlder.set(older, ofReach);
  goalReads.set(messages, ofOlder);

  return read;
}

export function goalRuns(
  messages: readonly AgentTranscriptMessage[],
  older: boolean,
  runtime: AgentRuntime | undefined,
): boolean {
  const { goal } = readGoal(messages, older, goalReachOf(runtime));

  return goal?.state === AGENT_GOAL_STATE.ACTIVE && goal.ended !== true;
}

export function goalAsShown(
  read: GoalRead,
  going: readonly string[],
  working: boolean,
  now: number,
  reach: GoalReach = GOAL_REACH.PAUSES,
): AgentGoal | undefined {
  const { asked } = read;

  const waited =
    asked?.sentAt !== undefined &&
    (now - asked.sentAt < GOAL_ASK_WAIT_MS || (working && asked.ask.kind === GOAL_ASK.SET));

  let shown = waited ? goalAsked(read.goal, asked) : read.goal;

  for (const words of going) {
    const ask = goalAskOf(words);

    if (ask !== undefined && askTaken(ask, reach)) shown = goalAsked(shown, { ask, sentAt: now });
  }

  return shown;
}

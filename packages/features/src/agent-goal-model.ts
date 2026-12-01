/**
 * agent-goal-model.ts -- a coding agent's goal as its transcript says it stands: the condition the agent works toward, how far it has run, and whether it holds, read from the goal notices its turns keep (`@repo/wire/ui-messages`'s `GOAL_PART`).
 *
 * The harness keeps the goal (Claude Code's `/goal`, Codex's thread goal);
 * the transcript keeps each move of it, so the goal is read back from those
 * moves in order rather than held anywhere of the service's own. Claude
 * Code's moves are read only from what its docs say (`claude-goals.ts`): a
 * goal set or cleared, never its verdicts or how it ended, so its goal reads
 * as running only through the turn it was set in (`readGoal`). Note that a transcript
 * kept before then may hold Claude Code's verdicts, which it said in the
 * same shape as a project's own blocking Stop hook, so a verdict counts only
 * where its condition is a goal's. A `/goal` line the developer sent moves the goal as shown at once,
 * ahead of the harness's word (`goalAsShown`). Cursor keeps no goal, and
 * the app builds none of its own, so a Cursor agent is offered no `/goal`,
 * draws no goal row, and is refused a `/goal` line (`goalRefusalWords`).
 */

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

/** Where a goal stands. */
export const AGENT_GOAL_STATE = {
  /** The agent works toward it, or will on its next turn. */
  ACTIVE: "active",
  /** It was paused, and the agent takes no turn toward it until it is resumed. */
  PAUSED: "paused",
  MET: "met",
  /** The checker judged it can never hold. */
  IMPOSSIBLE: "impossible",
  /** It spent its token budget, and the agent wrapped up. */
  BUDGET_LIMITED: "budget_limited",
} as const;

type AgentGoalState = (typeof AGENT_GOAL_STATE)[keyof typeof AGENT_GOAL_STATE];

/** What the agent's harness does with a goal; one that sets it where the runtime is not known yet, as a Start's box before its model decides one. */
export function goalReachOf(runtime: AgentRuntime | undefined): GoalReach {
  if (runtime === undefined) return GOAL_REACH.SETS;

  return runtime === AGENT_RUNTIME.RETIRED ? GOAL_REACH.NONE : HARNESS_SPEC[runtime].goal;
}

/** Whether the agent's harness runs a goal at all. */
export function runsGoal(runtime: AgentRuntime | undefined): boolean {
  return goalReachOf(runtime) !== GOAL_REACH.NONE;
}

/** What a `/goal` line sent to an agent whose harness keeps no goal says as it is refused; none for any other line, or a harness that runs one. */
export function goalRefusalWords(
  runtime: AgentRuntime | undefined,
  text: string,
): string | undefined {
  if (runsGoal(runtime) || leadingCommand(text)?.name !== SLASH_COMMAND.GOAL) return undefined;

  return `${runtimeModelRule(runtime).name} agents don't run goals.`;
}

/** The agent's goal as its transcript says it stands. */
export interface AgentGoal {
  readonly condition: string;
  readonly state: AgentGoalState;
  /** Epoch milliseconds the turn it was set in began; none where the transcript does not say. */
  readonly setAt: number | undefined;
  /** The turns it has run: the harness's count where it said one, else the checker's verdicts so far and the turn under way. */
  readonly turns: number;
  /** The tokens it has spent and its budget, where the harness counts them (Codex); null where it does not. */
  readonly tokens: number | null;
  readonly tokenBudget: number | null;
  /** The checker's newest reason; null before it gave one. */
  readonly reason: string | null;
  /** Whether a later line opened a turn after the one it was set in, where its harness says no word of how it ended (Claude Code), so whether it still stands is not known. */
  readonly ended?: true;
}

/** How long a goal line moves the goal as shown before the harness answers it: both harnesses answer an ask they take at once, so one this old was refused. */
export const GOAL_ASK_WAIT_MS = 30_000;

/** A `/goal` line the developer sent, as what it asks of the goal. */
interface GoalAsked {
  readonly ask: GoalAsk;
  /** Epoch milliseconds it was sent; none where the transcript does not say. */
  readonly sentAt: number | undefined;
}

/** Whether a goal is settled for good, met or not: it moves no more. */
export function goalSettled(goal: AgentGoal): boolean {
  return (
    goal.state === AGENT_GOAL_STATE.MET ||
    goal.state === AGENT_GOAL_STATE.IMPOSSIBLE ||
    goal.state === AGENT_GOAL_STATE.BUDGET_LIMITED
  );
}

/** The state a settling notice leaves the goal in; none for a notice that settles nothing. */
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

/** The words that part a Stop hook's prompt from its reason in Claude Code's feedback (`claude-code-moments.ts`), which the service split at the first of them. */
const FEEDBACK_SPLIT = "]: ";

/**
 * The notice as a move of the goal whose condition is given, or none where
 * it is another's. Note that a verdict of a condition holding the words that
 * part it from its reason was split inside the condition, since the service
 * reads no goal; its condition and reason are joined again and split after
 * the goal's own.
 */
function ofGoal(notice: GoalNotice, condition: string): GoalNotice | undefined {
  if (notice.condition === condition) return notice;

  if (notice.event !== GOAL_EVENT.NOT_MET || notice.reason === null) return undefined;
  const said = `${notice.condition}${FEEDBACK_SPLIT}${notice.reason}`;
  const head = `${condition}${FEEDBACK_SPLIT}`;

  return said.startsWith(head)
    ? { ...notice, condition, reason: said.slice(head.length) }
    : undefined;
}

/** Whether a line is the developer's own, rather than one the app, an automation, or GitHub sent, as a wakeup or a check's word is. */
function developersLine(message: AgentTranscriptMessage): boolean {
  const kind = message.sentBy?.kind;

  return kind === undefined || kind === AGENT_SENDER.MEMBER || kind === AGENT_SENDER.FORMER;
}

/** The conditions the transcript's goals were set or moved under, which a verdict must name to be a goal's (`goalVerdict`): every notice's but a verdict's own. */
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

/** A verdict as one of the goals' whose conditions are given, its reason split after the goal's own; none where it is a project's own Stop hook. */
export function goalVerdict(
  notice: GoalNotice,
  conditions: ReadonlySet<string>,
): GoalNotice | undefined {
  for (const condition of conditions) {
    const own = ofGoal(notice, condition);

    if (own !== undefined) return own;
  }

  return undefined;
}

/** What a goal's notice says it did, as its trail or its card's head reads. */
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

/** The moves said as a trail rather than a card, since they carry nothing to read: the goal's end once met, and each move of its standing. */
const GOAL_TRAILS: ReadonlySet<GoalNotice["event"]> = new Set([
  GOAL_EVENT.MET,
  GOAL_EVENT.PAUSED,
  GOAL_EVENT.RESUMED,
  GOAL_EVENT.CLEARED,
]);

/** How a goal's notice stands in the transcript: a one-line trail, or a card whose reason folds under its head. */
export const GOAL_NOTICE_LOOK = {
  TRAIL: "trail",
  CARD: "card",
} as const;

/** A goal's notice as the transcript draws it: its event, which picks its glyph, and its words; a card also its reason, folded, and the turn it came on. */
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
      /** The checker's or the harness's reason, which folds under the head; null where it said none. */
      readonly reason: string | null;
      /** The turn it came on ("Turn 3"); none where the harness did not count it. */
      readonly turn: string | undefined;
    };

/**
 * A goal's notice as the transcript draws it, where the goals' conditions
 * are given (`goalConditions`): none for its setting, since the
 * developer's own `/goal` line says it just above, nor for a project's own
 * Stop hook, as before goals; a trail for its end once met and each move of
 * its standing; and a card for each verdict and any other end.
 */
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

/** The goal after one more of its notices, in `message`; none where the notice cleared it. */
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

  // Note that a clear drops whatever goal stands, since a harness may clear one it cannot name, as Claude Code's restored goal or a Codex thread's lost one.
  if (notice.event === GOAL_EVENT.CLEARED) return undefined;
  const own = ofGoal(notice, goal.condition);

  // A move of another goal than the one standing is a project's own hook or a goal long gone.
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

/**
 * The goal a notice of it says stands, where the transcript read holds no
 * setting of it: older pages, unread, hold that. Note that a verdict that the
 * goal is not met yet takes none up, because a project's own blocking Stop
 * hook says its feedback in the same shape; every other move is said by the
 * harness's goal itself (Claude Code's transcript, Codex's thread goal).
 */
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

/** The words of a line, its text parts one after another. */
function lineText(message: AgentTranscriptMessage): string {
  return message.parts
    .flatMap((stored) => {
      const part = agentPart(stored);

      return part.kind === AGENT_PART.TEXT ? [part.text] : [];
    })
    .join("\n");
}

/** Every ask that only moves the goal standing. */
const EVERY_CONTROL: ReadonlySet<GoalAsk["kind"]> = new Set([
  GOAL_ASK.PAUSE,
  GOAL_ASK.RESUME,
  GOAL_ASK.CLEAR,
]);

/**
 * The asks that only move the goal standing, by what the harness does with a
 * goal: those its row's acts send and its own trail records, so the line
 * that asks one is no message to draw. Claude Code's documented `/goal`
 * only clears, so a pause or resume to it is words, drawn as they went
 * (`harness-commands.ts`).
 */
const CONTROLS: Record<GoalReach, ReadonlySet<GoalAsk["kind"]>> = {
  [GOAL_REACH.NONE]: EVERY_CONTROL,
  [GOAL_REACH.SETS]: new Set([GOAL_ASK.CLEAR]),
  [GOAL_REACH.PAUSES]: EVERY_CONTROL,
};

/** Whether words are a `/goal` line that pauses, resumes, or clears the goal, as the harness takes one (`CONTROLS`), rather than one that sets it or asks where it stands. */
export function goalControlWords(text: string, reach: GoalReach = GOAL_REACH.PAUSES): boolean {
  const ask = goalAskOf(text);

  return ask !== undefined && CONTROLS[reach].has(ask.kind);
}

/**
 * Whether a line is the developer's own `/goal` pause, resume, or clear, as
 * the harness takes one. Note that a teammate's line reaches the harness
 * behind their name (`attached-files.ts`), so Codex, whose command is read
 * from the line's first words, takes it as words, never as the goal's
 * control, while Claude Code reads its command from the line's last block
 * and runs it; `starterId` is none where the starter is not known.
 */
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
    goalControlWords(lineText(message), reach)
  );
}

/** The goal's move each control asks, which the harness's notice of it says. */
const CONTROL_MOVES: Partial<Record<GoalAsk["kind"], GoalNotice["event"]>> = {
  [GOAL_ASK.PAUSE]: GOAL_EVENT.PAUSED,
  [GOAL_ASK.RESUME]: GOAL_EVENT.RESUMED,
  [GOAL_ASK.CLEAR]: GOAL_EVENT.CLEARED,
};

/**
 * The ids of the developer's `/goal` pause, resume, and clear lines, as the
 * harness takes one and the line holds nothing else, whose turn holds the
 * very move it asked (the turn a line taken mid-turn arrived in, else the one
 * it opened): the goal's trail says where it moved, so the transcript draws
 * no message for them.
 * Note that a line no goal's move answers stands as the words it went as,
 * as one sent while Goals was an experiment its sender had off.
 */
export function goalControlLines(
  messages: readonly AgentTranscriptMessage[],
  reach: GoalReach = GOAL_REACH.PAUSES,
  starterId?: string,
): ReadonlySet<string> {
  const ids = new Set<string>();
  const byId = new Map(messages.map((message) => [message.id, message]));

  for (const [at, message] of messages.entries()) {
    // Note that only a line is read, since reading a turn's parts decodes each of its calls.
    if (message.role !== MESSAGE_ROLE.USER) continue;
    const ask = goalAskOf(lineText(message));
    const move = ask === undefined ? undefined : CONTROL_MOVES[ask.kind];

    // Note that a line holding a picture or a file hands the harness more than the command, which stands as words.
    const bare = message.parts.every((part) => agentPart(part).kind === AGENT_PART.TEXT);

    if (move === undefined || !bare || !goalControlLine(message, reach, starterId)) continue;
    // Note that a line taken mid-turn belongs to the turn it arrived in, which the service stores ahead of it once it closes.
    const journal = message.arrivedIn?.journalId;
    const turn = journal === undefined ? messages[at + 1] : byId.get(journal);

    const answered =
      turn?.role === MESSAGE_ROLE.ASSISTANT &&
      agentParts(turn).some((part) => part.kind === AGENT_PART.GOAL && part.notice.event === move);

    if (answered) ids.add(message.id);
  }

  return ids;
}

/** Whether the harness takes what a `/goal` line asks as a move of its goal: a pause or resume only one that pauses (`CONTROLS`). */
function askTaken(ask: GoalAsk, reach: GoalReach): boolean {
  return ask.kind === GOAL_ASK.SET || ask.kind === GOAL_ASK.NONE || CONTROLS[reach].has(ask.kind);
}

/** The goal as it reads once a line asks a move of it, ahead of the harness's word: none where it asks the goal cleared. */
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

/** The agent's goal as its transcript leaves it, and the newest `/goal` line of the developer's no move of the goal has answered since. */
export interface GoalRead {
  readonly goal: AgentGoal | undefined;
  readonly asked: GoalAsked | undefined;
}

/**
 * The agent's goal as its transcript's notices leave it, none where it set
 * none, cleared it, or wrote again after it settled; and the newest ask no
 * move has answered since. A line steered into a turn is read where it
 * arrived among the turn's steps, as the transcript draws it. `older` says
 * older pages stand unread, where a move the harness said of a goal set on
 * them stands for its setting (`takenUp`). Note that a harness that only
 * sets a goal (`GOAL_REACH.SETS`, Claude Code) says no documented word of how
 * it ended, and runs it within the turn it was set in, so a line that opens a
 * turn after it marks it ended (`opensTurn`), its goal kept, since Claude Code
 * keeps one it stopped short of, working toward it again on the next line.
 */
export function readGoal(
  messages: readonly AgentTranscriptMessage[],
  older = false,
  reach: GoalReach = GOAL_REACH.PAUSES,
): GoalRead {
  let goal: AgentGoal | undefined;
  let asked: GoalAsked | undefined;

  // A line the developer wrote once the goal settled lets it go: its end was seen, and the conversation moved on. Note that a pause, resume, or clear is no such line, since the transcript draws it as no message.
  const seen = (line: AgentTranscriptMessage) => {
    if (!developersLine(line)) return;
    const text = lineText(line);

    if (goal !== undefined && goalSettled(goal) && !goalControlWords(text, reach)) goal = undefined;
    const ask = goalAskOf(text);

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

      // A session cleared (`/clear`) lets its harness's goal go with it, as Claude Code documents, and Codex's with its thread.
      if (part.kind === AGENT_PART.SESSION_CLEARED) {
        goal = undefined;
        asked = undefined;
      }

      if (part.kind !== AGENT_PART.GOAL) continue;
      const notice = part.notice;

      // Note that a project's own Stop hook, said as a verdict of no goal's, answers no ask.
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

/**
 * Whether the agent's goal runs, as its transcript reads it (`readGoal`):
 * set and active, and not marked ended by a later turn; a paused, settled,
 * or cleared goal runs no more. While one runs, the model chip offers no
 * other harness's models, since a switch is refused until it ends.
 */
export function goalRuns(
  messages: readonly AgentTranscriptMessage[],
  older: boolean,
  runtime: AgentRuntime | undefined,
): boolean {
  const { goal } = readGoal(messages, older, goalReachOf(runtime));

  return goal?.state === AGENT_GOAL_STATE.ACTIVE && goal.ended !== true;
}

/**
 * The goal as the row shows it: as the transcript leaves it, moved by the
 * newest ask the harness has not answered for `GOAL_ASK_WAIT_MS` after it
 * went, then by each goal line still on its way (`going`, their words). Note
 * that a goal set while the agent works waits past that, because a cold start
 * can take longer before the harness reads the line. `now` is epoch
 * milliseconds.
 */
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

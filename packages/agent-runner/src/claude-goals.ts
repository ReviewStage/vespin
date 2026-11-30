/**
 * claude-goals.ts -- Claude Code's `/goal` as a launch says it moved, read only from what Claude Code documents (https://code.claude.com/docs/en/goal): the `/goal` lines the launch hands the CLI, and the warning it prints where an error cleared the goal.
 *
 * The documented `/goal` sets a goal from its words (up to 4,000 characters),
 * replacing any standing one, and clears it on `clear` or one of its aliases;
 * alone, it asks where the goal stands, which moves nothing. Note that its
 * documented grammar knows no pause or resume, so `/goal pause` would set a
 * goal whose condition is that word, which is why the service hands such a
 * line to Claude Code as words (`harness-commands.ts`). A goal set is
 * posted once the turn its line opened ends, as that turn's `result` says the
 * CLI took it (`goalSetIn`), since a `/goal` the project's settings make
 * unavailable is answered as a command and sets nothing. The evaluator's
 * verdicts, and whether a goal was met or judged impossible, are said in no
 * documented form, so a launch posts neither: in a session such as ours,
 * which is not interactive, the goal's loop runs within the turn it was set
 * in, and the panel reads the goal as running only through that turn
 * (`agent-goal-model.ts`).
 */

import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { GOAL_ASK, GOAL_EVENT, type GoalEvent, goalAskOf } from "@repo/wire/ui-messages";
import { RUNNER_EVENT, type RunnerGoal } from "./protocol.js";

/** The longest condition `/goal` takes, as Claude Code documents it. */
const GOAL_CONDITION_MAX = 4000;

/** The words the warning opens with where Claude Code cleared the goal on an error the developer has to fix, as its docs spell them. */
const UNRECOVERABLE_CLEARED = "Goal cleared after an unrecoverable error";

/** A GOAL event, with nothing counted, since Claude Code documents no count a launch can read. */
function goalMove(event: GoalEvent, condition: string, reason: string | null): RunnerGoal {
  return {
    type: RUNNER_EVENT.GOAL,
    event,
    condition,
    reason,
    turns: null,
    tokens: null,
    tokenBudget: null,
  };
}

/**
 * The move a line handed to the CLI makes of its goal, where it is a `/goal`
 * line that sets or clears one; none for any other line, `/goal` alone, or a
 * condition past the documented bound. `standing` is the condition the launch
 * last set, which a clear names; empty where the launch set none, as on a
 * resumed session, whose goal Claude Code restores.
 */
export function goalLineMove(text: string, standing: string | undefined): RunnerGoal | undefined {
  const ask = goalAskOf(text);

  if (ask === undefined || ask.kind === GOAL_ASK.NONE) return undefined;

  if (ask.kind === GOAL_ASK.CLEAR) return goalMove(GOAL_EVENT.CLEARED, standing ?? "", null);
  // Note that the condition is the line's words after `/goal`, a pause's or a resume's among them.
  const condition = text.trim().replace(/^\/goal\s+/, "");

  return condition.length > GOAL_CONDITION_MAX
    ? undefined
    : goalMove(GOAL_EVENT.SET, condition, null);
}

/** A `/goal` line handed to the CLI that sets a goal, by the prompt it went as, held until the turn it opened ends (`goalSetIn`). */
export interface GoalAsked {
  readonly prompt: string;
  readonly move: RunnerGoal;
  /** Whether the documented warning of an error that cleared the goal came while it was held, which, should the `result` answering it follow, cleared it in its own turn. */
  readonly warned?: true;
}

/** The name the SDK's `result` gives a turn `/goal` completed without entering the agent loop (`local_command`). */
const GOAL_COMMAND = "goal";

/**
 * Where the `result` of a turn answers the held `/goal` line, the goal it
 * set, if any (`set`); none where it answers another line. Claude Code documents that a goal
 * set starts a turn toward it, which enters the agent loop, and the SDK's
 * `result` names `local_command` only on a turn a command completed without
 * entering it: so a `/goal` the CLI would not set, as where the project's
 * settings disable hooks (`disableAllHooks`), answers with `goal` there, and
 * sets nothing. Note that only a `result` naming the line answers it, as the
 * SDK documents every result of a turn answering a message naming it, so a
 * resumed session's stray `result` leaves it held.
 */
export function goalSetIn(
  result: Extract<SDKMessage, { type: "result" }>,
  asked: GoalAsked,
): { readonly set: RunnerGoal | undefined } | undefined {
  const prompts =
    result.user_message_uuids ??
    (result.user_message_uuid === undefined ? undefined : [result.user_message_uuid]);

  if (prompts === undefined || !prompts.includes(asked.prompt)) return undefined;
  const refused = result.subtype === "success" && result.local_command === GOAL_COMMAND;

  return { set: refused || asked.warned === true ? undefined : asked.move };
}

/** The goal a message of the CLI's says it cleared, where it is the documented warning of an error that clears it, said as the SDK's banner for a warning (`SDKInformationalMessage`); none for any other message. */
export function goalClearedBy(
  message: SDKMessage,
  standing: string | undefined,
): RunnerGoal | undefined {
  if (message.type !== "system" || message.subtype !== "informational") return undefined;

  return message.content.startsWith(UNRECOVERABLE_CLEARED)
    ? goalMove(GOAL_EVENT.CLEARED, standing ?? "", message.content)
    : undefined;
}

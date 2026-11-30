/**
 * claude-goals.ts -- Claude Code's `/goal` as a launch says it moved, read only from what Claude Code documents (https://code.claude.com/docs/en/goal): the `/goal` lines the launch hands the CLI, and the warning it prints where an error cleared the goal.
 *
 * The documented `/goal` sets a goal from its words (up to 4,000 characters),
 * replacing any standing one, and clears it on `clear` or one of its aliases;
 * alone, it asks where the goal stands, which moves nothing. Note that its
 * documented grammar knows no pause or resume, so `/goal pause` would set a
 * goal whose condition is that word, which is why the service refuses such a
 * line to a Claude Code agent before it is sent (`goalLineRefused`). The evaluator's verdicts, and whether a goal
 * was met or judged impossible, are said in no documented form, so a launch
 * posts neither: in a session such as ours, which is not interactive, the
 * goal's loop runs within the turn it was set in, and the panel reads the
 * goal as running only while that turn runs (`agent-goal-model.ts`).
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

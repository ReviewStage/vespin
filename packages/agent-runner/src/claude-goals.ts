import type { SDKMessage } from "@anthropic-ai/claude-agent-sdk";
import { GOAL_ASK, GOAL_EVENT, type GoalEvent, goalAskOf } from "@repo/wire/ui-messages";
import { RUNNER_EVENT, type RunnerGoal } from "./protocol.js";

const GOAL_CONDITION_MAX = 4000;

const UNRECOVERABLE_CLEARED = "Goal cleared after an unrecoverable error";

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

export function goalLineMove(text: string, standing: string | undefined): RunnerGoal | undefined {
  const ask = goalAskOf(text);

  if (ask === undefined || ask.kind === GOAL_ASK.NONE) return undefined;

  if (ask.kind === GOAL_ASK.CLEAR) return goalMove(GOAL_EVENT.CLEARED, standing ?? "", null);
  const condition = text.trim().replace(/^\/goal\s+/, "");

  return condition.length > GOAL_CONDITION_MAX
    ? undefined
    : goalMove(GOAL_EVENT.SET, condition, null);
}

export interface GoalAsked {
  readonly prompt: string;
  readonly move: RunnerGoal;
  readonly warned?: true;
}

const GOAL_COMMAND = "goal";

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

export function goalClearedBy(
  message: SDKMessage,
  standing: string | undefined,
): RunnerGoal | undefined {
  if (message.type !== "system" || message.subtype !== "informational") return undefined;

  return message.content.startsWith(UNRECOVERABLE_CLEARED)
    ? goalMove(GOAL_EVENT.CLEARED, standing ?? "", message.content)
    : undefined;
}

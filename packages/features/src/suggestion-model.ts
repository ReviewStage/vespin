import { Schema as EffectSchema } from "effect";
import type { AgentPermissionMode } from "./agent-approval-wire.js";
import { messageFailureWords, type RefusedCall } from "./agent-refusal-words.js";
import { isAgentCallFailure, type ReplyButtonPressAnswerView } from "./agent-view.js";
import type { AgentRunsOnRequest, MessageAttachment } from "./agent-wire.js";
import { FAILURE_REASON, type Failure } from "./failure-remedy.js";
import type { ModelChoice } from "./models-wire.js";
import {
  REPLY_BUTTON_ACTION,
  type ReplyButtonAction,
  type ReplyButtonLink,
  type ReplyButtonSent,
} from "./reply-button-wire.js";
import type { Unreached } from "./unreached.js";

const SEND_REFUSED = "The suggestion wasn't sent. Try again.";

function sentByOther(by: string | null, landed: boolean): string {
  const who = by ?? "a teammate";

  return landed
    ? `Already sent by ${who}. Your words are still here.`
    : `${who} is sending this suggestion now. Your words are still here.`;
}

export const draftSuggestionSchema = EffectSchema.Struct({
  agentId: EffectSchema.String,
  buttonId: EffectSchema.String,
  label: EffectSchema.String,
  title: EffectSchema.optionalKey(EffectSchema.String),
  branch: EffectSchema.optionalKey(EffectSchema.String),
});

export type DraftSuggestion = typeof draftSuggestionSchema.Type;

type SuggestionFailure = Failure & { readonly cause?: unknown };

export type SuggestionSendResult =
  | { readonly reached: string }
  | { readonly failure: SuggestionFailure };

export type SuggestionRefusal = (refused: RefusedCall) => Failure;

export const MESSAGE_SUGGESTION_REFUSAL: SuggestionRefusal = (refused) => ({
  reason: FAILURE_REASON.OTHER,
  text: messageFailureWords(refused.failure),
});

export function draftSuggestionOf(
  link: Pick<ReplyButtonLink, "agentId" | "buttonId">,
  action: ReplyButtonAction,
  label: string,
): DraftSuggestion {
  const start = action.kind === REPLY_BUTTON_ACTION.START ? action : undefined;

  return {
    agentId: link.agentId,
    buttonId: link.buttonId,
    label,
    ...(start?.title === undefined ? undefined : { title: start.title }),
    ...(start?.branch === undefined ? undefined : { branch: start.branch }),
  };
}

export function suggestedChoice(action: ReplyButtonAction): ModelChoice | undefined {
  if (action.kind !== REPLY_BUTTON_ACTION.START) return undefined;

  return action.model === undefined || action.effort === undefined
    ? undefined
    : { model: action.model, effort: action.effort };
}

export function suggestedWords(written: string, suggested: string): string {
  return [written.trim(), suggested].filter((each) => each !== "").join("\n\n");
}

export function sentOf(
  suggestion: DraftSuggestion,
  words: string,
  attachments: readonly MessageAttachment[],
  choice?: ModelChoice,
  disabledServers?: readonly string[] | undefined,
  runsOn?: AgentRunsOnRequest,
  permissionMode?: AgentPermissionMode,
): ReplyButtonSent {
  return {
    words,
    ...(attachments.length === 0 ? undefined : { attachments }),
    ...(suggestion.title === undefined ? undefined : { title: suggestion.title }),
    ...(suggestion.branch === undefined ? undefined : { branch: suggestion.branch }),
    ...(choice === undefined ? undefined : { model: choice.model, effort: choice.effort }),
    ...(disabledServers === undefined ? undefined : { disabledServers }),
    ...(runsOn === undefined ? undefined : { runsOn }),
    ...(permissionMode === undefined ? undefined : { permissionMode }),
  };
}

export function suggestionSendResult(
  answer: ReplyButtonPressAnswerView | Unreached<string>,
  refusal: SuggestionRefusal,
): SuggestionSendResult {
  if ("failure" in answer) {
    const { failure } = answer;

    if (!isAgentCallFailure(failure)) {
      return { failure: { reason: FAILURE_REASON.OTHER, text: SEND_REFUSED, cause: answer } };
    }

    return { failure: { ...refusal({ ...answer, failure }), cause: answer } };
  }

  const { pressed } = answer;

  if (pressed?.byReader === true && pressed.agent !== null) {
    return { reached: pressed.agent.id };
  }

  const text =
    pressed === null || pressed.byReader
      ? SEND_REFUSED
      : sentByOther(pressed.by, pressed.agent !== null);

  return { failure: { reason: FAILURE_REASON.OTHER, text } };
}

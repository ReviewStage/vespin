import {
  endLineContinues,
  endLineOffersContinue,
  failedLineWords,
} from "./agent-continue-model.js";
import {
  hostAsleepWords,
  hostLostWords,
  launchStoppedWords,
  mendedByNewAgent,
} from "./agent-failure-words.js";
import { AGENT_CALL_FAILURE, type AgentCallFailure } from "./agent-view.js";
import {
  AGENT_FAILURE,
  AGENT_STATUS,
  type AgentFailure,
  type AgentRuntime,
  type AgentStatus,
  type HostAsleep,
  type NativeAgentRuntime,
} from "./agent-wire.js";
import type { DeviceLaunchStep, DeviceLaunchUnstarted } from "./device-agent-wire.js";
import { FAILURE_REASON, type FailureReason } from "./failure-remedy.js";

export const RETRY_LINE = "Try again";

export interface EndLineParts {
  readonly words: string;
  readonly failed: boolean;
  readonly failure?: AgentFailure | undefined;
  readonly unstarted?: DeviceLaunchUnstarted | undefined;
}

export interface LaunchStopped {
  readonly step: DeviceLaunchStep;
  readonly runtime?: NativeAgentRuntime | undefined;
  readonly unstarted?: DeviceLaunchUnstarted | undefined;
}

export function endLineParts(
  status: AgentStatus,
  failure: AgentFailure | undefined,
  starter?: string,
  continuable = false,
  hostLost?: { readonly host: string },
  launchStopped?: LaunchStopped,
  hostAsleep?: HostAsleep,
  runtime?: AgentRuntime,
): EndLineParts | undefined {
  switch (status) {
    case AGENT_STATUS.CANCELED:
      return { words: "Stopped", failed: false };
    case AGENT_STATUS.FAILED: {
      if (hostLost !== undefined)
        return { words: hostLostWords(hostLost.host), failed: true, failure };

      if (hostAsleep !== undefined)
        return { words: hostAsleepWords(hostAsleep.host), failed: true, failure };

      if (launchStopped !== undefined) {
        const words = launchStoppedWords(
          launchStopped.step,
          launchStopped.runtime,
          launchStopped.unstarted,
        );

        const { unstarted } = launchStopped;

        return { words, failed: true, failure, ...(unstarted !== undefined && { unstarted }) };
      }

      return {
        words: failedLineWords(failure, starter, continuable, runtime),
        failed: true,
        failure,
      };
    }

    case AGENT_STATUS.STARTING:
    case AGENT_STATUS.RUNNING:
    case AGENT_STATUS.COMPLETED:
      return undefined;
  }
}

export function continuedEndLine(
  ended: EndLineParts | undefined,
  continued: boolean,
): EndLineParts | undefined {
  return continued && ended !== undefined ? { words: ended.words, failed: false } : ended;
}

export const TRY_AGAIN_LABEL = "Try again";

export const TRYING_AGAIN_LABEL = "Sending again";

const MENDED_BY_OTHER_MODEL: ReadonlySet<AgentFailure> = new Set([
  AGENT_FAILURE.REFUSAL,
  AGENT_FAILURE.MODEL_NOT_IN_PLAN,
]);

const MENDED_BY_CHOICE: ReadonlySet<AgentFailure> = new Set([
  ...MENDED_BY_OTHER_MODEL,
  AGENT_FAILURE.PROVIDER_KEY,
  AGENT_FAILURE.FAST_ON_OWN_KEY,
  AGENT_FAILURE.FAST_NOT_ENABLED,
]);

function endLineOffersTryAgain(input: {
  readonly status: AgentStatus;
  readonly endReason: FailureReason;
  readonly failure: AgentFailure | undefined;
  readonly boxClosed: boolean;
}): boolean {
  if (!endLineContinues(input.status, input.endReason)) return false;

  if (input.boxClosed) return false;

  if (input.failure === undefined) return true;

  return !mendedByNewAgent(input.failure) && !MENDED_BY_CHOICE.has(input.failure);
}

function endLineOffersOtherModel(input: {
  readonly status: AgentStatus;
  readonly endReason: FailureReason;
  readonly failure: AgentFailure | undefined;
  readonly boxClosed: boolean;
}): boolean {
  if (!endLineContinues(input.status, input.endReason)) return false;

  return (
    !input.boxClosed && input.failure !== undefined && MENDED_BY_OTHER_MODEL.has(input.failure)
  );
}

export const END_LINE_PRESS = {
  CONTINUE: "continue",
  OTHER_MODEL: "other-model",
  KEY: "key",
  TRY_AGAIN: "try-again",
} as const;

export type EndLinePress = (typeof END_LINE_PRESS)[keyof typeof END_LINE_PRESS];

export function endLinePress(ending: {
  readonly status: AgentStatus;
  readonly endReason: FailureReason;
  readonly failure: AgentFailure | undefined;
  readonly continued: boolean;
  readonly boxClosed: boolean;
}): EndLinePress | undefined {
  if (ending.continued) return undefined;

  if (endLineOffersContinue(ending)) return END_LINE_PRESS.CONTINUE;

  if (endLineOffersOtherModel(ending)) return END_LINE_PRESS.OTHER_MODEL;

  if (ending.status === AGENT_STATUS.FAILED && ending.endReason === FAILURE_REASON.API_KEY)
    return END_LINE_PRESS.KEY;

  return endLineOffersTryAgain(ending) ? END_LINE_PRESS.TRY_AGAIN : undefined;
}

export interface UnheardRetry {
  readonly turnId: string | undefined;
  readonly clientKey: string;
}

export function retryKey(
  unheard: UnheardRetry | undefined,
  turnId: string | undefined,
  fresh: string,
): string {
  return unheard !== undefined && unheard.turnId === turnId ? unheard.clientKey : fresh;
}

export function unheardAfter(
  sent: UnheardRetry,
  failure: AgentCallFailure | undefined,
): UnheardRetry | undefined {
  return failure === AGENT_CALL_FAILURE.UNANSWERED ? sent : undefined;
}

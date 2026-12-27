import type { CheckoutSnapshot } from "@repo/agent-runner/protocol";
import { PROVIDER_KEY_STATUS } from "@repo/features/provider-key-wire";
import type { TurnFilesSummaryView } from "@repo/features/turn-files-wire";
import type { RunUsage, ToolCallSettlement } from "@repo/features/turn-run";
import type { UnparsedWireValue, WireValue } from "@repo/wire";
import type { CompactedNotice, GoalNotice } from "@repo/wire/ui-messages";
import { DateTime, Duration } from "effect";

export const NATIVE_MOMENT = {
  LINE_ACCEPTED: "line_accepted",
  SESSION: "session",
  TRANSCRIPT_BROKEN: "transcript_broken",
  SESSION_LOST: "session_lost",
  ACTIVE: "active",
  STEP: "step",
  STEP_CLOSED: "step_closed",
  TEXT_DELTA: "text_delta",
  TEXT: "text",
  REASONING: "reasoning",
  REASONING_DELTA: "reasoning_delta",
  THINKING_HEARD: "thinking_heard",
  TOOL_STARTED: "tool_started",
  TOOL_SETTLED: "tool_settled",
  OPEN_CALLS_SETTLED: "open_calls_settled",
  OUT_OF_MEMORY: "out_of_memory",
  SUBAGENT_RUNNING: "subagent_running",
  SUBAGENT_ENDED: "subagent_ended",
  USAGE: "usage",
  CONTEXT: "context",
  USAGE_TOTAL: "usage_total",
  RESULT: "result",
  REFUSED: "refused",
  COMPACTED: "compacted",
  GOAL: "goal",
  COMPACTION_FAILED: "compaction_failed",
  NOTED: "noted",
  RATE_LIMIT: "rate_limit",
  CONNECTION_LOST: "connection_lost",
  CONNECTION_RESTORED: "connection_restored",
  PLAN_USAGE: "plan_usage",
  PLAN_USAGE_READ: "plan_usage_read",
  PLAN_MODELS_READ: "plan_models_read",
  QUOTA_RESET: "quota_reset",
  PLAN: "plan",
  WAITING: "waiting",
  ENDED: "ended",
} as const;

const FROM_MODEL = {
  [NATIVE_MOMENT.LINE_ACCEPTED]: false,
  [NATIVE_MOMENT.SESSION]: false,
  [NATIVE_MOMENT.TRANSCRIPT_BROKEN]: false,
  [NATIVE_MOMENT.SESSION_LOST]: false,
  [NATIVE_MOMENT.ACTIVE]: true,
  [NATIVE_MOMENT.STEP]: true,
  [NATIVE_MOMENT.STEP_CLOSED]: true,
  [NATIVE_MOMENT.TEXT_DELTA]: true,
  [NATIVE_MOMENT.TEXT]: true,
  [NATIVE_MOMENT.REASONING]: true,
  [NATIVE_MOMENT.REASONING_DELTA]: true,
  [NATIVE_MOMENT.THINKING_HEARD]: true,
  [NATIVE_MOMENT.TOOL_STARTED]: true,
  [NATIVE_MOMENT.TOOL_SETTLED]: true,
  [NATIVE_MOMENT.OPEN_CALLS_SETTLED]: false,
  [NATIVE_MOMENT.OUT_OF_MEMORY]: false,
  [NATIVE_MOMENT.SUBAGENT_RUNNING]: false,
  [NATIVE_MOMENT.SUBAGENT_ENDED]: false,
  [NATIVE_MOMENT.USAGE]: true,
  [NATIVE_MOMENT.CONTEXT]: false,
  [NATIVE_MOMENT.USAGE_TOTAL]: false,
  [NATIVE_MOMENT.RESULT]: false,
  [NATIVE_MOMENT.REFUSED]: false,
  [NATIVE_MOMENT.COMPACTED]: true,
  [NATIVE_MOMENT.GOAL]: false,
  [NATIVE_MOMENT.COMPACTION_FAILED]: false,
  [NATIVE_MOMENT.NOTED]: false,
  [NATIVE_MOMENT.RATE_LIMIT]: false,
  [NATIVE_MOMENT.CONNECTION_LOST]: false,
  [NATIVE_MOMENT.CONNECTION_RESTORED]: false,
  [NATIVE_MOMENT.PLAN_USAGE]: false,
  [NATIVE_MOMENT.PLAN_USAGE_READ]: false,
  [NATIVE_MOMENT.PLAN_MODELS_READ]: false,
  [NATIVE_MOMENT.QUOTA_RESET]: false,
  [NATIVE_MOMENT.PLAN]: true,
  [NATIVE_MOMENT.WAITING]: false,
  [NATIVE_MOMENT.ENDED]: false,
} as const satisfies Record<(typeof NATIVE_MOMENT)[keyof typeof NATIVE_MOMENT], boolean>;

export function heardFromModel(moments: readonly NativeMoment[]): boolean {
  return moments.some((moment) => FROM_MODEL[moment.kind]);
}

export interface NativeUsageWindow {
  readonly usedPercent: number;
  readonly windowMins: number;
  readonly model?: string;
  readonly resetsAt?: number;
}

export const NATIVE_ENDING = {
  DONE: "done",
  STOPPED: "stopped",
  FAILED: "failed",
} as const;

export type NativeEnding = (typeof NATIVE_ENDING)[keyof typeof NATIVE_ENDING];

export const PLAN_STATUS = {
  VERIFIED: PROVIDER_KEY_STATUS.VERIFIED,
  INVALID: PROVIDER_KEY_STATUS.INVALID,
  LIMIT_REACHED: PROVIDER_KEY_STATUS.LIMIT_REACHED,
  INELIGIBLE: PROVIDER_KEY_STATUS.INELIGIBLE,
} as const;

export type PlanStatus = (typeof PLAN_STATUS)[keyof typeof PLAN_STATUS];

export const LIMIT_RESET = {
  AFTER: "after",
  STATED: "stated",
  MIDNIGHT: "midnight",
} as const;

export type LimitReset =
  | {
      readonly kind: typeof LIMIT_RESET.AFTER | typeof LIMIT_RESET.STATED;
      readonly after: Duration.Duration;
    }
  | { readonly kind: typeof LIMIT_RESET.MIDNIGHT; readonly timeZone: DateTime.TimeZone };

export function limitResetAt(reset: LimitReset, now: number): number {
  switch (reset.kind) {
    case LIMIT_RESET.AFTER:
    case LIMIT_RESET.STATED:
      return now + Duration.toMillis(reset.after);
    case LIMIT_RESET.MIDNIGHT:
      return DateTime.toEpochMillis(
        DateTime.makeZonedUnsafe(now, { timeZone: reset.timeZone }).pipe(
          DateTime.startOf("day"),
          DateTime.add({ days: 1 }),
        ),
      );
  }
}

export type NativeMoment =
  | {
      readonly kind: typeof NATIVE_MOMENT.LINE_ACCEPTED;
      readonly clientId: string;
      readonly snapshot?: CheckoutSnapshot | undefined;
    }
  | { readonly kind: typeof NATIVE_MOMENT.SESSION; readonly sessionId: string }
  | { readonly kind: typeof NATIVE_MOMENT.TRANSCRIPT_BROKEN; readonly sessionId: string }
  | { readonly kind: typeof NATIVE_MOMENT.SESSION_LOST }
  | { readonly kind: typeof NATIVE_MOMENT.ACTIVE }
  | { readonly kind: typeof NATIVE_MOMENT.STEP; readonly key?: string }
  | { readonly kind: typeof NATIVE_MOMENT.STEP_CLOSED }
  | { readonly kind: typeof NATIVE_MOMENT.TEXT_DELTA; readonly text: string }
  | { readonly kind: typeof NATIVE_MOMENT.TEXT; readonly text: string }
  | { readonly kind: typeof NATIVE_MOMENT.REASONING; readonly text: string }
  | { readonly kind: typeof NATIVE_MOMENT.REASONING_DELTA; readonly text: string }
  | { readonly kind: typeof NATIVE_MOMENT.THINKING_HEARD; readonly text: string }
  | {
      readonly kind: typeof NATIVE_MOMENT.OPEN_CALLS_SETTLED;
      readonly settlement: ToolCallSettlement;
    }
  | {
      readonly kind: typeof NATIVE_MOMENT.TOOL_STARTED;
      readonly callId: string;
      readonly name: string;
      readonly input: UnparsedWireValue;
      readonly summary?: string;
    }
  | {
      readonly kind: typeof NATIVE_MOMENT.TOOL_SETTLED;
      readonly callId: string;
      readonly settlement: ToolCallSettlement;
      readonly input?: UnparsedWireValue;
    }
  | {
      readonly kind: typeof NATIVE_MOMENT.OUT_OF_MEMORY;
      readonly callId: string;
      readonly memoryGb: number;
    }
  | {
      readonly kind: typeof NATIVE_MOMENT.SUBAGENT_RUNNING;
      readonly callId: string;
      readonly key: string;
      readonly input?: WireValue;
    }
  | {
      readonly kind: typeof NATIVE_MOMENT.SUBAGENT_ENDED;
      readonly key: string;
      readonly settlement: ToolCallSettlement;
    }
  | { readonly kind: typeof NATIVE_MOMENT.USAGE; readonly usage: RunUsage }
  | { readonly kind: typeof NATIVE_MOMENT.CONTEXT; readonly usage: NativeContextUsage }
  | { readonly kind: typeof NATIVE_MOMENT.USAGE_TOTAL; readonly total: RunUsage }
  | {
      readonly kind: typeof NATIVE_MOMENT.RESULT;
      readonly failure?: string;
      readonly forbidden?: true;
      readonly planExcludesModel?: true;
    }
  | { readonly kind: typeof NATIVE_MOMENT.REFUSED; readonly detail: string }
  | {
      readonly kind: typeof NATIVE_MOMENT.COMPACTED;
      readonly notice?: CompactedNotice;
    }
  | { readonly kind: typeof NATIVE_MOMENT.COMPACTION_FAILED; readonly detail: string }
  | { readonly kind: typeof NATIVE_MOMENT.GOAL; readonly notice: GoalNotice }
  | { readonly kind: typeof NATIVE_MOMENT.NOTED; readonly said: string }
  | {
      readonly kind: typeof NATIVE_MOMENT.RATE_LIMIT;
      readonly refused: boolean;
      readonly detail: string;
      readonly resetsAt?: number;
    }
  | {
      readonly kind: typeof NATIVE_MOMENT.PLAN_USAGE;
      readonly usedPercent: number;
      readonly windowMins?: number;
      readonly model?: string;
      readonly resetsAt?: number;
    }
  | {
      readonly kind: typeof NATIVE_MOMENT.PLAN_USAGE_READ;
      readonly windows: readonly NativeUsageWindow[];
    }
  | {
      readonly kind: typeof NATIVE_MOMENT.PLAN_MODELS_READ;
      readonly models: readonly string[];
    }
  | { readonly kind: typeof NATIVE_MOMENT.QUOTA_RESET; readonly resetsAt: number }
  | {
      readonly kind: typeof NATIVE_MOMENT.PLAN;
      readonly status: PlanStatus;
      readonly keyResets?: LimitReset;
    }
  | { readonly kind: typeof NATIVE_MOMENT.WAITING }
  | { readonly kind: typeof NATIVE_MOMENT.CONNECTION_LOST; readonly host: string }
  | {
      readonly kind: typeof NATIVE_MOMENT.CONNECTION_RESTORED;
      readonly host: string;
      readonly carryOn: boolean;
    }
  | {
      readonly kind: typeof NATIVE_MOMENT.ENDED;
      readonly ending: NativeEnding;
      readonly detail?: string;
      readonly warm?: boolean;
      readonly files?: TurnFilesSummaryView;
      readonly launchFailed?: boolean;
      readonly planExcludesModel?: true;
    };

export interface NativeContextUsage {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cachedInputTokens: number;
  readonly cacheWriteTokens: number;
}

export interface NativeHeld {
  readonly callName: (callId: string) => string | undefined;
  readonly session: string | undefined;
  readonly sequence: number;
  readonly planLimited: boolean;
}

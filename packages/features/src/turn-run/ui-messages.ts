import type { ReasoningSummary, ToolInvocation } from "@repo/runtime/vocabulary";
import {
  type AssistantMessageMetadata,
  MESSAGE_AUTHOR,
  MESSAGE_CHANNEL,
  MESSAGE_ROLE,
  OBSERVATION_SOURCE,
  type UnparsedWireValue,
  type UserMessageMetadata,
} from "@repo/wire";
import {
  type CanonicalPartField,
  type CanonicalToolCall,
  TOOL_PART_STATE,
  toolPartType,
} from "@repo/wire/ui-messages";
import type {
  ReasoningUIPart,
  StepStartUIPart,
  TextUIPart,
  ToolUIPart,
  UIMessage,
  UITools,
} from "ai";
import { withKeptPictures } from "../conversation-picture-wire.js";
import { outOfMemoryMetadata } from "../out-of-memory-wire.js";
import { TOOL_CALL_SETTLEMENT, type ToolCallSettlement } from "./run-events.js";
import { TURN_TRIGGER, type TurnTrigger } from "./turn.js";

export const UI_PART_TYPE = {
  TEXT: "text",
  REASONING: "reasoning",
  STEP_START: "step-start",
} as const;

export const UI_PART_STATE = {
  DONE: "done",
} as const;

const REASONING_PROVIDER_KEY = "openai";

type ToolPart = ToolUIPart<UITools>;

type AssistantPart = TextUIPart | ReasoningUIPart | ToolPart | StepStartUIPart;

export const STEP_START_PART: StepStartUIPart = { type: UI_PART_TYPE.STEP_START };

export function userMetadataOf(trigger: TurnTrigger): UserMessageMetadata {
  switch (trigger) {
    case TURN_TRIGGER.ASK:
      return { channel: MESSAGE_CHANNEL.TYPED };
    case TURN_TRIGGER.CHILD_TASK:
      return { source: OBSERVATION_SOURCE.CHILD };
  }
}

const ASSISTANT_METADATA: AssistantMessageMetadata = { author: MESSAGE_AUTHOR.MODEL };

function reasoningPart(reasoning: ReasoningSummary): ReasoningUIPart {
  return {
    type: UI_PART_TYPE.REASONING,
    id: reasoning.itemId,
    text: reasoning.summary,
    state: UI_PART_STATE.DONE,
    providerMetadata: {
      [REASONING_PROVIDER_KEY]: {
        itemId: reasoning.itemId,
        ...(reasoning.encryptedContent !== undefined
          ? { reasoningEncryptedContent: reasoning.encryptedContent }
          : undefined),
      },
    },
  };
}

function resultMetadataOf(settlement: ToolCallSettlement) {
  const marked =
    settlement.outOfMemory === undefined ? undefined : outOfMemoryMetadata(settlement.outOfMemory);

  return settlement.pictures === undefined ? marked : withKeptPictures(marked, settlement.pictures);
}

export function settledToolPart(
  part: ToolPart & CanonicalPartField,
  settlement: ToolCallSettlement,
  settledCanonical?: CanonicalToolCall,
): ToolPart & CanonicalPartField {
  const resultProviderMetadata = resultMetadataOf(settlement);
  const failed = settlement.state === TOOL_CALL_SETTLEMENT.OUTPUT_ERROR;
  const canonical = settledCanonical ?? (failed ? part.canonical : undefined);

  const call = {
    type: part.type,
    toolCallId: part.toolCallId,
    ...(resultProviderMetadata === undefined ? undefined : { resultProviderMetadata }),
    ...(canonical === undefined ? undefined : { canonical }),
  };

  return failed
    ? {
        ...call,
        state: TOOL_PART_STATE.OUTPUT_ERROR,
        input: part.input,
        errorText: settlement.errorText,
      }
    : {
        ...call,
        state: TOOL_PART_STATE.OUTPUT_AVAILABLE,
        input: part.input,
        output: settlement.output,
      };
}

export class AssistantMessageBuilder {
  readonly #parts: AssistantPart[] = [];
  readonly #toolParts = new Map<string, number>();

  stepStart(): void {
    this.#parts.push(STEP_START_PART);
  }

  reasoning(reasoning: ReasoningSummary): void {
    this.#parts.push(reasoningPart(reasoning));
  }

  text(text: string): void {
    if (text.length === 0) return;
    this.#parts.push({ type: UI_PART_TYPE.TEXT, text, state: UI_PART_STATE.DONE });
  }

  toolCall(invocation: ToolInvocation, input: UnparsedWireValue): void {
    this.#toolParts.set(invocation.callId, this.#parts.length);
    this.#parts.push({
      type: toolPartType(invocation.name),
      toolCallId: invocation.callId,
      state: TOOL_PART_STATE.INPUT_AVAILABLE,
      input,
    });
  }

  toolResult(callId: string, settlement: ToolCallSettlement): void {
    const index = this.#toolParts.get(callId);
    const part = index === undefined ? undefined : this.#parts[index];

    if (index === undefined || !part || !("toolCallId" in part)) return;
    this.#parts[index] = settledToolPart(part, settlement);
  }

  finish(id: string): UIMessage {
    return {
      id,
      role: MESSAGE_ROLE.ASSISTANT,
      metadata: ASSISTANT_METADATA,
      parts: [...this.#parts],
    };
  }
}

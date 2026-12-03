import { hostMintedId } from "@repo/wire/host-ids";

const ID_KIND = {
  CHILD: "child",
  TURN: "turn",
  RECEIVED: "received",
  ANSWER: "answer",
  REASONING: "reasoning",
  NATIVE_TURN: "native-turn",
} as const;

export function childConversationId(parentConversationId: string, callId: string): string {
  return hostMintedId([ID_KIND.CHILD, parentConversationId, callId]);
}

export function nativeTurnId(conversationId: string, openingSequence: number): string {
  return hostMintedId([ID_KIND.NATIVE_TURN, conversationId, String(openingSequence)]);
}

export function reasoningItemId(
  sessionId: string,
  runtimeTurnId: string,
  stepIndex: number,
  ordinal: number,
): string {
  return hostMintedId([
    ID_KIND.REASONING,
    sessionId,
    runtimeTurnId,
    String(stepIndex),
    String(ordinal),
  ]);
}

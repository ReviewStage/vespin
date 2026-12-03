import type { AgentTranscriptMessage } from "@repo/features/agent-wire";
import { plainWords } from "@repo/features/plain-words";
import { sentMessageWords } from "@repo/features/transcript-copy";
import { carryOnLineOf, isWakeupLine } from "@repo/features/transcript-lines";
import { opensTurn, spokenLineOf } from "@repo/features/voice-call-lines";
import type { FormerMember, WorkspaceMember } from "@repo/features/workspace-wire";
import type { Actor } from "@repo/ui/actor-model";
import { MESSAGE_ROLE } from "@repo/wire";
import { messageSender } from "./agent-model.js";

export interface SentLine {
  readonly messageId: string;
  readonly sender: Actor | undefined;
  readonly words: string;
  readonly sentAt: number | undefined;
}

export function sentLineOf(
  message: AgentTranscriptMessage,
  readerId: string | undefined,
  members: readonly WorkspaceMember[] | undefined,
  former?: readonly FormerMember[] | undefined,
): SentLine | undefined {
  if (message.role !== MESSAGE_ROLE.USER) return undefined;

  if (isWakeupLine(message) || carryOnLineOf(message) !== undefined) return undefined;

  if (spokenLineOf(message) !== undefined && !opensTurn(message)) return undefined;

  return {
    messageId: message.id,
    sender: messageSender(message, readerId, members, former),
    words: plainWords(sentMessageWords(message)),
    sentAt: message.sentAt,
  };
}

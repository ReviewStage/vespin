import type { AgentMovedMark, CompactedNotice, ConnectionLostNotice } from "@repo/wire/ui-messages";
import { isThisMac, THIS_MAC, type ThisMac } from "./machine-name.js";
import { dueText } from "./time-format.js";

const TOKENS = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 0 });

export const NEW_SESSION_WORDS = "New session. The agent no longer has the messages above.";

export function compactedWords(notice: CompactedNotice): string {
  return notice.tokensBefore === null
    ? "Compacted the conversation"
    : `Compacted the conversation from ${TOKENS.format(notice.tokensBefore)} tokens`;
}

export function movedTo(mark: AgentMovedMark, thisMac: ThisMac): string | undefined {
  const { deviceId, name } = mark.to;

  if (deviceId === undefined) return undefined;

  return isThisMac({ deviceId, name: name ?? "" }, thisMac) ? THIS_MAC : (name ?? "a Mac");
}

export function movedWords(to: string | undefined): string {
  return `Moved to ${to ?? "the cloud"}`;
}

export function connectionLostWords(notice: ConnectionLostNotice): string {
  return `Lost the connection to ${notice.provider}`;
}

export function connectionLostCaption(
  notice: ConnectionLostNotice,
  now: number = Date.now(),
): string {
  if (notice.restoredAt === null) return "Carries on when it's back";

  return notice.restoredAt > now ? "Back now" : `Back at ${dueText(notice.restoredAt, now)}`;
}

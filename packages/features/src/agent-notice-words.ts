import type {
  AgentMovedMark,
  CompactedNotice,
  ConnectionLostNotice,
  FolderFallbackNotice,
} from "@repo/wire/ui-messages";
import { Schema } from "effect";
import { DEVICE_VMS_UNAVAILABLE_WHY, deviceVmsUnavailableSchema } from "./device-agent-wire.js";
import { isThisMac, THIS_MAC, type ThisMac } from "./machine-name.js";
import { dueText } from "./time-format.js";

const AGENTS_MACHINE = "the agent's machine";

const RUNNING_IN_A_FOLDER = "Running in a folder there.";

const isVmsUnavailable = Schema.is(deviceVmsUnavailableSchema);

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

export function folderFallbackWords(
  notice: FolderFallbackNotice,
  readerId: string | undefined,
): string {
  const machine = readerId === notice.ownerId ? notice.name : AGENTS_MACHINE;
  const { vmsUnavailable } = notice;

  if (vmsUnavailable === null) {
    const named = `${machine.charAt(0).toUpperCase()}${machine.slice(1)}`;

    return `${named} hasn't reported VMs. ${RUNNING_IN_A_FOLDER}`;
  }

  const why = isVmsUnavailable(vmsUnavailable)
    ? `: ${DEVICE_VMS_UNAVAILABLE_WHY[vmsUnavailable]}`
    : "";

  return `VMs unavailable on ${machine}${why}. ${RUNNING_IN_A_FOLDER}`;
}

import {
  type AgentMovedMark,
  CONNECTION_LOST_PROVIDER,
  type CompactedNotice,
  type ConnectionLostNotice,
  type ConnectionLostProvider,
  type FolderFallbackNotice,
} from "@repo/wire/ui-messages";
import { Schema } from "effect";
import { DEVICE_VMS_UNAVAILABLE_WHY, deviceVmsUnavailableSchema } from "./device-agent-wire.js";
import { isThisMac, THIS_MAC, type ThisMac } from "./machine-name.js";
import { madeOnUse } from "./made-on-use.js";
import { dueText } from "./time-format.js";

const AGENTS_MACHINE = "the agent's machine";

const RUNNING_IN_A_FOLDER = "Running in a folder there.";

const isVmsUnavailable = Schema.is(deviceVmsUnavailableSchema);

const PROVIDER_NAME = {
  [CONNECTION_LOST_PROVIDER.ANTHROPIC]: "Anthropic",
  [CONNECTION_LOST_PROVIDER.OPENAI]: "OpenAI",
  [CONNECTION_LOST_PROVIDER.CURSOR]: "Grok Build",
  [CONNECTION_LOST_PROVIDER.GOOGLE]: "Google",
} as const satisfies Record<ConnectionLostProvider, string>;

const TOKENS = madeOnUse(
  () => new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 0 }),
);

export const NEW_SESSION_WORDS = "New session. The agent no longer has the messages above.";

export function compactedWords(notice: CompactedNotice): string {
  return notice.tokensBefore === null
    ? "Compacted the conversation"
    : `Compacted the conversation from ${TOKENS().format(notice.tokensBefore)} tokens`;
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
  return `Lost the connection to ${PROVIDER_NAME[notice.provider]}`;
}

export function connectionLostCaption(notice: ConnectionLostNotice, now: number): string {
  if (notice.restoredAt === null) return "Carries on when it's back";

  return notice.restoredAt > now ? "Back now" : `Back at ${dueText(notice.restoredAt, now)}`;
}

export function folderFallbackWords(
  { vmsUnavailable }: Pick<FolderFallbackNotice, "vmsUnavailable">,
  machine = AGENTS_MACHINE,
): string {
  if (vmsUnavailable === null) {
    const named = `${machine.charAt(0).toUpperCase()}${machine.slice(1)}`;

    return `${named} hasn't reported VMs. ${RUNNING_IN_A_FOLDER}`;
  }

  const why = isVmsUnavailable(vmsUnavailable)
    ? `: ${DEVICE_VMS_UNAVAILABLE_WHY[vmsUnavailable]}`
    : "";

  return `VMs unavailable on ${machine}${why}. ${RUNNING_IN_A_FOLDER}`;
}

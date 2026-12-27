import { DEVICE_PLATFORM_NAME } from "./device-platform.js";
import { HOST_PAIRING_CALL_FAILURE, type HostPairingFailed } from "./host-pairing-view.js";
import type { HostPairingAnswer } from "./host-wire.js";
import { cleanMachineName } from "./machine-name.js";
import { clockText, momentText } from "./time-format.js";
import { loadingWords, readFailedWords } from "./words.js";

export const HOST_CONNECT_WORDS = {
  TITLE: "Connect a machine",
  READING: loadingWords("the code"),
  MATCH: "Connect it only if you ran the command on it, and this code matches the one it shows.",
  CONNECT: "Connect",
  CONNECTING: "Connecting",
  DENY: "Deny",
  DENYING: "Denying",
  DENIED:
    "It isn't connected to your account, and its command stops waiting. To connect it, run the command on it again.",
  AGAIN: "Run the command on the machine again for a new code.",
  NOT_FOUND_TITLE: "This code can't be used",
  NOT_FOUND: "It may have expired, been used already, or been typed wrong.",
  HELD_TITLE: "Too many codes tried",
  HELD: "Your account tried too many codes that match no machine.",
  HELD_SOON: "Try again in a few minutes.",
  UNREAD: readFailedWords("the code"),
  UNANSWERED: "Could not connect. Check your internet connection and try again.",
} as const;

export function hostShownName(box: HostPairingAnswer): string {
  return cleanMachineName(box.name);
}

export function hostConnectQuestion(box: HostPairingAnswer): string {
  return `Connect ${hostShownName(box)}?`;
}

export function hostDeniedTitle(box: HostPairingAnswer): string {
  return `Denied ${hostShownName(box)}`;
}

export function hostBoxFacts(box: HostPairingAnswer): string {
  return [
    ...(box.platform === undefined ? [] : [DEVICE_PLATFORM_NAME[box.platform]]),
    ...(box.arch === undefined ? [] : [box.arch]),
    ...(box.ip === null ? [] : [box.ip]),
  ].join(", ");
}

export function hostCodeExpiryText(at: number): string {
  const moment = new Date(at);

  return `This code expires at ${clockText(moment.getHours(), moment.getMinutes())}.`;
}

export function hostConnectRefusalWords(refusal: HostPairingFailed) {
  if (refusal.failure !== HOST_PAIRING_CALL_FAILURE.HELD) {
    return {
      title: HOST_CONNECT_WORDS.NOT_FOUND_TITLE,
      body: `${HOST_CONNECT_WORDS.NOT_FOUND} ${HOST_CONNECT_WORDS.AGAIN}`,
    };
  }

  const when =
    refusal.heldUntil === undefined
      ? HOST_CONNECT_WORDS.HELD_SOON
      : `Try again after ${momentText(refusal.heldUntil)}.`;

  return {
    title: HOST_CONNECT_WORDS.HELD_TITLE,
    body: `${HOST_CONNECT_WORDS.HELD} ${when} ${HOST_CONNECT_WORDS.AGAIN}`,
  };
}

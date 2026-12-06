import { DEVICE_STANDING, type DeviceStanding } from "./agent-wire.js";
import { DEVICE_SETUP, HOST_UPDATE } from "./device-agent-wire.js";
import type { HostLine } from "./host-live.js";
import { PRODUCT_NAME } from "./product-name.js";
import { countWords, type Noun, noneYetWords } from "./words.js";

const MACHINE: Noun = { one: "machine", many: "machines" };

const CALL_IN_CEILING_MS = 10 * 60 * 1_000;

export const MACHINES_WORDS = {
  TITLE: "Your machines",
  NONE: noneYetWords(MACHINE),
  REMOVE: "Remove",
  REMOVE_MACHINE: "Remove this machine",
  settingsOf: (machine: string) => `${machine}'s settings`,
  REMOVE_FAILED: "Could not remove this machine. Try again.",
  REMOVED_OFFLINE:
    "It's offline, so it does that the next time it's online. If it won't be, run this on it:",
  UNINSTALL_FIELD: "Uninstall command",
} as const;

export const MACHINE_SETTINGS_WORDS = {
  TITLE: "What agents may do",
  CAPTION:
    "Each machine's own settings for agents' terminal commands and apps. A machine takes a change as soon as it's online.",
  NONE: `No machine has joined yet. Sign in to ${PRODUCT_NAME} on a Mac to add it here.`,
  RUNS_AGENTS: "Can run agents",
  RUNS_AGENTS_SWITCH: "Run agents here when picked",
  AGENTS_PAUSED: "Paused for new agents",
  COMMANDS: "Terminal commands",
  commandsFact: (mode: string) => `Commands: ${mode}`,
  APPS: "Computer use",
  ALLOWED_APPS: "Always-allowed apps",
  APPS_OFF: "Computer use off",
  APPS_ON: "Computer use on",
  appsAllowed: (count: number) =>
    `${countWords(count, { one: "app", many: "apps" })} always allowed`,
  CHANGE_FAILED: "Could not change this machine. Try again.",
  DEFAULT: "Commands run on",
  DEFAULT_DETAIL:
    "Where cloud agents run commands and use apps, unless told to use another machine. It doesn't change where agents run.",
  DEFAULT_FAILED: "Could not change your default machine. Try again.",
} as const;

export function removeCommandMachineQuestion(label: string) {
  return {
    title: `Remove ${label}?`,
    body: `Agents' commands stop going to it. If ${PRODUCT_NAME} still runs on it, it's added back the next time it starts.`,
    verb: "Remove machine",
    running: "Removing",
  } as const;
}

export const MACHINE_STANDING_WORDS = {
  [DEVICE_STANDING.ONLINE]: "Online",
  [DEVICE_STANDING.OFFLINE]: "Offline",
  [DEVICE_STANDING.SETTING_UP]: "Setting up…",
  [DEVICE_STANDING.SETUP_INTERRUPTED]: "Setup interrupted",
  [DEVICE_STANDING.FAILED]: "Failed",
} as const satisfies Partial<Record<DeviceStanding, string>>;

export type HostStanding = keyof typeof MACHINE_STANDING_WORDS;

export function removeMachineQuestion(label: string) {
  return {
    title: `Remove ${label}?`,
    body: `It stops taking agents now, and ${PRODUCT_NAME} removes itself from the machine, keeping its agents' folders in ~/.vespin/agents. Their tasks and transcripts stay in ${PRODUCT_NAME}.`,
    verb: "Remove machine",
    running: "Removing",
  } as const;
}

function setupStanding(host: HostLine, now: number): HostStanding | undefined {
  if (host.update === HOST_UPDATE.UPDATING) return DEVICE_STANDING.SETTING_UP;

  if (host.setup === DEVICE_SETUP.FAILED) return DEVICE_STANDING.FAILED;

  if (host.calledIn === false) {
    const waited = now - (host.joinedAt ?? now);

    return waited > CALL_IN_CEILING_MS ? DEVICE_STANDING.FAILED : DEVICE_STANDING.SETTING_UP;
  }

  if (host.setup !== DEVICE_SETUP.PREPARING) return undefined;

  return host.away === true ? DEVICE_STANDING.SETUP_INTERRUPTED : DEVICE_STANDING.SETTING_UP;
}

export function hostStanding(host: HostLine, now: number): HostStanding {
  return (
    setupStanding(host, now) ??
    (host.away === true ? DEVICE_STANDING.OFFLINE : DEVICE_STANDING.ONLINE)
  );
}

export function nextCallInLapse(hosts: readonly HostLine[], now: number): number | undefined {
  const lapses = hosts.flatMap((host) => {
    if (host.calledIn !== false || host.joinedAt === undefined) return [];
    const lapse = host.joinedAt + CALL_IN_CEILING_MS + 1;

    return lapse > now ? [lapse] : [];
  });

  return lapses.length === 0 ? undefined : Math.min(...lapses);
}

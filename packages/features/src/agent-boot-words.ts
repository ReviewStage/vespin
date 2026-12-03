import { BOOT_FAILURE, type BootFailure } from "./agent-boot.js";
import { AGENT_MACHINE, type AgentMachineKind } from "./agent-wire.js";

export const BOOT_WORDS = {
  STARTING: "Starting…",
  PREPARING: "Preparing…",
  STARTING_ON_BEFORE: "Starting on ",
  STARTING_ON_AFTER: "…",
  READY: "Ready",
  EDITED_ELSEWHERE: "The first message is being edited.",
  FAILED: "Couldn't start the machine",
} as const;

const FAILURE_WORDS = {
  [BOOT_FAILURE.MACHINE_UNAVAILABLE]: "the sandbox didn't open",
  [BOOT_FAILURE.CHECKOUT_FAILED]: "the repository couldn't be checked out",
  [BOOT_FAILURE.CREDENTIAL_MISSING]: "the agent's credential couldn't be read",
  [BOOT_FAILURE.MAC_AWAY]: "your Mac didn't take the launch",
  [BOOT_FAILURE.MAC_UNSTARTED]: "your Mac couldn't start the agent",
  [BOOT_FAILURE.NO_RESPONSE]: "it stopped answering",
} as const satisfies Record<BootFailure, string>;

/** How far an agent's background repository copy got: "Copying repos 7 of 12", and how many failed where any did. */
export function repositoryCopyWords(copy: {
  readonly total: number;
  readonly landed: number;
  readonly failed: number;
}): string {
  const copied = `Copying repos ${copy.landed + copy.failed} of ${copy.total}`;

  return copy.failed === 0 ? copied : `${copied}, ${copy.failed} failed`;
}

export function bootStartingWords(machine: AgentMachineKind, host: string | undefined): string {
  if (machine === AGENT_MACHINE.VERCEL) return BOOT_WORDS.PREPARING;

  return host === undefined
    ? BOOT_WORDS.STARTING
    : `${BOOT_WORDS.STARTING_ON_BEFORE}${host}${BOOT_WORDS.STARTING_ON_AFTER}`;
}

export function bootReadyWords(editedElsewhere: boolean): string {
  return editedElsewhere ? `${BOOT_WORDS.READY}. ${BOOT_WORDS.EDITED_ELSEWHERE}` : BOOT_WORDS.READY;
}

export function bootFailedWords(failure: BootFailure | undefined): string {
  return failure === undefined
    ? BOOT_WORDS.FAILED
    : `${BOOT_WORDS.FAILED}: ${FAILURE_WORDS[failure]}.`;
}

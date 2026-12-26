import { BOOT_FAILURE, BOOT_STEP, type BootFailure, type BootStep } from "./agent-boot.js";
import { AGENT_MACHINE, type AgentMachineKind } from "./agent-wire.js";

export const BOOT_WORDS = {
  STARTING: "Starting…",
  PREPARING: "Preparing…",
  STARTING_ON_BEFORE: "Starting on ",
  SETTING_UP_BEFORE: "Setting up ",
  ON_HOST_AFTER: "…",
  READY: "Ready",
  EDITED_ELSEWHERE: "The first message is being edited.",
  FAILED: "Couldn't start the machine",
} as const;

const STEP_WORDS = {
  [BOOT_STEP.SANDBOX]: "Opening a sandbox…",
  [BOOT_STEP.SANDBOX_LIMIT]: "Opening a sandbox…",
  [BOOT_STEP.IMAGE]: "Setting up…",
  [BOOT_STEP.REPOSITORY]: "Checking out the repository…",
  [BOOT_STEP.AGENT]: "Starting the agent…",
} as const satisfies Record<BootStep, string>;

const FAILURE_WORDS = {
  [BOOT_FAILURE.MACHINE_UNAVAILABLE]: "the sandbox didn't open",
  [BOOT_FAILURE.CHECKOUT_FAILED]: "the repository couldn't be checked out",
  [BOOT_FAILURE.SANDBOX_REFUSED]: "the sandbox provider refused it",
  [BOOT_FAILURE.CREDENTIAL_MISSING]: "the agent's credential couldn't be read",
  [BOOT_FAILURE.MAC_AWAY]: "your Mac didn't take the launch",
  [BOOT_FAILURE.MAC_UNSTARTED]: "your Mac couldn't start the agent",
  [BOOT_FAILURE.NO_RESPONSE]: "it stopped answering",
} as const satisfies Record<BootFailure, string>;

export function bootOnHostWords(step: BootStep | undefined): string {
  return step === BOOT_STEP.IMAGE ? BOOT_WORDS.SETTING_UP_BEFORE : BOOT_WORDS.STARTING_ON_BEFORE;
}

export function bootStartingWords(
  machine: AgentMachineKind,
  host: string | undefined,
  step: BootStep | undefined,
): string {
  if (machine === AGENT_MACHINE.VERCEL) {
    return step === undefined ? BOOT_WORDS.PREPARING : STEP_WORDS[step];
  }

  return host === undefined
    ? BOOT_WORDS.STARTING
    : `${bootOnHostWords(step)}${host}${BOOT_WORDS.ON_HOST_AFTER}`;
}

export function bootReadyWords(editedElsewhere: boolean): string {
  return editedElsewhere ? `${BOOT_WORDS.READY}. ${BOOT_WORDS.EDITED_ELSEWHERE}` : BOOT_WORDS.READY;
}

export function bootFailedWords(failure: BootFailure | undefined): string {
  return failure === undefined
    ? BOOT_WORDS.FAILED
    : `${BOOT_WORDS.FAILED}: ${FAILURE_WORDS[failure]}.`;
}

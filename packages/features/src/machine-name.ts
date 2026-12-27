const CONTROL_CHARACTER = /\p{Cc}/gu;

const FORMAT_CHARACTER = /(?![\u200C\u200D])\p{Cf}/gu;

const JOINER = /[\u200C\u200D]/gu;

const WHITE_RUN = /\s+/gu;

export function cleanMachineName(name: string): string {
  const kept = name
    .replace(FORMAT_CHARACTER, "")
    .replace(CONTROL_CHARACTER, " ")
    .replace(WHITE_RUN, " ")
    .trim();

  return kept.replace(JOINER, "").trim() === "" ? "" : kept;
}

export const THIS_MAC = "This Mac";

export interface ListedMachine {
  readonly deviceId: string | undefined;
  readonly name: string;
  readonly machineId?: string | undefined;
  readonly model?: string | undefined;
  readonly owner?: { readonly name: string } | undefined;
}

export function listedMachineOf(machine: {
  readonly id: string;
  readonly name: string;
  readonly machineId?: string | undefined;
  readonly model?: string | undefined;
}): ListedMachine {
  return {
    deviceId: machine.id,
    name: machine.name,
    machineId: machine.machineId,
    model: machine.model,
  };
}

export type ThisMac =
  | { readonly deviceId?: string | undefined; readonly machineId?: string | undefined }
  | undefined;

export function isThisMac(machine: ListedMachine, thisMac: ThisMac): boolean {
  if (thisMac === undefined) return false;

  if (machine.machineId !== undefined && thisMac.machineId !== undefined) {
    return machine.machineId === thisMac.machineId;
  }

  return machine.deviceId !== undefined && machine.deviceId === thisMac.deviceId;
}

function ownedMachineName(owner: string, name: string): string {
  const [first = ""] = owner.trim().split(WHITE_RUN);

  return `${first === "" ? "A teammate" : first}'s ${name}`;
}

export function machineName(
  machine: ListedMachine,
  listed: readonly ListedMachine[],
  thisMac: ThisMac,
): string {
  if (machine.owner !== undefined) return ownedMachineName(machine.owner.name, machine.name);

  if (isThisMac(machine, thisMac)) return THIS_MAC;

  const twinned = listed.some(
    (other) =>
      other.deviceId !== machine.deviceId &&
      other.name === machine.name &&
      !isThisMac(other, thisMac),
  );

  return twinned && machine.model !== undefined
    ? `${machine.name} · ${machine.model}`
    : machine.name;
}

import { AGENT_MACHINE, type AgentMachineKind } from "@repo/features/agent-wire";

export const AGENT_PLACE = {
  CLOUD: "cloud",
  DEVICE: "device",
  DEVICE_REMOVED: "device-removed",
} as const;

export type AgentMachinePlace =
  | { readonly kind: typeof AGENT_PLACE.CLOUD }
  | { readonly kind: typeof AGENT_PLACE.DEVICE; readonly deviceId: string }
  | { readonly kind: typeof AGENT_PLACE.DEVICE_REMOVED };

interface AgentPlaceColumns {
  readonly machine?: AgentMachineKind | null | undefined;
  readonly deviceId?: string | null | undefined;
}

export function agentPlaceOf({ machine, deviceId }: AgentPlaceColumns): AgentMachinePlace {
  if (machine !== AGENT_MACHINE.DEVICE) return { kind: AGENT_PLACE.CLOUD };

  return deviceId === null || deviceId === undefined
    ? { kind: AGENT_PLACE.DEVICE_REMOVED }
    : { kind: AGENT_PLACE.DEVICE, deviceId };
}

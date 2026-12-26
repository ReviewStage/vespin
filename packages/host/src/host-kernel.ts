import { LINK_ORIGIN } from "@repo/features/link-home";
import type { EmitGatewayEvent } from "./gateway-payloads.js";
import type { RunMode } from "./run-mode.js";

export type OpenExternal = (url: string, landing?: string, press?: string) => Promise<void>;

export interface HostKernel {
  readonly runMode: RunMode;
  readonly stateRoot: string;
  readonly now: () => number;
  readonly createId: () => string;
  readonly report: (message: string) => void;
  readonly accountBaseUrl: string;
  readonly hostedServiceBaseUrl: string;
  readonly emit: EmitGatewayEvent;
  readonly openExternal: OpenExternal;
}

export const ACCOUNT_BASE_URL_VARIABLE = "APP_ACCOUNT_BASE_URL";

const ACCOUNT_BASE_URL = `${LINK_ORIGIN}/api/auth`;

export function accountBaseUrlFor(input: {
  readonly packaged: boolean;
  readonly override: string | undefined;
  readonly serviceOrigin: string | undefined;
}): string {
  if (input.serviceOrigin !== undefined) return `${input.serviceOrigin}/api/auth`;

  return (input.packaged ? undefined : input.override) ?? ACCOUNT_BASE_URL;
}

function hostedServiceBaseUrlFor(accountBaseUrl: string): string {
  return accountBaseUrl.replace(/\/api\/auth\/?$/, "");
}

export function hostKernelOver(parts: Omit<HostKernel, "hostedServiceBaseUrl">): HostKernel {
  return { ...parts, hostedServiceBaseUrl: hostedServiceBaseUrlFor(parts.accountBaseUrl) };
}

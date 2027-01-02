import { valueKind } from "@repo/wire";
import { Data } from "effect";
import { type ProviderRefusal, REFUSAL } from "./refusal.js";
import { redactedDetail, scrubbedOutput } from "./scrubbed-output.js";
import {
  SANDBOX_CALL,
  type SandboxCall,
  SandboxCredentialRefused,
  SandboxEnding,
  type SandboxError,
  SandboxGone,
  SandboxNameTaken,
  SandboxPlanLimit,
  SandboxUnavailable,
  SandboxUnsupported,
  SnapshotGone,
} from "./vocabulary.js";

const CAUSE_DEPTH = 3;

export const SANDBOX_CALL_SPAN = {
  [SANDBOX_CALL.CREATE]: "web/sandboxCreate",
  [SANDBOX_CALL.GET_OR_CREATE]: "web/sandboxGetOrCreate",
  [SANDBOX_CALL.FS_WRITE]: "web/sandboxWriteFiles",
  [SANDBOX_CALL.FS_READ]: "web/sandboxReadFile",
  [SANDBOX_CALL.CMD]: "web/sandboxCommand",
  [SANDBOX_CALL.LOGS]: "web/sandboxCommandLogs",
  [SANDBOX_CALL.KILL]: "web/sandboxKill",
  [SANDBOX_CALL.GET]: "web/sandboxGet",
  [SANDBOX_CALL.DELETE]: "web/sandboxDelete",
  [SANDBOX_CALL.RUN]: "web/sandboxSession",
  [SANDBOX_CALL.TOUCH]: "web/sandboxTouch",
  [SANDBOX_CALL.SNAPSHOT]: "web/sandboxSnapshot",
  [SANDBOX_CALL.ROUTE]: "web/sandboxRoute",
  [SANDBOX_CALL.PAUSE]: "web/sandboxPause",
  [SANDBOX_CALL.NETWORK_POLICY]: "web/sandboxNetworkPolicy",
  [SANDBOX_CALL.RESUME]: "web/sandboxResume",
  [SANDBOX_CALL.VOLUME]: "web/sandboxVolume",
} as const satisfies Record<SandboxCall, string>;

export const SANDBOX_SPAN_ATTRIBUTE = {
  PROVIDER: "sandbox.provider",
  LEG: "sandbox.leg",
  ADAPTER: "sandbox.adapter",
  OPENING: "sandbox.opening",
} as const;

export const SANDBOX_LEG = {
  LOOKUP: "lookup",
  CALL: "call",
  WAIT: "wait",
  OUTPUT: "output",
} as const;

export type SandboxLeg = (typeof SANDBOX_LEG)[keyof typeof SANDBOX_LEG];

export class Refused extends Data.TaggedError("Refused")<{
  readonly call: SandboxCall;
  readonly refusal: ProviderRefusal;
  readonly detail?: string;
}> {}

function said(text: string): string {
  return redactedDetail(scrubbedOutput(text));
}

export function causeDetail(cause: unknown): string {
  const lines: string[] = [];
  let at: unknown = cause;

  while (at instanceof Error && lines.length < CAUSE_DEPTH) {
    lines.push(`${at.name}: ${at.message}`);
    at = at.cause;
  }

  return said(lines.length === 0 ? valueKind(cause) : lines.join(" <- "));
}

export function neutralOf({ call, refusal, detail }: Refused, provider: string): SandboxError {
  const said = detail === undefined ? undefined : { detail };

  switch (refusal.code) {
    case REFUSAL.GONE:
      return new SandboxGone({ call });
    case REFUSAL.SNAPSHOT_GONE:
      return new SnapshotGone({ call });
    case REFUSAL.NAME_TAKEN:
      return new SandboxNameTaken({ call });
    case REFUSAL.ENDING:
      return new SandboxEnding({ call });
    case REFUSAL.LOCKED:
      return new SandboxUnavailable({ call, retryable: false, locked: true, ...said });
    case REFUSAL.CREDENTIAL:
      return new SandboxCredentialRefused({ call, ...said });
    case REFUSAL.PLAN_LIMIT:
      return new SandboxPlanLimit({ call, code: refusal.limit ?? REFUSAL.PLAN_LIMIT, ...said });
    case REFUSAL.UNAVAILABLE:
      return new SandboxUnavailable({
        call,
        ...(refusal.retryable ? { retryable: true } : undefined),
        ...(refusal.rateLimited === undefined ? undefined : { rateLimited: refusal.rateLimited }),
        ...(refusal.retryAfterSeconds === undefined
          ? undefined
          : { retryAfterSeconds: refusal.retryAfterSeconds }),
        ...said,
      });
    case REFUSAL.UNSUPPORTED:
      return new SandboxUnsupported({ call, capability: refusal.capability, provider });
  }
}

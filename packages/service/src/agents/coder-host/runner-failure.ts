import type { Agent } from "@repo/database/models/agent-store";
import { BOOT_FAILURE, type BootFailure } from "@repo/features/agent-boot";
import { HARNESS_SPEC } from "@repo/features/harness-spec";
import { failureKind } from "@repo/runtime/effect";
import {
  ImageNotReady,
  isRefusedForGood,
  isSandboxError,
  SANDBOX_CALL,
  type SandboxCall,
  SandboxGone,
  SandboxUnavailable,
} from "@repo/sandbox";
import { EffectDrizzleQueryError } from "drizzle-orm/effect-core";
import { type Duration, Effect, Predicate } from "effect";
import { SqlError } from "effect/sql/SqlError";
import { BLOB_STORE_FAILURE, BlobStoreFailure } from "../../storage/blob-store.js";
import { LaunchRefused } from "../machine/agent-machine.js";
import { runsOnHostVm } from "../machine/in-sandbox.js";
import { REPOSITORY_REFUSAL } from "../repository-shell.js";
import { PLAN_REFUSAL, RUNTIME_REFUSAL, SESSION_SEND_OUTCOME } from "../sessions/agent-sessions.js";
import { AgentImageMissing } from "./agent-image.js";
import { agentFailureSaid, keptFailureWords } from "./agent-log.js";
import { CODER_REFUSAL } from "./bounds.js";
import { CheckoutRefused } from "./checkout.js";
import type { RunnerContext } from "./runner-context.js";
import { TURN_DELIVERY } from "./turn-delivery-bounds.js";

export const FAILED_STATUS = { UNAVAILABLE: 503, REFUSED: 422 } as const;

export function failedStatus(failure: { readonly _tag: string }): number {
  if (failure instanceof LaunchRefused) {
    return failure.planRefusal === PLAN_REFUSAL.UNREACHABLE
      ? FAILED_STATUS.UNAVAILABLE
      : FAILED_STATUS.REFUSED;
  }

  if (failure instanceof AgentImageMissing || isRefusedForGood(failure)) {
    return FAILED_STATUS.REFUSED;
  }

  return FAILED_STATUS.UNAVAILABLE;
}

export function bootFailureOf(failure: { readonly _tag: string }): BootFailure {
  if (failure instanceof CheckoutRefused) return BOOT_FAILURE.CHECKOUT_FAILED;

  if (failure instanceof AgentImageMissing || isRefusedForGood(failure)) {
    return BOOT_FAILURE.SANDBOX_REFUSED;
  }

  if (
    (failure instanceof LaunchRefused && (failure.deviceAway || failure.deviceRemoved)) ||
    (failure instanceof SandboxUnavailable && (failure.hostOffline || failure.hostRemoved))
  ) {
    return BOOT_FAILURE.MAC_AWAY;
  }

  return BOOT_FAILURE.MACHINE_UNAVAILABLE;
}

export function failureWords(failure: { readonly _tag: string }): string {
  if (failure instanceof LaunchRefused) return failure.reason;

  if (failure instanceof CheckoutRefused) {
    return failure.detail === undefined ? failure.reason : `${failure.reason} ${failure.detail}`;
  }

  return isSandboxError(failure) ? failure.message : failureKind(failure);
}

const SANDBOX_CHECKOUT_REFUSALS: readonly string[] = [
  REPOSITORY_REFUSAL.SANDBOX_UNAVAILABLE,
  REPOSITORY_REFUSAL.SANDBOX_REFUSED,
  REPOSITORY_REFUSAL.CHECKOUT_FAILED,
];

export function sandboxFailed(failure: { readonly _tag: string }): boolean {
  if (!(failure instanceof CheckoutRefused)) return isSandboxError(failure);

  return SANDBOX_CHECKOUT_REFUSALS.some((refusal) => failure.reason.startsWith(refusal));
}

export function namedOutcome(failure: { readonly _tag: string }): boolean {
  if (failure instanceof CheckoutRefused) return failure.reason === CODER_REFUSAL.NOT_REACHABLE;

  if (isRefusedForGood(failure)) return true;

  if (failure instanceof SandboxUnavailable) {
    return failure.hostOffline === true || failure.hostRemoved === true;
  }

  return (
    failure instanceof LaunchRefused &&
    (failure.planRefusal !== undefined ||
      failure.keyRefusal !== undefined ||
      failure.deviceRemoved === true ||
      failure.deviceAway === true ||
      failure.modesUnsupported === true ||
      failure.modeRefused === true)
  );
}

export function launchRefusalsOf(failure: { readonly _tag: string }) {
  if (failure instanceof SandboxUnavailable) {
    return {
      ...(failure.hostRemoved === true
        ? { runtimeRefusal: RUNTIME_REFUSAL.DEVICE_REMOVED }
        : failure.hostOffline === true
          ? { runtimeRefusal: RUNTIME_REFUSAL.DEVICE_AWAY }
          : undefined),
    };
  }

  if (!(failure instanceof LaunchRefused)) return {};

  return {
    ...(failure.planRefusal !== undefined ? { planRefusal: failure.planRefusal } : undefined),
    ...(failure.planResetsAt !== undefined ? { planResetsAt: failure.planResetsAt } : undefined),
    ...(failure.planCapped === true ? { planCapped: failure.planCapped } : undefined),
    ...(failure.keyRefusal !== undefined ? { keyRefusal: failure.keyRefusal } : undefined),
    ...(failure.deviceRemoved === true
      ? { runtimeRefusal: RUNTIME_REFUSAL.DEVICE_REMOVED }
      : undefined),
    ...(failure.deviceAway === true ? { runtimeRefusal: RUNTIME_REFUSAL.DEVICE_AWAY } : undefined),
    ...(failure.modesUnsupported === true
      ? { runtimeRefusal: RUNTIME_REFUSAL.MODES_UNSUPPORTED }
      : undefined),
    ...(failure.modeRefused === true
      ? { runtimeRefusal: RUNTIME_REFUSAL.MODE_REFUSED }
      : undefined),
  };
}

const LAUNCH_GONE_CALLS: ReadonlySet<SandboxCall> = new Set([
  SANDBOX_CALL.GET_OR_CREATE,
  SANDBOX_CALL.RESUME,
  SANDBOX_CALL.FS_WRITE,
  SANDBOX_CALL.CMD,
]);

export function mayTakeAgain(failure: { readonly _tag: string }): boolean {
  if (failure instanceof CheckoutRefused) {
    return failure.reason === CODER_REFUSAL.GITHUB_UNAVAILABLE;
  }

  if (failure instanceof ImageNotReady) return true;

  if (failure instanceof SandboxUnavailable) return failure.retryable === true;

  if (failure instanceof BlobStoreFailure) return failure.reason === BLOB_STORE_FAILURE.REQUEST;

  if (failure instanceof SandboxGone) {
    return failure.call !== undefined && LAUNCH_GONE_CALLS.has(failure.call);
  }

  return failure instanceof SqlError || failure instanceof EffectDrizzleQueryError;
}

export function launchRetriesFor(
  agent: Agent,
  failure: { readonly _tag: string },
): Duration.Duration {
  if (failure instanceof ImageNotReady) return TURN_DELIVERY.IMAGE_RETRIES_FOR;

  return runsOnHostVm(agent)
    ? TURN_DELIVERY.HOST_LAUNCH_RETRIES_FOR
    : TURN_DELIVERY.LAUNCH_RETRIES_FOR;
}

export function sandboxEnding(failure: { readonly _tag: string }): boolean {
  return Predicate.isTagged(failure, "SandboxEnding");
}

export function sandboxGone(failure: { readonly _tag: string }): boolean {
  return Predicate.isTagged(failure, "SandboxGone");
}

export function cloudSandboxUnavailable(failure: { readonly _tag: string }): boolean {
  return (
    failure instanceof SandboxUnavailable &&
    failure.hostOffline !== true &&
    failure.hostRemoved !== true
  );
}

export const failed = (ctx: RunnerContext, call: string) => (failure: { readonly _tag: string }) =>
  Effect.as(
    agentFailureSaid(
      `A ${HARNESS_SPEC[ctx.harness.harness].name} ${call} failed: ${keptFailureWords(failureWords(failure))}`,
      failureKind(failure),
      !namedOutcome(failure),
    ),
    {
      outcome: SESSION_SEND_OUTCOME.FAILED,
      status: failedStatus(failure),
      ...launchRefusalsOf(failure),
    } as const,
  );

export const unavailable =
  (ctx: RunnerContext, call: string) => (failure: { readonly _tag: string }) =>
    Effect.as(
      Effect.logWarning(
        `A ${HARNESS_SPEC[ctx.harness.harness].name} ${call} failed: ${keptFailureWords(failureWords(failure))}`,
      ),
      {
        outcome: "failed" as const,
        status: failedStatus(failure),
      },
    );

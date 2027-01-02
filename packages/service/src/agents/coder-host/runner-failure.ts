import { RedisFailure } from "@repo/database/core/redis";
import type { Agent } from "@repo/database/models/agent-store";
import { BOOT_FAILURE, type BootFailure } from "@repo/features/agent-boot";
import { HARNESS_SPEC } from "@repo/features/harness-spec";
import { failureKind } from "@repo/runtime/effect";
import {
  ImageNotReady,
  isRefusedForGood,
  isSandboxError,
  isSandboxLocked,
  SANDBOX_CALL,
  type SandboxCall,
  SandboxGone,
  SandboxUnavailable,
} from "@repo/sandbox";
import { EffectDrizzleQueryError } from "drizzle-orm/effect-core";
import { type Duration, Effect, Predicate } from "effect";
import { SqlError } from "effect/sql/SqlError";
import { BLOB_STORE_FAILURE, BlobStoreFailure } from "../../storage/blob-store.js";
import { SNAPSHOT_TAKING_GRACE } from "../agent-sandbox-open.js";
import { LaunchRefused } from "../machine/agent-machine.js";
import { runsOnHostVm } from "../machine/in-sandbox.js";
import { REPOSITORY_REFUSAL } from "../repository-shell.js";
import {
  PLAN_REFUSAL,
  RUNTIME_REFUSAL,
  type RuntimeRefusal,
  SESSION_SEND_OUTCOME,
} from "../sessions/agent-sessions.js";
import { AgentImageMissing } from "./agent-image.js";
import { agentFailureSaid, keptFailureWords } from "./agent-log.js";
import type { FailedBoot } from "./boot-failure-report.js";
import { CODER_REFUSAL } from "./bounds.js";
import { CheckoutRefused } from "./checkout.js";
import type { RunnerContext } from "./runner-context.js";
import { TURN_DELIVERY } from "./turn-delivery-bounds.js";

export const FAILED_STATUS = { UNAVAILABLE: 503, REFUSED: 422 } as const;

function failedStatus(failure: { readonly _tag: string }): number {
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

export function runtimeRefusalOf(failure: { readonly _tag: string }): RuntimeRefusal | undefined {
  if (failure instanceof LaunchRefused) return failure.runtimeRefusal;

  if (!(failure instanceof SandboxUnavailable)) return undefined;

  if (failure.hostRemoved === true) return RUNTIME_REFUSAL.DEVICE_REMOVED;

  return failure.hostOffline === true ? RUNTIME_REFUSAL.DEVICE_AWAY : undefined;
}

export function bootFailureOf(failure: { readonly _tag: string }): BootFailure {
  if (failure instanceof CheckoutRefused) return BOOT_FAILURE.CHECKOUT_FAILED;

  if (failure instanceof AgentImageMissing || isRefusedForGood(failure)) {
    return BOOT_FAILURE.SANDBOX_REFUSED;
  }

  const runtimeRefusal = runtimeRefusalOf(failure);

  if (
    runtimeRefusal === RUNTIME_REFUSAL.DEVICE_AWAY ||
    runtimeRefusal === RUNTIME_REFUSAL.DEVICE_REMOVED
  ) {
    return BOOT_FAILURE.MAC_AWAY;
  }

  return BOOT_FAILURE.MACHINE_UNAVAILABLE;
}

export const FIRST_BOOT_ATTEMPT = 1;

export function bootRetriedByItself({ attempt, failure }: FailedBoot): boolean {
  return attempt === FIRST_BOOT_ATTEMPT && failure === BOOT_FAILURE.MACHINE_UNAVAILABLE;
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

  if (isSandboxLocked(failure)) return false;

  if (isRefusedForGood(failure) || runtimeRefusalOf(failure) !== undefined) return true;

  return (
    failure instanceof LaunchRefused &&
    (failure.planRefusal !== undefined || failure.keyRefusal !== undefined)
  );
}

export function launchRefusalsOf(failure: { readonly _tag: string }) {
  const runtimeRefusal = runtimeRefusalOf(failure);
  const runtime = runtimeRefusal !== undefined ? { runtimeRefusal } : undefined;

  if (!(failure instanceof LaunchRefused)) return { ...runtime };

  return {
    ...(failure.planRefusal !== undefined ? { planRefusal: failure.planRefusal } : undefined),
    ...(failure.planResetsAt !== undefined ? { planResetsAt: failure.planResetsAt } : undefined),
    ...(failure.planCapped === true ? { planCapped: failure.planCapped } : undefined),
    ...(failure.keyRefusal !== undefined ? { keyRefusal: failure.keyRefusal } : undefined),
    ...runtime,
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

  if (failure instanceof ImageNotReady || sandboxEnding(failure)) return true;

  if (failure instanceof SandboxUnavailable) return failure.retryable === true;

  if (failure instanceof BlobStoreFailure) return failure.reason === BLOB_STORE_FAILURE.REQUEST;

  if (failure instanceof SandboxGone) {
    return failure.call !== undefined && LAUNCH_GONE_CALLS.has(failure.call);
  }

  return (
    failure instanceof SqlError ||
    failure instanceof EffectDrizzleQueryError ||
    failure instanceof RedisFailure
  );
}

export function launchRetriesFor(
  agent: Agent,
  failure: { readonly _tag: string },
): Duration.Duration {
  if (failure instanceof ImageNotReady) return TURN_DELIVERY.IMAGE_RETRIES_FOR;

  if (sandboxEnding(failure)) return SNAPSHOT_TAKING_GRACE;

  return runsOnHostVm(agent)
    ? TURN_DELIVERY.HOST_LAUNCH_RETRIES_FOR
    : TURN_DELIVERY.LAUNCH_RETRIES_FOR;
}

export function imageDownloading(failure: { readonly _tag: string }): boolean {
  return failure instanceof SandboxUnavailable && failure.imageDownloading === true;
}

export function sandboxEnding(failure: { readonly _tag: string }): boolean {
  return Predicate.isTagged(failure, "SandboxEnding");
}

export function sandboxGone(failure: { readonly _tag: string }): boolean {
  return Predicate.isTagged(failure, "SandboxGone");
}

export function cloudSandboxUnavailable(failure: { readonly _tag: string }): boolean {
  return failure instanceof SandboxUnavailable && runtimeRefusalOf(failure) === undefined;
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
      provider: HARNESS_SPEC[ctx.harness.harness].provider,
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

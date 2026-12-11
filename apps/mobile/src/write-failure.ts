import {
  FAILURE_CONDITION,
  FAILURE_KIND,
  FAILURE_SURFACE,
  type FailureKind,
  type ShownFailureReport,
} from "@repo/features/shown-failure";
import type { AppNetworkSlice, AppState } from "@repo/host/app-state";
import { Predicate } from "effect";

const ACCOUNT_UNREAD = "unread";

export interface WriteFailure {
  readonly cause: unknown;
  readonly kind: FailureKind;
}

interface WriteFailureState {
  readonly network: Pick<AppNetworkSlice, "online" | "updateNeeded">;
  readonly account: Pick<AppState["account"], "status">;
}

export function refusedAnswer<Answer>(answer: Answer): WriteFailure {
  const failure = Predicate.hasProperty(answer, "failure") ? answer.failure : undefined;

  return {
    cause: Predicate.isString(failure) ? { failure } : FAILURE_CONDITION.REFUSED,
    kind: FAILURE_KIND.REFUSED,
  };
}

export function writeFailureReport(
  failure: WriteFailure,
  state: WriteFailureState | undefined,
): ShownFailureReport {
  return {
    surface: FAILURE_SURFACE.ACT,
    kind: failure.kind,
    cause: failure.cause,
    about: {},
    state: {
      online: state?.network.online ?? true,
      account: state?.account.status ?? ACCOUNT_UNREAD,
      updateNeeded: state?.network.updateNeeded === true,
    },
  };
}

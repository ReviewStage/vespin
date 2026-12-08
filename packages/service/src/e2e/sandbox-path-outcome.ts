import {
  type GoneRecord,
  SANDBOX_PATH_OUTCOME,
  type SandboxPathIds,
  type SandboxPathReport,
} from "./sandbox-path-report.js";

export type Fact = string | number | boolean;

export interface StepDone {
  readonly outcome:
    | typeof SANDBOX_PATH_OUTCOME.PASSED
    | typeof SANDBOX_PATH_OUTCOME.WAITING
    | typeof SANDBOX_PATH_OUTCOME.FAILED;
  readonly facts: Readonly<Record<string, Fact>>;
  readonly ids?: Partial<SandboxPathIds>;
  readonly gone?: readonly GoneRecord[] | undefined;
  readonly pageTitle?: string | undefined;
  readonly screenshot?: { readonly contentType: string; readonly base64: string } | undefined;
}

export interface StepContext {
  readonly report: SandboxPathReport;
  readonly secrets: readonly string[];
}

export function passed(
  facts: Record<string, Fact>,
  more: Omit<StepDone, "outcome" | "facts"> = {},
) {
  return { outcome: SANDBOX_PATH_OUTCOME.PASSED, facts, ...more } satisfies StepDone;
}

export function waiting(
  facts: Record<string, Fact>,
  more: Omit<StepDone, "outcome" | "facts"> = {},
) {
  return { outcome: SANDBOX_PATH_OUTCOME.WAITING, facts, ...more } satisfies StepDone;
}

export function failed(
  facts: Record<string, Fact>,
  more: Omit<StepDone, "outcome" | "facts"> = {},
) {
  return { outcome: SANDBOX_PATH_OUTCOME.FAILED, facts, ...more } satisfies StepDone;
}

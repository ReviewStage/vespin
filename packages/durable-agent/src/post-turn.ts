import { PermanentError, RetryableError } from "./errors.js";
import { POST_TURN_POLICY, type PostTurnStep } from "./types.js";

export const POST_TURN_OUTCOME = {
  DONE: "done",
  FAILED: "failed",
  EXHAUSTED: "exhausted",
} as const;

export type PostTurnOutcome = (typeof POST_TURN_OUTCOME)[keyof typeof POST_TURN_OUTCOME];

export interface PostTurnStepReport {
  readonly name: string;
  readonly outcome: PostTurnOutcome;
  readonly attempts: number;
  readonly error: Error | undefined;
}

export interface PostTurnRunOptions {
  readonly maxAttempts: number;
  readonly backoffMs: number;
  readonly sleep: (ms: number) => Promise<void>;
}

export const POST_TURN_DEFAULTS: PostTurnRunOptions = {
  maxAttempts: 3,
  backoffMs: 1_000,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};

const retries = <Ctx>(step: PostTurnStep<Ctx>, error: Error): boolean => {
  if (error instanceof PermanentError) return false;

  if (error instanceof RetryableError) return true;

  return step.policy === POST_TURN_POLICY.SAFE;
};

const waitMs = (options: PostTurnRunOptions, error: Error, attempt: number): number =>
  error instanceof RetryableError && error.retryAfterMs !== undefined
    ? error.retryAfterMs
    : options.backoffMs * 2 ** (attempt - 1);

const runStep = async <Ctx>(
  step: PostTurnStep<Ctx>,
  ctx: Ctx,
  options: PostTurnRunOptions,
): Promise<PostTurnStepReport> => {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await step.run(ctx);

      return {
        name: step.name,
        outcome: POST_TURN_OUTCOME.DONE,
        attempts: attempt,
        error: undefined,
      };
    } catch (caught) {
      const error = caught instanceof Error ? caught : new Error(String(caught));

      if (!retries(step, error)) {
        return { name: step.name, outcome: POST_TURN_OUTCOME.FAILED, attempts: attempt, error };
      }

      if (attempt >= options.maxAttempts) {
        return { name: step.name, outcome: POST_TURN_OUTCOME.EXHAUSTED, attempts: attempt, error };
      }

      await options.sleep(waitMs(options, error, attempt));
    }
  }
};

export const runPostTurnSteps = async <Ctx>(
  steps: readonly PostTurnStep<Ctx>[],
  ctx: Ctx,
  overrides: Partial<PostTurnRunOptions> = {},
): Promise<readonly PostTurnStepReport[]> => {
  const options: PostTurnRunOptions = { ...POST_TURN_DEFAULTS, ...overrides };

  if (options.maxAttempts < 1)
    throw new RangeError("durable-agent: maxAttempts must be at least 1");
  const reports: PostTurnStepReport[] = [];

  for (const step of steps) reports.push(await runStep(step, ctx, options));

  return reports;
};

export const postTurnStepNames = <Ctx>(
  steps: readonly PostTurnStep<Ctx>[],
  inlineRan: boolean,
): readonly string[] =>
  steps.flatMap((step) => (inlineRan && step.inlineFastPath === true ? [] : [step.name]));

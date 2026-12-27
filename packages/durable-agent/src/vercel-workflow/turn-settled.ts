import { FatalError, RetryableError as WorkflowRetryableError } from "workflow";
import { PermanentError, RetryableError } from "../errors.js";
import { POST_TURN_POLICY, type PostTurnStep } from "../types.js";

export interface TurnSettledReport {
  readonly ran: readonly string[];
  readonly failed: readonly string[];
}

interface TurnSettledWorkflowOptions<Ctx> {
  readonly runStep: (ctx: Ctx, name: string) => Promise<void>;
}

export const createTurnSettledWorkflow =
  <Ctx>(options: TurnSettledWorkflowOptions<Ctx>) =>
  async (ctx: Ctx, names: readonly string[]): Promise<TurnSettledReport> => {
    const ran: string[] = [];
    const failed: string[] = [];

    for (const name of names) {
      try {
        await options.runStep(ctx, name);
        ran.push(name);
      } catch {
        failed.push(name);
      }
    }

    return { ran, failed };
  };

const workflowErrorOf = <Ctx>(step: PostTurnStep<Ctx>, error: Error): Error => {
  if (error instanceof PermanentError) return new FatalError(error.message);

  if (error instanceof RetryableError) {
    return new WorkflowRetryableError(
      error.message,
      error.retryAfterMs === undefined ? undefined : { retryAfter: error.retryAfterMs },
    );
  }

  return step.policy === POST_TURN_POLICY.SAFE ? error : new FatalError(error.message);
};

export const runTurnSettledStep = async <Ctx>(
  steps: readonly PostTurnStep<Ctx>[],
  name: string,
  ctx: Ctx,
): Promise<void> => {
  const step = steps.find((each) => each.name === name);

  if (step === undefined) throw new FatalError(`durable-agent: no post-turn step is named ${name}`);

  try {
    await step.run(ctx);
  } catch (caught) {
    throw workflowErrorOf(step, caught instanceof Error ? caught : new Error(String(caught)));
  }
};

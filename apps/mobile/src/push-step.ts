import {
  PRODUCT_EVENT,
  PRODUCT_PUSH_OUTCOME,
  type ProductEvent,
  type ProductPushStep,
  productOpenMilliseconds,
} from "@repo/features/analytics";
import { redactCredentials } from "@repo/features/credential-redaction";
import { Predicate } from "effect";

export interface PushFailure {
  readonly error: Error;
  readonly code: string;
  readonly level: "error" | "warning";
}

interface PushStepSeams {
  readonly report: (step: ProductPushStep, failure: PushFailure) => void;
  readonly capture: (event: ProductEvent) => void;
}

interface Refusal {
  readonly failure: string;
}

const THROWN = "thrown";

function isRefusal<Answer>(answer: Answer): answer is Answer & Refusal {
  return Predicate.hasProperty(answer, "failure") && Predicate.isString(answer.failure);
}

export function failureWithoutToken(attempt: string, cause: unknown): PushFailure {
  const said = cause instanceof Error ? `${cause.name}: ${cause.message}` : "no error was given";

  const code =
    Predicate.hasProperty(cause, "code") && Predicate.isString(cause.code) ? cause.code : THROWN;

  return {
    error: new Error(redactCredentials(`${attempt} failed. ${said}`)),
    code: redactCredentials(code),
    level: "error",
  };
}

export function pushSteps({ report, capture }: PushStepSeams) {
  return async <Answer>(
    step: ProductPushStep,
    run: () => Promise<Answer>,
  ): Promise<Exclude<Answer, Refusal> | undefined> => {
    const startedAt = performance.now();

    const settled = (failure: PushFailure | undefined) => {
      capture({
        name: PRODUCT_EVENT.PUSH_DEVICE_STEP,
        at: Date.now(),
        properties: {
          push_step: step,
          push_outcome:
            failure === undefined ? PRODUCT_PUSH_OUTCOME.DONE : PRODUCT_PUSH_OUTCOME.FAILED,
          push_step_ms: productOpenMilliseconds(performance.now() - startedAt),
        },
      });

      if (failure === undefined) return;
      console.error(failure.error.message);
      report(step, failure);
    };

    let answer: Answer;

    try {
      answer = await run();
    } catch (cause) {
      settled(failureWithoutToken(`The push step ${step}`, cause));

      return undefined;
    }

    if (isRefusal(answer)) {
      const code = answer.failure;
      settled({
        error: new Error(`The push step ${step} was refused: ${code}`),
        code,
        level: "warning",
      });

      return undefined;
    }

    settled(undefined);

    // SAFETY: a refusal returned above, which narrowing a type parameter cannot carry.
    return answer as Exclude<Answer, Refusal>;
  };
}

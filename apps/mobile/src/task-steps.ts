import {
  PRODUCT_TASK_AFTER,
  type ProductLongTask,
  type ProductTaskAfter,
} from "@repo/features/analytics";

const STEP_LEADS_MS = 100;

const STEPS_KEPT = 64;

interface TaskStep {
  readonly step: ProductTaskAfter;
  readonly at: number;
}

const steps: TaskStep[] = [];

export function noteTaskStep(step: ProductTaskAfter, at: number): void {
  steps.push({ step, at });

  if (steps.length > STEPS_KEPT) steps.shift();
}

export function stepOfTask({ startTime, duration }: ProductLongTask): ProductTaskAfter {
  const last = steps.findLast(
    ({ at }) => at >= startTime - STEP_LEADS_MS && at <= startTime + duration,
  );

  return last?.step ?? PRODUCT_TASK_AFTER.NONE;
}

import { start } from "workflow/api";
import { HookConflictError } from "workflow/errors";

interface WorkflowStartOnce {
  readonly workflowId: string;
  readonly args: readonly unknown[];
  readonly token: string;
  readonly heldMs: number;
}

export const startWorkflowOnce = async (once: WorkflowStartOnce): Promise<boolean> => {
  try {
    await start({ workflowId: once.workflowId }, [...once.args], {
      hook: { token: once.token, minRetention: once.heldMs },
    });

    return true;
  } catch (caught) {
    if (HookConflictError.is(caught)) return false;

    throw caught;
  }
};

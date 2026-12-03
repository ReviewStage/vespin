import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ERROR_STATE_PLACEMENT, ErrorState } from "@repo/ui";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import { unreadShown } from "../failure-report.js";

/**
 * older-tasks-failed.tsx -- the line at the foot of the Tasks page where its last read of settled tasks older than the list holds failed, with Try again.
 */

const OLDER_TASKS_NOT_READ = "Older tasks could not be read.";

/** The failure of the page of older settled tasks asked last, drawn under the list or the board; Try again asks that page again. */
export function OlderTasksFailed({ onRetry }: { onRetry: () => void }): React.JSX.Element {
  return (
    <ReplayUnmask>
      <ErrorState
        failure={unreadShown(FAILURE_SURFACE.TASKS_READ)}
        onRetry={onRetry}
        placement={ERROR_STATE_PLACEMENT.ROWS}
      >
        {OLDER_TASKS_NOT_READ}
      </ErrorState>
    </ReplayUnmask>
  );
}

import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ERROR_STATE_PLACEMENT, ErrorState } from "@repo/ui";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import { unreadShown } from "../failure-report.js";

const OLDER_TASKS_NOT_READ = "Couldn't load older tasks.";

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

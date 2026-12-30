import { FAILURE_CONDITION, FAILURE_SURFACE } from "@repo/features/shown-failure";
import { ERROR_STATE_PLACEMENT, ErrorState } from "@repo/ui";
import { FLOATING_OVER_LOG_CLASS } from "@repo/ui/conversation";
import { failureShown } from "../failure-report.js";

const TRANSCRIPT_FAILED_LINE = "Couldn't load the transcript.";
const OLDER_FAILED_LINE = "Couldn't load earlier messages.";

export function TranscriptReadFailed({
  failedWith,
  agentId,
  onRetry,
  centered = false,
}: {
  failedWith: unknown;
  agentId: string | undefined;
  onRetry: () => void;
  centered?: boolean;
}): React.JSX.Element {
  const failure = failureShown({
    surface: FAILURE_SURFACE.AGENT_TRANSCRIPT_READ,
    cause: failedWith ?? FAILURE_CONDITION.UNREAD,
    about: { agentId },
  });

  return centered ? (
    <ErrorState failure={failure} onRetry={onRetry} placement={ERROR_STATE_PLACEMENT.CENTERED}>
      {TRANSCRIPT_FAILED_LINE}
    </ErrorState>
  ) : (
    <ErrorState failure={failure} onRetry={onRetry}>
      {TRANSCRIPT_FAILED_LINE}
    </ErrorState>
  );
}

interface OlderFailure {
  readonly failedWith: unknown;
  readonly agentId: string | undefined;
  readonly onRetry: () => void;
}

export function OlderReadFailed(failure: OlderFailure): React.JSX.Element {
  return (
    <div
      className={`${FLOATING_OVER_LOG_CLASS} top-ui-8 z-1 max-w-conversation-older bg-well px-list-inset py-tight-gap`}
    >
      <GapReadFailed {...failure} />
    </div>
  );
}

export function GapReadFailed({ failedWith, agentId, onRetry }: OlderFailure): React.JSX.Element {
  const failure = failureShown({
    surface: FAILURE_SURFACE.AGENT_TRANSCRIPT_OLDER_READ,
    cause: failedWith ?? FAILURE_CONDITION.UNREAD,
    about: { agentId },
  });

  return (
    <ErrorState failure={failure} onRetry={onRetry}>
      {OLDER_FAILED_LINE}
    </ErrorState>
  );
}

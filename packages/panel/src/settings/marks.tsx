import { type FailureFacts, failureFactsSchema } from "@repo/features/failure-facts";
import type { FailureAbout, FailureSurface } from "@repo/features/shown-failure";
import { ErrorState, SettingsLine } from "@repo/ui";
import type { ShownError } from "@repo/ui/reported-failure";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { Predicate, Schema } from "effect";
import { actFailureFacts } from "../act.js";
import { readFailedShown } from "../failure-report.js";

const isFailureFacts = Schema.is(failureFactsSchema);

/**
 * What failed beneath a read's failure, as the host named it: an act's
 * refusal's facts, or the facts a live read's failure (`LiveReadFailed`) or
 * a failure answered in band carries as its cause; none where it named none.
 */
function beneathOf(error: unknown): FailureFacts | undefined {
  const cause = Predicate.hasProperty(error, "cause") ? error.cause : undefined;

  return actFailureFacts(error) ?? (isFailureFacts(cause) ? cause : undefined);
}

/** A card's line where the read of its rows did not land: the read failure, then Retry, in the rows' place. */
export function ReadFailed({
  line,
  surface,
  about,
  error,
  onRetry,
}: {
  line: string;
  /** Where the read failed, which its report names. */
  surface: FailureSurface;
  /** The ids the read was about, which its report names too. */
  about?: FailureAbout;
  /**
   * What the read failed with (its act's refusal, its live read's failure,
   * or the failure its act answered), whose report carries what failed
   * beneath it where the host named it, and unread where it did not.
   * Required, so no read's failure is reported without it; `undefined` only
   * where the read holds nothing beneath it.
   */
  error: unknown;
  onRetry?: (() => void) | undefined;
}): React.JSX.Element {
  return (
    <SettingsLine>
      <ErrorState failure={readFailedShown(surface, beneathOf(error), about)} onRetry={onRetry}>
        {line}
      </ErrorState>
    </SettingsLine>
  );
}

/**
 * A row's error line kept masked in a screen recording, though the page
 * around it shows its own words, because a refusal the host or the service
 * words can quote what a person set or named.
 */
export function replayMaskedError(error: ShownError | undefined): ShownError | undefined {
  // Note that words saying nothing stay as they are, so the row still draws no line for them.
  const { words } = error ?? {};

  if (
    error === undefined ||
    words === undefined ||
    words === null ||
    words === false ||
    words === ""
  ) {
    return error;
  }

  return { ...error, words: <ReplayMask>{words}</ReplayMask> };
}

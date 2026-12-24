import { failureFactsSchema } from "@repo/features/failure-facts";
import type { FailureAbout, FailureSurface } from "@repo/features/shown-failure";
import { ErrorState, SettingsLine } from "@repo/ui";
import type { ShownError } from "@repo/ui/reported-failure";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { Predicate, Schema } from "effect";
import { actFailureFacts } from "../act.js";
import { readFailedShown } from "../failure-report.js";

const isFailureFacts = Schema.is(failureFactsSchema);

export function ReadFailed({
  line,
  surface,
  about,
  error,
  onRetry,
}: {
  line: string;
  surface: FailureSurface;
  about?: FailureAbout;
  error: unknown;
  onRetry?: (() => void) | undefined;
}): React.JSX.Element {
  const cause = Predicate.hasProperty(error, "cause") ? error.cause : undefined;
  const beneath = actFailureFacts(error) ?? (isFailureFacts(cause) ? cause : undefined);

  return (
    <SettingsLine>
      <ErrorState failure={readFailedShown(surface, beneath, about)} onRetry={onRetry}>
        {line}
      </ErrorState>
    </SettingsLine>
  );
}

export function replayMaskedError(error: ShownError | undefined): ShownError | undefined {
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

  return { ...error, words: <ReplayPrivate>{words}</ReplayPrivate> };
}

import type { ReactNode } from "react";
import type { ReportedFailure, Unreported } from "../../reported-failure.js";
import { ERROR_STATE_TIME, ErrorState } from "../error-state/error-state.js";
import { NOTE_LINE_LOOK, NoteLine } from "../note-line/note-line.js";

const ROW =
  "ui-turn-end flex w-full flex-wrap items-center justify-between gap-control-gap data-[centered]:justify-center";

const FAILED_LINE =
  "ui-turn-end-line m-0 min-w-0 flex-1 text-caption text-muted-foreground in-data-[centered]:flex-initial";

export function TurnEnd({
  failure,
  press,
  centered = false,
  children,
}: {
  failure?: ReportedFailure | Unreported | undefined;
  press?: ReactNode;
  centered?: boolean;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div className={ROW} data-centered={centered ? "" : undefined}>
      {failure === undefined ? (
        <NoteLine look={NOTE_LINE_LOOK.INSET} data-ended="">
          <span className="ui-turn-end-words">{children}</span>
        </NoteLine>
      ) : (
        <div className={FAILED_LINE} data-ended="" data-failed="">
          <ErrorState
            failure={failure}
            time={ERROR_STATE_TIME.PAST}
            also={centered ? undefined : press}
          >
            {children}
          </ErrorState>
        </div>
      )}
      {failure === undefined || centered ? press : null}
    </div>
  );
}

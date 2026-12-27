import type { Ref } from "react";
import { isReported, type ShownError } from "../../reported-failure.js";
import { BUTTON_SIZE } from "../button/button.js";
import { FailureCopy } from "../failure-copy/failure-copy.js";

export function ErrorWords({
  ref,
  error,
}: {
  ref: Ref<HTMLSpanElement>;
  error: ShownError;
}): React.JSX.Element {
  return (
    <span className="ui-error-line-said flex min-w-0 items-center gap-ui-4">
      <span ref={ref} className="ui-error-line-words min-w-0">
        {error.words}
      </span>
      {isReported(error.failure) ? (
        <span className="ui-error-line-copy flex flex-none">
          <FailureCopy failure={error.failure} size={BUTTON_SIZE.COMPACT} />
        </span>
      ) : null}
    </span>
  );
}

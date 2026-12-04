import { useEffect } from "react";
import { EmptyState } from "./empty-state.js";
import { GLYPH } from "./glyph.js";
import { Screen } from "./screen.js";

const FAILURE_WORDS = {
  TITLE: "Something went wrong",
  DESCRIPTION: "This screen could not be drawn.",
} as const;

export function ScreenFailure({
  error,
  retry,
}: {
  readonly error: Error;
  readonly retry: () => Promise<void>;
}) {
  useEffect(() => console.error("A screen did not draw.", error), [error]);

  return (
    <Screen>
      <EmptyState
        title={FAILURE_WORDS.TITLE}
        symbol={GLYPH.FAILED}
        description={FAILURE_WORDS.DESCRIPTION}
        retry={() => void retry()}
      />
    </Screen>
  );
}

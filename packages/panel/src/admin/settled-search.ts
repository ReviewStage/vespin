import { useWait } from "@repo/ui";
import { Duration, Effect } from "effect";
import { useEffect, useState } from "react";
import { SEARCH_DEBOUNCE_MS } from "./routing.js";

export function useSettledSearch(term: string | undefined): string | undefined {
  const rest = useWait();
  const [rested, setRested] = useState(term);
  useEffect(() => {
    rest.start(
      Effect.andThen(
        Effect.sleep(Duration.millis(SEARCH_DEBOUNCE_MS)),
        Effect.sync(() => setRested(term)),
      ),
    );
  }, [term, rest]);

  return rested;
}

import { ADMIN_USERS_SEARCH_MAX_LENGTH } from "@repo/features/admin-wire";
import { useWait } from "@repo/ui";
import { Duration, Effect } from "effect";
import { useEffect, useState } from "react";
import { useAdminDoors } from "./admin-doors.js";
import { SEARCH_DEBOUNCE_MS, searchTerm } from "./routing.js";

function useSettledSearch(term: string | undefined): string | undefined {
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

export interface AdminSearch {
  readonly query: string;
  readonly changeQuery: (typed: string) => void;
  readonly settled: string | undefined;
}

export function useAdminSearch(): AdminSearch {
  const { address } = useAdminDoors();
  const [query, setQuery] = useState(() => address?.search() ?? "");

  const changeQuery = (typed: string) => {
    const next = typed.slice(0, ADMIN_USERS_SEARCH_MAX_LENGTH);
    setQuery(next);
    address?.keepSearch(next.trim());
  };

  useEffect(() => address?.onSearchMoved(() => setQuery(address.search())), [address]);

  return { query, changeQuery, settled: useSettledSearch(searchTerm(query)) };
}

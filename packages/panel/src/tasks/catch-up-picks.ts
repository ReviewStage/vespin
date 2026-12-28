import { catchUpDraft } from "@repo/features/catch-up-model";
import type { InboxKnownAsk } from "@repo/features/inbox-list-model";
import type { InboxItem } from "@repo/features/inbox-wire";
import { createContext, useContext, useMemo, useState } from "react";
import type { TaskInboxControl } from "./use-task-inbox.js";

export const CatchUpPicksContext = createContext(false);

export function useCatchUpPicks(
  inbox: TaskInboxControl,
  item: InboxItem,
  ask: InboxKnownAsk | undefined,
): TaskInboxControl {
  const recommends = useContext(CatchUpPicksContext);
  const [ownOn, setOwnOn] = useState<string | undefined>(undefined);
  const seen = recommends && ownOn !== item.id ? ask : undefined;

  return useMemo(() => {
    if (seen === undefined) return inbox;
    const draftOf: TaskInboxControl["draftOf"] = (on) => catchUpDraft(seen, inbox.draftOf(on));

    return {
      ...inbox,
      draftOf,
      onPicks: (on, picks) => {
        setOwnOn(on.id);
        inbox.onPicks(on, picks);
      },
      onHeld: (on, next) => {
        setOwnOn(on.id);
        inbox.onPicks(on, draftOf(on));
        inbox.onHeld(on, next);
      },
    };
  }, [inbox, seen]);
}

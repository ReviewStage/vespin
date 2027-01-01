import type { ListedAgent } from "@repo/features/agent-wire";
import type { InboxRow } from "@repo/features/inbox-digest";
import type { FeedEntry } from "@repo/features/inbox-feed-model";
import type { InboxAnyHolder } from "@repo/features/inbox-list-model";
import type { HeldStanding } from "@repo/host/held-read";
import { type HeldValue, heldValue, useHeldValue } from "@repo/ui-native/held-value";

import { Equal } from "effect";
import {
  createContext,
  createElement,
  type ReactNode,
  useContext,
  useLayoutEffect,
  useMemo,
  useState,
} from "react";

export interface FeedEntriesRead {
  readonly entries: readonly FeedEntry<InboxAnyHolder, InboxRow, ListedAgent>[];
  readonly groupsRead: boolean;
  readonly threads: HeldStanding;
  readonly retryThreads: () => void;
  readonly readerId: string | undefined;
  readonly workspaceId: string | undefined;
  readonly onAtEnd: ((atEnd: boolean) => void) | undefined;
  readonly retryOlder: (() => void) | undefined;
}

export const SharedFeedContext = createContext<HeldValue<FeedEntriesRead> | undefined>(undefined);

export function SharedFeedProvider({
  useFeed,
  children,
}: {
  readonly useFeed: () => FeedEntriesRead;
  readonly children?: ReactNode;
}) {
  const feed = useFeed();
  const [held] = useState(() => heldValue(feed));

  useLayoutEffect(() => held.set(feed), [held, feed]);

  return createElement(SharedFeedContext, { value: held }, children);
}

export function useSharedFeedOf<S>(select: (feed: FeedEntriesRead) => S): S {
  const held = useContext(SharedFeedContext);

  if (held === undefined) throw new Error("The Inbox feed is read outside InboxFeedProvider.");

  return useHeldValue(held, select);
}

export function useSharedFeedAnswer<A>(
  derive: (entries: FeedEntriesRead["entries"], readerId: string | undefined) => A,
): A {
  const select = useMemo(() => {
    let last: (Pick<FeedEntriesRead, "entries" | "readerId"> & { readonly answer: A }) | undefined;

    return ({ entries, readerId }: FeedEntriesRead): A => {
      if (last !== undefined && last.entries === entries && last.readerId === readerId)
        return last.answer;

      const derived = derive(entries, readerId);

      const answer =
        last !== undefined && Equal.equals(last.answer, derived) ? last.answer : derived;

      last = { entries, readerId, answer };

      return answer;
    };
  }, [derive]);

  return useSharedFeedOf(select);
}

import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import type { InboxItemReads } from "@repo/features/inbox-digest";
import type { InboxItem } from "@repo/features/inbox-wire";
import type { AppInboxItems, AppInboxTaskHolding } from "@repo/host/app-state";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import { useMutation } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { inboxItemsRetryMutation } from "../live-reads.js";
import { INBOX_ITEMS_REACH, useInboxItems } from "./use-inbox-items.js";

export interface InboxHolding {
  readonly id: string;
  readonly updatedAt: number;
}

export interface HolderInboxItems {
  readonly items: InboxItemReads;
  readonly failed: boolean;
  readonly pending: boolean;
  readonly current: ReadonlySet<string>;
  readonly feedHoldsNothing: ReadonlySet<string>;
  readonly onRetry: () => void;
}

export const NO_HOLDINGS: readonly InboxHolding[] = [];

export function taskHoldings(holdings: readonly AppInboxTaskHolding[]): readonly InboxHolding[] {
  return holdings.map(({ taskId, updatedAt }) => ({ id: taskId, updatedAt }));
}

function newest(items: readonly InboxItem[]): number {
  return items.reduce((latest, item) => Math.max(latest, item.updatedAt), Number.NEGATIVE_INFINITY);
}

const NOTHING_HELD: InboxItemReads = new Map();

type Fed = AppInboxItems[typeof INBOX_SCOPE_KIND.TASK] | undefined;

function feedStanding(fed: Fed, holdings: readonly InboxHolding[]): InboxItemReads {
  if (fed === undefined) return NOTHING_HELD;
  const standing = new Map(Object.entries(fed));

  for (const holding of holdings) {
    if (!standing.has(holding.id)) standing.set(holding.id, []);
  }

  return standing;
}

function currentOf(
  pushed: InboxItemReads,
  holdings: readonly InboxHolding[],
  fed: Fed,
): ReadonlySet<string> {
  const byId = new Map<string, InboxHolding>();

  for (const holding of holdings) {
    if (!byId.has(holding.id)) byId.set(holding.id, holding);
  }

  return new Set(
    [...pushed].flatMap(([id, held]) => {
      const holding = byId.get(id);
      const absentFromFeed = fed !== undefined && !Object.hasOwn(fed, id);

      return holding === undefined || absentFromFeed || newest(held) >= holding.updatedAt
        ? [id]
        : [];
    }),
  );
}

export function useHolderInboxItems(holdings: readonly InboxHolding[]): HolderInboxItems {
  const feed = useInboxItems(INBOX_ITEMS_REACH.WHOLE);
  const { mutate: retry } = useMutation(inboxItemsRetryMutation());
  const onRetry = useCallback(() => retry(), [retry]);
  const fed = heldValue(feed)?.[INBOX_SCOPE_KIND.TASK];

  const read = useMemo(() => {
    const items = feedStanding(fed, holdings);

    return {
      items,
      current: currentOf(items, holdings, fed),
      feedHoldsNothing: new Set(
        fed === undefined
          ? []
          : holdings.flatMap((each) => (Object.hasOwn(fed, each.id) ? [] : [each.id])),
      ),
    };
  }, [fed, holdings]);

  const failed = holdings.length > 0 && feed.standing === HELD_STANDING.NEVER_FAILED;

  return {
    ...read,
    failed,
    pending: !failed && holdings.some((holding) => !read.current.has(holding.id)),
    onRetry,
  };
}

import {
  SHARE_DESTINATION_KIND,
  type ShareDestination,
  type ShareDestinationKind,
} from "./ios-share-wire.js";
import { matchesTokens, searchTokens } from "./search-tokens.js";

const RECENT_COUNT = 5;

export const SHARE_PAGE_WORDS = {
  TITLE: "New message",
  TO_LEAD: "To:",
  PLACEHOLDER: "Add a message",
  RECENT: "Recent",
  NO_MATCH: "No matches",
  CANCEL: "Cancel",
  BACK: "Back",
  NOT_SENT: "It didn't go. Send again to try it.",
} as const;

const KIND_ORDER: readonly ShareDestinationKind[] = [
  SHARE_DESTINATION_KIND.MANAGER,
  SHARE_DESTINATION_KIND.THREAD,
  SHARE_DESTINATION_KIND.AGENT,
];

export interface SharePicked extends Pick<ShareDestination, "id" | "kind"> {
  readonly thread?: string | undefined;
}

export interface ShareOpenThread {
  readonly to: string;
  readonly root: string;
}

export function sharePickedOf(
  picked: Pick<ShareDestination, "id" | "kind"> | undefined,
  open: ShareOpenThread | undefined,
): SharePicked | undefined {
  if (picked === undefined) return undefined;
  const { id, kind } = picked;

  return kind === SHARE_DESTINATION_KIND.MANAGER && open?.to === id
    ? { id, kind, thread: open.root }
    : { id, kind };
}

interface ShareKindSection {
  readonly kind: ShareDestinationKind;
  readonly rows: readonly ShareDestination[];
}

export interface ShareSections {
  readonly recent: readonly ShareDestination[];
  readonly kinds: readonly ShareKindSection[];
}

function rowWords(row: ShareDestination): readonly string[] {
  switch (row.kind) {
    case SHARE_DESTINATION_KIND.MANAGER:
      return [row.name];
    case SHARE_DESTINATION_KIND.AGENT:
      return [row.name, row.task];
    case SHARE_DESTINATION_KIND.THREAD:
      return [row.title, row.holder];
  }
}

function ofKind(
  rows: readonly ShareDestination[],
  kind: ShareDestinationKind,
  left: ReadonlySet<string>,
): ShareKindSection {
  return {
    kind,
    rows: rows
      .filter((row) => row.kind === kind && !left.has(row.id))
      .toSorted((a, b) => b.at - a.at),
  };
}

export function shareSections(rows: readonly ShareDestination[], search: string): ShareSections {
  const tokens = searchTokens(search);
  const searching = tokens.length > 0;

  const found = searching ? rows.filter((row) => matchesTokens(rowWords(row), tokens)) : rows;

  const recent = searching ? [] : found.toSorted((a, b) => b.at - a.at).slice(0, RECENT_COUNT);

  const shown = new Set(recent.map((row) => row.id));

  const kinds = KIND_ORDER.flatMap((kind) => {
    const section = ofKind(found, kind, shown);

    return section.rows.length > 0 ? [section] : [];
  });

  return { recent, kinds };
}

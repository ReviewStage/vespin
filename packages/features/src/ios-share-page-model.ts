import {
  SHARE_DESTINATION_KIND,
  type ShareDestination,
  type ShareDestinationKind,
} from "./ios-share-wire.js";
import { matchesTokens, searchTokens } from "./search-tokens.js";

const RECENT_COUNT = 5;

export const SHARE_NEW_TASK_ID = "new-task";

export const SHARE_PAGE_WORDS = {
  TITLE: "Send to",
  SEARCH: "Managers, tasks, agents, threads",
  PLACEHOLDER: "Add a message",
  NEW_TASK: "New task",
  RECENT: "Recent",
  NO_MATCH: "No matches",
  CANCEL: "Cancel",
  places: (count: number) => `${count} places`,
  notSent: (count: number) =>
    count === 1
      ? "It didn't go to one place. Send again to try it."
      : `It didn't go to ${count} places. Send again to try them.`,
} as const;

export const SHARE_KIND_HEADING = {
  [SHARE_DESTINATION_KIND.MANAGER]: "Managers",
  [SHARE_DESTINATION_KIND.THREAD]: "Inbox",
  [SHARE_DESTINATION_KIND.TASK]: "Tasks",
  [SHARE_DESTINATION_KIND.AGENT]: "Agents",
} as const satisfies Record<ShareDestinationKind, string>;

const KIND_ORDER: readonly ShareDestinationKind[] = [
  SHARE_DESTINATION_KIND.MANAGER,
  SHARE_DESTINATION_KIND.THREAD,
  SHARE_DESTINATION_KIND.TASK,
  SHARE_DESTINATION_KIND.AGENT,
];

export interface ShareKindSection {
  readonly kind: ShareDestinationKind;
  readonly rows: readonly ShareDestination[];
}

export interface ShareSections {
  readonly recent: readonly ShareDestination[];
  readonly kinds: readonly ShareKindSection[];
}

export function shareDestinationName(row: ShareDestination): string {
  return row.kind === SHARE_DESTINATION_KIND.THREAD ? row.title : row.name;
}

function rowWords(row: ShareDestination): readonly string[] {
  switch (row.kind) {
    case SHARE_DESTINATION_KIND.MANAGER:
    case SHARE_DESTINATION_KIND.TASK:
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

export function shareToLabel(names: readonly string[]): string | undefined {
  const [only] = names;

  if (only === undefined) return undefined;

  return names.length === 1 ? only : SHARE_PAGE_WORDS.places(names.length);
}

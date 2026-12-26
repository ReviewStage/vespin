import {
  SHARE_DESTINATION_KIND,
  type ShareDestination,
  type ShareDestinations,
} from "./ios-share-wire.js";
import { matchesTokens, searchTokens } from "./search-tokens.js";

export const SHARE_PAGE_WORDS = {
  TITLE: "New message",
  TO_LEAD: "To:",
  PLACEHOLDER: "Add a message",
  NO_MATCH: "No matches",
  CANCEL: "Cancel",
  BACK: "Back",
  NOT_SENT: "It didn't go. Send again to try it.",
} as const;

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

export type ShareRecipient = Exclude<
  ShareDestination,
  { readonly kind: typeof SHARE_DESTINATION_KIND.THREAD }
>;

function isRecipient(row: ShareDestination): row is ShareRecipient {
  return row.kind !== SHARE_DESTINATION_KIND.THREAD;
}

const KIND_RANK = {
  [SHARE_DESTINATION_KIND.MANAGER]: 0,
  [SHARE_DESTINATION_KIND.AGENT]: 1,
} as const satisfies Record<ShareRecipient["kind"], number>;

export function shareRecipients(
  destinations: ShareDestinations | undefined,
): readonly ShareRecipient[] {
  if (destinations === undefined) return [];
  const { chief, rows } = destinations;

  const ranked = rows
    .filter(isRecipient)
    .toSorted((a, b) => KIND_RANK[a.kind] - KIND_RANK[b.kind] || b.at - a.at);

  return chief === undefined ? ranked : [chief, ...ranked];
}

function recipientWords(row: ShareRecipient): readonly string[] {
  return row.kind === SHARE_DESTINATION_KIND.AGENT ? [row.name, row.task] : [row.name];
}

export function matchingShareRecipients(
  recipients: readonly ShareRecipient[],
  search: string,
): readonly ShareRecipient[] {
  const tokens = searchTokens(search);

  return recipients.filter((row) => matchesTokens(recipientWords(row), tokens));
}

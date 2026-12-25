import type { COMPOSER_DRAFT_PLACE, ComposerDraftPlace } from "./composer-draft-wire.js";
import { fileMarker, writtenMarkers } from "./file-marker.js";
import type { DraftPicks } from "./inbox-draft.js";

export function withLocalAttachmentMarkers(
  text: string,
  attachmentNames: readonly string[],
): string {
  if (attachmentNames.length === 0) return text;
  const present = new Set(writtenMarkers(text).map((marker) => marker.name));
  const missing = attachmentNames.flatMap((name) => (present.has(name) ? [] : [fileMarker(name)]));

  if (missing.length === 0) return text;
  const markers = missing.join(" ");

  return text.trim() === "" ? `${markers} ` : `${text.trimEnd()} ${markers} `;
}

export interface AgentDraftPicks {
  readonly picks: DraftPicks;
  readonly revision?: number | undefined;
}

export type AgentDraftPlace = Extract<
  ComposerDraftPlace,
  { readonly kind: typeof COMPOSER_DRAFT_PLACE.AGENT }
>;

export type InboxDraftPlace = Extract<
  ComposerDraftPlace,
  { readonly kind: typeof COMPOSER_DRAFT_PLACE.INBOX }
>;

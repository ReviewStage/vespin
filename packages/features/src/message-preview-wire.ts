import { isUuid } from "@repo/wire";
import type { MessagePreview, MessagePreviewPicture } from "@repo/wire/messages";
import { AGENT_BOUNDS } from "./agent-wire.js";
import { LINK_DESTINATION, linkOf, mentionMarkdownLink, readLink } from "./link-grammar.js";
import type { MessageFileChip } from "./message-files.js";

export {
  MESSAGE_PREVIEW_SOURCE,
  type MessagePreview,
  messagePreviewAnswerSchema,
  messagePreviewSchema,
} from "@repo/wire/messages";

export const MESSAGE_PREVIEW_BOUNDS = {
  MAX_TEXT_CHARS: 4_000,
  MAX_CARDS: 3,
  MAX_PICTURES: AGENT_BOUNDS.MAX_ATTACHMENTS,
} as const;

export const QUOTE_PLACE = {
  CHAT: "chat",
  THREAD: "thread",
} as const;

export interface LinkedMessageKey {
  readonly agentId: string;
  readonly messageId: string;
}

export type QuotePlace =
  | { readonly kind: typeof QUOTE_PLACE.CHAT; readonly agentId: string }
  | {
      readonly kind: typeof QUOTE_PLACE.THREAD;
      readonly agentId: string;
      readonly messageIds: ReadonlySet<string>;
    };

const LINK_CANDIDATE = /[a-z][a-z\d+.-]*:\/\/[^\s<>()[\]"'`]+/giu;

const CODE = /```[\s\S]*?```|`[^`\n]*`/gu;

const TRAILING_PUNCTUATION = /[.,;:!?*_~]+$/u;

export function linkedMessageOf(target: string): LinkedMessageKey | undefined {
  const place = readLink(target)?.place;

  return place?.kind === LINK_DESTINATION.MESSAGE && place.taskId === undefined
    ? { agentId: place.agentId, messageId: place.messageId }
    : undefined;
}

const FORWARDED_LABEL = "Forwarded message";

export function forwardedMessageLine(linked: LinkedMessageKey, workspace: string): string {
  const { agentId, messageId } = linked;

  return mentionMarkdownLink(
    FORWARDED_LABEL,
    linkOf({ kind: LINK_DESTINATION.MESSAGE, agentId, messageId }, workspace),
  );
}

export interface MessageLinkTarget {
  readonly linked: LinkedMessageKey;
  readonly target: string;
}

function messageLinkTargetsIn(
  text: string,
  most: number = MESSAGE_PREVIEW_BOUNDS.MAX_CARDS,
): readonly MessageLinkTarget[] {
  const found = new Map<string, Set<string>>();
  const ordered: MessageLinkTarget[] = [];

  for (const [candidate] of text.replaceAll(CODE, " ").matchAll(LINK_CANDIDATE)) {
    if (ordered.length === most) break;
    const target = candidate.replace(TRAILING_PUNCTUATION, "");
    const linked = linkedMessageOf(target);

    if (linked === undefined) continue;
    const ofAgent = found.get(linked.agentId) ?? new Set<string>();

    if (ofAgent.has(linked.messageId)) continue;
    found.set(linked.agentId, ofAgent.add(linked.messageId));
    ordered.push({ linked, target });
  }

  return ordered;
}

export function messageLinksIn(
  text: string,
  most: number = MESSAGE_PREVIEW_BOUNDS.MAX_CARDS,
): readonly LinkedMessageKey[] {
  return messageLinkTargetsIn(text, most).map(({ linked }) => linked);
}

export function withoutMessageLinks(text: string): string {
  return text.replace(LINK_CANDIDATE, (candidate) =>
    linkedMessageOf(candidate.replace(TRAILING_PUNCTUATION, "")) === undefined ? candidate : " ",
  );
}

function isChatLineLink(linked: LinkedMessageKey, agentId: string): boolean {
  return linked.agentId === agentId && !isUuid(linked.messageId);
}

function readByEveryReaderOf(place: QuotePlace, linked: LinkedMessageKey): boolean {
  return place.kind === QUOTE_PLACE.CHAT
    ? isChatLineLink(linked, place.agentId)
    : linked.agentId === place.agentId && place.messageIds.has(linked.messageId);
}

export function privateLinkTargetsIn(
  text: string,
  place: QuotePlace,
  most: number = MESSAGE_PREVIEW_BOUNDS.MAX_CARDS,
): readonly MessageLinkTarget[] {
  return messageLinkTargetsIn(text, most).filter(
    ({ linked }) => !readByEveryReaderOf(place, linked),
  );
}

export function privateLinksIn(
  text: string,
  place: QuotePlace,
  most: number = MESSAGE_PREVIEW_BOUNDS.MAX_CARDS,
): readonly LinkedMessageKey[] {
  return privateLinkTargetsIn(text, place, most).map(({ linked }) => linked);
}

interface PreviewedAttachment {
  readonly id?: string;
  readonly mediaType: string;
  readonly name?: string | undefined;
  readonly caption?: string | undefined;
}

export function previewPicturesOf(
  attachments: readonly PreviewedAttachment[],
): readonly MessagePreviewPicture[] {
  return attachments
    .flatMap(({ id, mediaType, name, caption }) =>
      id === undefined || !mediaType.startsWith("image/")
        ? []
        : [{ id, mediaType, name: name ?? caption ?? mediaType }],
    )
    .slice(0, MESSAGE_PREVIEW_BOUNDS.MAX_PICTURES);
}

export function previewPictureFiles(
  preview: Pick<MessagePreview, "pictures">,
): readonly MessageFileChip[] {
  return (preview.pictures ?? []).map(({ id, name, mediaType }) => ({
    name,
    mediaType,
    url: "",
    pictureId: id,
  }));
}

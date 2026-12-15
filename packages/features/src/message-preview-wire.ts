import { isUuid, literalsReadingUnknown } from "@repo/wire";
import { Schema as EffectSchema } from "effect";
import { LINK_DESTINATION, readLink } from "./link-grammar.js";
import { MANAGER_CHAT_AUTHOR } from "./manager-chat-live.js";

export const MESSAGE_PREVIEW_BOUNDS = {
  MAX_TEXT_CHARS: 4_000,
  MAX_CARDS: 3,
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

export const MESSAGE_PREVIEW_SOURCE = {
  CHAT: "chat",
  THREAD: "thread",
} as const;

export const messagePreviewSchema = EffectSchema.Struct({
  authorKind: literalsReadingUnknown(Object.values(MANAGER_CHAT_AUTHOR), MANAGER_CHAT_AUTHOR.AGENT),
  authorUserId: EffectSchema.optionalKey(EffectSchema.String),
  authorName: EffectSchema.String,
  authorPicture: EffectSchema.optionalKey(EffectSchema.String),
  at: EffectSchema.Number,
  sourceKind: literalsReadingUnknown(
    Object.values(MESSAGE_PREVIEW_SOURCE),
    MESSAGE_PREVIEW_SOURCE.CHAT,
  ),
  sourceName: EffectSchema.String,
  agentName: EffectSchema.optionalKey(EffectSchema.String),
  itemId: EffectSchema.optionalKey(EffectSchema.String),
  text: EffectSchema.String,
  cut: EffectSchema.optionalKey(EffectSchema.Boolean),
});

export type MessagePreview = typeof messagePreviewSchema.Type;

export const messagePreviewAnswerSchema = EffectSchema.Struct({ preview: messagePreviewSchema });

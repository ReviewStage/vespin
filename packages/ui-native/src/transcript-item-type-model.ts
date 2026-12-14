import { CHAT_PIECE } from "@repo/features/chat-picture-places";
import { TRANSCRIPT_ITEM, type TranscriptItem } from "./transcript-model.js";

export const SAID_ROW = {
  CARD: "said-card",
  CARD_MEDIA: "said-card-media",
  INBOX: "said-inbox",
  CHANNEL: "said-channel",
  CHANNEL_MEDIA: "said-channel-media",
  SENT: "said-sent",
  SENT_MEDIA: "said-sent-media",
  RECEIVED: "said-received",
  RECEIVED_MEDIA: "said-received-media",
} as const;

export type SaidRow = (typeof SAID_ROW)[keyof typeof SAID_ROW];

export type TranscriptItemType =
  | Exclude<TranscriptItem["kind"], typeof TRANSCRIPT_ITEM.SAID>
  | SaidRow;

type SaidItem = Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.SAID }>;

const SAID_BY_MEDIA = {
  CARD: { PLAIN: SAID_ROW.CARD, MEDIA: SAID_ROW.CARD_MEDIA },
  CHANNEL: { PLAIN: SAID_ROW.CHANNEL, MEDIA: SAID_ROW.CHANNEL_MEDIA },
  SENT: { PLAIN: SAID_ROW.SENT, MEDIA: SAID_ROW.SENT_MEDIA },
  RECEIVED: { PLAIN: SAID_ROW.RECEIVED, MEDIA: SAID_ROW.RECEIVED_MEDIA },
} as const;

function holdsMedia(item: SaidItem): boolean {
  return (
    (item.pictures?.length ?? 0) > 0 ||
    (item.shown?.length ?? 0) > 0 ||
    (item.files?.length ?? 0) > 0 ||
    (item.wordPictures?.size ?? 0) > 0 ||
    (item.placed?.some((piece) => piece.kind === CHAT_PIECE.PICTURES) ?? false)
  );
}

function saidRow(item: SaidItem): SaidRow {
  if (item.channel !== undefined && item.inbox !== undefined) return SAID_ROW.INBOX;

  const writer =
    item.channel !== undefined
      ? SAID_BY_MEDIA.CHANNEL
      : item.card !== undefined
        ? SAID_BY_MEDIA.CARD
        : item.received
          ? SAID_BY_MEDIA.RECEIVED
          : SAID_BY_MEDIA.SENT;

  return holdsMedia(item) ? writer.MEDIA : writer.PLAIN;
}

export function transcriptItemType(item: TranscriptItem): TranscriptItemType {
  return item.kind === TRANSCRIPT_ITEM.SAID ? saidRow(item) : item.kind;
}

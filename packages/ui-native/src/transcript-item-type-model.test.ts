import { CHAT_PIECE } from "@repo/features/chat-picture-places";
import { describe, expect, it } from "vitest";
import { SAID_ROW, transcriptItemType } from "./transcript-item-type-model.js";
import { CARD_LEAD, TRANSCRIPT_ITEM, type TranscriptItem } from "./transcript-model.js";

type SaidItem = Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.SAID }>;

const PICTURE = { key: "p1", name: "shot.png", url: undefined, pictureId: "pic-1" };

const SENDER = { name: "Release manager", manager: true, userId: undefined };

function said(over: Partial<SaidItem> = {}): TranscriptItem {
  return {
    kind: TRANSCRIPT_ITEM.SAID,
    place: { message: "m1", row: "m1", member: undefined, piece: "line" },
    depth: 0,
    words: "Shipped.",
    sender: "Ada",
    received: true,
    by: undefined,
    at: undefined,
    stamp: undefined,
    joinsAbove: false,
    joinsBelow: false,
    ...over,
  };
}

describe("a transcript row's recycling type", () => {
  it("keeps a row's kind for every row but a message", () => {
    const item: TranscriptItem = {
      kind: TRANSCRIPT_ITEM.WORDS,
      words: "Reading the diff",
      place: { message: "m2", row: "m2", member: undefined, piece: "line" },
      depth: 0,
    };

    expect(transcriptItemType(item)).toBe(TRANSCRIPT_ITEM.WORDS);
  });

  it("parts the reader's own lines from those they received", () => {
    expect(transcriptItemType(said({ received: false }))).toBe(SAID_ROW.SENT);
    expect(transcriptItemType(said({ received: true }))).toBe(SAID_ROW.RECEIVED);
  });

  it("parts a message holding pictures, shown media or files from one of words alone", () => {
    expect(transcriptItemType(said({ pictures: [PICTURE] }))).toBe(SAID_ROW.RECEIVED_MEDIA);
    expect(transcriptItemType(said({ received: false, files: [] }))).toBe(SAID_ROW.SENT);
    expect(
      transcriptItemType(
        said({
          channel: SENDER,
          placed: [{ kind: CHAT_PIECE.WORDS, text: "Here" }],
        }),
      ),
    ).toBe(SAID_ROW.CHANNEL);
    expect(
      transcriptItemType(
        said({
          channel: SENDER,
          placed: [
            { kind: CHAT_PIECE.WORDS, text: "Here" },
            { kind: CHAT_PIECE.PICTURES, pictures: [] },
          ],
        }),
      ),
    ).toBe(SAID_ROW.CHANNEL_MEDIA);
  });

  it("counts a picture placed among the words as media", () => {
    const inline = new Map([["shot.png", PICTURE]]);

    expect(transcriptItemType(said({ received: false, wordPictures: inline }))).toBe(
      SAID_ROW.SENT_MEDIA,
    );
    expect(transcriptItemType(said({ wordPictures: inline }))).toBe(SAID_ROW.RECEIVED_MEDIA);
    expect(transcriptItemType(said({ channel: SENDER, wordPictures: inline }))).toBe(
      SAID_ROW.CHANNEL_MEDIA,
    );
  });

  it("parts an opening card carrying pictures from one without", () => {
    const card = { lead: CARD_LEAD.PROMPT, title: "Fix", open: false };

    expect(transcriptItemType(said({ card, pictures: [PICTURE] }))).toBe(SAID_ROW.CARD_MEDIA);
  });

  it("gives a channel's Inbox reply and an opening card their own types", () => {
    expect(
      transcriptItemType(said({ channel: SENDER, inbox: { itemId: "i1", messageId: "m1" } })),
    ).toBe(SAID_ROW.INBOX);
    expect(
      transcriptItemType(said({ card: { lead: CARD_LEAD.PROMPT, title: "Fix", open: false } })),
    ).toBe(SAID_ROW.CARD);
  });

  it("draws a channel message as a channel row even where it carries a card", () => {
    expect(
      transcriptItemType(
        said({ channel: SENDER, card: { lead: CARD_LEAD.PROMPT, title: "Fix", open: false } }),
      ),
    ).toBe(SAID_ROW.CHANNEL);
  });
});

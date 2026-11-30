import { AGENT_BOUNDS } from "@repo/features/agent-wire";
import type { BrowserLivePickedElement } from "@repo/features/browser-live-wire";
import { describe, expect, it } from "vitest";
import { browserNoteCrop, browserNotesMessage, notesFit } from "./browser-notes.js";

/**
 * browser-notes.test.ts -- notes picked in a Browser tab make one message
 * of each note's words, the page it was picked on, and how the agent finds
 * its element, with its files attached by the names the words give them, and
 * the line the transcript draws of each element and its words; and they
 * fit a message only while its files, words, and bytes do.
 */

const CHECKOUT = { title: "Checkout · Acme", address: "https://localhost:3000/checkout" };

const BUTTON: BrowserLivePickedElement = {
  box: { x: 68, y: 65, width: 46, height: 15 },
  pageBox: { x: 136.4, y: 130, width: 92, height: 30.2 },
  tab: "page-1",
  ref: "e4182",
  selector: "form#checkout > button:nth-of-type(2)",
  role: "button",
  name: "Place order",
  tag: '<button class="btn btn-secondary" type="submit">',
  text: "Place order",
  crop: "QUJD",
};

const SUMMARY: BrowserLivePickedElement = {
  ...BUTTON,
  pageBox: { x: 24, y: 96, width: 612, height: 58 },
  ref: "e2207",
  selector: "p.summary",
  role: "",
  name: "",
  tag: '<p class="summary">',
  text: "Your order ships in 3 days",
  crop: "REVG",
};

describe("browserNotesMessage", () => {
  it("lists each note's words, the page it was picked on, and its element, its crop attached in order", () => {
    const message = browserNotesMessage([
      {
        words: "Make this the primary action ",
        element: BUTTON,
        page: CHECKOUT,
        attachments: [browserNoteCrop(BUTTON)],
      },
      {
        words: 'Say "ships" once',
        element: SUMMARY,
        page: { title: "Order placed", address: "https://localhost:3000/done" },
        attachments: [browserNoteCrop(SUMMARY)],
      },
    ]);

    expect(message.text).toBe(
      [
        "Notes on elements I picked in your browser:",
        "",
        '1. "Make this the primary action"',
        '   Page: "Checkout · Acme", https://localhost:3000/checkout',
        '   Element: button "Place order", form#checkout > button:nth-of-type(2)',
        "   Ref: e4182 on tab page-1, until the page reloads",
        '   Tag: <button class="btn btn-secondary" type="submit">',
        "   Box: 136,130 92×30 (CSS pixels of the visible page)",
        "   Files: note-1-element.jpg",
        "",
        '2. "Say \\"ships\\" once"',
        '   Page: "Order placed", https://localhost:3000/done',
        "   Element: p.summary",
        "   Ref: e2207 on tab page-1, until the page reloads",
        '   Tag: <p class="summary">',
        '   Text: "Your order ships in 3 days"',
        "   Box: 24,96 612×58 (CSS pixels of the visible page)",
        "   Files: note-2-element.jpg",
      ].join("\n"),
    );
    expect(message.attachments).toEqual([
      { name: "note-1-element.jpg", mediaType: "image/jpeg", data: "QUJD" },
      { name: "note-2-element.jpg", mediaType: "image/jpeg", data: "REVG" },
    ]);
    // The transcript draws the member's own words under each element, never the words above.
    expect(message.comment).toEqual({
      title: "Checkout · Acme",
      words: [
        '> button "Place order"',
        "",
        "Make this the primary action",
        "",
        "> p.summary",
        "",
        'Say "ships" once',
      ].join("\n"),
    });
  });
});

describe("notesFit", () => {
  it("holds no more notes than a message has files", () => {
    const note = {
      words: "Tighten",
      element: SUMMARY,
      page: CHECKOUT,
      attachments: [browserNoteCrop(SUMMARY)],
    };

    const most = Array.from({ length: AGENT_BOUNDS.MAX_ATTACHMENTS }, () => note);

    expect(notesFit(most)).toBe(true);
    expect(notesFit([...most, note])).toBe(false);
  });

  it("holds no more words than the line the transcript draws them in", () => {
    const note = { words: "x".repeat(1_000), element: SUMMARY, page: CHECKOUT, attachments: [] };

    expect(notesFit([note, note, note, note, note, note, note])).toBe(true);
    expect(notesFit([note, note, note, note, note, note, note, note])).toBe(false);
  });
});

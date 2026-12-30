import { expect, test } from "vitest";
import { lineWords, MARKDOWN_BLOCK, type MarkdownBlock, markdownBlocks } from "./markdown-model.js";
import { messageCardBlocks } from "./message-card-blocks-model.js";

const address = (messageId: string) =>
  `https://vespin.dev/stage/agent/2185d442-8e33-44f1-8765-51e918ffa629/message/${messageId}`;

const link = (messageId: string) => `[@Forwarded message](${address(messageId)})`;

function drawn(blocks: readonly MarkdownBlock[]): readonly unknown[] {
  return blocks.map((block) => {
    switch (block.kind) {
      case MARKDOWN_BLOCK.PARAGRAPH:
        return lineWords(block.runs);
      case MARKDOWN_BLOCK.MESSAGE:
        return { card: block.target, alone: block.alone !== undefined };
      case MARKDOWN_BLOCK.LIST:
        return block.items.map((item) => drawn(item.blocks));
      case MARKDOWN_BLOCK.QUOTE:
        return drawn(block.blocks);
      default:
        return block.kind;
    }
  });
}

function carded(words: string): readonly unknown[] {
  return drawn(
    messageCardBlocks(
      markdownBlocks(words, { repository: null, now: 0, zone: "UTC", typed: true }),
    ),
  );
}

const card = (messageId: string, alone: boolean) => ({ card: address(messageId), alone });

test("a link on its own line becomes the card, between the words around it", () => {
  expect(carded(`Ship this:\n${link("1")}\nThen rest.`)).toEqual([
    "Ship this:",
    card("1", true),
    "Then rest.",
  ]);
});

test("a link among words keeps its chip, with the card under the paragraph", () => {
  expect(carded(`After ${link("1")} we ship.\n\nThen rest.`)).toEqual([
    "After message Forwarded message we ship.",
    card("1", false),
    "Then rest.",
  ]);
});

test("a bare address, and a link in a list or a quote, are carded too", () => {
  expect(carded(`${address("1")}\n\n- ${link("2")}\n\n> ${link("3")}`)).toEqual([
    card("1", true),
    [[card("2", true)]],
    [card("3", true)],
  ]);
});

test("a message cards a linked message once in a paragraph, and three at most", () => {
  expect(carded(`${link("1")}\n${link("1")}`)).toEqual([
    card("1", true),
    "message Forwarded message",
  ]);

  const cards = carded(["1", "2", "3", "4"].map(link).join("\n\n"));

  expect(cards.slice(0, 3)).toEqual([card("1", true), card("2", true), card("3", true)]);
  expect(cards[3]).toEqual(expect.any(String));
});

test("a card says whether its link was the whole paragraph, so a refused one draws as before", () => {
  const whole = (words: string) =>
    messageCardBlocks(
      markdownBlocks(words, { repository: null, now: 0, zone: "UTC", typed: true }),
    ).flatMap((block) => (block.kind === MARKDOWN_BLOCK.MESSAGE ? [block.wholeParagraph] : []));

  expect(whole(link("1"))).toEqual([true]);
  expect(whole(`Before\n${link("1")}\nAfter`)).toEqual([false]);
});

test("other links and code stay as they are", () => {
  const words = `See https://example.com and \`${address("1")}\``;
  const blocks = markdownBlocks(words, { repository: null, now: 0, zone: "UTC", typed: true });

  expect(messageCardBlocks(blocks)).toEqual(blocks);
});

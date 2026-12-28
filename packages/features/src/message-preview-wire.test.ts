import { describe, expect, it } from "vitest";
import {
  linkedMessageOf,
  messageLinksIn,
  privateLinksIn,
  QUOTE_PLACE,
  withoutMessageLinks,
} from "./message-preview-wire.js";

const MANAGER = "7d3f0c1e-2b4a-4c8d-9e6f-1a2b3c4d5e6f";
const OTHER = "0b1c2d3e-4f50-4617-8293-a4b5c6d7e8f9";
const ROW = "11111111-2222-4333-8444-555555555555";

const link = (agentId: string, messageId: string) =>
  `https://vespin.dev/stage/agent/${agentId}/message/${messageId}`;

describe("a message link", () => {
  it("names the same message with its agent's task in the address or not", () => {
    const linked = { agentId: OTHER, messageId: ROW };

    expect(linkedMessageOf(link(OTHER, ROW))).toEqual(linked);
    expect(
      linkedMessageOf(`https://vespin.dev/stage/task/17/agent/${OTHER}/message/${ROW}`),
    ).toEqual(linked);
  });
});

describe("a sent message's private links", () => {
  it.each([
    {
      name: "a line of the same chat is read by everyone there; another Manager's is not",
      text: `See ${link(MANAGER, "a1b2c3d4")} and ${link(OTHER, "e5f6a7b8")}.`,
      place: { kind: QUOTE_PLACE.CHAT, agentId: MANAGER },
      private: [{ agentId: OTHER, messageId: "e5f6a7b8" }],
    },
    {
      name: "a thread's own message is read by everyone there; a chat line is not",
      text: `[this](${link(MANAGER, ROW)}) and <${link(MANAGER, "a1b2c3d4")}>`,
      place: { kind: QUOTE_PLACE.THREAD, agentId: MANAGER, messageIds: new Set([ROW]) },
      private: [{ agentId: MANAGER, messageId: "a1b2c3d4" }],
    },
    {
      name: "a link in code, a repeat, and one past the third card are left out",
      text: `\`${link(OTHER, "00000000")}\` ${link(OTHER, "a1")} ${link(OTHER, "a1")} ${link(OTHER, "a2")} ${link(OTHER, "a3")} ${link(OTHER, "a4")}`,
      place: { kind: QUOTE_PLACE.CHAT, agentId: MANAGER },
      private: ["a1", "a2", "a3"].map((messageId) => ({ agentId: OTHER, messageId })),
    },
  ])("$name", ({ text, place, private: expected }) => {
    expect(privateLinksIn(text, place)).toEqual(expected);
  });
});

it("words without message links keep every other link and leave no message to read", () => {
  const other = "https://github.com/acme/web/pull/1";
  const text = `See [this](${link(OTHER, "a1")}), ${link(OTHER, "a2")}. And ${other}`;
  const left = withoutMessageLinks(text);

  expect(messageLinksIn(left)).toEqual([]);
  expect(left).toContain(`And ${other}`);
});

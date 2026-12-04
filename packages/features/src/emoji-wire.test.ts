import { describe, expect, it } from "vitest";
import { emojiPresentation } from "./emoji-wire.js";

describe("emojiPresentation", () => {
  it.each([
    ["⚕", "⚕️"],
    ["☎", "☎️"],
    ["✈", "✈️"],
    ["⚙︎", "⚙️"],
    ["1⃣", "1️⃣"],
    ["👨‍⚕", "👨‍⚕️"],
    ["⚕️", "⚕️"],
    ["🚀", "🚀"],
    ["👍🏽", "👍🏽"],
    ["🇺🇸", "🇺🇸"],
  ])("draws %j as %j", (emoji, drawn) => {
    expect(emojiPresentation(emoji)).toBe(drawn);
  });
});

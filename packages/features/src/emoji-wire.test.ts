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
    ["☝🏽", "☝🏽"],
    ["🕵🏽‍♂", "🕵🏽‍♂️"],
    ["🇺🇸", "🇺🇸"],
    [Array(16).fill("⚕").join("\u200D"), Array(16).fill("⚕").join("\u200D")],
  ])("draws %j as %j", (emoji, drawn) => {
    expect(emojiPresentation(emoji)).toBe(drawn);
  });
});

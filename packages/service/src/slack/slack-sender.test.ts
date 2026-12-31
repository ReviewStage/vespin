import {
  MANAGER_FACE_CHARACTER,
  MANAGER_FACE_COLOR,
  type ManagerFace,
} from "@repo/features/manager-face";
import { describe, expect, it } from "vitest";
import { managerSlackFace } from "./slack-sender.js";

const ORIGIN = "https://app.test";

function slackFace(worn: Pick<ManagerFace, "emoji" | "glyph">) {
  const face = { character: MANAGER_FACE_CHARACTER.CAT, color: MANAGER_FACE_COLOR.BLUE, ...worn };

  return managerSlackFace({ face }, ORIGIN);
}

function pictureOf(query: Readonly<Record<string, string>>) {
  const asked = new URLSearchParams({ character: "cat", color: "blue", ...query, v: "5" });

  return { icon_url: `${ORIGIN}/api/slack/manager-face?${asked}` };
}

describe("managerSlackFace", () => {
  it.each([
    ["🚀", ":rocket:"],
    ["🦖", ":t-rex:"],
    ["❤️", ":heart:"],
  ])("names %s by its Slack shortcode alone", (emoji, shortcode) => {
    expect(slackFace({ emoji })).toEqual({ icon_emoji: shortcode });
  });

  it.each([
    ["Slack has no shortcode for", "🫩"],
    ["with a skin tone", "👍🏽"],
  ])("sends the picture of an emoji %s", (_, emoji) => {
    expect(slackFace({ emoji })).toEqual(pictureOf({ emoji }));
  });

  it("sends the picture of an icon face in its color", () => {
    expect(slackFace({ glyph: "rocket" })).toEqual(pictureOf({ glyph: "rocket" }));
  });
});

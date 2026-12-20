import { SENT_BLOCK } from "@repo/features/sent-turn-wire";
import { describe, expect, it } from "vitest";
import { sentBlocksOf } from "./sent-turn.js";

const PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

const image = {
  type: "image",
  source: { type: "base64", media_type: "image/png", data: PNG_BASE64 },
} as const;

describe("sentBlocksOf", () => {
  it("names the kept picture the line after an image points at, and leaves an unkept one unnamed", () => {
    expect(
      sentBlocksOf([
        { type: "text", text: "Look at this" },
        image,
        { type: "text", text: "Image invite preview.png is attachment a1b2c3" },
        image,
        { type: "text", text: "Image b.gif is not kept as an attachment: too large" },
      ]),
    ).toStrictEqual([
      { type: SENT_BLOCK.TEXT, text: "Look at this" },
      {
        type: SENT_BLOCK.IMAGE,
        mediaType: "image/png",
        byteCount: 70,
        width: 1,
        height: 1,
        pictureId: "a1b2c3",
      },
      { type: SENT_BLOCK.TEXT, text: "Image invite preview.png is attachment a1b2c3" },
      { type: SENT_BLOCK.IMAGE, mediaType: "image/png", byteCount: 70, width: 1, height: 1 },
      { type: SENT_BLOCK.TEXT, text: "Image b.gif is not kept as an attachment: too large" },
    ]);
  });
});

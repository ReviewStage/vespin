import { describe, expect, it } from "vitest";
import { AGENT_ATTACHMENT_TYPE } from "./agent-wire.js";
import { takeWithinBounds } from "./attachment-bounds.js";

/** A file whose base64 spells `bytes` bytes, a multiple of 3 so it carries no padding. */
function fileOf(name: string, bytes: number) {
  return { name, mediaType: AGENT_ATTACHMENT_TYPE.JPEG, data: "A".repeat((bytes / 3) * 4) };
}

describe("takeWithinBounds", () => {
  it("leaves out only the files past a bound, keeps the rest, and says the first left out", () => {
    const held = fileOf("Picture 1", 300);
    const pastTotal = fileOf("Picture 2", 600);
    const pastOwn = fileOf("Picture 3", 750);
    const fits = fileOf("Picture 4", 300);

    // 300 held and 600 more pass the 800 together; 750 passes a file's own 700; 300 more makes 600.
    const taken = takeWithinBounds([held], [pastTotal, pastOwn, fits], {
      most: 10,
      totalBytes: 800,
      full: "full",
      fileBytes: () => 700,
    });

    expect(taken).toEqual({
      attachments: [held, fits],
      refusal: "These files are too large to send together.",
    });
  });
});

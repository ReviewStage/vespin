import { describe, expect, it } from "vitest";
import { descriptionSections } from "./description-sections.js";

describe("descriptionSections", () => {
  it("closes a fence on a CRLF line, so the sections after it stand", () => {
    const text = "## Plan\r\n```\r\ncode\r\n```\r\n## Next\r\nstep";

    expect(descriptionSections(text).map((section) => section.heading)).toEqual(["Plan", "Next"]);
  });
});

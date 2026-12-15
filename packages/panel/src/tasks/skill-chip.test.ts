import { fileMarker } from "@repo/features/file-marker";
import { describe, expect, it } from "vitest";
import { clippedLineFiles } from "./skill-chip.js";

const LEAD = { name: "lead.png", mediaType: "image/png", attachmentId: "lead" };
const TAIL = { name: "tail.png", mediaType: "image/png", attachmentId: "tail" };

describe("clippedLineFiles", () => {
  it("keeps only the files whose chips stay on the clipped line", () => {
    const words = `${fileMarker(LEAD.name)} ${"word ".repeat(60)}${fileMarker(TAIL.name)}`;

    expect(clippedLineFiles(words, [LEAD, TAIL], 160).map((file) => file.attachmentId)).toEqual([
      "lead",
    ]);
  });
});

import { describe, expect, it } from "vitest";
import {
  sentByAgentIds,
  shownMediaIds,
  shownPictureIds,
  shownRecordingIds,
  TRANSCRIPT_ITEM,
} from "./transcript-model.js";
import { WARM_ASK_ROW, warmupItems } from "./transcript-warmup-model.js";

describe("warmupItems", () => {
  it("draws a reader's message with a file, a Manager's message with an agent chip, and an ask", () => {
    const said = warmupItems().flatMap((item) =>
      item.kind === TRANSCRIPT_ITEM.SAID ? [item] : [],
    );

    expect(said.map((item) => item.channel?.name)).toEqual(["Reader", "Manager", "Manager"]);
    expect(said[0]?.files?.map((file) => file.name)).toEqual(["notes.pdf"]);
    expect(said[1]?.words).toContain("](https://vespin.dev/warm/agent/");
    expect(said[2]?.place.row).toBe(WARM_ASK_ROW);
  });

  it("names no picture, media, recording, or agent for the host to read", () => {
    const items = warmupItems();

    expect(shownPictureIds(items)).toEqual([]);
    expect(shownMediaIds(items)).toEqual([]);
    expect(shownRecordingIds(items)).toEqual([]);
    expect(sentByAgentIds(items)).toEqual([]);
  });
});

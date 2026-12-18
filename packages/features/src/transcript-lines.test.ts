import { MESSAGE_CHANNEL } from "@repo/wire";
import { describe, expect, it } from "vitest";
import { linkOf } from "./link-grammar.js";
import { commentLinePlace, commentLineSubject } from "./transcript-lines.js";

const TASK = "8b0c7f3e-4d7a-4a51-9a39-2f1d3c5e6a70";
const PAGE = "1f2e3d4c-5b6a-4978-8a1b-2c3d4e5f6a7b";
const THREAD = "0a9b8c7d-6e5f-4a3b-9c1d-0e1f2a3b4c5d";
const PICTURE = "picture-7";

const linkFor = (line: Parameters<typeof commentLinePlace>[0]) => {
  const place = commentLinePlace(line);

  return place === undefined ? undefined : linkOf(place, "stage");
};

describe("a transcript comment line's link", () => {
  it("opens its thread on the description", () => {
    const line = {
      channel: MESSAGE_CHANNEL.COMMENT,
      thread_id: THREAD,
      task_id: TASK,
      words: "Can this say why?",
    };

    expect(linkFor(line)).toBe(`https://vespin.dev/stage/task/${TASK}?comment=${THREAD}`);
    expect(commentLineSubject(line)).toBe("the description");
  });

  it("opens its thread on the page it is on", () => {
    const line = {
      channel: MESSAGE_CHANNEL.COMMENT,
      thread_id: THREAD,
      task_id: TASK,
      page_id: PAGE,
      page_title: "Disk fill explainer",
      words: "Can this say why?",
    };

    expect(linkFor(line)).toBe(
      `https://vespin.dev/stage/task/${TASK}/page/${PAGE}?comment=${THREAD}`,
    );
    expect(commentLineSubject(line)).toBe("Disk fill explainer");
  });

  it("names a picture's thread as a picture and links neither the description nor its thread", () => {
    const line = {
      channel: MESSAGE_CHANNEL.COMMENT,
      thread_id: THREAD,
      task_id: TASK,
      media_id: PICTURE,
      words: "Crop this tighter.",
    };

    expect(linkFor(line)).toBeUndefined();
    expect(commentLineSubject(line)).toBe("a picture");
  });

  it("links nothing for notes on a browser page, which stand on no thread", () => {
    const line = {
      channel: MESSAGE_CHANNEL.COMMENT,
      thread_id: "client-key-1",
      page_title: "Pricing",
      words: "This button is cut off.",
    };

    expect(linkFor(line)).toBeUndefined();
  });
});

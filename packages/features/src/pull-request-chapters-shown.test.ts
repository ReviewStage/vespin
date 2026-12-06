import { describe, expect, it } from "vitest";
import {
  CHAPTERS_SHOWN,
  type ChaptersShown,
  chaptersStaleWarned,
} from "./pull-request-chapters-shown.js";

const STALE_CHAPTERS: ChaptersShown = {
  kind: CHAPTERS_SHOWN.READY,
  chapters: [],
  model: "model",
  stale: true,
  generatable: true,
};

describe("chaptersStaleWarned", () => {
  it.each([
    {
      name: "warns once the files are loaded, before the head is known",
      files: true,
      warned: true,
    },
    {
      name: "holds the warning while neither the files nor the head is known",
      files: false,
      warned: false,
    },
  ])("$name", ({ files, warned }) => {
    expect(chaptersStaleWarned(STALE_CHAPTERS, { files, pullRequest: undefined })).toBe(warned);
  });
});

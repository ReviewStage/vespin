import { describe, expect, it } from "vitest";
import { KEEP_ACT, KEPT_KIND, keepActs } from "./keep-model.js";

const EVERY_ACT = [KEEP_ACT.COPY, KEEP_ACT.SAVE_TO_PHOTOS, KEEP_ACT.SHARE];

describe("keepActs", () => {
  it.each([
    [
      "the service's address, which names no extension",
      "https://example.com/pictures/1",
      EVERY_ACT,
    ],
    ["a web picture", "https://example.com/shot.png?size=2", EVERY_ACT],
    ["a web drawing Photos cannot hold", "https://example.com/logo.svg", [KEEP_ACT.SHARE]],
    ["bytes in memory", "data:image/png;base64,AAAA", EVERY_ACT],
    ["a file", "file:///cache/shot.jpg", EVERY_ACT],
    ["a file of no picture type", "file:///cache/shot", []],
  ])("offers a picture drawn from %s its acts", (_from, source, acts) => {
    expect(keepActs({ kind: KEPT_KIND.PICTURE, source, name: "Shot" })).toEqual(acts);
  });
});

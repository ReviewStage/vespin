import { describe, expect, it } from "vitest";
import { pagePinGroups } from "./page-pin-groups.js";

const at = (path: string, top: number, threads: readonly string[], left = 120) => ({
  path,
  box: { left, top, right: left + 600, bottom: top + 20 },
  threads,
});

describe("pagePinGroups", () => {
  it("draws one pin for threads on vertically adjacent elements, the topmost element's first", () => {
    const groups = pagePinGroups([at("p", 48, ["paragraph"]), at("h1", 24, ["heading"])]);

    expect(groups).toEqual([
      {
        path: "h1",
        paths: ["h1", "p"],
        box: at("h1", 24, []).box,
        threads: ["heading", "paragraph"],
      },
    ]);
  });

  it("keeps separate pins for elements far apart", () => {
    const groups = pagePinGroups([at("h1", 24, ["a"]), at("p", 240, ["b", "c"])]);

    expect(groups.map((group) => group.threads)).toEqual([["a"], ["b", "c"]]);
  });

  it("keeps separate pins for elements side by side at the same height", () => {
    const groups = pagePinGroups([at("left", 24, ["a"]), at("right", 24, ["b"], 420)]);

    expect(groups.map((group) => group.paths)).toEqual([["left"], ["right"]]);
  });

  it("groups a flush-left element's pin, drawn inside its corner, with a nested element's beside it", () => {
    const groups = pagePinGroups([at("card", 200, ["a"], 0), at("title", 212, ["b"], 50)]);

    expect(groups.map((group) => group.paths)).toEqual([["card", "title"]]);
  });

  it("starts a new pin below a group rather than chaining every close element into it", () => {
    const groups = pagePinGroups([at("h1", 0, ["a"]), at("p1", 20, ["b"]), at("p2", 40, ["c"])]);

    expect(groups.map((group) => group.paths)).toEqual([["h1", "p1"], ["p2"]]);
  });
});

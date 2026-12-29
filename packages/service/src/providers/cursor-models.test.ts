import { expect, it } from "vitest";
import { type CursorModel, withCursorModels } from "./cursor-models.js";

function listed(slug: string, fast = false): CursorModel {
  return {
    catalogId: `cursor/${slug}`,
    cursorId: slug,
    name: slug,
    effort: undefined,
    fast,
    pinned: [],
    windows: {},
    maxModeOnly: [],
    outsideMaxMode: [],
  };
}

it("an account's own Cursor list features Composer, Auto and Grok, and none of the rest", () => {
  const offered = withCursorModels(
    [],
    [
      listed("auto"),
      listed("composer-2.5", true),
      listed("grok-4.7", true),
      listed("muse-spark-1.3", true),
    ],
  );

  expect(offered.filter((model) => model.featured === true).map((model) => model.id)).toEqual([
    "cursor/auto",
    "cursor/composer-2.5",
    "cursor/grok-4.7",
  ]);
});

import { describe, expect, it } from "vitest";
import { LIST_SHOWS, listRead, listShows } from "./list-read-model.js";
import { TASKS_READ } from "./tasks-view.js";

describe("listShows", () => {
  it.each([
    {
      case: "rows that arrived before the kept list is listed",
      rows: true,
      view: { listStatus: TASKS_READ.READING, listKept: true as const },
      expected: LIST_SHOWS.ROWS,
    },
    {
      case: "a kept list not yet listed",
      rows: false,
      view: { listStatus: TASKS_READ.READING, listKept: true as const },
      expected: LIST_SHOWS.READING,
    },
    {
      case: "a listed account with nothing in it",
      rows: false,
      view: { listed: true, listStatus: TASKS_READ.READY },
      expected: LIST_SHOWS.EMPTY,
    },
    {
      case: "a failed read with nothing kept",
      rows: false,
      view: { listStatus: TASKS_READ.FAILED },
      expected: LIST_SHOWS.FAILED,
    },
    {
      case: "a failed read while the kept list is still laid",
      rows: false,
      view: { listStatus: TASKS_READ.FAILED, listKept: true as const },
      expected: LIST_SHOWS.READING,
    },
  ])("$case: $expected", ({ rows, view, expected }) => {
    expect(listShows(rows, listRead(view))).toBe(expected);
  });
});

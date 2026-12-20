import { describe, expect, it } from "vitest";
import { heldListShows, LIST_READ, LIST_SHOWS, listRead, listShows } from "./list-read-model.js";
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

describe("heldListShows", () => {
  it.each([
    {
      case: "rows before their view is held",
      rows: true,
      read: LIST_READ.READ,
      held: false,
      expected: LIST_SHOWS.READING,
    },
    {
      case: "rows once their view is held",
      rows: true,
      read: LIST_READ.READING,
      held: true,
      expected: LIST_SHOWS.ROWS,
    },
    {
      case: "a failed read before the view is held",
      rows: false,
      read: LIST_READ.FAILED,
      held: false,
      expected: LIST_SHOWS.FAILED,
    },
    {
      case: "an empty listed account once held",
      rows: false,
      read: LIST_READ.READ,
      held: true,
      expected: LIST_SHOWS.EMPTY,
    },
  ])("$case: $expected", ({ rows, read, held, expected }) => {
    expect(heldListShows(rows, read, held)).toBe(expected);
  });
});

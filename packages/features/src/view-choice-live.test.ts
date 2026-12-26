import type { WireValue } from "@repo/wire";
import { Option } from "effect";
import { describe, expect, it } from "vitest";
import {
  clearedField,
  DEFAULT_LIST_DISPLAY,
  keptTasksDisplay,
  keptTasksFilter,
} from "./tasks-page-model.js";
import {
  NO_VIEW_CHOICE_BOOK,
  VIEW_CHOICE_MOVE_UP,
  viewChoiceChosen,
  viewChoiceMoveUp,
  viewChoiceMoveUpAnswered,
  viewChoiceOf,
} from "./view-choice-live.js";
import { VIEW_CHOICE_KEY, type ViewChoiceKey, viewChoiceStored } from "./view-choice-wire.js";

const KEY = VIEW_CHOICE_KEY.SIDEBAR_FOLDED_GROUPS;
const ROWS = [{ id: "row-1", key: KEY, workspaceId: null, value: ["a"] }];

describe("viewChoiceChosen", () => {
  it("never writes a choice equal to the one drawn, and weighs a second press against the first", () => {
    expect(viewChoiceChosen(NO_VIEW_CHOICE_BOOK, "me", ROWS, KEY, null, ["a"], "made")).toBe(
      undefined,
    );

    const first = viewChoiceChosen(NO_VIEW_CHOICE_BOOK, "me", ROWS, KEY, null, ["b"], "made");
    expect(first?.sent.write).toEqual({ id: "row-1", key: KEY, workspaceId: null, value: ["b"] });

    expect(
      viewChoiceChosen(first?.book ?? NO_VIEW_CHOICE_BOOK, "me", ROWS, KEY, null, ["b"], "m"),
    ).toBe(undefined);
  });
});

describe("viewChoiceMoveUp", () => {
  it("lets go of the device's copy once the send is answered and the account keeps another choice", () => {
    const state = { answered: true, kept: true, unkept: true };

    expect(viewChoiceMoveUp("me", KEY, "ws-1", state)).toBe(VIEW_CHOICE_MOVE_UP.SEND);
    expect(viewChoiceMoveUp("me", KEY, "ws-1", { ...state, unkept: false })).toBe(
      VIEW_CHOICE_MOVE_UP.WAIT,
    );

    viewChoiceMoveUpAnswered("me", KEY, "ws-1");
    expect(viewChoiceMoveUp("me", KEY, "ws-1", state)).toBe(VIEW_CHOICE_MOVE_UP.WAIT);
    expect(viewChoiceMoveUp("me", KEY, "ws-1", { ...state, unkept: false })).toBe(
      VIEW_CHOICE_MOVE_UP.FORGET,
    );
  });
});

describe("a view kept by repository", () => {
  const kept = (key: ViewChoiceKey, value: WireValue) => [
    { id: "row-1", key, workspaceId: null, value },
  ];

  it("is still stored for the released clients that send it", () => {
    const sidebar = {
      grouping: "repository",
      assignedTo: { kind: "anyone" },
      finishedSubTasks: true,
    };

    expect(viewChoiceStored(VIEW_CHOICE_KEY.SIDEBAR_TASK_VIEW, sidebar)).toEqual(sidebar);

    for (const [key, value] of [
      [
        VIEW_CHOICE_KEY.TASKS_LIST_DISPLAY,
        {
          grouping: "repository",
          properties: ["status", "repository"],
          offered: ["status", "repository"],
        },
      ],
      [VIEW_CHOICE_KEY.TASKS_FILTER, { repository: ["acme/web"] }],
    ] as const) {
      expect(viewChoiceStored(key, value)).toEqual(value);
    }
  });

  it("groups by the default, filters by nothing, and shows no repository, its other choices kept", () => {
    const LIST = VIEW_CHOICE_KEY.TASKS_LIST_DISPLAY;
    const rows = kept(LIST, { grouping: "repository", order: "name" });
    const display = Option.getOrThrow(viewChoiceOf(rows, LIST, null));

    expect(keptTasksDisplay(display, DEFAULT_LIST_DISPLAY)).toEqual({
      ...DEFAULT_LIST_DISPLAY,
      order: "name",
    });

    const chosen = kept(LIST, { properties: ["status", "repository"] });
    const shown = Option.getOrThrow(viewChoiceOf(chosen, LIST, null));

    expect(keptTasksDisplay(shown, DEFAULT_LIST_DISPLAY).properties).toEqual(["status"]);

    const FILTER = VIEW_CHOICE_KEY.TASKS_FILTER;
    const filters = kept(FILTER, { repository: ["acme/web"], priority: ["high"] });
    const filter = keptTasksFilter(Option.getOrThrow(viewChoiceOf(filters, FILTER, null)));

    expect(filter).toEqual({ priority: ["high"] });
    expect(clearedField(filter, "priority")).toEqual({});
  });
});

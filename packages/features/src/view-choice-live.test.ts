import { describe, expect, it } from "vitest";
import {
  NO_VIEW_CHOICE_BOOK,
  VIEW_CHOICE_MOVE_UP,
  viewChoiceChosen,
  viewChoiceMoveUp,
  viewChoiceMoveUpAnswered,
} from "./view-choice-live.js";
import { VIEW_CHOICE_KEY } from "./view-choice-wire.js";

const KEY = VIEW_CHOICE_KEY.SIDEBAR_FOLDED_GROUPS;
const ROWS = [{ id: "row-1", key: KEY, workspaceId: null, value: ["a"] }];

describe("viewChoiceChosen", () => {
  it("never writes a choice equal to the one drawn, and weighs a second press against the first", () => {
    // The account keeps ["a"]: choosing it again changes nothing.
    expect(viewChoiceChosen(NO_VIEW_CHOICE_BOOK, "me", ROWS, KEY, null, ["a"], "made")).toBe(
      undefined,
    );

    // A different choice writes over the standing row, and stands drawn over the read.
    const first = viewChoiceChosen(NO_VIEW_CHOICE_BOOK, "me", ROWS, KEY, null, ["b"], "made");
    expect(first?.sent.write).toEqual({ id: "row-1", key: KEY, workspaceId: null, value: ["b"] });

    // Pressed again before the read carries it, it is the choice drawn, so nothing is written.
    expect(
      viewChoiceChosen(first?.book ?? NO_VIEW_CHOICE_BOOK, "me", ROWS, KEY, null, ["b"], "m"),
    ).toBe(undefined);
  });
});

describe("viewChoiceMoveUp", () => {
  it("lets go of the device's copy once the send is answered and the account keeps another choice", () => {
    const state = { answered: true, kept: true, unkept: true };

    expect(viewChoiceMoveUp("me", KEY, "ws-1", state)).toBe(VIEW_CHOICE_MOVE_UP.SEND);
    // The send's own choice is drawn while it is on its way: the copy waits.
    expect(viewChoiceMoveUp("me", KEY, "ws-1", { ...state, unkept: false })).toBe(
      VIEW_CHOICE_MOVE_UP.WAIT,
    );

    // It failed: it is not sent again, but another device's choice lets the copy go.
    viewChoiceMoveUpAnswered("me", KEY, "ws-1");
    expect(viewChoiceMoveUp("me", KEY, "ws-1", state)).toBe(VIEW_CHOICE_MOVE_UP.WAIT);
    expect(viewChoiceMoveUp("me", KEY, "ws-1", { ...state, unkept: false })).toBe(
      VIEW_CHOICE_MOVE_UP.FORGET,
    );
  });
});

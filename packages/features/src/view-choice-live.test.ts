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

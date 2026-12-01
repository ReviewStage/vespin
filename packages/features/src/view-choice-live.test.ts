// view-choice-live.test.ts -- a choice made is drawn before the account's read carries it, let go once the read carries it or moves elsewhere, or once refused.

import { Option } from "effect";
import { describe, expect, it } from "vitest";
import {
  NO_PENDING_VIEW_CHOICES,
  pendingViewChoice,
  type ViewChoiceLiveRow,
  viewChoiceDrawn,
  viewChoiceKept,
  viewChoiceOf,
  viewChoiceSent,
  viewChoiceSettled,
  viewChoicesRead,
} from "./view-choice-live.js";
import { VIEW_CHOICE_KEY } from "./view-choice-wire.js";
import { MANAGER_SORT } from "./workspace-managers-model.js";

const KEY = VIEW_CHOICE_KEY.MANAGER_SORT;
const WORKSPACE = "6f1c2b9e-3a4d-4e5f-8a7b-0c1d2e3f4a5b";
const MINTED = ["0b8e7c3a-1d2f-4a5b-9c6d-7e8f9a0b1c2d", "1c9f8d4b-2e3a-4b6c-8d7e-8f9a0b1c2d3e"];

/** The account's rows, holding the Managers sorted by name in the workspace. */
const BY_NAME: readonly ViewChoiceLiveRow[] = [
  {
    id: "2d0a9e5c-3f4b-4c7d-9e8f-9a0b1c2d3e4f",
    key: KEY,
    workspaceId: WORKSPACE,
    value: MANAGER_SORT.NAME,
  },
];

/** The same choice kept for another workspace, whose moves leave this one's alone. */
const OTHER_PLACE: ViewChoiceLiveRow = {
  id: "3e1b0f6d-4a5c-4d8e-8f9a-0b1c2d3e4f5a",
  key: KEY,
  workspaceId: "7a2d3c0f-4b5e-4f6a-9b8c-1d2e3f4a5b6c",
  value: MANAGER_SORT.NAME,
};

/** The choice of the workspace's sort as a reader draws it, over `rows`. */
function drawn(rows: readonly ViewChoiceLiveRow[], pending: typeof NO_PENDING_VIEW_CHOICES) {
  return viewChoiceDrawn(
    viewChoiceOf(rows, KEY, WORKSPACE),
    pendingViewChoice(pending, KEY, WORKSPACE),
    KEY,
  );
}

describe("a view choice made on this device", () => {
  it("is drawn while the account's read still holds the one before, kept or not, and the read again once refused", () => {
    const made = viewChoiceSent(
      NO_PENDING_VIEW_CHOICES,
      BY_NAME,
      KEY,
      WORKSPACE,
      MANAGER_SORT.CREATED,
      MINTED[0] ?? "",
    );

    expect(drawn(BY_NAME, made.pending)).toEqual(Option.some(MANAGER_SORT.CREATED));
    expect(drawn(BY_NAME, viewChoiceKept(made.pending, made.sent, BY_NAME))).toEqual(
      Option.some(MANAGER_SORT.CREATED),
    );
    expect(drawn(BY_NAME, viewChoiceSettled(made.pending, made.sent))).toEqual(
      Option.some(MANAGER_SORT.NAME),
    );
  });

  it("once kept, stands while another place moves, and draws the read once its own moves", () => {
    const made = viewChoiceSent(
      NO_PENDING_VIEW_CHOICES,
      BY_NAME,
      KEY,
      WORKSPACE,
      MANAGER_SORT.CREATED,
      MINTED[0] ?? "",
    );

    const elsewhere = BY_NAME.map((row) => ({ ...row, value: MANAGER_SORT.RECENT_ACTIVITY }));
    const kept = viewChoiceKept(made.pending, made.sent, BY_NAME);
    const another = [...BY_NAME, { ...OTHER_PLACE, value: MANAGER_SORT.RECENT_ACTIVITY }];

    expect(drawn(another, viewChoicesRead(kept, another))).toEqual(
      Option.some(MANAGER_SORT.CREATED),
    );
    expect(drawn(elsewhere, viewChoicesRead(kept, elsewhere))).toEqual(
      Option.some(MANAGER_SORT.RECENT_ACTIVITY),
    );
  });

  it("once kept over an unread read, stands over the first read and goes with the next that moves", () => {
    const made = viewChoiceSent(
      NO_PENDING_VIEW_CHOICES,
      [],
      KEY,
      WORKSPACE,
      MANAGER_SORT.CREATED,
      MINTED[0] ?? "",
    );

    const first = viewChoicesRead(viewChoiceKept(made.pending, made.sent, undefined), BY_NAME);
    const elsewhere = BY_NAME.map((row) => ({ ...row, value: MANAGER_SORT.RECENT_ACTIVITY }));

    expect(drawn(BY_NAME, first)).toEqual(Option.some(MANAGER_SORT.CREATED));
    expect(drawn(elsewhere, viewChoicesRead(first, elsewhere))).toEqual(
      Option.some(MANAGER_SORT.RECENT_ACTIVITY),
    );
  });

  it("once the account's read carried it, draws the read even back at the one before", () => {
    const made = viewChoiceSent(
      NO_PENDING_VIEW_CHOICES,
      BY_NAME,
      KEY,
      WORKSPACE,
      MANAGER_SORT.CREATED,
      MINTED[0] ?? "",
    );

    const carried = BY_NAME.map((row) => ({ ...row, value: MANAGER_SORT.CREATED }));
    const read = viewChoicesRead(viewChoiceKept(made.pending, made.sent, BY_NAME), carried);

    expect(drawn(BY_NAME, viewChoicesRead(read, BY_NAME))).toEqual(Option.some(MANAGER_SORT.NAME));
  });

  it("stands over an earlier choice's answer, and writes the row the earlier one minted", () => {
    const first = viewChoiceSent(
      NO_PENDING_VIEW_CHOICES,
      [],
      KEY,
      WORKSPACE,
      MANAGER_SORT.CREATED,
      MINTED[0] ?? "",
    );

    const second = viewChoiceSent(
      first.pending,
      [],
      KEY,
      WORKSPACE,
      MANAGER_SORT.NAME,
      MINTED[1] ?? "",
    );

    const firstAnswered = viewChoiceSettled(second.pending, first.sent);

    expect(drawn([], firstAnswered)).toEqual(Option.some(MANAGER_SORT.NAME));
    expect(second.sent.write.id).toBe(MINTED[0]);
  });
});

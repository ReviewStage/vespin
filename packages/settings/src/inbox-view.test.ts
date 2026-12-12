import { describe, expect, it } from "vitest";
import { EXPERIMENT } from "./experiments.js";
import { chosenInboxView, INBOX_VIEW, inboxViewWrites } from "./inbox-view.js";

describe("chosenInboxView", () => {
  it("opens the Inbox on the flagged view a member chose, and on Feed once they choose Feed again", () => {
    const writes = inboxViewWrites({}, INBOX_VIEW.FOCUS);
    const chosen = Object.fromEntries(writes.map(({ experiment, on }) => [experiment, on]));

    expect(chosenInboxView(chosen)).toBe(INBOX_VIEW.FOCUS);
    expect(chosenInboxView({ ...chosen, [EXPERIMENT.INBOX_VIEWS]: false })).toBe(INBOX_VIEW.FEED);

    const back = Object.fromEntries(
      inboxViewWrites(chosen, INBOX_VIEW.FEED).map(({ experiment, on }) => [experiment, on]),
    );

    expect(chosenInboxView({ ...chosen, ...back })).toBe(INBOX_VIEW.FEED);
  });
});

import { describe, expect, it } from "vitest";
import { type ExperimentChoices, NO_EXPERIMENTS } from "./experiments.js";
import { chosenInboxView, INBOX_VIEW, type InboxView, inboxViewWrites } from "./inbox-view.js";

function choose(choices: ExperimentChoices, next: InboxView): ExperimentChoices {
  const written = inboxViewWrites(choices, next).map(({ experiment, on }) => [experiment, on]);

  return { ...choices, ...Object.fromEntries(written) };
}

describe("inboxViewWrites", () => {
  it("opens the Inbox on a flagged view once it is chosen", () => {
    expect(chosenInboxView(choose(NO_EXPERIMENTS, INBOX_VIEW.FOCUS))).toBe(INBOX_VIEW.FOCUS);
  });

  it("opens the Inbox on the Feed again once the Feed is chosen", () => {
    const focused = choose(NO_EXPERIMENTS, INBOX_VIEW.FOCUS);

    expect(chosenInboxView(choose(focused, INBOX_VIEW.FEED))).toBe(INBOX_VIEW.FEED);
  });
});

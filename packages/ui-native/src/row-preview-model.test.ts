// row-preview-model.test.ts -- a pull request's chip lifts what the app holds of it: its key and the title its link was written with where it holds nothing, GitHub's answer where it read one, and how its checks went only where one of the task's agents opened it.

import { CHECK_SUMMARY, PULL_REQUEST_STATE } from "@repo/features/agent-wire";
import { type LinkStanding, PULL_REQUEST_MOMENT } from "@repo/features/link-standing-model";
import { LINK_CHIP, linkChipOf, mentionWrittenTitle } from "@repo/features/mention-link";
import { describe, expect, it } from "vitest";
import { pullRequestChipPreview } from "./row-preview-model.js";

const PAGE = "https://github.com/ada/relay/pull/131";

/** The title a link to `PAGE` was written with, as its chip reads it. */
function writtenOf(label: string): string | undefined {
  const chip = linkChipOf(label, PAGE, null);

  return chip?.kind === LINK_CHIP.MENTION
    ? mentionWrittenTitle(chip.mention, chip.name)
    : undefined;
}

/** What GitHub answered of `PAGE`, which says nothing of its checks. */
const STANDING: LinkStanding = {
  key: "relay#131",
  title: "Resend an expired invite",
  state: "Open",
  pullRequest: {
    number: 131,
    state: PULL_REQUEST_STATE.OPEN,
    lines: { additions: 20, deletions: 4 },
    files: 3,
    when: { moment: PULL_REQUEST_MOMENT.OPENED, at: 1_000 },
    branches: { base: "main", head: "agent/resend" },
    labels: [],
    comments: undefined,
    commits: undefined,
  },
  issue: undefined,
  opener: { login: "octo-dev", bot: false },
};

/** The same pull request as the task's agent's row holds it, which alone says how its checks went. */
const SYNCED = {
  number: 131,
  title: "Let an owner resend an expired invite",
  url: PAGE,
  state: PULL_REQUEST_STATE.OPEN,
  checks: CHECK_SUMMARY.FAILING,
  additions: 21,
  deletions: 4,
  changedFiles: 3,
};

describe("pullRequestChipPreview", () => {
  it("lifts its key and the title its link was written with where the app holds nothing", () => {
    expect(
      pullRequestChipPreview({ page: PAGE, written: writtenOf("relay#131 Resend it") }),
    ).toMatchObject({
      key: "relay#131",
      title: "Resend it",
      standing: undefined,
      checks: undefined,
    });

    expect(pullRequestChipPreview({ page: PAGE, written: writtenOf("relay#131") })).toMatchObject({
      key: "relay#131",
      title: undefined,
    });
  });

  it("says no checks for a pull request no agent of the task opened", () => {
    expect(
      pullRequestChipPreview({ page: PAGE, written: "Resend it", standing: STANDING }),
    ).toMatchObject({
      title: "Resend an expired invite",
      checks: undefined,
      opener: "octo-dev",
      openedAt: 1_000,
      branches: { base: "main", head: "agent/resend" },
    });
  });

  it("says the task's agent's own row over GitHub's answer, its checks among it", () => {
    expect(
      pullRequestChipPreview({ page: PAGE, standing: STANDING, synced: SYNCED }),
    ).toMatchObject({
      title: "Let an owner resend an expired invite",
      checks: CHECK_SUMMARY.FAILING,
      lines: { additions: 21, deletions: 4 },
      branches: { base: "main", head: "agent/resend" },
    });
  });
});

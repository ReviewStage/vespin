import { PULL_REQUEST_STATE } from "@repo/features/agent-wire";
import { ISSUE_STATE } from "@repo/features/github-repositories-wire";
import {
  githubPageAsked,
  type LinkStanding,
  linkStandingOf,
} from "@repo/features/link-standing-model";
import { describe, expect, it } from "vitest";
import { chipStanding } from "./chip-standing-model.js";
import { linkCardFacts } from "./link-card-model.js";
import { lineLinkCard, MARKDOWN_BLOCK, markdownBlocks } from "./markdown-model.js";

const PULL = "https://github.com/acme/relay/pull/131";
const ISSUE = "https://github.com/acme/relay/issues/119";

const PAGE =
  "https://vespin.dev/personal/task/0f6a2c4e-8b1d-4e3f-9a57-1c2b3d4e5f60/page/5b8f1d2e-3c4a-4e6f-8a9b-0c1d2e3f4a5b";

const PULL_ROWS = {
  pullRequest: {
    number: 131,
    title: "Resend an expired invite",
    url: PULL,
    state: PULL_REQUEST_STATE.MERGED,
    additions: 208,
    deletions: 41,
  },
};

const ISSUE_ROWS = {
  issue: { number: 119, title: "Withdraw an invite", url: ISSUE, state: ISSUE_STATE.OPEN },
};

function standingAt(
  page: string,
  rows: Parameters<typeof linkStandingOf>[1],
): LinkStanding | undefined {
  const asked = githubPageAsked(page);

  return asked === undefined ? undefined : linkStandingOf(asked, rows);
}

function factsOf(words: string, read?: LinkStanding) {
  const [block] = markdownBlocks(words, { repository: null, now: 0, zone: "UTC" });
  const chip = block?.kind === MARKDOWN_BLOCK.PARAGRAPH ? lineLinkCard(block.runs) : undefined;

  if (chip === undefined) throw new Error(`${words} drew no card`);

  return linkCardFacts(chip, chipStanding(chip, read) ?? chip, read);
}

describe("linkCardFacts", () => {
  it("titles a pull request's card with its title, over its number, state, and line counts", () => {
    expect(factsOf(`[@#131](${PULL})`, standingAt(PULL, PULL_ROWS))).toEqual({
      key: "#131",
      line: "#131 · Merged",
      title: "Resend an expired invite",
      lines: { additions: 208, deletions: 41 },
      heard: "pull request #131, Merged, Resend an expired invite, 208 added, 41 removed",
    });
  });

  it("says which comment a link to one opens", () => {
    const comment = `${PULL}#discussion_r1893`;

    expect(factsOf(comment, standingAt(PULL, PULL_ROWS))).toMatchObject({
      key: "Comment on #131",
      line: "Comment on #131 · Merged",
      title: "Resend an expired invite",
    });
  });

  it("titles an issue's card with its title and says the title once", () => {
    const { heard, ...drawn } = factsOf(`[@#119](${ISSUE})`, standingAt(ISSUE, ISSUE_ROWS));

    expect(drawn).toEqual({
      key: "#119",
      line: "#119 · Open",
      title: "Withdraw an invite",
      lines: undefined,
    });
    expect(heard.split("Withdraw an invite")).toHaveLength(2);
  });

  it("draws what a pull request's link says until its standing is read", () => {
    expect(factsOf(`[@#131 Resend an invite](${PULL})`)).toMatchObject({
      key: "#131",
      line: "#131",
      title: "Resend an invite",
    });
    expect(factsOf(`[@#131](${PULL})`)).toMatchObject({ line: "Pull request", title: "#131" });
    expect(factsOf(`[@Resend an invite](${PULL})`)).toMatchObject({
      line: "Pull request",
      title: "Resend an invite",
    });
  });

  it("titles any other link's card with its name, over its kind or its site", () => {
    expect(factsOf(`[@Release plan](${PAGE})`)).toMatchObject({
      line: "Page",
      title: "Release plan",
      heard: "page Release plan, Page",
    });
    expect(factsOf("[@Pricing copy](https://linear.app/acme/issue/ACM-12)")).toMatchObject({
      line: "linear.app",
      title: "Pricing copy",
    });
  });
});

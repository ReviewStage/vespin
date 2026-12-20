import { PULL_REQUEST_STATE } from "@repo/features/agent-wire";
import type { KnownNames } from "@repo/features/entity-kind";
import { type LinkStanding, PULL_REQUEST_MOMENT } from "@repo/features/link-standing-model";
import { describe, expect, it } from "vitest";
import { chipStanding } from "./chip-standing-model.js";
import { chipWithin } from "./chip-within-model.js";
import { ENTITY_GLYPH } from "./entity-glyph.js";
import {
  MARKDOWN_BLOCK,
  MARKDOWN_RUN,
  type MarkdownChip,
  markdownBlocks,
} from "./markdown-model.js";

const TASK = "38722a0f-2c74-50d3-8848-f596fe278703";
const PAGE = "0c212492-542a-438f-a68b-05e2728aee56";
const AGENT = "5ed554f9-500f-43cf-b3e3-b61c0dbfe5eb";
const TASK_LINK = `https://vespin.dev/stage/task/${TASK}`;
const PULL = "https://github.com/acme/relay/pull/131";

const KNOWN: KnownNames = {
  tasks: new Map([[TASK, "Teammate invitations"]]),
  agents: new Map([[AGENT, "Invite emails"]]),
  agentModels: new Map(),
  pages: new Map([[PAGE, "Invite funnel"]]),
  inboxItems: new Map(),
  people: new Map(),
  automations: new Map(),
};

const STANDING: LinkStanding = {
  key: "relay#131",
  title: "Resend an expired invite",
  state: "Open",
  pullRequest: {
    number: 131,
    state: PULL_REQUEST_STATE.OPEN,
    lines: undefined,
    files: undefined,
    when: { moment: PULL_REQUEST_MOMENT.OPENED, at: 1_000 },
    branches: undefined,
    labels: [],
    comments: undefined,
    commits: undefined,
  },
  issue: undefined,
  opener: undefined,
};

function chipOf(target: string): MarkdownChip {
  const [block] = markdownBlocks(target, { repository: null, now: 0, zone: "UTC" });
  const run = block?.kind === MARKDOWN_BLOCK.PARAGRAPH ? block.runs[0] : undefined;

  if (run?.kind !== MARKDOWN_RUN.CHIP) throw new Error(`${target} drew no chip`);

  return run.chip;
}

function rowsOf(target: string, standing?: LinkStanding) {
  return chipWithin(chipOf(target), KNOWN, standing).map(({ label, href }) => [label, href]);
}

describe("a comment chip's long press", () => {
  it("lists the page and the task a page comment is on, each opening it", () => {
    expect(rowsOf(`${TASK_LINK}/page/${PAGE}?comment=f3b0c7a1`)).toEqual([
      ["On Invite funnel", `${TASK_LINK}/page/${PAGE}`],
      ["In Teammate invitations", TASK_LINK],
    ]);
    expect(rowsOf(`${TASK_LINK}?comment=f3b0c7a1`)).toEqual([
      ["In Teammate invitations", TASK_LINK],
    ]);
  });

  it("names the task of a comment linked by its task's number", () => {
    const numbered = { ...KNOWN, tasks: new Map([["14359", "Teammate invitations"]]) };
    const link = `https://vespin.dev/stage/task/14359/page/${PAGE}?comment=f3b0c7a1`;

    expect(chipWithin(chipOf(link), numbered, undefined).map(({ label }) => label)).toEqual([
      "On Invite funnel",
      "In Teammate invitations",
    ]);
  });

  it("lists the changes and the task a review thread is on", () => {
    expect(rowsOf(`${TASK_LINK}/agent/${AGENT}/changes/files/thread/PRRT_kwDOabc`)).toEqual([
      ["On Changes by Invite emails", `${TASK_LINK}/agent/${AGENT}/changes`],
      ["In Teammate invitations", TASK_LINK],
    ]);
  });

  it("lists the pull request a GitHub comment is on, and names the chip after it", () => {
    const comment = chipOf(`${PULL}#discussion_r1893`);

    expect(chipWithin(comment, undefined, STANDING)).toEqual([
      {
        label: "On #131 Resend an expired invite",
        glyph: ENTITY_GLYPH[comment.entity],
        href: PULL,
      },
    ]);
    expect(chipStanding(comment, () => STANDING)?.name).toBe("Comment on #131");
    expect(chipStanding(chipOf(`${PULL}#pullrequestreview-7781`), () => STANDING)?.name).toBe(
      "Review on #131",
    );
  });

  it("keeps a task, a page, and a pull request's own long press as it was", () => {
    expect(rowsOf(TASK_LINK)).toEqual([]);
    expect(rowsOf(`${TASK_LINK}/page/${PAGE}`)).toEqual([]);
    expect(rowsOf(PULL, STANDING)).toEqual([]);
    expect(chipStanding(chipOf(PULL), () => STANDING)?.name).toBe("#131");
  });
});

import assert from "node:assert/strict";
import { expect, test } from "vitest";
import type { KnownNames } from "./entity-kind.js";
import { LINK_DESTINATION, linkOf } from "./link-grammar.js";
import {
  decodeMention,
  encodeMention,
  LINK_CHIP,
  linkChipOf,
  MENTION_KIND,
  slackUserMention,
} from "./mention-link.js";
import { placeChipLook } from "./place-chip-model.js";

test("a Slack user whose photo address runs past a link's bound is written without it", () => {
  const avatar = `https://avatars.slack-edge.com/${"a".repeat(2_100)}.png`;

  const target = encodeMention(slackUserMention("U0HUNTER", avatar), {
    workspace: "acme",
    repository: null,
  });

  assert.deepEqual(decodeMention(target, null), {
    kind: MENTION_KIND.SLACK_USER,
    slackUserId: "U0HUNTER",
  });
});

test("a link to a section of a page is a page chip that keeps its section", () => {
  const target =
    "https://vespin.dev/stage/task/38722a0f-2c74-50d3-8848-f596fe278703/page/0c212492-542a-438f-a68b-05e2728aee56#ui-built-from-existing-controls";

  const mention = decodeMention(target, null);

  expect(mention).toEqual({
    kind: MENTION_KIND.PAGE,
    taskId: "38722a0f-2c74-50d3-8848-f596fe278703",
    pageId: "0c212492-542a-438f-a68b-05e2728aee56",
    anchor: "ui-built-from-existing-controls",
  });
  expect(
    mention === undefined
      ? undefined
      : encodeMention(mention, { workspace: "stage", repository: null }),
  ).toBe(target);
});

test("a comment's link is a comment chip on the page its thread is on, never its task", () => {
  const taskId = "38722a0f-2c74-50d3-8848-f596fe278703";
  const pageId = "0c212492-542a-438f-a68b-05e2728aee56";
  const threadId = "f3b0c7a1-1d2e-4c5b-9a8f-7e6d5c4b3a21";
  const onPage = { kind: LINK_DESTINATION.COMMENT, taskId, pageId, threadId } as const;
  const onDescription = { kind: LINK_DESTINATION.COMMENT, taskId, threadId } as const;
  const target = linkOf(onPage, "stage");

  expect(target).toBe(`https://vespin.dev/stage/task/${taskId}/page/${pageId}?comment=${threadId}`);
  expect(linkChipOf("@Comment", target, null)).toEqual({
    kind: LINK_CHIP.PLACE,
    link: { workspace: "stage", place: onPage },
    name: "Comment",
  });
  const description = linkOf(onDescription, "stage");

  expect(linkChipOf(description, description, null)).toEqual({
    kind: LINK_CHIP.PLACE,
    link: { workspace: "stage", place: onDescription },
    name: undefined,
  });

  const known: KnownNames = {
    tasks: new Map([[taskId, "Teammate invitations"]]),
    agents: new Map(),
    agentModels: new Map(),
    pages: new Map([[pageId, "Invite funnel"]]),
    inboxItems: new Map(),
    people: new Map(),
    automations: new Map(),
  };

  expect(placeChipLook(onPage, "Comment", known)).toEqual({
    name: "Comment on Invite funnel",
    within: { task: "Teammate invitations", page: "Invite funnel" },
  });
  expect(placeChipLook(onDescription, undefined, known)).toEqual({
    name: "Comment",
    within: { task: "Teammate invitations", page: undefined },
  });
});

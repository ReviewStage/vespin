import assert from "node:assert/strict";
import { expect, test } from "vitest";
import { decodeMention, encodeMention, MENTION_KIND, slackUserMention } from "./mention-link.js";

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

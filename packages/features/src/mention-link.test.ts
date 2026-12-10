import assert from "node:assert/strict";
import { test } from "vitest";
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

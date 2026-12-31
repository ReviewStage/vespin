import assert from "node:assert/strict";
import { expect, test } from "vitest";
import type { KnownNames } from "./entity-kind.js";
import { INTEGRATION_PROVIDER } from "./integration-wire.js";
import {
  githubCommentOf,
  LINK_DESTINATION,
  linkOf,
  PULL_REQUEST_THREAD_VIEW,
} from "./link-grammar.js";
import {
  decodeMention,
  encodeMention,
  githubCommentLabel,
  homeLinksIn,
  LINK_CHIP,
  linkChipOf,
  MENTION_KIND,
  mentionChipLabel,
  mentionLinksIn,
  mentionMarkdown,
  mentionWrittenTitle,
  slackUsergroupMention,
  slackUserMention,
} from "./mention-link.js";
import { PLACE_WITHIN, placeChipLook } from "./place-chip-model.js";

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

test("a Slack user group is written as a chip that reads back as the same group", () => {
  const written = mentionMarkdown(slackUsergroupMention("S0123456789"), "design", {
    workspace: "acme",
    repository: null,
  });

  expect(written).toBe("[@design](mention://slack-usergroup/S0123456789)");
  expect(decodeMention("mention://slack-usergroup/S0123456789", null)).toEqual({
    kind: MENTION_KIND.SLACK_USERGROUP,
    slackUsergroupId: "S0123456789",
  });
  expect(decodeMention("mention://slack-usergroup/U0123456789", null)).toBeUndefined();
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

  const task = { at: PLACE_WITHIN.IN, place: { kind: LINK_DESTINATION.TASK, taskId } };

  expect(placeChipLook(onPage, "Comment", known)).toEqual({
    name: "Comment on Invite funnel",
    within: [
      {
        at: PLACE_WITHIN.ON,
        place: { kind: LINK_DESTINATION.PAGE, taskId, pageId },
        name: "Invite funnel",
      },
      { ...task, name: "Teammate invitations" },
    ],
  });
  expect(placeChipLook(onDescription, undefined, known)).toEqual({
    name: "Comment",
    within: [{ ...task, name: "Teammate invitations" }],
  });
});

test("a review thread's chip sits on its agent's changes and in its task, as a comment's does", () => {
  const taskId = "38722a0f-2c74-50d3-8848-f596fe278703";
  const agentId = "5ed554f9-500f-43cf-b3e3-b61c0dbfe5eb";

  const thread = {
    kind: LINK_DESTINATION.PULL_REQUEST_THREAD,
    taskId,
    agentId,
    threadId: "PRRT_kwDOabc",
    view: PULL_REQUEST_THREAD_VIEW.FILES,
  } as const;

  const known: KnownNames = {
    tasks: new Map([[taskId, "Teammate invitations"]]),
    agents: new Map([[agentId, "Invite emails"]]),
    agentModels: new Map(),
    pages: new Map(),
    inboxItems: new Map(),
    people: new Map(),
    automations: new Map(),
  };

  const changes = {
    at: PLACE_WITHIN.ON,
    place: { kind: LINK_DESTINATION.CHANGES, agentId, taskId },
    name: "Changes by Invite emails",
  };

  expect(placeChipLook(thread, undefined, known)).toEqual({
    name: "Review thread",
    within: [
      changes,
      {
        at: PLACE_WITHIN.IN,
        place: { kind: LINK_DESTINATION.TASK, taskId },
        name: "Teammate invitations",
      },
    ],
  });

  const { taskId: _taskId, ...taskless } = thread;

  expect(placeChipLook(taskless, undefined, known).within).toEqual([
    { ...changes, place: { kind: LINK_DESTINATION.CHANGES, agentId } },
  ]);
});

test("a GitHub comment, review, or line comment link names itself on its pull request", () => {
  const pull = "https://github.com/acme/relay/pull/42";

  expect(githubCommentLabel(`${pull}#discussion_r1893`, "#42")).toBe("Comment on #42");
  expect(githubCommentLabel(`${pull}#issuecomment-2210`, "#42")).toBe("Comment on #42");
  expect(githubCommentLabel(`${pull}#pullrequestreview-7781`, "#42")).toBe("Review on #42");
  expect(githubCommentLabel(`${pull}/files#r1893`, "#42")).toBe("Comment on #42");
  expect(
    githubCommentLabel("https://github.com/acme/relay/issues/7#issuecomment-5", "#7 Flaky"),
  ).toBe("Comment on #7 Flaky");
  expect(githubCommentLabel(pull, "#42")).toBe("#42");
  expect(githubCommentLabel(`${pull}#top`, "#42")).toBe("#42");
  expect(githubCommentOf(`${pull}#discussion_r1893`)?.page).toBe(pull);
});

test("a GitHub comment chip named after its pull request's title shows the number alone, as a pull request chip does", () => {
  const url = "https://github.com/acme/relay/pull/42#discussion_r1893";
  const mention = { kind: MENTION_KIND.LINK, provider: INTEGRATION_PROVIDER.GITHUB, url } as const;
  const named = githubCommentLabel(url, "#42 Resend an expired invite");

  expect([mentionChipLabel(mention, named), mentionWrittenTitle(mention, named)]).toEqual([
    "Comment on #42",
    "Resend an expired invite",
  ]);
  expect(mentionWrittenTitle(mention, githubCommentLabel(url, "#42"))).toBeUndefined();
});

test("a long text of unfinished, nested, or many links is read in time that grows with its length", () => {
  const repeated = ["[@", "[", "[a](", "[@a](b)\n", "`a``b"];
  const started = performance.now();

  for (const piece of repeated) {
    const text = `${piece.repeat(100_000 / piece.length)}](b)`;
    mentionLinksIn(text);
    homeLinksIn(text);
  }

  expect(performance.now() - started).toBeLessThan(3_000);
});

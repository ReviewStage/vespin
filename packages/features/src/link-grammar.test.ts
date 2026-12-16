import assert from "node:assert/strict";
import { isGithubRepositoryName } from "@repo/wire";
import { Result, Schema } from "effect";
import { describe, expect, it } from "vitest";
import {
  githubRepositoryFullNameSchema,
  LINK_DESTINATION,
  mentionMarkdownLink,
  pageOnAgentTask,
  readLink,
  readMarkdownLink,
} from "./link-grammar.js";

const decode = Schema.decodeUnknownResult(githubRepositoryFullNameSchema);

describe("a GitHub repository's full name", () => {
  it("takes owner/name, and refuses a name of . or ..", () => {
    const names = ["acme/relay.js", "acme/.", "acme/.."];

    assert.deepEqual(
      names.map((name) => [Result.isSuccess(decode(name)), isGithubRepositoryName(name)]),
      [
        [true, true],
        [false, false],
        [false, false],
      ],
    );
  });
});

describe("words that are one Markdown link alone", () => {
  it("read back a label with brackets as it was written, and are none with words around the link", () => {
    const target = "https://vespin.dev/acme/agent/81e2a425/page/5d1c3f9a";

    assert.deepEqual(readMarkdownLink(mentionMarkdownLink("Plan [Draft]", target)), {
      label: "@Plan [Draft]",
      target,
    });
    assert.equal(readMarkdownLink(`See ${mentionMarkdownLink("Plan", target)}`), undefined);
  });
});

describe("a link to vespin.dev", () => {
  it("reads a workspace's Inbox as the app's, and the docs' Inbox page as no place in it", () => {
    assert.deepEqual(readLink("https://vespin.dev/acme/inbox"), {
      workspace: "acme",
      place: { kind: LINK_DESTINATION.INBOX },
    });
    assert.equal(readLink("https://vespin.dev/docs/inbox"), undefined);
  });

  it("reads an older build's Inbox link narrowed to a task as the plain Inbox", () => {
    assert.deepEqual(readLink("https://vespin.dev/acme/inbox/task/81e2a425"), {
      workspace: "acme",
      place: { kind: LINK_DESTINATION.INBOX },
    });
  });
});

describe("a page linked under the agent that showed it", () => {
  it("opens under the agent's task, where an agent on a task files its pages, and stays under a taskless agent", () => {
    const page = { kind: LINK_DESTINATION.PAGE, agentId: "a1", pageId: "p1" } as const;
    const taskOf = (agentId: string) => (agentId === "a1" ? "t1" : null);

    expect(pageOnAgentTask(page, taskOf)).toEqual({
      kind: LINK_DESTINATION.PAGE,
      taskId: "t1",
      pageId: "p1",
    });
    expect(pageOnAgentTask({ ...page, agentId: "manager" }, taskOf)).toEqual({
      ...page,
      agentId: "manager",
    });
    expect(pageOnAgentTask(page, () => undefined)).toEqual(page);
  });
});

import assert from "node:assert/strict";
import { isGithubRepositoryName } from "@repo/wire";
import { Result, Schema } from "effect";
import { describe, expect, it } from "vitest";
import {
  agentPlace,
  commentPlace,
  githubRepositoryFullNameSchema,
  inboxItemPlace,
  LINK_DESTINATION,
  linkOf,
  mentionMarkdownLink,
  messagePlace,
  pageOfPlace,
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

    const comment = {
      kind: LINK_DESTINATION.COMMENT,
      agentId: "a1",
      pageId: "p1",
      threadId: "f3b0c7a1-1d2e-4c5b-9a8f-7e6d5c4b3a21",
    } as const;

    expect(pageOnAgentTask(comment, taskOf)).toEqual({
      kind: LINK_DESTINATION.COMMENT,
      taskId: "t1",
      pageId: "p1",
      threadId: comment.threadId,
    });
    expect(pageOnAgentTask({ ...comment, agentId: "manager" }, taskOf)).toEqual({
      ...comment,
      agentId: "manager",
    });
    expect(pageOnAgentTask({ ...page, anchor: "seats" }, taskOf)).toEqual({
      kind: LINK_DESTINATION.PAGE,
      taskId: "t1",
      pageId: "p1",
      anchor: "seats",
    });
  });
});

describe("a link to a section of a page", () => {
  const TASK = "38722a0f-2c74-50d3-8848-f596fe278703";
  const AGENT = "81e2a425-6d3f-4a07-92df-9eafb0c1d2e8";
  const PAGE = "0c212492-542a-438f-a68b-05e2728aee56";

  it("reads its fragment as the section's anchor, lowercased, and writes it back", () => {
    const read = readLink(
      `https://vespin.dev/stage/task/${TASK}/page/${PAGE}#UI-built-from-existing-controls`,
    );

    expect(read).toEqual({
      workspace: "stage",
      place: {
        kind: LINK_DESTINATION.PAGE,
        taskId: TASK,
        pageId: PAGE,
        anchor: "ui-built-from-existing-controls",
      },
    });
    expect(read === undefined ? undefined : linkOf(read.place, read.workspace)).toBe(
      `https://vespin.dev/stage/task/${TASK}/page/${PAGE}#ui-built-from-existing-controls`,
    );
  });

  it("reads one under an agent the same way", () => {
    const link = `https://vespin.dev/stage/agent/${AGENT}/page/${PAGE}#seats`;
    const read = readLink(link);

    expect(read?.place).toEqual({
      kind: LINK_DESTINATION.PAGE,
      agentId: AGENT,
      pageId: PAGE,
      anchor: "seats",
    });
    expect(read === undefined ? undefined : linkOf(read.place, read.workspace)).toBe(link);
  });

  it("opens the page at its top when the fragment names no anchor it can hold", () => {
    expect(readLink(`https://vespin.dev/stage/task/${TASK}/page/${PAGE}#a.b`)?.place).toEqual({
      kind: LINK_DESTINATION.PAGE,
      taskId: TASK,
      pageId: PAGE,
    });
    expect(
      readLink(`https://vespin.dev/stage/task/${TASK}/page/${PAGE}#${"a".repeat(201)}`)?.place,
    ).toEqual({ kind: LINK_DESTINATION.PAGE, taskId: TASK, pageId: PAGE });
    expect(readLink(`https://vespin.dev/stage/task/${TASK}/page/${PAGE}#`)?.place).toEqual({
      kind: LINK_DESTINATION.PAGE,
      taskId: TASK,
      pageId: PAGE,
    });
  });
});

describe("a link to one message in an Inbox thread", () => {
  const scopes = [
    { written: "inbox/item-1", scope: {} },
    { written: "task/task-1/inbox/item-1", scope: { taskId: "task-1" } },
    { written: "agent/agent-1/inbox/item-1", scope: { agentId: "agent-1" } },
  ] as const;

  it("reads the message after its thread under each home a thread link takes, and writes it back", () => {
    for (const { written, scope } of scopes) {
      const link = `https://vespin.dev/stage/${written}/message/said-1`;
      const read = readLink(link);

      expect(read).toEqual({
        workspace: "stage",
        place: {
          kind: LINK_DESTINATION.INBOX_ITEM,
          ...scope,
          itemId: "item-1",
          messageId: "said-1",
        },
      });
      expect(read === undefined ? undefined : linkOf(read.place, read.workspace)).toBe(link);
    }
  });

  it("is no link when the message step names no one message", () => {
    expect(readLink("https://vespin.dev/stage/inbox/item-1/message")).toBeUndefined();
    expect(readLink("https://vespin.dev/stage/inbox/item-1/message/said-1/more")).toBeUndefined();
    expect(
      readLink("https://vespin.dev/stage/task/task-1/agent/agent-1/inbox/item-1/message/said-1"),
    ).toBeUndefined();
  });
});

describe("a place built for an agent, a message, or an Inbox thread", () => {
  it("names its task only where it has one, and an Inbox thread under its task before its agent", () => {
    for (const taskId of [null, undefined]) {
      expect(agentPlace("agent-1", taskId)).toStrictEqual({
        kind: LINK_DESTINATION.AGENT,
        agentId: "agent-1",
      });
      expect(messagePlace("agent-1", taskId, "said-1")).toStrictEqual({
        kind: LINK_DESTINATION.MESSAGE,
        agentId: "agent-1",
        messageId: "said-1",
      });
      expect(inboxItemPlace({ itemId: "item-1", taskId, agentId: "agent-1" })).toStrictEqual({
        kind: LINK_DESTINATION.INBOX_ITEM,
        agentId: "agent-1",
        itemId: "item-1",
      });
    }

    expect(agentPlace("agent-1", "task-1")).toStrictEqual({
      kind: LINK_DESTINATION.AGENT,
      taskId: "task-1",
      agentId: "agent-1",
    });
    expect(messagePlace("agent-1", "task-1", "said-1")).toStrictEqual({
      kind: LINK_DESTINATION.MESSAGE,
      taskId: "task-1",
      agentId: "agent-1",
      messageId: "said-1",
    });
    expect(
      inboxItemPlace({
        itemId: "item-1",
        taskId: "task-1",
        agentId: "agent-1",
        messageId: "said-1",
      }),
    ).toStrictEqual({
      kind: LINK_DESTINATION.INBOX_ITEM,
      taskId: "task-1",
      itemId: "item-1",
      messageId: "said-1",
    });
    expect(inboxItemPlace({ itemId: "item-1", messageId: undefined })).toStrictEqual({
      kind: LINK_DESTINATION.INBOX_ITEM,
      itemId: "item-1",
    });
  });
});

describe("a link to a comment on a picture or on a page with no task", () => {
  const taskId = "38722a0f-2c74-50d3-8848-f596fe278703";
  const agentId = "5ed554f9-500f-43cf-b3e3-b61c0dbfe5eb";
  const pageId = "0c212492-542a-438f-a68b-05e2728aee56";
  const mediaId = "9b8c7d6e-5f4a-4b3c-8d2e-1f0a9b8c7d6e";
  const threadId = "f3b0c7a1-1d2e-4c5b-9a8f-7e6d5c4b3a21";

  it("adds the thread to the address of the page or picture it is on, and reads it back", () => {
    const written = [
      [{ agentId }, { pageId }, `agent/${agentId}/page/${pageId}`],
      [{ taskId }, { mediaId }, `task/${taskId}/files/${mediaId}`],
      [{ agentId }, { mediaId }, `agent/${agentId}/files/${mediaId}`],
    ] as const;

    for (const [holder, on, path] of written) {
      const place = commentPlace(holder, threadId, on);

      if (place === undefined) throw new Error(path);
      const link = linkOf(place, "stage");

      expect(link).toBe(`https://vespin.dev/stage/${path}?comment=${threadId}`);
      expect(readLink(link)).toEqual({ workspace: "stage", place });
    }
  });

  it("opens a taskless page's comment on its page, and a picture's address alone stays its task", () => {
    const onPage = commentPlace({ agentId }, threadId, { pageId });

    expect(pageOfPlace(onPage)).toEqual({ kind: LINK_DESTINATION.PAGE, agentId, pageId });
    expect(readLink(`https://vespin.dev/stage/task/${taskId}/files/${mediaId}`)?.place).toEqual({
      kind: LINK_DESTINATION.TASK,
      taskId,
    });
    expect(commentPlace({ agentId }, threadId, undefined)).toBeUndefined();
  });
});

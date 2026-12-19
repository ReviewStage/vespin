import { LINK_DESTINATION, type NumberedAddress } from "@repo/features/link-grammar";
import type { MentionLines } from "@repo/features/mention-link";
import type { PagePlace } from "@repo/features/page-wire";
import { describe, expect, test } from "vitest";
import { LINK_ROUTED_PLACE } from "../places/link-places.js";
import { ADDRESS, addressOf, HERE, type PlaceAddress } from "../places/pressed-address.js";
import { openPullRequestsHere, type PagesHere } from "./use-open-link.js";

const WORKSPACE_ID = "ws-1";

const INBOX_HERE: PagesHere = {
  kind: HERE.INBOX_ITEM,
  taskId: undefined,
  workspaceId: WORKSPACE_ID,
  repository: null,
  agentIds: undefined,
  heldIds: undefined,
};

const TASK_HERE: PagesHere = {
  kind: HERE.TASK,
  taskId: "task-standing",
  workspaceId: WORKSPACE_ID,
  repository: "ReviewStage/vespin",
  agentIds: undefined,
  heldIds: undefined,
};

function pageAddress(
  href: string | undefined,
  place: Extract<PlaceAddress["link"]["place"], { readonly kind: typeof LINK_DESTINATION.PAGE }>,
): PlaceAddress {
  const link = { workspace: "stage", place };

  return {
    kind: ADDRESS.PLACE,
    ...(href !== undefined && { href }),
    link,
    routed: { name: "PAGE", declared: LINK_ROUTED_PLACE.PAGE, link },
  };
}

function makeOpener(here: PagesHere, withFiles = true) {
  const pullRequests: NumberedAddress[] = [];
  const pages: { pageId: string; place: PagePlace }[] = [];
  const files: { path: string; lines: MentionLines | undefined; repository: string }[] = [];

  const open = openPullRequestsHere(
    here,
    (pullRequest) => pullRequests.push(pullRequest),
    (pageId, place) => pages.push({ pageId, place }),
    withFiles ? (path, lines, repository) => files.push({ path, lines, repository }) : undefined,
  );

  return { open, pullRequests, pages, files };
}

describe("openPullRequestsHere on Inbox", () => {
  test("opens task pages and agent pages beside Inbox, while task pages still skip agent pages", () => {
    const inbox = makeOpener(INBOX_HERE);

    const taskPage = pageAddress("https://vespin.dev/stage/task/task-1/page/page-1", {
      kind: LINK_DESTINATION.PAGE,
      taskId: "task-1",
      pageId: "page-1",
    });

    const agentPage = pageAddress("https://vespin.dev/stage/agent/agent-1/page/page-2", {
      kind: LINK_DESTINATION.PAGE,
      agentId: "agent-1",
      pageId: "page-2",
    });

    expect(inbox.open(taskPage)).toBe(true);
    expect(inbox.open(agentPage)).toBe(true);
    expect(inbox.pages).toEqual([
      { pageId: "page-1", place: { taskId: "task-1" } },
      { pageId: "page-2", place: { agentId: "agent-1" } },
    ]);

    const task = makeOpener(TASK_HERE);
    expect(task.open(agentPage)).toBe(false);
    expect(task.pages).toEqual([]);
  });

  test("opens a page pressed as a place, with no link, beside Inbox like its link", () => {
    const inbox = makeOpener(INBOX_HERE);

    const optionPage = pageAddress(undefined, {
      kind: LINK_DESTINATION.PAGE,
      agentId: "agent-1",
      pageId: "page-2",
    });

    expect(inbox.open(optionPage)).toBe(true);
    expect(inbox.pages).toEqual([{ pageId: "page-2", place: { agentId: "agent-1" } }]);
  });

  test("opens a comment on a taskless page beside Inbox, on its page under its agent", () => {
    const inbox = makeOpener(INBOX_HERE);

    const place = {
      kind: LINK_DESTINATION.COMMENT,
      agentId: "agent-1",
      pageId: "page-2",
      threadId: "thread-1",
    } as const;

    const link = { workspace: "stage", place };

    const comment: PlaceAddress = {
      kind: ADDRESS.PLACE,
      href: "https://vespin.dev/stage/agent/agent-1/page/page-2?comment=thread-1",
      link,
      routed: { name: "COMMENT", declared: LINK_ROUTED_PLACE.COMMENT, link },
    };

    expect(inbox.open(comment)).toBe(true);
    expect(inbox.pages).toEqual([{ pageId: "page-2", place: { agentId: "agent-1" } }]);
  });

  test("opens pull requests beside Inbox unless pullRequestsOnGitHub is set", () => {
    const inbox = makeOpener(INBOX_HERE);
    const pr = addressOf("https://github.com/ReviewStage/vespin/pull/14348", undefined);

    expect(pr.kind).toBe(ADDRESS.PULL_REQUEST);
    expect(inbox.open(pr)).toBe(true);
    expect(inbox.pullRequests).toEqual([{ repository: "ReviewStage/vespin", number: 14348 }]);

    if (pr.kind === ADDRESS.PULL_REQUEST) {
      expect(inbox.open({ ...pr, onGitHub: true })).toBe(false);
    }
  });

  test("opens GitHub file links beside Inbox when openFile is provided", () => {
    const inbox = makeOpener(INBOX_HERE, true);

    const file = addressOf(
      "https://github.com/ReviewStage/vespin/blob/HEAD/packages/panel/src/desktop/desktop-inbox.tsx",
      undefined,
    );

    expect(file.kind).toBe(ADDRESS.FILE);
    expect(inbox.open(file)).toBe(true);
    expect(inbox.files).toEqual([
      {
        path: "packages/panel/src/desktop/desktop-inbox.tsx",
        lines: undefined,
        repository: "ReviewStage/vespin",
      },
    ]);

    const withoutFiles = makeOpener(INBOX_HERE, false);
    expect(withoutFiles.open(file)).toBe(false);
  });

  test("leaves tasks and agents to navigate normally", () => {
    const inbox = makeOpener(INBOX_HERE);

    const taskLink: PlaceAddress = {
      kind: ADDRESS.PLACE,
      href: "https://vespin.dev/stage/task/task-1",
      link: { workspace: "stage", place: { kind: LINK_DESTINATION.TASK, taskId: "task-1" } },
      routed: {
        name: "TASK",
        declared: LINK_ROUTED_PLACE.TASK,
        link: { workspace: "stage", place: { kind: LINK_DESTINATION.TASK, taskId: "task-1" } },
      },
    };

    const agentLink: PlaceAddress = {
      kind: ADDRESS.PLACE,
      href: "https://vespin.dev/stage/agent/agent-1",
      link: { workspace: "stage", place: { kind: LINK_DESTINATION.AGENT, agentId: "agent-1" } },
      routed: {
        name: "AGENT",
        declared: LINK_ROUTED_PLACE.AGENT,
        link: { workspace: "stage", place: { kind: LINK_DESTINATION.AGENT, agentId: "agent-1" } },
      },
    };

    expect(inbox.open(taskLink)).toBe(false);
    expect(inbox.open(agentLink)).toBe(false);
    expect(inbox.pages).toEqual([]);
    expect(inbox.pullRequests).toEqual([]);
    expect(inbox.files).toEqual([]);
  });
});

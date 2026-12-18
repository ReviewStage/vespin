import { describe, expect, it } from "vitest";
import {
  type AppLinkComponent,
  IOS_APP_LINK_COMPONENTS,
  IOS_PAGE_PARAM,
  IOS_TAB,
  iosAppRouteOf,
  iosAppRouteOfAddress,
  iosMessageHitRoute,
  iosRouteHidesTabs,
  iosRouteOnTab,
  iosRouteRenamed,
  iosRouteTab,
} from "./ios-app-links.js";
import { LINK_DESTINATION } from "./link-grammar.js";
import { MESSAGE_HIT_OPENING } from "./message-search-model.js";

function matchesAasaPattern(pattern: string, pathname: string): boolean {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/gu, "\\$&").replaceAll("*", ".*");

  return new RegExp(`^${escaped}$`, "u").test(pathname);
}

function aasaClaims(
  pathname: string,
  components: readonly AppLinkComponent[] = IOS_APP_LINK_COMPONENTS,
): boolean {
  for (const component of components) {
    if (matchesAasaPattern(component["/"], pathname)) return component.exclude !== true;
  }

  return false;
}

describe("IOS_APP_LINK_COMPONENTS", () => {
  it("claims task-nested agent and message links above the task-subpath exclusion", () => {
    const taskAgentMessageIndex = IOS_APP_LINK_COMPONENTS.findIndex(
      (component) => component["/"] === "/*/task/*/agent/*/message/*" && component.exclude !== true,
    );

    const taskAgentIndex = IOS_APP_LINK_COMPONENTS.findIndex(
      (component) => component["/"] === "/*/task/*/agent/*" && component.exclude !== true,
    );

    const taskExcludeIndex = IOS_APP_LINK_COMPONENTS.findIndex(
      (component) => component["/"] === "/*/task/*/*" && component.exclude === true,
    );

    expect(taskAgentMessageIndex).toBeGreaterThanOrEqual(0);
    expect(taskAgentIndex).toBeGreaterThanOrEqual(0);
    expect(taskExcludeIndex).toBeGreaterThan(taskAgentMessageIndex);
    expect(taskExcludeIndex).toBeGreaterThan(taskAgentIndex);
    expect(aasaClaims("/stage/task/13410/agent/agent-1")).toBe(true);
    expect(aasaClaims("/stage/task/13410/agent/agent-1/message/msg-1")).toBe(true);
    expect(aasaClaims("/stage/task/13410/versions")).toBe(false);
  });

  it("lets the first matching wildcard component win when agent subpath exclusion precedes agent message allowance", () => {
    const agentMessageIndex = IOS_APP_LINK_COMPONENTS.findIndex(
      (component) => component["/"] === "/*/agent/*/message/*" && component.exclude !== true,
    );

    const agentExcludeIndex = IOS_APP_LINK_COMPONENTS.findIndex(
      (component) => component["/"] === "/*/agent/*/*" && component.exclude === true,
    );

    expect(agentMessageIndex).toBeGreaterThanOrEqual(0);
    expect(agentExcludeIndex).toBeGreaterThan(agentMessageIndex);

    const reordered = [...IOS_APP_LINK_COMPONENTS];
    const [agentExclude] = reordered.splice(agentExcludeIndex, 1);

    if (agentExclude !== undefined) reordered.splice(agentMessageIndex, 0, agentExclude);

    expect(aasaClaims("/stage/task/13410/agent/agent-1/message/msg-1")).toBe(true);
    expect(aasaClaims("/stage/task/13410/agent/agent-1/message/msg-1", reordered)).toBe(false);
  });
});

describe("iosRouteRenamed", () => {
  it.each([
    { name: "an agent", was: "/tasks/agent/agent-1", now: "/agents/agent-1" },
    {
      name: "an agent's message",
      was: "/tasks/agent/agent-1?message=message-1",
      now: "/agents/agent-1?message=message-1",
    },
    {
      name: "an agent's chat thread on the removed Inbox tab",
      was: "/(inbox)/tasks/agent/agent-1/thread/root-1",
      now: "/(agents)/agents/agent-1/thread/root-1",
    },
    { name: "the Inbox root", was: "/inbox", now: "/inbox/catch-up" },
    { name: "the Inbox root with a trailing slash", was: "/inbox/", now: "/inbox/catch-up" },
    {
      name: "the Inbox root on the removed Inbox tab",
      was: "/(inbox)/inbox",
      now: "/(agents)/inbox/catch-up",
    },
    { name: "an Inbox thread", was: "/inbox/item-1", now: "/inbox/item-1" },
    { name: "the DMs list", was: "/dms", now: "/agents" },
    {
      name: "an agent on the DMs tab",
      was: "/(dms)/tasks/agent/agent-1",
      now: "/(agents)/agents/agent-1",
    },
    { name: "a task", was: "/tasks/task-1", now: "/tasks/task-1" },
    { name: "a task's new agent", was: "/tasks/new-agent", now: "/tasks/new-agent" },
    {
      name: "the personal Integrations page",
      was: "/settings/integrations",
      now: "/settings/connected-accounts",
    },
    {
      name: "the personal Integrations page with a slash and a query",
      was: "/settings/integrations/?q=x",
      now: "/settings/connected-accounts/?q=x",
    },
    { name: "one integration", was: "/settings/integration", now: "/settings/integration" },
  ])("$name", ({ was, now }) => {
    expect(iosRouteRenamed(was)).toBe(now);
  });
});

describe("iosRouteHidesTabs", () => {
  it("hides the tab bar on agent turn changes and turn file diff screens", () => {
    expect(iosRouteHidesTabs("/agents/[id]/turn/[line]")).toBe(true);
    expect(iosRouteHidesTabs("/agents/[id]/turn/[line]/file")).toBe(true);
  });
});

describe("Inbox link routing", () => {
  it("routes Inbox links to Catch Up on the Home tab by default and keeps standing tabs", () => {
    const route = iosAppRouteOf({ kind: LINK_DESTINATION.INBOX });

    expect(route).toBe("/inbox/catch-up");
    expect(iosRouteTab(route)).toBe(IOS_TAB.AGENTS);
    expect(iosRouteOnTab(route, undefined)).toBe("/(agents)/inbox/catch-up");
    expect(iosRouteOnTab(route, IOS_TAB.TASKS)).toBe("/(tasks)/inbox/catch-up");
    expect(iosRouteOnTab("/inbox/item-1", undefined)).toBe("/(agents)/inbox/item-1");
    expect(iosRouteOnTab("/inbox/item-1", IOS_TAB.SEARCH)).toBe("/(search)/inbox/item-1");
  });

  it("opens a link to one message in a thread at that message, as the thread's reminder push does", () => {
    for (const home of ["inbox", "task/13410/inbox", "agent/agent-1/inbox"]) {
      const path = `/stage/${home}/item-1/message/said-1`;

      expect(aasaClaims(path)).toBe(true);
      expect(iosAppRouteOfAddress(`https://vespin.dev${path}`, undefined)).toBe(
        "/inbox/item-1?message=said-1",
      );
    }
  });
});

describe("a page's route on iOS", () => {
  it("carries the section a link names, so the page opens there", () => {
    const onTask = iosAppRouteOf({
      kind: LINK_DESTINATION.PAGE,
      taskId: "38722a0f-2c74-50d3-8848-f596fe278703",
      pageId: "0c212492-542a-438f-a68b-05e2728aee56",
      anchor: "ui-built-from-existing-controls",
    });

    const onAgent = iosAppRouteOf({
      kind: LINK_DESTINATION.PAGE,
      agentId: "agent-1",
      pageId: "page-1",
      anchor: "seats",
    });

    expect(new URLSearchParams(onTask.split("?")[1]).get(IOS_PAGE_PARAM.SECTION)).toBe(
      "ui-built-from-existing-controls",
    );
    expect(new URLSearchParams(onAgent.split("?")[1]).get(IOS_PAGE_PARAM.SECTION)).toBe("seats");
  });

  it("opens the page a comment link's thread is on, as the page's own link does", () => {
    const taskId = "38722a0f-2c74-50d3-8848-f596fe278703";
    const pageId = "0c212492-542a-438f-a68b-05e2728aee56";
    const threadId = "f3b0c7a1-1d2e-4c5b-9a8f-7e6d5c4b3a21";

    expect(iosAppRouteOf({ kind: LINK_DESTINATION.COMMENT, taskId, pageId, threadId })).toBe(
      iosAppRouteOf({ kind: LINK_DESTINATION.PAGE, taskId, pageId }),
    );
  });

  it("opens a taskless page's comment on its page, and a picture's comment where the picture is", () => {
    const taskId = "38722a0f-2c74-50d3-8848-f596fe278703";
    const agentId = "5ed554f9-500f-43cf-b3e3-b61c0dbfe5eb";
    const pageId = "0c212492-542a-438f-a68b-05e2728aee56";
    const mediaId = "9b8c7d6e-5f4a-4b3c-8d2e-1f0a9b8c7d6e";
    const threadId = "f3b0c7a1-1d2e-4c5b-9a8f-7e6d5c4b3a21";
    const comment = `?comment=${threadId}`;

    expect(
      iosAppRouteOfAddress(
        `https://vespin.dev/stage/agent/${agentId}/page/${pageId}${comment}`,
        "stage",
      ),
    ).toBe(iosAppRouteOf({ kind: LINK_DESTINATION.PAGE, agentId, pageId }));
    expect(
      iosAppRouteOfAddress(
        `https://vespin.dev/stage/task/${taskId}/files/${mediaId}${comment}`,
        "stage",
      ),
    ).toBe(iosAppRouteOf({ kind: LINK_DESTINATION.TASK, taskId }));
    expect(
      iosAppRouteOfAddress(
        `https://vespin.dev/stage/agent/${agentId}/files/${mediaId}${comment}`,
        "stage",
      ),
    ).toBe(iosAppRouteOf({ kind: LINK_DESTINATION.AGENT, agentId }));
    expect(aasaClaims(`/stage/task/${taskId}/files/${mediaId}`)).toBe(true);
    expect(aasaClaims(`/stage/agent/${agentId}/files/${mediaId}`)).toBe(true);
  });
});

describe("a message search hit's route on iOS", () => {
  it("lands each hit at its message, through the routes message links take", () => {
    expect(
      iosMessageHitRoute({ kind: MESSAGE_HIT_OPENING.CHAT, agentId: "manager", messageId: "m1" }),
    ).toBe("/agents/manager?message=m1");

    expect(
      iosMessageHitRoute({
        kind: MESSAGE_HIT_OPENING.THREAD,
        agentId: "manager",
        threadRoot: "root",
        messageId: "reply",
      }),
    ).toBe("/agents/manager/thread/root?message=reply");

    expect(
      iosMessageHitRoute({
        kind: MESSAGE_HIT_OPENING.INBOX,
        itemId: "item",
        taskId: "task",
        messageId: "said",
      }),
    ).toBe("/inbox/item?message=said");

    expect(
      iosMessageHitRoute({
        kind: MESSAGE_HIT_OPENING.INBOX,
        itemId: "item",
        taskId: undefined,
        messageId: undefined,
      }),
    ).toBe("/inbox/item");

    expect(iosMessageHitRoute({ kind: MESSAGE_HIT_OPENING.TASK, taskId: "task" })).toBe(
      "/tasks/task",
    );
  });
});

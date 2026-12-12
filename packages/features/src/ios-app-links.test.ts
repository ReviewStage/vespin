import { describe, expect, it } from "vitest";
import { IOS_APP_LINK_COMPONENTS, iosRouteRenamed } from "./ios-app-links.js";

function matchesAasaPattern(pattern: string, pathname: string): boolean {
  const escaped = pattern.replace(/[.+?^${}()|[\]\\]/gu, "\\$&").replaceAll("*", "[^/]+");

  return new RegExp(`^${escaped}$`, "u").test(pathname);
}

function aasaClaims(pathname: string): boolean {
  for (const component of IOS_APP_LINK_COMPONENTS) {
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
      name: "an agent's chat thread on a tab",
      was: "/(inbox)/tasks/agent/agent-1/thread/root-1",
      now: "/(inbox)/agents/agent-1/thread/root-1",
    },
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

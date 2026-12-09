import { describe, expect, it } from "vitest";
import { iosRouteRenamed } from "./ios-app-links.js";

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

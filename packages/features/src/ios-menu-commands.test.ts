import { describe, expect, it } from "vitest";
import { iosAgentRoute, iosAppRouteOf, iosPullRequestRoute } from "./ios-app-links.js";
import {
  MENU_OWN_PAGE,
  MENU_SUBJECT,
  menuFocusOf,
  menuOwnPageLink,
  menuOwnPageOf,
} from "./ios-menu-commands.js";
import { LINK_DESTINATION } from "./link-grammar.js";
import { LINK_ORIGIN } from "./link-home.js";

describe("the menu's subject on an agent's routes", () => {
  it.each([
    { name: "an agent's page", route: iosAgentRoute("agent-1") },
    { name: "an agent's pull request", route: iosPullRequestRoute("agent-1", 7) },
  ])("$name focuses the agent", ({ route }) => {
    expect(menuFocusOf(route, {})).toEqual({ kind: MENU_SUBJECT.AGENT, id: "agent-1" });
  });

  it("an agent's shown page is the menu's own page", () => {
    const route = iosAppRouteOf({
      kind: LINK_DESTINATION.PAGE,
      agentId: "agent-1",
      pageId: "page-1",
    });

    const [pathname = ""] = route.split("?");

    expect(menuOwnPageOf(pathname, { page: "page-1" })).toEqual({
      kind: MENU_OWN_PAGE.AGENT_PAGE,
      agentId: "agent-1",
      pageId: "page-1",
    });
  });

  it.each([
    {
      name: "a taskless Manager's page",
      agentTaskId: undefined,
      link: `${LINK_ORIGIN}/stage/agent/agent-1/page/page-1`,
    },
    {
      name: "a page on the agent's task",
      agentTaskId: "task-1",
      link: `${LINK_ORIGIN}/stage/task/task-1/page/page-1`,
    },
  ])("copies the link to $name", ({ agentTaskId, link }) => {
    const route = iosAppRouteOf({
      kind: LINK_DESTINATION.PAGE,
      agentId: "agent-1",
      pageId: "page-1",
    });

    const [pathname = ""] = route.split("?");
    const page = menuOwnPageOf(pathname, { page: "page-1" });

    const stepOf = (workspaceId: string | undefined) =>
      workspaceId === "workspace-1" ? "stage" : undefined;

    expect(
      page && menuOwnPageLink(page, { workspaceId: "workspace-1", agentTaskId }, stepOf),
    ).toEqual(link);
  });
});

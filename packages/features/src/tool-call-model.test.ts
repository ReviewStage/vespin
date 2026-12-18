import { describe, expect, it } from "vitest";
import { AGENT_TOOL } from "./agent-tools.js";
import { LINK_ORIGIN } from "./link-home.js";
import { macConnectOf, targetLink, toolTarget } from "./tool-call-model.js";

const OWNER = { userId: "user-1", name: "Krishn" };

describe("macConnectOf", () => {
  it.each([
    {
      name: "a refused run_on_mac",
      tool: AGENT_TOOL.RUN_ON_MAC,
      output: { status: "not-run", reason: "Not run", why: "no-mac", owner: OWNER, others: [] },
      owner: OWNER,
    },
    {
      name: "a listing that found no Mac",
      tool: AGENT_TOOL.LIST_MACHINES,
      output: { status: "accepted", runsOn: [], macTools: [], connectMac: { owner: OWNER } },
      owner: OWNER,
    },
    {
      name: "a refusal for another reason",
      tool: AGENT_TOOL.COMPUTER,
      output: { status: "not-run", reason: "Not run", why: "offline", owner: OWNER },
      owner: undefined,
    },
    {
      name: "an older listing",
      tool: AGENT_TOOL.LIST_MACHINES,
      output: { status: "accepted", runsOn: [], macTools: [] },
      owner: undefined,
    },
    {
      name: "an unrelated tool",
      tool: AGENT_TOOL.LIST_MODELS,
      output: { status: "accepted", connectMac: { owner: OWNER } },
      owner: undefined,
    },
  ])("reads the owner from $name", ({ tool, output, owner }) => {
    expect(macConnectOf(tool, output)).toEqual(owner);
  });
});

describe("a shown page's link", () => {
  const shown = toolTarget({
    tool: AGENT_TOOL.SHOW_PAGE,
    callId: "call-1",
    input: { title: "Plan", path: "plan.html" },
    output: { page: { id: "page-1", version: 1 } },
  });

  it.each([
    {
      name: "a task's page",
      holder: { taskId: "task-1" },
      link: `${LINK_ORIGIN}/stage/task/task-1/page/page-1`,
    },
    {
      name: "a taskless Manager's page",
      holder: undefined,
      link: `${LINK_ORIGIN}/stage/agent/manager-1/page/page-1`,
    },
  ])("opens $name", ({ holder, link }) => {
    expect(
      shown && targetLink(shown, { workspace: "stage", holder, agentId: "manager-1" }),
    ).toEqual(link);
  });
});

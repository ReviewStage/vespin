import { describe, expect, it } from "vitest";
import { AGENT_TOOL } from "./agent-tools.js";
import { macConnectOf } from "./tool-call-model.js";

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

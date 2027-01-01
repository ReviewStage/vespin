import { describe, expect, it } from "vitest";
import { AGENT_TOOL } from "./agent-tools.js";
import { LINK_ORIGIN } from "./link-home.js";
import { macConnectOf, targetLink, toolCallView, toolTarget } from "./tool-call-model.js";
import { CALL_KIND } from "./turn-rows.js";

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

describe("a drafted MCP server's call", () => {
  const input = { name: "tracker", url: "https://tracker.test/mcp" };

  it.each([
    {
      name: "the draft and its id",
      output: { status: "accepted", draft: { id: "server-1", ...input }, next: "Set it up." },
      draft: { id: "server-1", ...input },
    },
    {
      name: "no id from a call stored before drafts answered one",
      output: { status: "accepted", draft: input, next: "Set it up." },
      draft: { id: undefined, ...input },
    },
    {
      name: "no draft from a refusal",
      output: { status: "rejected", reason: "Not drafted" },
      draft: undefined,
    },
    { name: "no draft while it runs", output: undefined, draft: undefined },
  ])("reads $name", ({ output, draft }) => {
    expect(toolCallView({ tool: AGENT_TOOL.DRAFT_MCP_SERVER, input, output })).toMatchObject({
      kind: CALL_KIND.MCP_SERVER_DRAFT,
      subject: "tracker",
      draft,
    });
  });
});

describe("a working board call", () => {
  it.each([
    { tool: AGENT_TOOL.READ_WORKING_BOARD, input: {} },
    { tool: AGENT_TOOL.UPDATE_WORKING_BOARD, input: { body: "- Seat limits" } },
  ])("is named $tool in its header", ({ tool, input }) => {
    expect(toolCallView({ tool, input, output: undefined })).toMatchObject({
      kind: CALL_KIND.OTHER,
      subject: tool,
    });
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

describe("a comment call's link", () => {
  const holder = { taskId: "task-1" };
  const page = { id: "page-1", version: 2 };
  const thread = { status: "accepted", thread: "thread-1", state: "open", comments: [] };

  it.each([
    {
      name: "a reply to a description thread",
      tool: AGENT_TOOL.REPLY_TO_COMMENT,
      input: { taskId: "task-2", thread: "thread-1", words: "Done" },
      output: thread,
      link: `${LINK_ORIGIN}/stage/task/task-2?comment=thread-1`,
    },
    {
      name: "a reply to a page thread",
      tool: AGENT_TOOL.REPLY_TO_COMMENT,
      input: { taskId: "task-2", thread: "thread-1", words: "Done" },
      output: { ...thread, page },
      link: `${LINK_ORIGIN}/stage/task/task-2/page/page-1?comment=thread-1`,
    },
    {
      name: "a picture's thread directly on the media attachment",
      tool: AGENT_TOOL.REPLY_TO_COMMENT,
      input: { taskId: "task-2", thread: "thread-1", words: "Done" },
      output: { ...thread, mediaId: "media-1" },
      link: `${LINK_ORIGIN}/stage/task/task-2/files/media-1?comment=thread-1`,
    },
    {
      name: "a page thread named without its task as the agent's own task",
      tool: AGENT_TOOL.UPDATE_COMMENT,
      input: { thread: "thread-1", resolved: true },
      output: { ...thread, page },
      link: `${LINK_ORIGIN}/stage/task/task-1`,
    },
    {
      name: "a read of a page's threads",
      tool: AGENT_TOOL.READ_COMMENTS,
      input: { taskId: "task-2", page: "page-1", status: "open" },
      output: { status: "accepted", threads: [] },
      link: `${LINK_ORIGIN}/stage/task/task-2/page/page-1`,
    },
    {
      name: "a read of a description's threads",
      tool: AGENT_TOOL.READ_COMMENTS,
      input: { taskId: "task-2", status: "open" },
      output: { status: "accepted", threads: [] },
      link: `${LINK_ORIGIN}/stage/task/task-2`,
    },
    {
      name: "a read of the agent's own description's threads",
      tool: AGENT_TOOL.READ_COMMENTS,
      input: { status: "open" },
      output: { status: "accepted", threads: [] },
      link: `${LINK_ORIGIN}/stage/task/task-1`,
    },
  ])("opens $name", ({ tool, input, output, link }) => {
    const target = toolTarget({ tool, callId: "call-1", input, output });

    expect(
      target && targetLink(target, { workspace: "stage", holder, agentId: "agent-1" }),
    ).toEqual(link);
  });
});

describe("a chat reaction's link", () => {
  const call = {
    tool: AGENT_TOOL.REACT_CHAT,
    callId: "call-1",
    input: { message_id: "00000007", name: "eyes" },
  };

  it("opens the message in the reacting Manager's own chat", () => {
    const target = toolTarget({ ...call, output: { status: "accepted" } });

    expect(
      target && targetLink(target, { workspace: "stage", holder: undefined, agentId: "manager-1" }),
    ).toEqual(`${LINK_ORIGIN}/stage/agent/manager-1/message/00000007`);
  });

  it("names no message where the reaction was refused", () => {
    expect(
      toolTarget({ ...call, output: { status: "rejected", reason: "No such message." } }),
    ).toBeUndefined();
  });
});

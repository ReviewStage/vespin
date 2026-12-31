// @vitest-environment jsdom

import { ACCOUNT_PROVIDER, ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { AGENT_PART, type AgentPart, workRows } from "@repo/features/agent-parts";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  CUSTOM_MCP_AUTH,
  CUSTOM_MCP_STATUS,
  type CustomMcpServersAnswer,
  type CustomMcpStatus,
} from "@repo/features/custom-mcp-wire";
import { TURN_ROW } from "@repo/features/turn-rows";
import { ACT_KIND } from "@repo/host/acts";
import { TOOL_PART_STATE } from "@repo/wire/ui-messages";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test, vi } from "vitest";
import { personActor } from "../actor-model.js";
import { fakeActPort } from "../testing/app-bridge.js";
import { handState } from "../testing/app-state.js";
import { settleQueries, withQueryClient } from "../testing/copy-feedback.js";
import { McpDraftCallCard } from "./mcp-draft-card.js";
import { CallPlaceProvider } from "./transcript-blocks.js";

const READER = { userId: "user-1", name: "Ada" };
const TEAMMATE = { userId: "user-2", name: "Grace" };
const DRAFT = { name: "tracker", url: "https://mcp.example.com/mcp" };

type ToolPart = Extract<AgentPart, { kind: typeof AGENT_PART.TOOL }>;

function draftPart(output: ToolPart["output"], callId = "call"): ToolPart {
  return {
    kind: AGENT_PART.TOOL,
    callId,
    tool: AGENT_TOOL.DRAFT_MCP_SERVER,
    state: TOOL_PART_STATE.OUTPUT_AVAILABLE,
    input: DRAFT,
    output,
    errorText: undefined,
  };
}

const ACCEPTED = draftPart({ status: "accepted", draft: DRAFT });

function standing(status: CustomMcpStatus): CustomMcpServersAnswer["servers"] {
  return [{ ...DRAFT, auth: CUSTOM_MCP_AUTH.OAUTH, status, tools: 8, createdAt: 1 }];
}

async function drawn(
  servers: CustomMcpServersAnswer["servers"],
  { part = ACCEPTED, startedBy = READER } = {},
) {
  const add = vi.fn(() => Promise.resolve({ added: true as const, servers }));
  const signIn = vi.fn(() => Promise.resolve({ started: true as const }));

  fakeActPort({
    [ACT_KIND.CUSTOM_MCP_SERVERS_READ]: () => Promise.resolve({ servers }),
    [ACT_KIND.CUSTOM_MCP_SERVERS_ADD]: add,
    [ACT_KIND.CUSTOM_MCP_SERVERS_SIGN_IN]: signIn,
  });
  handState(
    {},
    {
      account: {
        status: ACCOUNT_STATUS.SIGNED_IN,
        id: READER.userId,
        email: "ada@example.com",
        name: READER.name,
        provider: ACCOUNT_PROVIDER.GITHUB,
      },
    },
  );

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  onTestFinished(() => {
    act(() => root.unmount());
    container.remove();
  });

  act(() =>
    root.render(
      withQueryClient(
        createElement(CallPlaceProvider, {
          owner: personActor(startedBy, [], READER.userId),
          route: undefined,
          children: createElement(McpDraftCallCard, { part }),
        }),
      ),
    ),
  );
  await settleQueries();

  const press = async (label: string) => {
    const button = [...container.querySelectorAll("button")].find(
      (each) => each.textContent?.trim() === label,
    );

    if (button === undefined) throw new Error(`No ${label} button`);
    act(() => button.click());
    await settleQueries();
  };

  return { container, add, signIn, press };
}

test("a waiting draft opens the setup form filled in, and adds nothing until it is saved", async () => {
  const { container, add, signIn, press } = await drawn(standing(CUSTOM_MCP_STATUS.DRAFT));

  expect(container.textContent).toContain(DRAFT.url);
  expect(add).not.toHaveBeenCalled();
  await press("Set up");

  const fields = [...document.querySelectorAll<HTMLInputElement>("[role=dialog] input")];

  expect(fields.map((field) => field.value)).toEqual(expect.arrayContaining(Object.values(DRAFT)));
  expect(add).not.toHaveBeenCalled();
  expect(signIn).not.toHaveBeenCalled();
});

test("a server waiting on its sign-in starts it only when pressed", async () => {
  const { signIn, press } = await drawn(standing(CUSTOM_MCP_STATUS.SIGN_IN));

  expect(signIn).not.toHaveBeenCalled();
  await press("Sign in");
  expect(signIn).toHaveBeenCalledOnce();
});

test("a connected server counts its tools and offers no setup", async () => {
  const { container } = await drawn(standing(CUSTOM_MCP_STATUS.CONNECTED));

  expect(container.textContent).toContain("8 tools");
  expect(container.textContent).not.toContain("Set up");
});

test("a removed draft says so to its owner, and draws nothing for a teammate", async () => {
  const own = await drawn([]);
  const others = await drawn([], { startedBy: TEAMMATE });

  expect(own.container.textContent).toContain("Not in your MCP servers");
  expect(others.container.textContent).toBe("");
});

test("a refused draft draws no card", async () => {
  const { container } = await drawn(standing(CUSTOM_MCP_STATUS.DRAFT), {
    part: draftPart({ status: "rejected", reason: "Not drafted." }),
  });

  expect(container.textContent).toBe("");
});

test("a draft stands outside the fold its neighboring calls share", () => {
  const refused = (callId: string) => draftPart({ status: "rejected" }, callId);
  const rows = workRows([refused("a"), refused("b"), ACCEPTED, refused("c"), refused("d")], false);

  expect(rows.map((row) => row.kind)).toEqual([TURN_ROW.GROUP, TURN_ROW.BLOCK, TURN_ROW.GROUP]);
});

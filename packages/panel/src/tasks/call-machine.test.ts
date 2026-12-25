// @vitest-environment jsdom

import { AGENT_PART, type AgentPart } from "@repo/features/agent-parts";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { DEVICE_PLATFORM } from "@repo/features/device-agent-wire";
import { personActor } from "@repo/ui/actor-model";
import { TOOL_PART_STATE } from "@repo/wire/ui-messages";
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test } from "vitest";
import { FAKE_ANSWER, fakeActs } from "../testing/app-bridge.js";
import { handState } from "../testing/app-state.js";
import { settleQueries, withQueryClient } from "../testing/copy-feedback.js";
import { useCallRoute } from "./agent-machines.js";
import { ToolCallView } from "./agent-tab.js";
import { CallPlaceProvider } from "./transcript-blocks.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const AGENT = "8c1a6a4f-3d2e-4d8b-8b66-6f4c7a2e3b21";
const OWNER = { userId: "user-ada", name: "Ada Park" };
const TEAMMATE = { userId: "user-grace", name: "Grace Lee" };
const OWNERS_MAC = { id: "device-ada", name: "Studio", owner: OWNER };
const TEAMMATES_MAC = { id: "device-grace", name: "Laptop", owner: TEAMMATE };

const SPILLED =
  "The tool's output was truncated (48211 bytes, 912 lines). You can find the full output in a file at /tmp/output.txt.";

const TOOLS = {
  runOnMac: { on: true, owner: OWNER, machine: { id: OWNERS_MAC.id, name: OWNERS_MAC.name } },
  machines: [OWNERS_MAC, TEAMMATES_MAC].map((machine) => ({
    ...machine,
    platform: DEVICE_PLATFORM.DARWIN,
    online: true,
  })),
} as const;

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  document.body.innerHTML = "";
});

type ToolPart = Extract<AgentPart, { kind: typeof AGENT_PART.TOOL }>;

function Placed({ children }: { children: ReactNode }): ReactNode {
  return createElement(CallPlaceProvider, {
    owner: personActor(OWNER, [], TEAMMATE.userId),
    route: useCallRoute(AGENT),
    children,
  });
}

async function rowOf(
  call: Pick<ToolPart, "tool" | "input" | "output"> & Partial<ToolPart>,
): Promise<string> {
  fakeActs({
    act: () => Promise.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not here." }),
  });
  handState({}, { workspaceTools: { [AGENT]: { rows: TOOLS } } });
  root = createRoot(document.body.appendChild(document.createElement("div")));

  return drawn(call);
}

async function drawn(
  call: Pick<ToolPart, "tool" | "input" | "output"> & Partial<ToolPart>,
): Promise<string> {
  const part: ToolPart = {
    kind: AGENT_PART.TOOL,
    callId: "call",
    state: TOOL_PART_STATE.OUTPUT_AVAILABLE,
    errorText: undefined,
    ...call,
  };

  act(() =>
    root?.render(
      withQueryClient(createElement(Placed, { children: createElement(ToolCallView, { part }) })),
    ),
  );
  await settleQueries();

  return document.body.textContent ?? "";
}

const READ_APP = { action: "get_app_state", app: "com.example.browser" };

test.each([
  {
    name: "computer, by id",
    tool: AGENT_TOOL.COMPUTER,
    input: { ...READ_APP, machine: TEAMMATES_MAC.id },
  },
  {
    name: "computer, by name",
    tool: AGENT_TOOL.COMPUTER,
    input: { ...READ_APP, machine: TEAMMATES_MAC.name },
  },
  {
    name: "run_on_mac, by id",
    tool: AGENT_TOOL.RUN_ON_MAC,
    input: { command: "ls", machine: TEAMMATES_MAC.id },
  },
])("a finished call whose answer lost its machine shows the one it named: $name", async (call) => {
  const row = await rowOf({ ...call, output: SPILLED });

  expect(row).toContain(TEAMMATES_MAC.name);
  expect(row).not.toContain("Ada");
});

test.each([
  { name: "an answer that lost its machine", input: READ_APP, output: SPILLED },
  {
    name: "the agent's own sandbox",
    input: { ...READ_APP, machine: "sandbox" },
    output: { status: "ran" },
  },
])("a finished call claims no Mac where none is known: $name", async ({ input, output }) => {
  const row = await rowOf({ tool: AGENT_TOOL.COMPUTER, input, output });

  for (const place of ["Mac", OWNERS_MAC.name, TEAMMATES_MAC.name]) {
    expect(row).not.toContain(place);
  }
});

test("a running call counts from its start, and a finished one shows no time", async () => {
  const call = {
    tool: AGENT_TOOL.BASH,
    input: { command: "pnpm test" },
    output: undefined,
    startedAt: Date.now() - 65_000,
  };

  expect(await rowOf({ ...call, state: TOOL_PART_STATE.INPUT_AVAILABLE })).toMatch(/1m 0\ds/u);
  act(() => root?.unmount());

  expect(await rowOf({ ...call, output: { stdout: "ok" } })).not.toMatch(/1m/u);
});

test("a call that fails opens on its error, and stays closed once a person closes it", async () => {
  const call = { tool: AGENT_TOOL.BASH, input: { command: "pnpm test" }, output: undefined };

  expect(await rowOf({ ...call, state: TOOL_PART_STATE.INPUT_AVAILABLE })).not.toContain("ENOENT");

  const failed = {
    ...call,
    state: TOOL_PART_STATE.OUTPUT_ERROR,
    errorText: "ENOENT: no such file",
  };

  expect(await drawn(failed)).toContain("ENOENT");
  expect(document.querySelector("summary")?.textContent).toContain("Failed");
  expect(document.querySelector("[data-tool-error] button")).not.toBeNull();

  act(() => document.querySelector("summary")?.click());
  await drawn(failed);

  expect(document.querySelector("[data-tool-error]")).toBeNull();
});

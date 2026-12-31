// @vitest-environment jsdom

import { AUTOMATION_FOLLOW } from "@repo/features/automation-view";
import { GITHUB_TOKEN_STATUS } from "@repo/features/github-token-wire";
import { INTEGRATION_PROVIDER, type IntegrationProvider } from "@repo/features/integration-wire";
import { LATER_SUBJECT } from "@repo/features/later-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { VIEW_CHOICE_KEY } from "@repo/features/view-choice-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { LiveReadEvent } from "@repo/host/contract";
import { heldValue } from "@repo/host/held-read";
import {
  agentOriginQuery,
  allowedCommandsQuery,
  devicePresenceQuery,
  integrationsQuery,
  mcpClientsQuery,
  memoriesQuery,
  useRead,
} from "@repo/host/react";
import { Option } from "effect";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { ShownWorkspaceProvider } from "./current-workspace.js";
import { useAutomationRuns, useWorkspaceRuns } from "./desktop/use-automation-runs.js";
import { useAutomations } from "./desktop/use-automations.js";
import { useDevicePresence } from "./device-presence.js";
import { useIntegrationToolReads } from "./integration-tools.js";
import { useMachineAsks } from "./machine-asks.js";
import { useHeldToken } from "./settings/github-repositories.js";
import { useMachineSettings } from "./settings/machine-settings-section.js";
import { SKILL_CONTENT_READ, useSkillContent } from "./settings/skill-file-dialog.js";
import { useLaterHeld } from "./tasks/message-later.js";
import { fakeActPort, fakeAppBridge } from "./testing/app-bridge.js";
import { signedInAs } from "./testing/app-state.js";
import { withQueryClient, writeAppState } from "./testing/copy-feedback.js";
import { liveStreams } from "./testing/live-streams.js";
import { useViewChoice } from "./view-choices.js";

const HOST = { id: "host-1", name: "Dana's Mac" };

const MACHINE = { ...HOST, host: true, listening: true, isDefault: true };

const ASK = {
  id: "ask-1",
  deviceId: HOST.id,
  subject: { command: "ls" },
  askedAt: 1,
  expiresAt: 2,
  lapsed: false,
};

const LATER = {
  id: "later-1",
  subject: { kind: LATER_SUBJECT.MESSAGE, agentId: "agent-1", chatId: "chat-1" },
  remindAt: null,
  completedAt: null,
};

const FOLDED = VIEW_CHOICE_KEY.SIDEBAR_FOLDED_GROUPS;

const CHOICE = { id: "choice-1", key: FOLDED, workspaceId: null, value: ["pinned"] };

const ORIGIN = { automationId: "automation-1" };

const WORKSPACE_ID = "workspace-1";

const TOKEN = {
  login: "dana",
  hint: "…41d0",
  status: GITHUB_TOKEN_STATUS.VERIFIED,
  statusAt: 1,
  addedAt: 1,
  expiresAt: null,
};

const COMMANDS = { commands: [{ id: "command-1", prefix: ["ls"], agentId: null, addedAt: 1 }] };

const PRESENCE = { beats: [], askedAt: 1 };

const CLIENTS = { serverUrl: "https://example.test/mcp", clients: [] };

const INTEGRATIONS = { integrations: {}, accounts: [], addable: [] };

const SKILL = { id: "skill-1", skillFile: "Say hello.", files: [] };

const READS = [
  {
    kind: ACT_KIND.HOSTS_FOLLOW,
    asked: undefined,
    slice: LIVE_READ.HOSTS,
    rows: { hosts: [HOST], installScriptUrl: "https://example.test/install" },
    useDrawn: () => [...useDevicePresence(true).hosts.values()],
    drawn: [HOST],
  },
  {
    kind: ACT_KIND.MACHINES_FOLLOW,
    asked: undefined,
    slice: LIVE_READ.MACHINES,
    rows: [MACHINE],
    useDrawn: () => useMachineSettings(true).machines,
    drawn: [MACHINE],
  },
  {
    kind: ACT_KIND.MACHINE_ASKS_FOLLOW,
    asked: undefined,
    slice: LIVE_READ.MACHINE_ASKS,
    rows: [ASK],
    useDrawn: useMachineAsks,
    drawn: [ASK],
  },
  {
    kind: ACT_KIND.LATER_FOLLOW,
    asked: undefined,
    slice: LIVE_READ.LATER,
    rows: [LATER],
    useDrawn: () => heldValue(useLaterHeld()),
    drawn: [LATER],
  },
  {
    kind: ACT_KIND.VIEW_CHOICES_FOLLOW,
    asked: undefined,
    slice: LIVE_READ.VIEW_CHOICES,
    rows: [CHOICE],
    useDrawn: () => Option.getOrUndefined(useViewChoice(FOLDED, null).value),
    drawn: CHOICE.value,
  },
  {
    kind: ACT_KIND.AGENTS_ORIGIN_FOLLOW,
    asked: { agentId: "agent-1" },
    slice: LIVE_READ.AGENT_ORIGINS,
    rows: ORIGIN,
    useDrawn: () => heldValue(useRead(agentOriginQuery("agent-1"))),
    drawn: ORIGIN,
  },
  {
    kind: ACT_KIND.GITHUB_TOKEN_FOLLOW,
    asked: undefined,
    slice: LIVE_READ.GITHUB_TOKEN,
    rows: { token: TOKEN },
    useDrawn: useHeldToken,
    drawn: true,
  },
  {
    kind: ACT_KIND.ALLOWED_COMMANDS_FOLLOW,
    asked: undefined,
    slice: LIVE_READ.ALLOWED_COMMANDS,
    rows: COMMANDS,
    useDrawn: () => heldValue(useRead(allowedCommandsQuery("dana"))),
    drawn: COMMANDS,
  },
  {
    kind: ACT_KIND.HOSTS_PRESENCE_FOLLOW,
    asked: undefined,
    slice: LIVE_READ.DEVICE_PRESENCE,
    rows: PRESENCE,
    useDrawn: () => heldValue(useRead(devicePresenceQuery("dana"))),
    drawn: PRESENCE,
  },
  {
    kind: ACT_KIND.MCP_CLIENTS_FOLLOW,
    asked: undefined,
    slice: LIVE_READ.MCP_CLIENTS,
    rows: CLIENTS,
    useDrawn: () => heldValue(useRead(mcpClientsQuery("dana"))),
    drawn: CLIENTS,
  },
  {
    kind: ACT_KIND.INTEGRATIONS_FOLLOW,
    asked: { workspaceId: WORKSPACE_ID },
    slice: LIVE_READ.INTEGRATIONS,
    rows: INTEGRATIONS,
    useDrawn: () => heldValue(useRead(integrationsQuery(WORKSPACE_ID))),
    drawn: INTEGRATIONS,
  },
  {
    kind: ACT_KIND.MEMORIES_FOLLOW,
    asked: { workspaceId: WORKSPACE_ID, managerId: "manager-1" },
    slice: LIVE_READ.MEMORIES,
    rows: [],
    useDrawn: () => heldValue(useRead(memoriesQuery(WORKSPACE_ID, "manager-1"))),
    drawn: [],
  },
  {
    kind: ACT_KIND.INSTALLED_SKILL_CONTENT_FOLLOW,
    asked: { workspaceId: WORKSPACE_ID, skillId: SKILL.id },
    slice: LIVE_READ.INSTALLED_SKILL_CONTENT,
    rows: SKILL,
    useDrawn: () => useSkillContent(WORKSPACE_ID, SKILL.id).read,
    drawn: { kind: SKILL_CONTENT_READ.READ, content: SKILL },
  },
  {
    kind: ACT_KIND.AUTOMATIONS_FOLLOW,
    asked: { kind: AUTOMATION_FOLLOW.WORKSPACE, id: WORKSPACE_ID },
    slice: LIVE_READ.AUTOMATIONS,
    rows: [],
    useDrawn: () => useAutomations(WORKSPACE_ID).read,
    drawn: { automations: [] },
  },
  {
    kind: ACT_KIND.AUTOMATIONS_FOLLOW,
    asked: { kind: AUTOMATION_FOLLOW.WORKSPACE_RUNS, id: WORKSPACE_ID },
    slice: LIVE_READ.AUTOMATION_WORKSPACE_RUNS,
    rows: [],
    useDrawn: () => useWorkspaceRuns(WORKSPACE_ID).read,
    drawn: { runs: [] },
  },
  {
    kind: ACT_KIND.AUTOMATIONS_FOLLOW,
    asked: { kind: AUTOMATION_FOLLOW.RUNS, id: "automation-1" },
    slice: LIVE_READ.AUTOMATION_RUNS,
    rows: [],
    useDrawn: () => useAutomationRuns("automation-1").read,
    drawn: { runs: [] },
  },
] as const;

type AskedKey = (typeof READS)[number]["asked"];

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
});

test.each(READS)(
  "$slice draws what the host streams, with no app state write, and lets its follow go",
  async ({ kind, asked, slice, rows, useDrawn, drawn }) => {
    const { open, follow } = liveStreams<typeof kind>();
    const opened = vi.fn<(key: AskedKey) => void>();
    fakeAppBridge({});
    fakeActPort({
      [ACT_KIND.HOSTS_ALLOWED_APPS]: () => Promise.resolve({ machines: [] }),
      [kind]: (key: AskedKey) => {
        opened(key);

        return Promise.resolve(follow());
      },
    });
    writeAppState(signedInAs({ id: "dana", email: "dana@example.com", name: "Dana" }));

    let now: unknown;

    function Reader(): null {
      now = useDrawn();

      return null;
    }

    root = createRoot(document.createElement("div"));
    await act(async () => root?.render(withQueryClient(createElement(Reader))));
    await vi.waitFor(() => expect(open.size).toBe(1));
    expect(opened).toHaveBeenCalledExactlyOnceWith(asked);
    expect(now).not.toEqual(drawn);

    const event: LiveReadEvent = { slice, read: { rows } };
    await act(async () => {
      for (const tell of open) await tell(event);
    });
    await vi.waitFor(() => expect(now).toEqual(drawn));

    act(() => root?.unmount());
    await vi.waitFor(() => expect(open.size).toBe(0));
  },
);

test("each connected server draws its own streamed tools, and only the one retried is asked again", async () => {
  const { GITHUB, LINEAR } = INTEGRATION_PROVIDER;

  type ToolsFollow = typeof ACT_KIND.INTEGRATIONS_TOOLS_FOLLOW;

  const streams = new Map<IntegrationProvider, ReturnType<typeof liveStreams<ToolsFollow>>>([
    [GITHUB, liveStreams<ToolsFollow>()],
    [LINEAR, liveStreams<ToolsFollow>()],
  ]);

  const retried = vi.fn<(server: IntegrationProvider) => void>();
  fakeAppBridge({});
  fakeActPort({
    [ACT_KIND.INTEGRATIONS_TOOLS_FOLLOW]: ({ provider }) => {
      const stream = streams.get(provider);

      if (stream === undefined) throw new Error(`${provider} is not connected.`);

      return Promise.resolve(stream.follow());
    },
    [ACT_KIND.INTEGRATIONS_TOOLS_RETRY]: async ({ provider }) => retried(provider),
  });
  writeAppState(signedInAs({ id: "dana", email: "dana@example.com", name: "Dana" }));

  let now: ReturnType<typeof useIntegrationToolReads> | undefined;

  function Reader({ connected }: { connected: readonly string[] }): null {
    now = useIntegrationToolReads(connected);

    return null;
  }

  const draw = (...connected: string[]) =>
    act(async () =>
      root?.render(
        withQueryClient(
          createElement(
            ShownWorkspaceProvider,
            { value: WORKSPACE_ID },
            createElement(Reader, { connected }),
          ),
        ),
      ),
    );

  const stream = (provider: IntegrationProvider, read: LiveReadEvent["read"]) =>
    act(async () => {
      for (const tell of streams.get(provider)?.open ?? []) {
        await tell({ slice: LIVE_READ.INTEGRATION_TOOLS, read });
      }
    });

  root = createRoot(document.createElement("div"));
  await draw(GITHUB, "no-such-server", LINEAR);
  await vi.waitFor(() => expect(streams.get(LINEAR)?.open.size).toBe(1));
  expect(now?.reads).toEqual({});

  const tools = [{ name: "list_issues", description: "Lists issues." }];
  await stream(LINEAR, { rows: { tools } });
  await vi.waitFor(() => expect(now?.reads).toEqual({ [LINEAR]: { tools } }));

  await stream(GITHUB, { failed: true });
  await vi.waitFor(() => expect(now?.reads[GITHUB]).toHaveProperty("failure"));

  now?.retry(GITHUB);
  expect(retried).toHaveBeenCalledExactlyOnceWith(GITHUB);

  await draw(LINEAR);
  await vi.waitFor(() => expect(streams.get(GITHUB)?.open.size).toBe(0));
  expect(now?.reads).toEqual({ [LINEAR]: { tools } });
});

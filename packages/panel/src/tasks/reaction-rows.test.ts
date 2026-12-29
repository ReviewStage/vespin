// @vitest-environment jsdom

import { MOTION_DELAY_MS } from "@repo/brand";
import { agentPart } from "@repo/features/agent-parts";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { AGENT_KIND, AGENT_STATUS, type AgentSummary } from "@repo/features/agent-wire";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import { MESSAGE_PREVIEW_SOURCE } from "@repo/features/message-preview-wire";
import { type MessageReactions, messageReactionsOf } from "@repo/features/message-reactions";
import { IDLE_TASKS_VIEW } from "@repo/features/tasks-view";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { FIND_SKIP_ATTRIBUTE } from "@repo/ui/find-skip";
import { REPLAY_PRIVATE } from "@repo/ui/session-replay-marks";
import type { WireRecord } from "@repo/wire";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { fakeActPort, fakeAppBridge } from "../testing/app-bridge.js";
import { handState } from "../testing/app-state.js";
import { settleQueries, withQueryClient } from "../testing/copy-feedback.js";
import { listedAgent } from "../testing/tasks-control.js";
import { TurnWorkRows } from "./agent-tab.js";
import { TaskMentions, type TaskMentionsValue } from "./task-mentions.js";
import { TranscriptAgent } from "./transcript-agent.js";

const MANAGER_ID = "2185d442-8e33-44f1-8765-51e918ffa629";
const SENDER_ID = "5ebf7192-3a6c-4d84-8fac-6b7c8d9eafb5";
const LINE_ID = "9a3f1c52-7f0e-4a75-9d8b-2f1f6f0c7e11";
const WORKSPACE_ID = "workspace-stage";

const SENDER: AgentSummary = {
  id: SENDER_ID,
  taskId: null,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "Weekly digest",
  createdAt: 1,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
};

const LISTED_MANAGER: AgentSummary = {
  ...SENDER,
  id: "3c9d2e10-5b7a-4f68-8e21-0a1b2c3d4e5f",
  model: "google/gemini-4-neon",
  title: "Release manager",
  kind: AGENT_KIND.MANAGER,
  face: { character: MANAGER_FACE_CHARACTER.PLANET, color: MANAGER_FACE_COLOR.BLUE },
};

const ACCEPTED = { status: "accepted" } as const;

const roots: Root[] = [];

beforeAll(async () => {
  await Promise.all([
    import("@repo/features/slack-emoji-names"),
    import("@repo/features/emoji-data"),
  ]);
});

beforeEach(() => {
  fakeAppBridge({ wantTaskListRows: () => () => undefined });
  handState(
    {},
    {
      tasks: {
        ...IDLE_TASKS_VIEW,
        workspaces: [
          {
            id: WORKSPACE_ID,
            slug: "stage",
            name: "Stage",
            role: WORKSPACE_ROLE.OWNER,
            github: null,
          },
        ],
        taskAgents: [SENDER, LISTED_MANAGER].map((agent) =>
          listedAgent(agent, { workspaceId: WORKSPACE_ID }),
        ),
      },
    },
  );
  fakeActPort({
    [ACT_KIND.AGENTS_MESSAGE_PREVIEW]: () =>
      Promise.resolve({
        preview: {
          authorKind: MANAGER_CHAT_AUTHOR.PERSON,
          authorUserId: "user-grace",
          authorName: "Grace Hopper",
          at: Date.UTC(2026, 11, 11, 18, 30),
          sourceKind: MESSAGE_PREVIEW_SOURCE.CHAT,
          sourceName: "Chief of Staff",
          text: "Ship the digest today.",
        },
      }),
  });
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const MENTIONS: TaskMentionsValue = {
  holder: undefined,
  taskName: "",
  workspace: "stage",
  repository: null,
  text: () => "",
  doors: {
    holder: undefined,
    place: { workspace: "stage", repository: null },
    anchors: new Set(),
    onOpenTask: () => undefined,
    onOpenFile: undefined,
  },
};

async function rowOf(
  tool: string,
  input: WireRecord,
  output: WireRecord = ACCEPTED,
  reactions: MessageReactions = new Map(),
): Promise<HTMLElement> {
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);

  const part = agentPart({
    type: `tool-${tool}`,
    toolCallId: "call-1",
    state: "output-available",
    input,
    output,
  });

  const rows = createElement(TurnWorkRows, {
    parts: [part],
    moving: false,
    delegation: undefined,
    reactions,
  });

  await act(async () => {
    root.render(
      withQueryClient(
        createElement(
          TranscriptAgent,
          { value: MANAGER_ID },
          createElement(TaskMentions, { value: MENTIONS, children: rows }),
        ),
      ),
    );
  });

  await settleQueries();

  return container;
}

test("a chat reaction's row draws its emoji and the message it reacted to as a chip", async () => {
  const row = await rowOf(AGENT_TOOL.REACT_CHAT, { message_id: "00000007", name: "eyes" });

  expect(row.textContent).toMatch(/^👀Reacted to /u);
  expect(row.textContent).not.toContain("eyes");
  expect(row.querySelector("[data-mention-ref]")?.textContent).toContain(
    "Message from Grace Hopper",
  );
  expect(row.querySelector('[role="img"][aria-label="eyes"]')).not.toBeNull();
});

test("a reaction to an agent's message draws its emoji and the agent as a chip", async () => {
  const row = await rowOf(AGENT_TOOL.REACT_TO_AGENT, { agentId: SENDER_ID, name: "thumbsup" });

  expect(row.textContent).toBe("👍Reacted to a message from agent Weekly digest");
  expect(row.querySelector("[data-mention-ref]")?.textContent).toContain("Weekly digest");
});

test("a reaction to an agent's message links that message where the answer names it", async () => {
  const row = await rowOf(
    AGENT_TOOL.REACT_TO_AGENT,
    { agentId: SENDER_ID, name: "thumbsup" },
    { ...ACCEPTED, messageId: LINE_ID },
  );

  expect(row.textContent).toMatch(/^👍Reacted to .*Message from Grace Hopper$/u);
});

test("a Slack reaction links the message in Slack where the answer carries its link", async () => {
  const link = "https://acme.slack.com/archives/C1/p1766349368000100";

  const row = await rowOf(
    AGENT_TOOL.REACT_SLACK,
    { channel: "C1", message: "1766349368.000100", emoji: "tada" },
    { ...ACCEPTED, link },
  );

  expect(row.textContent).toBe("🎉Reacted on Slack to Message");
  expect(row.querySelector("a")?.getAttribute("href")).toBe(link);
});

test("a Slack reaction names who wrote the message, with their Slack picture, masked in session replay", async () => {
  const avatar = "https://avatars.slack-edge.com/hunter_192.png";

  const row = await rowOf(
    AGENT_TOOL.REACT_SLACK,
    { channel: "C1", message: "1766349368.000100", emoji: "tada" },
    {
      ...ACCEPTED,
      link: "https://acme.slack.com/archives/C1/p1766349368000100",
      author: { name: "Hunter", avatar },
    },
  );

  expect(row.textContent).toMatch(/^🎉Reacted on Slack to .*Message from Hunter$/u);
  expect(row.querySelector("img")?.getAttribute("src")).toBe(avatar);

  expect(
    [...row.querySelectorAll(`a .${REPLAY_PRIVATE}`)].map((masked) => masked.textContent),
  ).toContain("Message from Hunter");
});

test("a Slack reaction draws the emoji its colons name", async () => {
  const row = await rowOf(AGENT_TOOL.REACT_SLACK, {
    channel: "C1",
    message: "1766349368.000100",
    emoji: ":tada:",
  });

  expect(row.textContent).toBe("🎉Reacted on Slack");
});

test("a reaction no emoji is named by keeps the icon and says the name", async () => {
  const row = await rowOf(AGENT_TOOL.REACT_SLACK, {
    channel: "C1",
    message: "1766349368.000100",
    emoji: "party-parrot",
  });

  expect(row.textContent).toBe("Reacted on Slack: party-parrot");
  expect(row.querySelector("svg")).not.toBeNull();
});

const MESSAGED_MANAGER = {
  ...ACCEPTED,
  messageId: LINE_ID,
  agent: { id: LISTED_MANAGER.id, title: "Release manager", model: LISTED_MANAGER.model },
};

test("a message to a Manager off the task draws its face, and hovering it opens the Manager's card", async () => {
  vi.spyOn(document, "hasFocus").mockReturnValue(true);

  const row = await rowOf(
    AGENT_TOOL.MESSAGE_AGENT,
    { agentId: LISTED_MANAGER.id, text: "The digest is out." },
    MESSAGED_MANAGER,
  );

  const chip = row.querySelector<HTMLElement>("[data-tool-agent-ref]");
  expect(chip?.textContent).toContain("Release manager");
  expect(chip?.querySelector(".ui-manager-face")).not.toBeNull();

  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "Date"] });

  act(() => {
    chip?.dispatchEvent(new MouseEvent("pointerover", { bubbles: true }));
    vi.advanceTimersByTime(MOTION_DELAY_MS.HINT);
  });

  const card = document.querySelector("[data-manager-card]");
  expect(card?.textContent).toContain("Release manager");
  expect(card?.textContent).not.toContain("Not found");
});

test("a message another agent reacted to draws the reaction under the sender's call", async () => {
  const row = await rowOf(
    AGENT_TOOL.MESSAGE_AGENT,
    { agentId: LISTED_MANAGER.id, text: "The digest is out." },
    MESSAGED_MANAGER,
    messageReactionsOf([
      {
        messageId: LINE_ID,
        kind: "thumbsup",
        emoji: "👍",
        agentId: LISTED_MANAGER.id,
        name: "Release manager",
        model: LISTED_MANAGER.model,
      },
    ]),
  );

  const reactions = row.querySelector('[aria-label="Reactions"]');

  for (const drum of reactions?.querySelectorAll(`[${FIND_SKIP_ATTRIBUTE}]`) ?? []) drum.remove();
  expect(reactions?.textContent).toBe("👍1");
});

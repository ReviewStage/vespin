// @vitest-environment jsdom

import {
  accountPreferencesOfLiveRows,
  accountSoundsOfLiveRows,
} from "@repo/features/account-preferences-live";
import {
  AGENT_KIND,
  AGENT_STATUS,
  type AgentSummary,
  type ListedAgent,
  MANAGER_ROLE,
} from "@repo/features/agent-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { MANAGER_TEMPLATE_DRAFT } from "@repo/features/manager-templates";
import { type CatalogModel, MODEL_PROVIDER } from "@repo/features/models-wire";
import { IDLE_TASKS_VIEW, TASKS_READ } from "@repo/features/tasks-view";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateDelivery } from "@repo/host/app-state";
import { Effect } from "effect";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { MemberDirectory } from "../member-directory.js";
import {
  type AnyAct,
  FAKE_ANSWER,
  fakeActs,
  fakeAppBridge,
  fakeAppBridgeCalls,
} from "../testing/app-bridge.js";
import { deliveryOf, handState, signedInAs, stateWith } from "../testing/app-state.js";
import {
  composerEditor,
  editorBundleLanded,
  installEditorLayout,
  pressInComposer,
  typeInComposer,
} from "../testing/composer.js";
import { settle, withQueryClient } from "../testing/copy-feedback.js";
import { installScrollIntoView } from "../testing/scroll-into-view.js";
import { stagedChatReads } from "../testing/staged-chats.js";
import { agentsControl, pushedTranscripts } from "../testing/tasks-control.js";
import { MANAGERS_ASK } from "./chief-welcome-model.js";
import { HIRE_WORDS } from "./hire-team.js";
import { ManagerChatTab } from "./manager-chat-tab.js";
import { firstJobsOf, STARTER_TEAM } from "./starter-team.js";

const ACME: Workspace = {
  id: "workspace-acme",
  name: "Acme",
  slug: "acme",
  role: WORKSPACE_ROLE.OWNER,
  github: null,
};

const READER = { userId: "user-reader", name: "Dana Reyes" };

const PREFERENCES = {
  ...accountPreferencesOfLiveRows([], accountSoundsOfLiveRows([], [])),
  agent: { model: "anthropic/claude-opus-5.6", effort: "medium" },
};

const OPUS: CatalogModel = {
  id: PREFERENCES.agent.model,
  name: "Claude Opus 5.6",
  provider: MODEL_PROVIDER.ANTHROPIC,
  efforts: ["medium"],
};

const CHIEF: ListedAgent = {
  id: "5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b",
  taskId: null,
  workspaceId: ACME.id,
  repository: null,
  model: OPUS.id,
  effort: "medium",
  title: "Chief of Staff",
  createdAt: 1,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
  kind: AGENT_KIND.MANAGER,
  managerRole: MANAGER_ROLE.CHIEF_OF_STAFF,
  startedBy: READER,
};

const { managerRole: _role, ...PLAIN } = CHIEF;

const FRONTEND: ListedAgent = {
  ...PLAIN,
  id: "6f7a8b9c-0d1e-4f2a-8b3c-4d5e6f7a8b9c",
  title: "Frontend Engineer",
};

function said(authorKind: ManagerChatLiveMessage["authorKind"]): ManagerChatLiveMessage {
  const person = authorKind === MANAGER_CHAT_AUTHOR.PERSON;

  return {
    id: "00000002",
    seq: 2,
    clientKey: "key-00000002",
    authorKind,
    authorUserId: person ? READER.userId : null,
    authorName: person ? READER.name : "Agent",
    text: "Said before.",
    attachments: [],
    threadRoot: null,
    broadcast: false,
    turnId: null,
    lineId: null,
    createdAt: 2_000,
    editedAt: null,
  };
}

const roots: Root[] = [];

function acme(
  agents: readonly ListedAgent[],
  messages: readonly ManagerChatLiveMessage[],
  agentId: string,
  sending: readonly string[] = [],
): NonNullable<Parameters<typeof handState>[1]> {
  const account = signedInAs({ id: READER.userId, email: "dana@example.com", name: READER.name });

  const repository = {
    owner: "acme",
    name: "app",
    fullName: "acme/app",
    defaultBranch: "main",
    updatedAt: 1,
    private: true,
  };

  return {
    ...account,
    tasks: {
      ...IDLE_TASKS_VIEW,
      listed: true,
      listStatus: TASKS_READ.READY,
      workspacesStatus: TASKS_READ.READY,
      taskAgents: agents,
      workspaces: [ACME],
    },
    [LIVE_READ.ACCOUNT_PREFERENCES]: {
      [READER.userId]: { [ACME.id]: { rows: PREFERENCES } },
    },
    [LIVE_READ.MODELS]: { [READER.userId]: { [ACME.id]: { rows: { models: [OPUS] } } } },
    [LIVE_READ.REPOSITORY_LISTS]: {
      [ACME.id]: {
        rows: {
          installed: true,
          repositories: [repository],
          installationUrl: "https://github.com/apps/vespin-agent/installations/new",
        },
      },
    },
    [LIVE_READ.WORKSPACE_SANDBOX_SETUP]: { [ACME.id]: { failed: true } },
    ...stagedChatReads({
      chats: {
        [agentId]: {
          rows: {
            messages,
            sending: sending.map((text) => ({
              clientKey: `sending-${text}`,
              text,
              sentAt: 3_000,
              sentBy: READER.userId,
            })),
          },
        },
      },
      readerThreads: { [READER.userId]: { rows: { threads: [] } } },
    }),
  };
}

async function openChat({
  agent = CHIEF,
  others = [],
  messages = [],
  refuse = [],
  modelsFailed = false,
}: {
  agent?: ListedAgent;
  others?: readonly ListedAgent[];
  messages?: readonly ManagerChatLiveMessage[];
  refuse?: readonly string[];
  modelsFailed?: boolean;
} = {}) {
  const sent: AnyAct[] = [];

  fakeActs({
    act: (request) => {
      sent.push(request);

      if (
        request.kind === ACT_KIND.AGENTS_CREATE_MANAGER &&
        !refuse.includes(request.payload.name)
      ) {
        const made: AgentSummary = {
          ...FRONTEND,
          id: request.payload.idempotencyKey,
          title: request.payload.name,
        };

        return Promise.resolve({ status: FAKE_ANSWER.DONE, value: { agent: made } });
      }

      if (request.kind === ACT_KIND.AGENTS_CHAT_SEND) return new Promise(() => undefined);

      return Promise.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not here." });
    },
  });
  pushedTranscripts(() => [
    { messages: [], cursor: "1:0", status: AGENT_STATUS.COMPLETED, title: null },
  ]);
  handState({}, acme([agent, ...others], messages, agent.id));
  let deliver: ((delivery: AppStateDelivery) => void) | undefined;
  fakeAppBridge({
    ...fakeAppBridgeCalls(),
    onAppState: (listener) => {
      deliver = listener;

      return () => undefined;
    },
  });

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  roots.push(root);

  await act(async () =>
    root.render(
      withQueryClient(
        createElement(MemberDirectory, {
          workspace: { id: ACME.id },
          readerId: READER.userId,
          children: createElement(ManagerChatTab, {
            agent,
            control: agentsControl({
              agents: [agent],
              me: READER.userId,
              ...(modelsFailed ? { modelsFailed } : { models: [OPUS] }),
            }),
            shown: true,
          }),
        }),
      ),
    ),
  );
  await settle();

  const button = (words: string) =>
    [...container.querySelectorAll<HTMLButtonElement>("button")].find(
      (each) => each.getAttribute("aria-label") === words || each.textContent?.trim() === words,
    );

  const press = async (words: string) => {
    const found = button(words);

    if (found === undefined) throw new Error(`No ${words} button.`);
    await act(async () => found.click());
    await settle();
  };

  return {
    container,
    button,
    press,
    land: async (patch: ReturnType<typeof acme>) => {
      const next = { ...stateWith({}, patch), version: 2 };
      await act(async () => deliver?.(deliveryOf(next)));
      await settle();
    },
    text: () => container.textContent ?? "",
    created: () =>
      sent.flatMap((each) => (each.kind === ACT_KIND.AGENTS_CREATE_MANAGER ? [each.payload] : [])),
    chatted: () =>
      sent.flatMap((each) => (each.kind === ACT_KIND.AGENTS_CHAT_SEND ? [each.payload.text] : [])),
  };
}

beforeAll(() => Effect.runPromise(editorBundleLanded));

beforeEach(() => {
  installScrollIntoView();
  installEditorLayout();
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

test("a Chief of Staff with no managers and no messages offers the six starter roles and spends nothing until pressed", async () => {
  const chat = await openChat();

  expect(chat.text()).toContain(HIRE_WORDS.TITLE);

  for (const { name } of STARTER_TEAM) expect(chat.button(name)).toBeDefined();
  expect(chat.text()).toContain(HIRE_WORDS.SUGGEST_COST);
  expect(composerEditor(chat.container)).toBeDefined();
  expect(chat.created()).toEqual([]);
  expect(chat.chatted()).toEqual([]);
});

test.each([
  { others: [FRONTEND], messages: [], why: "another manager exists" },
  { others: [], messages: [said(MANAGER_CHAT_AUTHOR.PERSON)], why: "the reader has written" },
  {
    others: [],
    messages: [said(MANAGER_CHAT_AUTHOR.AGENT)],
    why: "the Chief of Staff has written",
  },
])("the team is not offered once $why", async ({ others, messages }) => {
  const chat = await openChat({ others, messages });

  expect(chat.text()).not.toContain(HIRE_WORDS.TITLE);
});

test("a manager made elsewhere, as from the sidebar, takes the offer away", async () => {
  const chat = await openChat();
  expect(chat.text()).toContain(HIRE_WORDS.TITLE);

  await chat.land(acme([CHIEF, FRONTEND], [], CHIEF.id));

  expect(chat.text()).not.toContain(HIRE_WORDS.TITLE);
});

test("Hire makes a manager from each picked role's template, then lists the team with a first job each", async () => {
  const chat = await openChat();

  await chat.press("Backend Engineer");
  expect(chat.button(HIRE_WORDS.HIRE(1))).toBeDefined();
  await chat.press("DevOps Engineer");
  await chat.press(HIRE_WORDS.HIRE(2));

  const { frontend, devops } = MANAGER_TEMPLATE_DRAFT;

  expect(chat.created()).toEqual([
    expect.objectContaining({
      workspaceId: ACME.id,
      name: "Frontend Engineer",
      face: frontend.face,
      instructions: frontend.instructions,
      ...PREFERENCES.agent,
    }),
    expect.objectContaining({ name: "DevOps Engineer", instructions: devops.instructions }),
  ]);
  expect(chat.text()).not.toContain(HIRE_WORDS.TITLE);
  expect(chat.text()).toContain(HIRE_WORDS.READY);

  for (const name of ["Frontend Engineer", "DevOps Engineer"]) {
    expect(chat.text()).toContain(firstJobsOf(name)[0]);
  }
});

test("Hire waits for a pick, and a role that was refused is left off the team", async () => {
  const chat = await openChat({ refuse: ["Backend Engineer"] });

  await chat.press("Frontend Engineer");
  await chat.press("Backend Engineer");
  expect(chat.button(HIRE_WORDS.HIRE(0))?.disabled).toBe(true);

  await chat.press("Frontend Engineer");
  await chat.press("Backend Engineer");
  await chat.press(HIRE_WORDS.HIRE(2));

  expect(chat.text()).toContain(firstJobsOf("Frontend Engineer")[0]);
  expect(chat.text()).not.toContain(firstJobsOf("Backend Engineer")[0]);
});

test("Suggest a team asks the Chief of Staff for one, and hires nobody", async () => {
  const chat = await openChat();

  await chat.press(HIRE_WORDS.SUGGEST);

  expect(chat.chatted()).toEqual([MANAGERS_ASK.words]);
  expect(chat.created()).toEqual([]);
});

test("Suggest a team waits while the composer cannot send, as when the models could not be read", async () => {
  const chat = await openChat({ modelsFailed: true });

  expect(chat.button(HIRE_WORDS.SUGGEST)?.disabled).toBe(true);
});

test("a message sent from the composer goes to the Chief of Staff, and takes the offer away while it is still sending", async () => {
  const chat = await openChat();

  typeInComposer(chat.container, "Plan my week");
  pressInComposer(chat.container, "Enter");
  await settle();

  expect(chat.chatted()).toEqual(["Plan my week"]);

  await chat.land(acme([CHIEF], [], CHIEF.id, ["Plan my week"]));
  expect(chat.text()).not.toContain(HIRE_WORDS.TITLE);
});

test("a new manager's chat offers its role's two first jobs, which fill the composer and send nothing", async () => {
  const jobs = firstJobsOf(FRONTEND.title);
  const chat = await openChat({ agent: FRONTEND });

  expect(jobs).toHaveLength(2);

  for (const job of jobs) expect(chat.text()).toContain(job);

  await chat.press(jobs[1] ?? "");
  expect(composerEditor(chat.container).textContent).toBe(jobs[1]);
  expect(chat.chatted()).toEqual([]);
});

test.each([
  { agent: FRONTEND, messages: [said(MANAGER_CHAT_AUTHOR.PERSON)], why: "someone has written to" },
  { agent: { ...FRONTEND, title: "Release manager" }, messages: [], why: "of no starter role" },
])("a manager $why offers no first jobs", async ({ agent, messages }) => {
  const chat = await openChat({ agent, messages });

  expect(chat.text()).not.toContain(HIRE_WORDS.FIRST_JOBS);
});

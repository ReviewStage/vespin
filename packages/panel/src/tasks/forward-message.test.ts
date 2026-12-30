// @vitest-environment jsdom

import {
  AGENT_KIND,
  AGENT_STATUS,
  type ListedAgent,
  MANAGER_ROLE,
} from "@repo/features/agent-wire";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { MANAGER_CHAT_AUTHOR } from "@repo/features/manager-chat-live";
import { type LinkedMessageKey, MESSAGE_PREVIEW_SOURCE } from "@repo/features/message-preview-wire";
import { IDLE_TASKS_VIEW } from "@repo/features/tasks-view";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { taskListFollowing } from "@repo/host/task-list-following";
import { MessageFrame } from "@repo/ui";
import { loadMarkdown } from "@repo/ui/markdown-load";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, beforeEach, expect, test } from "vitest";
import { LinkWorkspaceProvider } from "../copy-link-item.js";
import { installFlagClient } from "../feature-flags.js";
import { fixtureFlagClient } from "../feature-flags-fixture.js";
import { PanelHostData } from "../host-data.js";
import { type AnyAct, fakeActPort } from "../testing/app-bridge.js";
import { handState, writeExperiments } from "../testing/app-state.js";
import {
  settle,
  settledWrites,
  testQueryClientNow,
  withQueryClient,
} from "../testing/copy-feedback.js";
import { installScrollIntoView } from "../testing/scroll-into-view.js";
import { forgetToasts } from "../toast.js";
import { ForwardMenuAction, ForwardProvider, useForward } from "./forward-message.js";

const WORKSPACE_ID = "workspace-acme";

const WORDS = "Is message search in tonight's build?";

const NOTE = "Can you take this one?";

function agentOf(id: string, title: string, patch: Partial<ListedAgent> = {}): ListedAgent {
  return {
    id,
    taskId: null,
    workspaceId: WORKSPACE_ID,
    repository: null,
    model: "anthropic/claude-opus-5.5",
    effort: "high",
    title,
    createdAt: 1,
    status: AGENT_STATUS.COMPLETED,
    turnId: null,
    ...patch,
  };
}

const MANAGER = { kind: AGENT_KIND.MANAGER } as const;

const RELEASES = agentOf("81e2a425-6d3f-4a07-92df-9eafb0c1d2e8", "Releases", MANAGER);

const PRODUCT = agentOf("91e2a425-6d3f-4a07-92df-9eafb0c1d2e8", "Product", MANAGER);

const CHIEF = agentOf("a1e2a425-6d3f-4a07-92df-9eafb0c1d2e8", "Chief of Staff", {
  ...MANAGER,
  managerRole: MANAGER_ROLE.CHIEF_OF_STAFF,
});

const PRIVATE = agentOf("b1e2a425-6d3f-4a07-92df-9eafb0c1d2e8", "Hiring", {
  ...MANAGER,
  isPrivate: true,
});

const WORKER = agentOf("8c1a6a4f-3d2e-4d8b-8b66-6f4c7a2e3b21", "Search ranking", {
  taskId: "7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10",
});

const HIRING = agentOf("9c1a6a4f-3d2e-4d8b-8b66-6f4c7a2e3b21", "Interview notes", {
  taskId: "8b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10",
  isPrivate: true,
});

const AGENTS = [RELEASES, PRODUCT, CHIEF, PRIVATE, WORKER, HIRING];

const CHAT_MESSAGE = "11111111";

const NEXT_MESSAGE = "22222222";

const THREAD_MESSAGE = "5d0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10";

const roots: Root[] = [];

let flagsOff: () => void = () => undefined;

beforeAll(async () => {
  installScrollIntoView();
  await loadMarkdown();
});

beforeEach(() => {
  flagsOff = installFlagClient(fixtureFlagClient([FEATURE_FLAG.MESSAGE_FORWARDING]));
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  flagsOff();
  forgetToasts();
  document.body.innerHTML = "";
});

function Message({ linked }: { linked: LinkedMessageKey }): React.JSX.Element {
  const forward = useForward(linked);

  return createElement(
    MessageFrame,
    null,
    createElement("p", null, WORDS),
    createElement(ForwardMenuAction, { forward }),
  );
}

async function draw(
  linked: LinkedMessageKey = { agentId: RELEASES.id, messageId: CHAT_MESSAGE },
  {
    answered = Promise.resolve(),
    copyable,
  }: { answered?: Promise<unknown>; copyable?: boolean } = {},
): Promise<AnyAct[]> {
  const sent: AnyAct[] = [];

  const patch = {
    tasks: {
      ...IDLE_TASKS_VIEW,
      workspaces: [
        {
          id: WORKSPACE_ID,
          slug: "acme",
          name: "Acme",
          role: WORKSPACE_ROLE.ADMIN,
          github: null,
          memberCount: 1,
        },
      ],
      listed: true as const,
    },
  };

  handState({}, patch);
  writeExperiments({}, patch);

  fakeActPort({
    [ACT_KIND.AGENTS_MESSAGE_PREVIEW]: () =>
      Promise.resolve({
        ...(copyable === undefined ? undefined : { copyable }),
        preview: {
          authorKind: MANAGER_CHAT_AUTHOR.PERSON,
          authorName: "Dean Stratakos",
          at: 1,
          sourceKind: MESSAGE_PREVIEW_SOURCE.CHAT,
          sourceName: "Releases",
          text: WORDS,
        },
      }),
    [ACT_KIND.AGENTS_CHAT_SEND]: (payload) => {
      sent.push({ kind: ACT_KIND.AGENTS_CHAT_SEND, payload });

      return answered.then(() => ({ agent: PRODUCT, messageId: "55555555" }));
    },
    [ACT_KIND.AGENTS_MESSAGE]: (payload) => {
      sent.push({ kind: ACT_KIND.AGENTS_MESSAGE, payload });

      return Promise.resolve({ agent: WORKER });
    },
  });

  const following = taskListFollowing();
  following.write(1, { tasks: [], taskAgents: AGENTS });
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  roots.push(root);

  await act(async () => {
    root.render(
      withQueryClient(
        createElement(PanelHostData, {
          client: testQueryClientNow(),
          taskList: following.collections,
          children: createElement(LinkWorkspaceProvider, {
            value: "acme",
            children: createElement(ForwardProvider, {
              readerId: "user-dean",
              children: [
                createElement(Message, { key: "message", linked }),
                createElement(Message, {
                  key: "next",
                  linked: { agentId: RELEASES.id, messageId: NEXT_MESSAGE },
                }),
                createElement("input", { key: "input" }),
              ],
            }),
          }),
        }),
      ),
    );
  });
  await settle();

  return sent;
}

function dialog(): HTMLElement | null {
  return document.querySelector<HTMLElement>("[role=dialog]");
}

async function pressF(on: Element = document.body): Promise<void> {
  await act(async () => {
    on.dispatchEvent(
      new KeyboardEvent("keydown", { key: "f", code: "KeyF", bubbles: true, cancelable: true }),
    );
  });
  await settle();
}

async function hoverMessage(at = 0): Promise<void> {
  await act(async () => {
    document
      .querySelectorAll(".ui-message p")
      [at]?.dispatchEvent(new MouseEvent("pointerover", { bubbles: true }));
  });
}

function buttonNamed(name: RegExp): HTMLButtonElement {
  const found = [...(dialog()?.querySelectorAll("button") ?? [])].find((each) =>
    name.test(each.getAttribute("aria-label") ?? each.textContent ?? ""),
  );

  if (found === undefined) throw new Error(`No button ${name} in the dialog.`);

  return found;
}

async function pressForwardTo(agent: ListedAgent, note: string): Promise<void> {
  await hoverMessage();
  await pressF();
  await act(async () => buttonNamed(/^To:/u).click());
  await settle();

  const option = [...document.querySelectorAll<HTMLElement>("[role=option]")].find((each) =>
    each.textContent?.includes(agent.title ?? ""),
  );

  if (option === undefined) throw new Error(`${agent.title} is not offered.`);
  await act(async () => option.click());
  const field = dialog()?.querySelector("textarea");

  if (field == null) throw new Error("The dialog has no note.");
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(field, note);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await act(async () => buttonNamed(/^Forward$/u).click());
}

async function sendSettled(): Promise<void> {
  await act(settledWrites);
  await settle();
}

async function forwardTo(agent: ListedAgent, note: string): Promise<void> {
  await pressForwardTo(agent, note);
  await sendSettled();
}

const linkTo = (agentId: string, messageId: string) =>
  `[@Forwarded message](https://vespin.dev/acme/agent/${agentId}/message/${messageId})`;

test("F forwards the message under the pointer, and types an f in a field", async () => {
  await draw();
  await pressF();
  expect(dialog()).toBeNull();

  await hoverMessage();
  await pressF(document.querySelector("input") ?? undefined);
  expect(dialog()).toBeNull();

  await pressF();
  expect(dialog()?.textContent).toContain(WORDS);
  expect(buttonNamed(/^Forward$/u).disabled).toBe(true);
});

test.each([
  { flag: "off", client: fixtureFlagClient() },
  { flag: "not answered yet", client: undefined },
])(
  "with the message-forwarding flag $flag, a message whose only action is Forward has no ⋯ menu, and F opens nothing",
  async ({ client }) => {
    flagsOff();

    if (client !== undefined) flagsOff = installFlagClient(client);
    await draw();
    await hoverMessage();
    await pressF();

    expect(document.querySelector('button[aria-label="Message actions"]')).toBeNull();
    expect(dialog()).toBeNull();
  },
);

test("a forward to a Manager sends the note, then the message's link alone on the last line", async () => {
  const sent = await draw();
  await forwardTo(PRODUCT, `  ${NOTE} `);

  expect(sent).toEqual([
    {
      kind: ACT_KIND.AGENTS_CHAT_SEND,
      payload: {
        agentId: PRODUCT.id,
        text: `${NOTE}\n\n${linkTo(RELEASES.id, CHAT_MESSAGE)}`,
        clientKey: expect.any(String),
        showLinked: true,
      },
    },
  ]);
  expect(document.body.textContent).not.toContain("Add a note");
});

test("a forward to a coding agent with no note sends the link alone", async () => {
  const sent = await draw();
  await forwardTo(WORKER, "");

  expect(sent).toEqual([
    {
      kind: ACT_KIND.AGENTS_MESSAGE,
      payload: {
        agentId: WORKER.id,
        text: linkTo(RELEASES.id, CHAT_MESSAGE),
        clientKey: expect.any(String),
      },
    },
  ]);
});

test.each([
  { from: "a Chief of Staff's chat", linked: { agentId: CHIEF.id, messageId: CHAT_MESSAGE } },
  { from: "a private Manager's chat", linked: { agentId: PRIVATE.id, messageId: CHAT_MESSAGE } },
  { from: "an Inbox thread", linked: { agentId: RELEASES.id, messageId: THREAD_MESSAGE } },
  { from: "a private task's agent", linked: { agentId: HIRING.id, messageId: THREAD_MESSAGE } },
])("a message from $from is forwarded with no copy of its words", async ({ linked }) => {
  const sent = await draw(linked);
  await forwardTo(PRODUCT, "");
  await forwardTo(CHIEF, "");

  expect(sent.map(({ payload }) => payload)).toEqual(
    [PRODUCT, CHIEF].map(({ id }) => ({
      agentId: id,
      text: linkTo(linked.agentId, linked.messageId),
      clientKey: expect.any(String),
    })),
  );
});

test.each([
  { keeps: "a copy where the service keeps one", copyable: true },
  { keeps: "no copy where it does not", copyable: false },
])("a coding agent's message forwarded to a Manager keeps $keeps", async ({ copyable }) => {
  const sent = await draw({ agentId: WORKER.id, messageId: THREAD_MESSAGE }, { copyable });
  await forwardTo(PRODUCT, "");

  expect(sent.map(({ payload }) => payload)).toEqual([
    {
      agentId: PRODUCT.id,
      text: linkTo(WORKER.id, THREAD_MESSAGE),
      clientKey: expect.any(String),
      ...(copyable ? { showLinked: true } : undefined),
    },
  ]);
});

test("a forward that does not go through keeps the dialog and its note, and goes again as the same send", async () => {
  const offline = Promise.reject(new Error("offline"));
  offline.catch(() => undefined);
  const sent = await draw(undefined, { answered: offline });
  await forwardTo(PRODUCT, NOTE);

  expect(dialog()?.querySelector("textarea")?.value).toBe(NOTE);
  expect(dialog()?.textContent).toContain("Could not connect");

  await act(async () => buttonNamed(/^Forward$/u).click());
  await act(settledWrites);

  const keys = sent.flatMap((each) =>
    each.kind === ACT_KIND.AGENTS_CHAT_SEND ? [each.payload.clientKey] : [],
  );

  expect(keys).toHaveLength(2);
  expect(new Set(keys).size).toBe(1);
});

test("a send that lands after its dialog was dismissed leaves the next message's dialog open", async () => {
  const answer = Promise.withResolvers<void>();
  await draw(undefined, { answered: answer.promise });
  await pressForwardTo(PRODUCT, NOTE);
  await act(async () => {
    dialog()?.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
    );
  });
  await settle();

  await hoverMessage(1);
  await pressF();
  expect(dialog()?.querySelector("textarea")?.value).toBe("");

  answer.resolve();
  await sendSettled();
  expect(dialog()?.querySelector("textarea")?.value).toBe("");
});

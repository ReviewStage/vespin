// @vitest-environment jsdom

import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import {
  accountPreferencesOfLiveRows,
  accountSoundsOfLiveRows,
} from "@repo/features/account-preferences-live";
import { INBOX_SCOPE_KIND } from "@repo/features/agent-view";
import {
  AGENT_KIND,
  AGENT_MACHINE,
  AGENT_STATUS,
  type ListedAgent,
  MANAGER_ROLE,
} from "@repo/features/agent-wire";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { LIVE_READ } from "@repo/features/live-wire";
import { type CatalogModel, MODEL_PROVIDER } from "@repo/features/models-wire";
import { TASK_STATUS } from "@repo/features/task-wire";
import { IDLE_TASKS_VIEW, type ListedTasksView, TASKS_READ } from "@repo/features/tasks-view";
import {
  INVITATION_ROLE,
  type WorkspaceInvitation,
} from "@repo/features/workspace-invitation-wire";
import {
  WORKSPACE_ROLE,
  type Workspace,
  type WorkspaceMember,
} from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import {
  SETTINGS_PAGE_GROUPS,
  SETTINGS_PAGE_TITLE,
  SETTINGS_VIEW,
  type SettingsView,
} from "@repo/settings/settings-views";
import { act } from "react";
import { afterEach, beforeAll, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import { installFlagClient } from "../feature-flags.js";
import { fixtureFlagClient } from "../feature-flags-fixture.js";
import { QUERY_ROOT } from "../query-keys.js";
import { type AnyAct, FAKE_ANSWER, type FakeActAnswer, fakeActs } from "../testing/app-bridge.js";
import { handState } from "../testing/app-state.js";
import { appWindowAt, drawAppWindow, letAppWindowGo, settleWindow } from "../testing/app-window.js";
import { testQueryClientNow } from "../testing/copy-feedback.js";
import { installScrollIntoView } from "../testing/scroll-into-view.js";
import { stagedChatReads } from "../testing/staged-chats.js";
import { prefetchAgentPlaces } from "./pages-on-demand.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const ACME = {
  id: "workspace-acme",
  name: "Acme",
  slug: "acme",
  role: WORKSPACE_ROLE.MEMBER,
  github: null,
};

const READER = {
  status: ACCOUNT_STATUS.SIGNED_IN,
  id: "user-reader",
  email: "dana@example.com",
  name: "Dana Reyes",
  provider: "github",
} as const;

const DANA: WorkspaceMember = {
  userId: READER.id,
  name: READER.name,
  email: READER.email,
  role: WORKSPACE_ROLE.MEMBER,
};

const RAJ: WorkspaceMember = {
  userId: "user-raj",
  name: "Raj Patel",
  email: "raj@example.com",
  role: WORKSPACE_ROLE.MEMBER,
};

const PREFERENCES = {
  ...accountPreferencesOfLiveRows([], accountSoundsOfLiveRows([], [])),
  agent: { model: "anthropic/claude-opus-5.6", effort: "medium" },
};

const OPUS: CatalogModel = {
  id: PREFERENCES.agent.model,
  name: "Claude Opus 5.6",
  provider: MODEL_PROVIDER.ANTHROPIC,
  efforts: ["low", "medium", "high"],
};

const INVITED: WorkspaceInvitation = {
  id: "invitation-sam",
  email: "sam@example.com",
  role: INVITATION_ROLE.MEMBER,
  expiresAt: "2027-01-01T00:00:00Z",
  acceptUrl: "https://vespin.dev/accept-invitation?id=invitation-sam",
};

const RELEASE: ListedAgent = {
  id: "5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b",
  taskId: null,
  workspaceId: ACME.id,
  repository: null,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "Release manager",
  createdAt: 1,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
  kind: AGENT_KIND.MANAGER,
  startedBy: { userId: "user-reader", name: "Dana Reyes" },
};

const SUPPORT: ListedAgent = {
  ...RELEASE,
  id: "6f7a8b9c-0d1e-4f2a-9b3c-4d5e6f7a8b9c",
  title: "Support manager",
};

const CHIEF: ListedAgent = {
  ...RELEASE,
  id: "1e2f3a4b-5c6d-4e7f-8a8b-9c0d1e2f3a4b",
  title: "Chief of Staff",
  managerRole: MANAGER_ROLE.CHIEF_OF_STAFF,
};

function coderOf(manager: ListedAgent, id: string, title: string): ListedAgent {
  const { kind: _kind, ...standing } = RELEASE;

  return { ...standing, id, title, startedByAgentId: manager.id };
}

const CODERS = [
  coderOf(RELEASE, "7a8b9c0d-1e2f-4a3b-8c4d-5e6f7a8b9c0d", "Cut the tag"),
  coderOf(SUPPORT, "8b9c0d1e-2f3a-4b4c-9d5e-6f7a8b9c0d1e", "Answer the ticket"),
];

const CHIEFS_CODER = coderOf(CHIEF, "2f3a4b5c-6d7e-4f8a-9b9c-0d1e2f3a4b5c", "Sort the backlog");

const LISTED: ListedTasksView = {
  ...IDLE_TASKS_VIEW,
  listStatus: TASKS_READ.READY,
  listed: true,
  workspaces: [ACME],
  tasks: [],
  taskAgents: [RELEASE, SUPPORT, ...CODERS],
};

const IDEAS = {
  id: "0d1e2f3a-4b5c-4d6e-9f7a-8b9c0d1e2f3a",
  workspaceId: ACME.id,
  title: "Ideas",
  createdAt: 1,
};

const OPENED_MANAGERS = "app.sidebarOpenedManagers";

const ELSEWHERE = "9c0d1e2f-3a4b-4c5d-8e6f-7a8b9c0d1e2f";

const FOLD_OF = {
  RELEASE: "Agents of Release manager",
  SUPPORT: "Agents of Support manager",
} as const;

beforeAll(() => prefetchAgentPlaces());

beforeEach(() => {
  installScrollIntoView();
  localStorage.clear();
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((frame) => {
    queueMicrotask(() => frame(performance.now()));

    return 0;
  });
});

afterEach(() => {
  letAppWindowGo();
  testQueryClientNow().clear();
  document.body.innerHTML = "";
  localStorage.clear();
  vi.restoreAllMocks();
});

async function drawSidebar(
  tasks: ListedTasksView = LISTED,
  at = `/${ACME.slug}/agent/${RELEASE.id}`,
  group = "Managers",
  reads: Parameters<typeof handState>[1] = {},
  answer: (request: AnyAct) => Promise<FakeActAnswer> = () =>
    Promise.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not here." }),
): Promise<HTMLElement> {
  fakeActs({ act: answer });
  handState({}, { tasks, account: READER, ...reads });
  const visit = await drawAppWindow();
  await visit(at);
  const managers = document.querySelector<HTMLElement>(`nav[aria-label="${group}"]`);

  if (managers === null) throw new Error(`No ${group} group is drawn.`);

  return managers;
}

function foldOf(within: HTMLElement, label: string): HTMLElement {
  const fold = within.querySelector<HTMLElement>(`button[aria-label="${label}"]`);

  if (fold === null) throw new Error(`No fold named ${label}.`);

  return fold;
}

function opened(within: HTMLElement): Record<string, string | null> {
  return Object.fromEntries(
    Object.values(FOLD_OF).map((label) => [
      label,
      foldOf(within, label).getAttribute("aria-expanded"),
    ]),
  );
}

async function click(target: HTMLElement, held: MouseEventInit = {}): Promise<void> {
  act(() => {
    target.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, ...held }));
  });
  await settleWindow();
}

function menuItem(label: string): HTMLElement {
  const item = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    (each) => each.textContent?.trim() === label,
  );

  if (item === undefined) throw new Error(`No menu item ${label}.`);

  return item;
}

async function pickPerson(search: HTMLInputElement | null, name: string): Promise<void> {
  if (search === null) throw new Error("No Add people search.");
  act(() => search.focus());
  await click(search);

  const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find((each) =>
    each.textContent?.includes(name),
  );

  if (option === undefined) throw new Error(`No ${name} to add.`);
  await click(option);
}

async function openViewOptions(managers: HTMLElement): Promise<void> {
  const trigger = managers.querySelector<HTMLElement>('button[aria-label="View options"]');

  if (trigger === null) throw new Error("No View options button.");
  await click(trigger);
}

test("an Option-click on a collapsed Manager's chevron expands every Manager, and on an expanded one collapses them all", async () => {
  const managers = await drawSidebar();

  expect(opened(managers)).toEqual({ [FOLD_OF.RELEASE]: "false", [FOLD_OF.SUPPORT]: "false" });

  await click(foldOf(managers, FOLD_OF.RELEASE), { altKey: true });
  expect(opened(managers)).toEqual({ [FOLD_OF.RELEASE]: "true", [FOLD_OF.SUPPORT]: "true" });
  expect(managers.textContent).toContain("Answer the ticket");

  await click(foldOf(managers, FOLD_OF.SUPPORT), { altKey: true });
  expect(opened(managers)).toEqual({ [FOLD_OF.RELEASE]: "false", [FOLD_OF.SUPPORT]: "false" });

  await click(foldOf(managers, FOLD_OF.SUPPORT));
  expect(opened(managers)).toEqual({ [FOLD_OF.RELEASE]: "false", [FOLD_OF.SUPPORT]: "true" });
});

test("View options expands and collapses every Manager, each offered only where it would change one", async () => {
  const managers = await drawSidebar();

  await openViewOptions(managers);
  expect(menuItem("Collapse all").getAttribute("aria-disabled")).toBe("true");
  await click(menuItem("Expand all"));
  expect(opened(managers)).toEqual({ [FOLD_OF.RELEASE]: "true", [FOLD_OF.SUPPORT]: "true" });

  await openViewOptions(managers);
  expect(menuItem("Expand all").getAttribute("aria-disabled")).toBe("true");
  await click(menuItem("Collapse all"));
  expect(opened(managers)).toEqual({ [FOLD_OF.RELEASE]: "false", [FOLD_OF.SUPPORT]: "false" });
});

test("View options ends with New section, which names a section in place: Escape hands focus back, Enter creates it", async () => {
  const sent: AnyAct[] = [];

  const managers = await drawSidebar(undefined, undefined, undefined, undefined, (request) => {
    sent.push(request);

    return Promise.resolve(
      request.kind === ACT_KIND.TASKS_WRITE_SECTION
        ? { status: FAKE_ANSWER.DONE, value: true }
        : { status: FAKE_ANSWER.REFUSED, reason: "Not here." },
    );
  });

  const nameField = () =>
    document.querySelector<HTMLInputElement>('input[aria-label="Section name"]');

  const askSection = async (): Promise<HTMLInputElement> => {
    await openViewOptions(managers);
    expect(menuWords()).toEqual(["Sort by", "Expand all", "Collapse all", "New section"]);
    await click(menuItem("New section"));
    const field = nameField();

    if (field === null) throw new Error("No Section name field.");
    expect(document.activeElement).toBe(field);

    return field;
  };

  const press = async (field: HTMLInputElement, key: string) => {
    act(() => {
      field.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
    });
    await settleWindow();
  };

  expect(buttonsOf(managers)).not.toContain("New section");

  await press(await askSection(), "Escape");
  expect(nameField()).toBeNull();
  expect(document.activeElement?.getAttribute("aria-label")).toBe("View options");

  const field = await askSection();
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(
      field,
      "Launch week",
    );
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await press(field, "Enter");

  expect(sent.filter((each) => each.kind === ACT_KIND.TASKS_WRITE_SECTION)).toMatchObject([
    {
      payload: { writes: [{ kind: "create", workspaceId: ACME.id, title: "Launch week" }] },
    },
  ]);
});

test("expanding and collapsing every Manager here leaves a Manager opened in another workspace open", async () => {
  localStorage.setItem(OPENED_MANAGERS, JSON.stringify([ELSEWHERE]));
  const managers = await drawSidebar();

  await click(foldOf(managers, FOLD_OF.RELEASE), { altKey: true });
  expect(opened(managers)).toEqual({ [FOLD_OF.RELEASE]: "true", [FOLD_OF.SUPPORT]: "true" });
  await openViewOptions(managers);
  await click(menuItem("Collapse all"));
  expect(opened(managers)).toEqual({ [FOLD_OF.RELEASE]: "false", [FOLD_OF.SUPPORT]: "false" });

  expect(JSON.parse(localStorage.getItem(OPENED_MANAGERS) ?? "[]")).toEqual([ELSEWHERE]);
});

function buttonsOf(within: HTMLElement): readonly string[] {
  return [...within.querySelectorAll<HTMLElement>("button")].map(
    (each) => each.getAttribute("aria-label") ?? each.textContent?.trim() ?? "",
  );
}

function dialogNames(): readonly (string | null | undefined)[] {
  return [...document.querySelectorAll<HTMLElement>('[role="dialog"]')].map(
    (dialog) => dialog.getAttribute("aria-label") ?? dialog.querySelector("h2")?.textContent,
  );
}

test("with no Manager yet, the Managers group is one New Manager row that opens the new-Manager dialog", async () => {
  const managers = await drawSidebar({ ...LISTED, taskAgents: [] }, `/${ACME.slug}`);

  expect(buttonsOf(managers)).toEqual(["New Manager"]);

  const [row] = managers.querySelectorAll<HTMLElement>("button");

  if (row === undefined) throw new Error("No New Manager row.");
  await click(row);

  expect(dialogNames()).toContain("New Manager");
});

function buttonNamed(label: string): HTMLButtonElement {
  const button = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (each) => each.textContent?.trim() === label,
  );

  if (button === undefined) throw new Error(`No ${label} button.`);

  return button;
}

test("the New Manager form reads nothing until it is opened, and lets go of its reads once it closes", async () => {
  await drawSidebar({ ...LISTED, taskAgents: [] }, `/${ACME.slug}`);

  const machineReads = () =>
    testQueryClientNow()
      .getQueryCache()
      .find({ queryKey: [QUERY_ROOT.RUNS_ON_PICK] })
      ?.getObserversCount() ?? 0;

  expect(machineReads()).toBe(0);

  await click(buttonNamed("New Manager"));
  expect(dialogNames()).toContain("New Manager");
  expect(machineReads()).toBeGreaterThan(0);

  await click(buttonNamed("Cancel"));
  await vi.waitFor(() => expect(dialogNames()).not.toContain("New Manager"));
  await settleWindow();
  expect(machineReads()).toBe(0);
});

test("Edit on a refused create opens the New Manager form again with what was sent", async () => {
  await drawSidebar({ ...LISTED, taskAgents: [] }, `/${ACME.slug}`, "Managers", {
    [LIVE_READ.ACCOUNT_PREFERENCES]: { [READER.id]: { [ACME.id]: { rows: PREFERENCES } } },
  });

  await click(buttonNamed("New Manager"));
  const template = document.querySelector<HTMLElement>('button[data-value="backend"]');

  if (template === null) throw new Error("No Backend Engineer template.");
  await click(template);
  await click(buttonNamed("Create"));
  await vi.waitFor(() => expect(dialogNames()).not.toContain("New Manager"));

  await click(buttonNamed("Edit"));
  expect(dialogNames()).toContain("New Manager");
  expect(
    [...document.querySelectorAll<HTMLInputElement>('[role="dialog"] input')].map(
      (input) => input.value,
    ),
  ).toContain("Backend Engineer");
});

function groupNamed(label: string): HTMLElement {
  const group = document.querySelector<HTMLElement>(`nav[aria-label="${label}"]`);

  if (group === null) throw new Error(`No ${label} group is drawn.`);

  return group;
}

function rowsOf(label: string): readonly string[] {
  const titles = [CHIEF, RELEASE, SUPPORT, ...CODERS, CHIEFS_CODER].map((agent) => agent.title);

  return [...groupNamed(label).querySelectorAll<HTMLElement>("li")].map((row) => {
    const title = titles.find((each) => each != null && row.textContent?.includes(each));

    return `${row.getAttribute("aria-level") ?? "1"} ${title ?? row.textContent}`;
  });
}

const WITH_CHIEF: ListedTasksView = {
  ...LISTED,
  taskAgents: [CHIEF, RELEASE, SUPPORT, ...CODERS, CHIEFS_CODER],
};

test("the Chief of Staff holds only its own agents, and the other Managers stand in the Managers group right below with theirs", async () => {
  const chief = await drawSidebar(WITH_CHIEF, `/${ACME.slug}`, "Chief of Staff");
  const managers = groupNamed("Managers");

  await click(foldOf(chief, "Agents of Chief of Staff"));
  await click(foldOf(managers, FOLD_OF.RELEASE));
  await click(foldOf(managers, FOLD_OF.SUPPORT));

  expect(rowsOf("Chief of Staff")).toEqual(["1 Chief of Staff", "2 Sort the backlog"]);
  expect([...rowsOf("Managers")].sort()).toEqual([
    "1 Release manager",
    "1 Support manager",
    "2 Answer the ticket",
    "2 Cut the tag",
  ]);
  expect(chief.nextElementSibling).toBe(managers);
  expect(buttonsOf(chief)).not.toContain("New Manager");
  expect(buttonsOf(managers)).toEqual(expect.arrayContaining(["New Manager", "View options"]));
});

function menuWords(): readonly string[] {
  return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].map(
    (item) => item.querySelector(".ui-menu-item-label")?.textContent ?? item.textContent ?? "",
  );
}

function topBarTitle(agent: ListedAgent): Element | undefined {
  return [...document.querySelectorAll(".ui-toolbar h1")].find(
    (each) => each.textContent === agent.title,
  );
}

async function rightClickMenu(target: Element | null | undefined): Promise<readonly string[]> {
  if (target == null) throw new Error("Nothing to right-click.");
  act(() => {
    target.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  });
  await settleWindow();

  const words = menuWords();

  act(() => {
    document
      .querySelector('[role="menu"]')
      ?.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
      );
  });
  await settleWindow();
  expect(document.querySelector('[role="menu"]')).toBeNull();

  return words;
}

test.each([
  {
    agent: CHIEF,
    group: "Chief of Staff",
    offered: ["Manager settings…"],
    refused: ["Rename", "Change face", "Archive", "Pin"],
  },
  {
    agent: RELEASE,
    group: "Managers",
    offered: ["Manager settings…", "Pin", "Move to"],
    refused: ["Rename", "Change face"],
  },
])("a right-click on $agent.title in the top bar opens its sidebar row's menu", async (row) => {
  const { agent, group, offered, refused } = row;
  const rows = await drawSidebar(WITH_CHIEF, `/${ACME.slug}/agent/${agent.id}`, group);

  const pressed = [...rows.querySelectorAll("li button")].find((each) =>
    each.textContent?.includes(agent.title ?? ""),
  );

  const fromRow = await rightClickMenu(pressed);
  const fromTitle = await rightClickMenu(topBarTitle(agent)?.querySelector("button"));

  expect(fromTitle).toEqual(fromRow);
  expect(fromTitle).toEqual(expect.arrayContaining(offered));

  for (const label of refused) expect(fromTitle).not.toContain(label);
});

test("the top bar's actions menu offers Rename and Show terminal for a coding agent on this Mac", async () => {
  const mac = { deviceId: "mac-studio", name: "Studio" };
  const [coder] = CODERS;

  if (coder === undefined) throw new Error("No coding agent.");
  const local: ListedAgent = { ...coder, machine: AGENT_MACHINE.DEVICE, mac };

  await drawSidebar(
    { ...WITH_CHIEF, taskAgents: [RELEASE, local] },
    `/${ACME.slug}/agent/${local.id}`,
    "Managers",
    {
      [LIVE_READ.THIS_MAC_HOST]: { [READER.id]: { rows: { deviceId: mac.deviceId }, kept: true } },
    },
  );

  const more = topBarTitle(local)
    ?.closest(".ui-toolbar")
    ?.querySelector<HTMLElement>('[aria-label="Agent actions"]');

  if (more == null) throw new Error("No actions button in the top bar.");
  await click(more);

  expect(menuWords()).toEqual(
    expect.arrayContaining(["Copy transcript", "Rename", "Show terminal"]),
  );
});

test("beside a Chief of Staff, a pinned Manager stands in Pinned and a sectioned one in its section, each out of the Managers group", async () => {
  await drawSidebar(
    {
      ...WITH_CHIEF,
      taskAgentPins: [{ agentId: RELEASE.id, taskId: null, pinnedAt: 1 }],
      taskSections: {
        sections: [IDEAS],
        entries: [],
        agentEntries: [{ agentId: SUPPORT.id, sectionId: IDEAS.id, addedAt: 1 }],
      },
    },
    `/${ACME.slug}`,
    "Managers",
  );

  expect(rowsOf("Pinned")).toEqual(["1 Release manager"]);
  expect(groupNamed("Sections").textContent).toContain(SUPPORT.title);
  expect(rowsOf("Managers")).toEqual([]);
  expect(rowsOf("Chief of Staff")).toEqual(["1 Chief of Staff"]);
});

test.each([
  { flag: "off", personalNames: false },
  { flag: "on", personalNames: true },
])(
  "a new Manager's access starts at everyone, narrows to the reader and who they pick, and is sent with the create, its own name beside its title only with the personal-name flag on (flag $flag)",
  async ({ personalNames }) => {
    onTestFinished(
      installFlagClient(
        fixtureFlagClient(personalNames ? [FEATURE_FLAG.MANAGER_PERSONAL_NAME] : []),
      ),
    );
    const sent: AnyAct[] = [];

    const managers = await drawSidebar(
      { ...LISTED, taskAgents: [] },
      `/${ACME.slug}`,
      "Managers",
      {
        [LIVE_READ.WORKSPACE_MEMBERS]: { [ACME.id]: { rows: { members: [DANA, RAJ] } } },
        [LIVE_READ.ACCOUNT_PREFERENCES]: {
          [READER.id]: {
            [ACME.id]: { rows: PREFERENCES },
          },
        },
      },
      (request) => {
        sent.push(request);

        return request.kind === ACT_KIND.AGENTS_CREATE_MANAGER
          ? Promise.resolve({ status: FAKE_ANSWER.DONE, value: { agent: RELEASE } })
          : Promise.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not here." });
      },
    );

    const [row] = managers.querySelectorAll<HTMLElement>("button");

    if (row === undefined) throw new Error("No New Manager row.");
    await click(row);

    const everyone = "Everyone in Acme";

    const search = () =>
      document.querySelector<HTMLInputElement>('input[placeholder="Add people"]');

    const access = () =>
      [...document.querySelectorAll(".ui-tag__chip")].map((chip) => chip.getAttribute("title"));

    const removal = (name: string) => {
      const button = document.querySelector<HTMLElement>(`button[aria-label="Remove ${name}"]`);

      if (button === null) throw new Error(`${name} can't be removed.`);

      return button;
    };

    expect(access()).toEqual([everyone]);
    await click(removal(everyone));
    expect(access()).toEqual(["You"]);
    expect(document.querySelector('button[aria-label="Remove You"]')).toBeNull();

    await pickPerson(search(), everyone);
    expect(access()).toEqual([everyone]);
    await pickPerson(search(), RAJ.name);
    expect(access()).toEqual(["You", RAJ.name]);

    const template = document.querySelector<HTMLElement>(`button[data-value="backend"]`);

    if (template === null) throw new Error("No Backend Engineer template.");
    await click(template);

    const inputLabeled = (label: string) => {
      const control = [...document.querySelectorAll("label")].find(
        (each) => each.textContent === label,
      )?.control;

      return control instanceof HTMLInputElement ? control : undefined;
    };

    if (personalNames) {
      const name = inputLabeled("Name");
      expect(inputLabeled("Title")?.value).toBe("Backend Engineer");
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
      await act(async () => {
        setter?.call(name, " Robin ");
        name?.dispatchEvent(new Event("input", { bubbles: true }));
      });
    } else {
      expect(inputLabeled("Name")?.value).toBe("Backend Engineer");
      expect(inputLabeled("Title")).toBeUndefined();
    }

    const create = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
      (each) => each.textContent?.trim() === "Create",
    );

    if (create === undefined) throw new Error("No Create button.");
    await click(create);

    await vi.waitFor(() =>
      expect(sent).toContainEqual(
        expect.objectContaining({
          kind: ACT_KIND.AGENTS_CREATE_MANAGER,
          payload: expect.objectContaining({
            name: "Backend Engineer",
            privateTo: [RAJ.userId],
          }),
        }),
      ),
    );
    const created = sent.find((each) => each.kind === ACT_KIND.AGENTS_CREATE_MANAGER);

    if (personalNames) expect(created?.payload).toHaveProperty("personalName", "Robin");
    else expect(created?.payload).not.toHaveProperty("personalName");
    expect(sent.map((each) => each.kind)).not.toContain(ACT_KIND.AGENTS_ADD_MEMBER);
  },
);

test("once a Manager exists, the Managers group keeps its head with New Manager and View options", async () => {
  const managers = await drawSidebar();

  expect(buttonsOf(managers)).toEqual(
    expect.arrayContaining(["Managers", "New Manager", "View options"]),
  );
});

const DROP_HINT = "Drag agents here";

function press(target: HTMLElement, type: string, clientY: number): void {
  act(() => {
    target.dispatchEvent(
      new PointerEvent(type, { bubbles: true, cancelable: true, button: 0, pointerId: 1, clientY }),
    );
  });
}

test("an empty section draws only its header at rest, and its drop hint while an agent is dragged", async () => {
  const capture = Element.prototype.setPointerCapture;
  Element.prototype.setPointerCapture = () => {};

  onTestFinished(() => {
    Element.prototype.setPointerCapture = capture;
  });

  const managers = await drawSidebar({
    ...LISTED,
    taskSections: { sections: [IDEAS], entries: [], agentEntries: [] },
  });

  const sections = document.querySelector<HTMLElement>('nav[aria-label="Sections"]');

  if (sections === null) throw new Error("No Sections group is drawn.");
  expect(sections.textContent).toContain("Ideas");
  expect(sections.textContent).not.toContain(DROP_HINT);

  const row = [...managers.querySelectorAll<HTMLElement>("*")].find(
    (each) => each.children.length === 0 && each.textContent === RELEASE.title,
  );

  if (row === undefined) throw new Error("No Release manager row.");
  press(row, "pointerdown", 0);
  press(row, "pointermove", 40);
  expect(sections.textContent).toContain(DROP_HINT);

  press(row, "pointerup", 40);
  await settleWindow();
  expect(sections.textContent).not.toContain(DROP_HINT);
});

const PHONE_BACK = /^(?:Home|Back)$/u;

function phoneBack(): HTMLElement {
  const back = [...document.querySelectorAll<HTMLElement>("main:not([inert]) header button")].find(
    (each) => PHONE_BACK.test(each.getAttribute("aria-label") ?? each.textContent.trim()),
  );

  if (back === undefined) throw new Error("No Back is drawn.");

  return back;
}

test("a phone opens on Home with no tab bar, its Tasks tile opens the task list, and Back returns to Home", async () => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 390, 844),
  );

  const chiefs = await drawSidebar(
    { ...LISTED, taskAgents: [CHIEF, RELEASE] },
    `/${ACME.slug}`,
    "Chief of Staff",
  );

  const tile = document.querySelector<HTMLElement>(
    'ul[aria-label="Home"] button[aria-label^="Tasks"]',
  );

  if (tile === null) throw new Error("No Tasks tile.");
  expect(chiefs.closest("[inert]")).toBeNull();
  expect(document.querySelector('nav[aria-label="Places"]')).toBeNull();

  await click(tile);

  await vi.waitFor(() =>
    expect(document.querySelector("main:not([inert]) h1")?.textContent).toBe("Tasks"),
  );
  expect(document.querySelector(".desktop-sidebar")?.hasAttribute("inert")).toBe(true);

  await click(phoneBack());

  await vi.waitFor(() => expect(appWindowAt()).toBe(`/${ACME.slug}`));
  expect(document.querySelector(".desktop-sidebar")?.hasAttribute("inert")).toBe(false);
});

test.each(["inbox", "drafts", "automations", "tasks", "search", `agent/${RELEASE.id}`])(
  "a phone that lands on %s goes Back to Home",
  async (place) => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
      new DOMRect(0, 0, 390, 844),
    );
    await drawSidebar(LISTED, `/${ACME.slug}/${place}`);
    await vi.waitFor(() => phoneBack());

    await click(phoneBack());

    await vi.waitFor(() => expect(appWindowAt()).toBe(`/${ACME.slug}`));
  },
);

test("a phone's Home draws a tile for each place with its count, and a tile opens its place", async () => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 390, 844),
  );

  const task = {
    id: "3a4b5c6d-7e8f-4a9b-8c0d-1e2f3a4b5c6d",
    workspaceId: ACME.id,
    name: "Ship it",
    repository: null,
    status: TASK_STATUS.IN_PROGRESS,
    createdAt: 1,
    updatedAt: 1,
  };

  await drawSidebar(
    {
      ...LISTED,
      tasks: [
        task,
        { ...task, id: "4b5c6d7e-8f9a-4b0c-9d1e-2f3a4b5c6d7e", status: TASK_STATUS.DONE },
      ],
    },
    `/${ACME.slug}`,
  );

  const tiles = [...document.querySelectorAll<HTMLElement>('ul[aria-label="Home"] button')];

  expect(tiles.map((tile) => tile.getAttribute("aria-label")?.split(",")[0])).toEqual([
    "Catch up",
    "Drafts & sent",
    "Automations",
    "Tasks",
  ]);
  expect(tiles[1]?.getAttribute("aria-label")).toBe("Drafts & sent, 0");
  expect(tiles[3]?.getAttribute("aria-label")).toBe("Tasks, 1");

  if (tiles[1] === undefined) throw new Error("No Drafts & sent tile.");
  await click(tiles[1]);

  await vi.waitFor(() => expect(appWindowAt()).toBe(`/${ACME.slug}/drafts`));
});

test("a phone's Catch up tile holds its count back until the task list is read", async () => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 390, 844),
  );

  const INBOX_READ = {
    [LIVE_READ.INBOX_ITEMS]: { rows: { [INBOX_SCOPE_KIND.TASK]: {} } },
    ...stagedChatReads({ readerThreads: { [READER.id]: { rows: { threads: [] } } } }),
  };

  const catchUp = () =>
    document.querySelector('ul[aria-label="Home"] button')?.getAttribute("aria-label");

  await drawSidebar(LISTED, `/${ACME.slug}`, "Managers", INBOX_READ);
  await vi.waitFor(() => expect(catchUp()).toBe("Catch up, 0"));
  await letAppWindowGo();

  await drawSidebar(
    { ...LISTED, listStatus: TASKS_READ.READING },
    `/${ACME.slug}`,
    "Managers",
    INBOX_READ,
  );
  expect(catchUp()).toBe("Catch up");
});

test("a wide window draws no Home tiles", async () => {
  await drawSidebar();

  expect(document.querySelector('ul[aria-label="Home"]')).toBeNull();
});

test("a phone's Home bar switches workspaces, searches, and opens Settings, which holds the profile, feedback and help", async () => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 390, 844),
  );

  const chiefs = await drawSidebar(
    { ...LISTED, taskAgents: [CHIEF, RELEASE] },
    `/${ACME.slug}`,
    "Chief of Staff",
  );

  const bar = chiefs.closest(".desktop-sidebar")?.querySelector("header");
  const buttons = [...(bar?.querySelectorAll<HTMLElement>("button") ?? [])];
  const [workspace, , face] = buttons;

  expect(buttons.map((each) => each.getAttribute("aria-label"))).toEqual([
    "Workspace: Acme",
    "Search",
    "Settings",
  ]);

  if (workspace === undefined || face === undefined) throw new Error("No Home bar.");
  await click(workspace);

  const offered = [...document.querySelectorAll('[role="menuitem"]')].map((each) =>
    each.textContent?.trim(),
  );

  expect(offered).toEqual(["New workspace"]);

  await click(face);

  await vi.waitFor(() =>
    expect(settingsHomeRows().slice(-3)).toEqual(["Your profile", "Send feedback", "Help"]),
  );
});

function settingsHome(): HTMLElement | null {
  return document.querySelector('nav[aria-label="Settings pages"]:not([hidden])');
}

function settingsHomeRows(): (string | undefined)[] {
  return [...(settingsHome()?.querySelectorAll("section .ui-settings-row-label") ?? [])].map(
    (each) => each.textContent?.trim(),
  );
}

function settingsHomeRow(label: string): HTMLElement {
  const row = [...(settingsHome()?.querySelectorAll<HTMLElement>(".ui-settings-row") ?? [])].find(
    (each) => each.querySelector(".ui-settings-row-label")?.textContent === label,
  );

  return row?.querySelector("button") ?? expect.fail(`No ${label} row.`);
}

test("a phone's Settings opens as a sheet with a close, the account's row, and a card per group, and its rows open pages that go back to it", async () => {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 390, 844),
  );

  const managers = await drawSidebar(LISTED, `/${ACME.slug}`);
  const bar = managers.closest(".desktop-sidebar")?.querySelector("header");
  const face = bar?.querySelector<HTMLElement>('button[aria-label="Settings"]');
  await click(face ?? expect.fail("No account face."));
  await vi.waitFor(() => expect(settingsHomeRows()).toContain("Preferences"));

  const head = settingsHome()?.querySelector("header");
  expect([...(head?.querySelectorAll("button") ?? [])].map((each) => each.ariaLabel)).toEqual([
    "Close",
  ]);

  const cards = [...(settingsHome()?.querySelectorAll("section") ?? [])];
  const [account] = cards;
  expect(account?.textContent).toContain(READER.email);
  expect(account?.querySelector(".ui-settings-row-leading")?.childElementCount).toBe(1);
  expect(
    cards.flatMap((card) => [...card.querySelectorAll("h2")].map((title) => title.textContent)),
  ).toEqual([ACME.name, "You", "App"]);

  const pages = SETTINGS_PAGE_GROUPS.flatMap((each) => each.pages).map(
    (page): string => SETTINGS_PAGE_TITLE[page],
  );

  const drawn = settingsHomeRows().slice(1, -3);
  expect(drawn).toEqual(pages.filter((title) => title !== "Account" && drawn.includes(title)));
  expect(drawn).toContain("Preferences");

  await click(settingsHomeRow("Preferences"));
  await vi.waitFor(() => expect(appWindowAt()).toBe(`/${ACME.slug}/settings/preferences`));
  expect(settingsHome()).toBeNull();

  const back = [
    ...document.querySelectorAll<HTMLElement>('section[aria-label="Preferences"] header button'),
  ].find((each) => each.textContent?.trim() === "Settings");

  await click(back ?? expect.fail("No Back."));
  await vi.waitFor(() => expect(appWindowAt()).toBe(`/${ACME.slug}/settings`));

  const close = settingsHome()?.querySelector<HTMLElement>('button[aria-label="Close"]');
  await click(close ?? expect.fail("No Close."));
  await vi.waitFor(() => expect(appWindowAt()).toBe(`/${ACME.slug}`));
});

async function drawSettingsPage(
  page: SettingsView,
  width: number,
  workspace: Workspace = ACME,
): Promise<{ page: HTMLElement; sent: AnyAct[] }> {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, width, 844),
  );
  const sent: AnyAct[] = [];

  fakeActs({
    act: (request) => {
      sent.push(request);

      return Promise.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not here." });
    },
  });
  handState(
    {},
    {
      tasks: { ...LISTED, workspaces: [workspace] },
      account: READER,
      [LIVE_READ.WORKSPACE_MEMBERS]: { [ACME.id]: { rows: { members: [DANA, RAJ] } } },
      [LIVE_READ.WORKSPACE_INVITATIONS]: { [ACME.id]: { rows: [INVITED] } },
      [LIVE_READ.ACCOUNT_PREFERENCES]: { [READER.id]: { [ACME.id]: { rows: PREFERENCES } } },
      [LIVE_READ.MODELS]: { [READER.id]: { [ACME.id]: { rows: { models: [OPUS] } } } },
    },
  );
  const visit = await drawAppWindow();
  await visit(`/${ACME.slug}/settings/${page}`);

  const drawn = await vi.waitFor(
    () =>
      document.querySelector<HTMLElement>("section.settings-page:not([hidden])") ??
      expect.fail("No Settings page."),
  );

  return { page: drawn, sent };
}

function settingsRow(page: HTMLElement, label: string): HTMLElement {
  const row = [...page.querySelectorAll<HTMLElement>(".ui-settings-row")].find((each) =>
    each.querySelector(".ui-settings-row-label")?.textContent?.startsWith(label),
  );

  return row ?? expect.fail(`No ${label} row.`);
}

test("a phone's Agents settings picks Effort from a list its whole row opens", async () => {
  const { page, sent } = await drawSettingsPage(SETTINGS_VIEW.AGENTS, 390);
  const effort = await vi.waitFor(() => settingsRow(page, "Effort"));
  expect(effort.dataset.reach).toBe("value");
  expect(effort.querySelector('[role="radiogroup"]')).toBeNull();

  const picker = effort.querySelector<HTMLElement>('button[role="combobox"]');
  expect(picker?.textContent).toBe("Medium");
  expect(settingsRow(page, "Model").dataset.reach).toBe("value");

  await click(picker ?? expect.fail("No Effort picker."));
  const options = [...effort.querySelectorAll<HTMLElement>('[role="option"]')];
  expect(options.map((each) => each.textContent)).toEqual(["Low", "Medium", "High"]);
  await click(options[2] ?? expect.fail("No High."));
  expect(sent.find((each) => each.kind === ACT_KIND.AGENTS_DEFAULT_WRITE)).toMatchObject({
    payload: { effort: "high" },
  });
});

test("a wide window's Agents settings keeps the Effort bar", async () => {
  const { page } = await drawSettingsPage(SETTINGS_VIEW.AGENTS, 1280);
  const effort = await vi.waitFor(() => settingsRow(page, "Effort"));
  expect(effort.dataset.reach).toBe("none");
  expect(effort.querySelector('[role="combobox"]')).toBeNull();
  expect(effort.textContent).toContain("LowMediumHigh");
});

test("a phone's Workspace settings opens a member's and an invitation's menu from the row, and the URL and deletion from rows of their own", async () => {
  const { page } = await drawSettingsPage(SETTINGS_VIEW.WORKSPACE, 390, {
    ...ACME,
    role: WORKSPACE_ROLE.OWNER,
  });

  const member = await vi.waitFor(() => settingsRow(page, RAJ.name));
  expect(member.dataset.reach).toBe("menu");
  expect(member.querySelector(".ui-settings-row-value")?.textContent).toBe("Member");

  const invited = await vi.waitFor(() => settingsRow(page, INVITED.email));
  expect(invited.dataset.reach).toBe("menu");
  expect(invited.querySelectorAll("button")).toHaveLength(1);
  await click(invited.querySelector("button") ?? expect.fail("No invitation menu."));
  expect(menuItem("Copy link")).toBeDefined();

  const url = settingsRow(page, "URL");
  expect(url.querySelector(".ui-settings-row-value")?.textContent).toMatch(/\/acme$/);
  await click(url.querySelector("button") ?? expect.fail("The URL row takes no press."));
  expect(dialogNames()).toContain("Change URL");

  expect(settingsRow(page, "Leave workspace").querySelector("button")?.disabled).toBe(true);
  expect(settingsRow(page, "Delete workspace").querySelector("button")?.disabled).toBe(false);
});

test("a phone's Account settings signs out and deletes from rows of their own", async () => {
  const { page } = await drawSettingsPage(SETTINGS_VIEW.ACCOUNT, 390);
  const account = await vi.waitFor(() => settingsRow(page, READER.email));
  expect(account.querySelector("button")).toBeNull();
  expect(settingsRow(page, "Sign out").dataset.pressedWhole).toBe("true");

  const removal = settingsRow(page, "Delete account");
  await click(removal.querySelector("button") ?? expect.fail("Delete account takes no press."));

  const question = await vi.waitFor(
    () => document.querySelector('[role="alertdialog"]') ?? expect.fail("No question."),
  );

  expect(question.textContent).toContain(`Delete the account ${READER.email}?`);
});

test("a wide window's Account settings keeps its buttons", async () => {
  const { page } = await drawSettingsPage(SETTINGS_VIEW.ACCOUNT, 1280);
  const account = await vi.waitFor(() => settingsRow(page, READER.email));
  expect(account.querySelector("button")?.textContent).toBe("Sign out");
  expect(settingsRow(page, "Delete account").querySelector("button")?.textContent).toBe("Delete");
});

test("a phone's Preferences settings plays and adds a sound from the sound's own list", async () => {
  const { page } = await drawSettingsPage(SETTINGS_VIEW.PREFERENCES, 390);
  const sound = await vi.waitFor(() => settingsRow(page, "Replies and updates"));
  expect(sound.dataset.reach).toBe("value");
  expect(sound.querySelectorAll("button")).toHaveLength(1);

  await click(sound.querySelector("button") ?? expect.fail("No sound picker."));
  await vi.waitFor(() => expect(document.body.textContent).toContain("Add a sound…"));
  const rows = [...document.querySelectorAll('button, [role="option"]')];
  expect(rows.map((each) => each.textContent)).toContain("Play");
});

const TASK_PLACE = `/${ACME.slug}/tasks`;

const PLAIN_TASK = {
  id: "10000000-0000-4000-8000-000000000001",
  workspaceId: ACME.id,
  name: "Loose end",
  repository: null,
  status: TASK_STATUS.IN_PROGRESS,
  createdAt: 1,
  updatedAt: 1,
  assignee: { userId: READER.id, name: READER.name },
};

const SECTIONED_TASK = {
  ...PLAIN_TASK,
  id: "10000000-0000-4000-8000-000000000002",
  name: "Try a sketch",
};

const GROUPED_TASKS: ListedTasksView = {
  ...LISTED,
  workspaces: [{ ...ACME, memberCount: 2 }],
  taskSections: {
    sections: [IDEAS],
    entries: [{ taskId: SECTIONED_TASK.id, sectionId: IDEAS.id, addedAt: 1 }],
    agentEntries: [],
  },
  tasks: [
    PLAIN_TASK,
    SECTIONED_TASK,
    {
      ...PLAIN_TASK,
      id: "10000000-0000-4000-8000-000000000003",
      name: "Fresh reply",
      markedUnread: true,
    },
    {
      ...PLAIN_TASK,
      id: "10000000-0000-4000-8000-000000000004",
      name: "Kept close",
      pinnedAt: 1,
    },
    {
      ...PLAIN_TASK,
      id: "10000000-0000-4000-8000-000000000005",
      name: "Raj's fix",
      assignee: { userId: RAJ.userId, name: RAJ.name },
      followers: [{ userId: READER.id, assignee: false, machines: false }],
    },
  ],
};

function tasksPage(): HTMLElement {
  const page = document.querySelector<HTMLElement>("main:not([inert])");

  if (page === null) throw new Error("No Tasks page.");

  return page;
}

function taskSections(): Record<string, readonly string[]> {
  return Object.fromEntries(
    [...tasksPage().querySelectorAll<HTMLElement>("section section[aria-label]")].map((section) => [
      section.getAttribute("aria-label") ?? "",
      GROUPED_TASKS.tasks
        .map(({ name }) => name)
        .filter((name) => section.textContent?.includes(name)),
    ]),
  );
}

function pageButton(label: string): HTMLElement {
  const button = tasksPage().querySelector<HTMLElement>(`button[aria-label="${label}"]`);

  if (button === null) throw new Error(`No ${label} button.`);

  return button;
}

async function drawPhoneTasks(listed: ListedTasksView = GROUPED_TASKS): Promise<void> {
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(
    new DOMRect(0, 0, 390, 844),
  );
  await drawSidebar(listed, TASK_PLACE);
  await vi.waitFor(() => pageButton("Search tasks"));
}

test("a phone's task list stands in Unread, Pinned, Following and My tasks, each task in one of them", async () => {
  await drawPhoneTasks();

  expect(Object.entries(taskSections())).toEqual([
    ["Unread", ["Fresh reply"]],
    ["Pinned", ["Kept close"]],
    ["Following", ["Raj's fix"]],
    ["My tasks", ["Loose end", "Try a sketch"]],
    ["Ideas", ["Try a sketch"]],
  ]);
});

test("a phone's task list with no tasks still draws its unread and pinned Managers", async () => {
  await drawPhoneTasks({
    ...LISTED,
    taskAgents: [{ ...RELEASE, markedUnread: true }, SUPPORT],
    taskAgentPins: [{ agentId: SUPPORT.id, taskId: null, pinnedAt: 1 }],
  });

  const section = (label: string) =>
    tasksPage().querySelector(`section[aria-label="${label}"]`)?.textContent;

  expect(section("Unread")).toContain(RELEASE.title);
  expect(section("Pinned")).toContain(SUPPORT.title);
});

test("a phone's task list searches every task from its bar, and closing the search brings the sections back", async () => {
  await drawPhoneTasks();
  await click(pageButton("Search tasks"));

  const type = async (text: string) => {
    const field = tasksPage().querySelector<HTMLInputElement>('input[aria-label="Search tasks"]');

    if (field === null) throw new Error("No search field.");
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field, text);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await settleWindow();
  };

  await type("raj");
  expect(Object.keys(taskSections())).toEqual([]);
  expect(tasksPage().textContent).toContain("Raj's fix");
  expect(tasksPage().textContent).not.toContain("Loose end");

  await type("nowhere");
  expect(tasksPage().querySelector(".ph-mask .ui-empty-state")?.textContent).toContain(
    "No results for",
  );

  await click(pageButton("Close search"));
  expect(Object.keys(taskSections())).toContain("My tasks");
});

test("a phone's task list keeps its view, Columns and Filter in the bar's menu, and Columns leaves the sections", async () => {
  await drawPhoneTasks();
  await click(pageButton("Task list actions"));

  const offered = [...document.querySelectorAll('[role^="menuitem"]')].map((each) =>
    each.textContent?.trim(),
  );

  expect(offered).toEqual(["Show completed sub-tasks", "Assigned to", "List", "Columns", "Filter"]);

  const columns = [...document.querySelectorAll<HTMLElement>('[role^="menuitem"]')].find(
    (each) => each.textContent?.trim() === "Columns",
  );

  if (columns === undefined) throw new Error("No Columns.");
  await click(columns);
  await vi.waitFor(() => expect(Object.keys(taskSections())).not.toContain("My tasks"));
});

test("a wide window's task list keeps its own toolbar and groups", async () => {
  await drawSidebar(GROUPED_TASKS, TASK_PLACE);
  await vi.waitFor(() => pageButton("View options"));

  expect(tasksPage().querySelector('button[aria-label="Search tasks"]')).toBeNull();
  expect(Object.keys(taskSections())).not.toContain("My tasks");
});

// @vitest-environment jsdom

import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
import { LIVE_READ } from "@repo/features/live-wire";
import { NEW_WORKSPACE_WORDS } from "@repo/features/workspace-settings-words";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import {
  APP_SETTING_DEFAULTS,
  APP_SETTING_SCHEMA,
  SETUP_AUDIENCE,
  SETUP_GATE,
  SETUP_WORDS,
  type SetupGate,
} from "@repo/settings";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterAll, afterEach, expect, test, vi } from "vitest";
import { fakeActPort } from "../testing/app-bridge.js";
import { fakeAppPlatform } from "../testing/app-platform.js";
import { handState } from "../testing/app-state.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { tasksControl } from "../testing/tasks-control.js";
import { useSetupGate } from "./setup-gate.js";
import { SetupSteps } from "./setup-steps.js";

const ACCOUNT_A = "account-ada";
const ACCOUNT_B = "account-grace";

const PERSONAL_WORKSPACE = {
  id: "workspace-personal",
  name: "Personal",
  slug: "personal",
  role: WORKSPACE_ROLE.OWNER,
  personal: true,
  github: null,
} as const;

const roots: Root[] = [];
const counted: unknown[] = [];

const uninstallPlatform = fakeAppPlatform({
  recordSurfaceEvent: (_name, properties) => counted.push(properties),
});

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

afterAll(() => {
  uninstallPlatform();
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
  window.localStorage.clear();
  counted.length = 0;
});

function setupState(accountId: string, setupFinished = false) {
  handState(
    {},
    {
      account: {
        status: ACCOUNT_STATUS.SIGNED_IN,
        id: accountId,
        email: `${accountId}@example.com`,
        provider: "github",
      },
      settings: {
        accountRead: true,
        experiments: {},
        stored: {
          ...APP_SETTING_DEFAULTS,
          setupFinished,
        },
      },
      [LIVE_READ.PROVIDER_KEYS]: {
        [ACCOUNT_A]: { [PERSONAL_WORKSPACE.id]: { rows: { keys: [] } } },
        [ACCOUNT_B]: { [PERSONAL_WORKSPACE.id]: { rows: { keys: [] } } },
      },
      [LIVE_READ.REPOSITORY_LISTS]: {
        [PERSONAL_WORKSPACE.id]: {
          rows: {
            installed: false,
            repositories: [],
            installationUrl: "https://github.com/apps/vespin-agent/installations/new",
          },
        },
      },
      [LIVE_READ.TOKEN_REPOSITORIES]: { [PERSONAL_WORKSPACE.id]: { rows: [] } },
    },
  );
}

function mountSetup(accountId: string, onFinish = () => undefined) {
  setupState(accountId);
  const base = tasksControl();

  const control = tasksControl({
    newTask: {
      ...base.newTask,
      workspaceId: PERSONAL_WORKSPACE.id,
      workspaces: [PERSONAL_WORKSPACE],
      models: [
        {
          id: "model-1",
          name: "Model",
          provider: "anthropic",
          efforts: [],
          credentialMissing: true,
        },
      ],
      modelsFailed: false,
    },
  });

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() =>
    root.render(
      withQueryClient(createElement(SetupSteps, { tasks: control, accountId, onFinish })),
    ),
  );

  return { container, root, control };
}

function buttonNamed(name: string): HTMLButtonElement {
  const found = [...document.body.querySelectorAll<HTMLButtonElement>("button")].find(
    (one) => one.textContent?.trim() === name,
  );

  if (found === undefined) throw new Error(`Missing button: ${name}`);

  return found;
}

function choiceNamed(label: string): HTMLElement {
  const found = [...document.body.querySelectorAll<HTMLElement>("label, button")].find(
    (one) => one.textContent?.includes(label) === true,
  );

  if (found === undefined) throw new Error(`Missing choice: ${label}`);

  return found;
}

test("buffers Welcome audience radio selection locally until Continue with zero setting updates", async () => {
  const settingUpdate = vi.fn().mockResolvedValue(undefined);

  fakeActPort({
    [ACT_KIND.SETTING_UPDATE]: settingUpdate,
  });

  window.localStorage.setItem(
    "app.setupPlace",
    JSON.stringify({ [ACCOUNT_A]: { audience: SETUP_AUDIENCE.ME, at: 1 } }),
  );

  mountSetup(ACCOUNT_A);
  await act(async () => {
    await Promise.resolve();
  });

  expect(document.body.textContent).toContain("Welcome to Vespin");

  act(() => {
    choiceNamed("With my team").click();
  });
  act(() => {
    choiceNamed("Just me").click();
  });
  act(() => {
    choiceNamed("With my team").click();
  });

  expect(settingUpdate).not.toHaveBeenCalled();
  expect(JSON.parse(window.localStorage.getItem("app.setupPlace") ?? "{}")).toEqual({
    [ACCOUNT_A]: { audience: SETUP_AUDIENCE.ME, at: 1 },
  });

  act(() => {
    buttonNamed("Continue").click();
  });

  expect(settingUpdate).not.toHaveBeenCalled();
  expect(JSON.parse(window.localStorage.getItem("app.setupPlace") ?? "{}")).toEqual({
    [ACCOUNT_A]: { audience: SETUP_AUDIENCE.TEAM, at: 2 },
  });
  expect(document.body.textContent).toContain(NEW_WORKSPACE_WORDS.TITLE);
});

test("persists step navigation in local storage scoped by account, resumes on reload, and finishes on account", async () => {
  const settingUpdate = vi.fn().mockResolvedValue(undefined);

  fakeActPort({
    [ACT_KIND.SETTING_UPDATE]: settingUpdate,
  });

  const onFinish = vi.fn();
  const first = mountSetup(ACCOUNT_A, onFinish);
  await act(async () => {
    await Promise.resolve();
  });

  expect(document.body.textContent).toContain("Tell us about yourself");

  act(() => {
    buttonNamed("Skip").click();
  });
  expect(document.body.textContent).toContain("Welcome to Vespin");

  act(() => {
    buttonNamed("Continue").click();
  });
  expect(document.body.textContent).toContain(SETUP_WORDS.AGENT);
  expect(settingUpdate).not.toHaveBeenCalled();

  act(() => first.root.unmount());
  document.body.innerHTML = "";

  let gate: SetupGate | undefined;

  function GateReader() {
    gate = useSetupGate(first.control, ACCOUNT_A, false);

    return null;
  }

  const gateContainer = document.createElement("div");
  document.body.append(gateContainer);
  const gateRoot = createRoot(gateContainer);
  roots.push(gateRoot);
  await act(async () => {
    gateRoot.render(withQueryClient(createElement(GateReader)));
    await Promise.resolve();
  });
  expect(gate).toBe(SETUP_GATE.OWED);

  mountSetup(ACCOUNT_A, onFinish);
  await act(async () => {
    await Promise.resolve();
  });
  expect(document.body.textContent).toContain(SETUP_WORDS.AGENT);

  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";

  mountSetup(ACCOUNT_B);
  await act(async () => {
    await Promise.resolve();
  });
  expect(document.body.textContent).toContain("Tell us about yourself");

  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";

  window.localStorage.setItem(
    "app.setupPlace",
    JSON.stringify({ [ACCOUNT_A]: { audience: SETUP_AUDIENCE.ME, at: 3 } }),
  );
  mountSetup(ACCOUNT_A, onFinish);
  await act(async () => {
    await Promise.resolve();
  });
  expect(document.body.textContent).toContain(SETUP_WORDS.GITHUB);

  await act(async () => {
    buttonNamed("Skip").click();
    await Promise.resolve();
  });

  expect(settingUpdate.mock.calls.map(([input]) => input)).toEqual([
    {
      field: APP_SETTING_SCHEMA.setupFinished.field,
      value: true,
    },
  ]);
  expect(onFinish).toHaveBeenCalledTimes(1);
  expect(JSON.parse(window.localStorage.getItem("app.setupPlace") ?? "{}")).toEqual({});
});

function typeInto(field: HTMLInputElement | null, value: string): void {
  if (field === null) throw new Error("Missing the field to type into");

  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

async function mountTeamStep(): Promise<void> {
  window.localStorage.setItem(
    "app.setupPlace",
    JSON.stringify({ [ACCOUNT_A]: { audience: SETUP_AUDIENCE.TEAM, at: 2 } }),
  );
  mountSetup(ACCOUNT_A);
  await act(async () => {
    await Promise.resolve();
  });
  typeInto(document.body.querySelector<HTMLInputElement>('input:not([type="file"])'), "Acme");
}

test("counts the team step errored when its workspace is refused, and stays on it", async () => {
  fakeActPort({
    [ACT_KIND.WORKSPACE_CREATE]: () => Promise.reject(new Error("That name is taken.")),
  });

  await mountTeamStep();
  counted.length = 0;
  await act(async () => {
    buttonNamed("Create").click();
    await Promise.resolve();
  });

  await vi.waitFor(() =>
    expect(counted).toEqual([
      { setup_step: "team", setup_outcome: "errored", setup_audience: "team" },
    ]),
  );
  expect(document.body.textContent).toContain(NEW_WORKSPACE_WORDS.TITLE);
});

test("counts a team whose invitation is refused as errored, and as done once they go on", async () => {
  fakeActPort({
    [ACT_KIND.WORKSPACE_CREATE]: () =>
      Promise.resolve({
        id: "workspace-acme",
        name: "Acme",
        role: WORKSPACE_ROLE.OWNER,
        github: null,
      }),
    [ACT_KIND.WORKSPACE_INVITE_BATCH]: () => Promise.reject(new Error("Could not invite them.")),
  });

  await mountTeamStep();
  typeInto(
    document.body.querySelector<HTMLInputElement>('input[placeholder="name@example.com"]'),
    "grace@example.com",
  );
  counted.length = 0;
  await act(async () => {
    buttonNamed("Create").click();
    await Promise.resolve();
  });

  const errored = { setup_step: "team", setup_outcome: "errored", setup_audience: "team" };
  await vi.waitFor(() => expect(counted).toEqual([errored]));
  await act(async () => {
    await vi.waitFor(() => buttonNamed("Continue"));
  });
  act(() => {
    buttonNamed("Continue").click();
  });

  expect(counted.slice(0, 2)).toEqual([errored, { ...errored, setup_outcome: "done" }]);
});

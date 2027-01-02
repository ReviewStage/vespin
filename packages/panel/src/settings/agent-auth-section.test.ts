// @vitest-environment jsdom

import { PRODUCT_SURFACE_EVENT } from "@repo/features/analytics";
import { LIVE_READ } from "@repo/features/live-wire";
import {
  CREDENTIAL_SAVE_KIND,
  GEMINI_PLAN_LOGIN,
  KEY_REJECTION_STAGE,
  PASTED_KEY_REJECTION,
  PROVIDER_KEY_KIND,
  PROVIDER_KEY_PROVIDER,
  PROVIDER_KEY_REJECTION,
  PROVIDER_KEY_STATUS,
  type ProviderKeySummary,
  type ProviderKeysAnswer,
} from "@repo/features/provider-key-wire";
import { type ShownFailureSentry, sendShownFailure } from "@repo/features/shown-failure";
import { IDLE_TASKS_VIEW } from "@repo/features/tasks-view";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { SETUP_WORDS } from "@repo/settings";
import { SETTINGS_SEARCH_ANCHOR_ATTRIBUTE } from "@repo/settings/settings-anchors";
import { SETTINGS_SECTION } from "@repo/settings/settings-views";
import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, test, vi } from "vitest";
import { PreferencesWorkspaceProvider } from "../account-choices.js";
import { installShownFailureReporter } from "../failure-report.js";
import { NewWorkspaceSteps } from "../onboarding/new-workspace-steps.js";
import { landOnSettingsRow } from "../settings-search.js";
import { type AnyAct, FAKE_ANSWER, type FakeActAnswer, fakeActs } from "../testing/app-bridge.js";
import { fakeAppPlatform, QUIET_PANEL } from "../testing/app-platform.js";
import { handState, signedInAs, writeExperiments } from "../testing/app-state.js";
import { testQueryClientNow, withQueryClient } from "../testing/copy-feedback.js";
import { inShown, inShownWorkspace, SHOWN_WORKSPACE } from "../testing/shown-workspace.js";
import { tasksControl } from "../testing/tasks-control.js";
import { standingToastWords } from "../testing/toast.js";
import { divertDangerToasts, forgetToasts } from "../toast.js";
import { ToastHost } from "../toast-host.js";
import {
  AgentAuthSection,
  AgentConnectSection,
  WorkspaceApiKeysSection,
} from "./agent-auth-section.js";

const ACCOUNT = { id: "user-dana", email: "dana@example.com", name: "Dana" };
const SYNTHETIC_CLAUDE_SETUP_TOKEN = "sk-ant-oat01-fixture-setup-token-0000000000000000wxyz";
const SYNTHETIC_ANTHROPIC_API_KEY = "sk-ant-api03-fixture-api-key-00000000000000000000wxyz";
const SYNTHETIC_CURSOR_API_KEY = "crsr_fixture-api-key-00000000000000000000000mnop";

type PausedRow = ProviderKeySummary & { readonly id: string; readonly position: number };

const roots: Root[] = [];
const cleanups: (() => void)[] = [];

afterEach(() => {
  for (const cleanup of cleanups.splice(0)) cleanup();

  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

function captureSentryWarnings() {
  const warnings: { message: string; attributes: Record<string, string | number | boolean> }[] = [];

  const sentry: ShownFailureSentry = {
    captureException: () => "",
    getActiveSpan: () => undefined,
    getCurrentScope: () => ({ getPropagationContext: () => ({ traceId: "0".repeat(32) }) }),
    logger: {
      warn: (message, attributes) => warnings.push({ message, attributes }),
      error: (message, attributes) => warnings.push({ message, attributes }),
    },
  };

  cleanups.push(
    installShownFailureReporter((report) => sendShownFailure(sentry, report), testQueryClientNow()),
  );

  return warnings;
}

function typeInto(input: HTMLInputElement, value: string): void {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

function pasteInto(input: HTMLInputElement, value: string): void {
  const clipboardData = { getData: () => value };
  const event = new Event("paste", { bubbles: true, cancelable: true });
  Object.defineProperty(event, "clipboardData", { value: clipboardData });
  input.dispatchEvent(event);
}

function requireElement<Element extends HTMLElement>(
  found: Element | null | undefined,
  label: string,
): Element {
  if (found === null || found === undefined) throw new Error(`Expected ${label}`);

  return found;
}

const availableConnections = [
  {
    id: "builds",
    provider: PROVIDER_KEY_PROVIDER.OPENAI,
    kind: PROVIDER_KEY_KIND.API_KEY,
    addedAt: 1,
    label: "Builds",
    hint: "…1234",
    sources: [{ workspaceId: "ws-personal", workspaceName: "Personal" }],
  },
] as const;

async function openCursorSettings() {
  handState(
    {},
    {
      account: signedInAs(ACCOUNT).account,
      [LIVE_READ.PROVIDER_KEYS]: {
        [ACCOUNT.id]: inShown({ rows: { keys: [], availableConnections } }),
      },
    },
  );

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() =>
    root.render(
      withQueryClient(inShownWorkspace(createElement(AgentAuthSection, { signedIn: true }))),
    ),
  );

  const add = await vi.waitFor(() =>
    requireElement(
      container.querySelector<HTMLButtonElement>('button[aria-label="Add to Grok Build"]'),
      "Add to Grok Build button",
    ),
  );

  const cursor = requireElement(
    add.closest<HTMLElement>(`[${SETTINGS_SEARCH_ANCHOR_ATTRIBUTE}="${SETTINGS_SECTION.CURSOR}"]`),
    "Grok Build settings",
  );

  cursor.checkVisibility = () => true;
  cursor.scrollIntoView = vi.fn();
  act(() => {
    cleanups.push(landOnSettingsRow(SETTINGS_SECTION.CURSOR));
  });
  await vi.waitFor(() => expect(cursor.scrollIntoView).toHaveBeenCalledWith({ block: "start" }));
  act(() => add.click());

  const field = requireElement(
    container.querySelector<HTMLInputElement>('input[type="password"]'),
    "password input",
  );

  return { container, field };
}

test("a connection chosen from Settings' Add menu is copied alone and keeps a key being typed for another provider", async () => {
  const copied = {
    keys: [
      {
        provider: PROVIDER_KEY_PROVIDER.OPENAI,
        hint: "…1234",
        addedAt: 1,
        status: PROVIDER_KEY_STATUS.VERIFIED,
        statusAt: 1,
      },
    ],
    connectedFromSource: [PROVIDER_KEY_PROVIDER.OPENAI],
  };

  const sent: AnyAct[] = [];
  fakeActs({
    act: async (request: AnyAct): Promise<FakeActAnswer> => {
      if (request.kind !== ACT_KIND.PROVIDER_KEYS_SAVE)
        return { status: FAKE_ANSWER.DONE, value: undefined };

      sent.push(request);

      writeExperiments(
        {},
        {
          account: signedInAs(ACCOUNT).account,
          [LIVE_READ.PROVIDER_KEYS]: { [ACCOUNT.id]: inShown({ rows: copied }) },
        },
      );

      return { status: FAKE_ANSWER.DONE, value: copied };
    },
  });

  const { container, field } = await openCursorSettings();
  act(() => typeInto(field, SYNTHETIC_CURSOR_API_KEY));

  expect(container.textContent).toContain(
    "Create a key in Grok Build's dashboard. Use a personal User API key, not a Team or Admin key.",
  );
  expect(container.textContent).not.toContain("Add all");

  expect(container.textContent).not.toContain("Builds");
  await chooseAdd(container, "Codex", "BuildsP");
  expect(sent).toEqual([
    expect.objectContaining({
      payload: expect.objectContaining({
        sourceWorkspaceId: "ws-personal",
        sourceCredentialId: "builds",
        providers: [PROVIDER_KEY_PROVIDER.OPENAI],
      }),
    }),
  ]);
  await vi.waitFor(() =>
    expect(container.querySelector('ol[aria-label="Codex"] li')).not.toBeNull(),
  );
  expect(field.isConnected).toBe(true);
  expect(field.value).toBe(SYNTHETIC_CURSOR_API_KEY);
});

test("a key the provider rejects stays open while it is checked, shows the refusal, and logs provider and reason without the secret", async () => {
  const warnings = captureSentryWarnings();
  const saved = Promise.withResolvers<FakeActAnswer>();
  fakeActs({
    act: (request: AnyAct): Promise<FakeActAnswer> =>
      request.kind === ACT_KIND.PROVIDER_KEYS_SAVE
        ? saved.promise
        : Promise.resolve({ status: FAKE_ANSWER.DONE, value: undefined }),
  });

  const { container, field } = await openCursorSettings();
  act(() => typeInto(field, SYNTHETIC_CURSOR_API_KEY));
  act(() =>
    requireElement(
      [...container.querySelectorAll("button")].find((each) => each.textContent === "Connect"),
      "the Connect button",
    ).click(),
  );

  await vi.waitFor(() =>
    expect(container.querySelector('[role="status"]')?.textContent).toBe("Checking"),
  );
  act(() =>
    writeExperiments(
      {},
      {
        account: signedInAs(ACCOUNT).account,
        [LIVE_READ.PROVIDER_KEYS]: {
          [ACCOUNT.id]: inShown({
            rows: {
              availableConnections,
              keys: [
                {
                  provider: PROVIDER_KEY_PROVIDER.CURSOR,
                  hint: "…mnop",
                  addedAt: 1,
                  status: PROVIDER_KEY_STATUS.UNVERIFIED,
                  statusAt: 1,
                  sending: true as const,
                },
              ],
            },
          }),
        },
      },
    ),
  );
  await vi.waitFor(() =>
    expect(container.querySelector('[aria-label="Grok Build"] li')).not.toBeNull(),
  );
  expect(field.isConnected).toBe(true);
  expect(field.value).toBe(SYNTHETIC_CURSOR_API_KEY);
  expect(container.querySelector('[role="status"]')?.textContent).toBe("Checking");

  await act(async () =>
    saved.resolve({
      status: FAKE_ANSWER.DONE,
      value: { keys: [], rejected: PROVIDER_KEY_REJECTION.INVALID },
    }),
  );

  await vi.waitFor(() => expect(container.textContent ?? "").toMatch(/didn't accept this key/));
  expect(field.isConnected).toBe(true);
  expect(document.activeElement).toBe(field);
  expect(field.selectionStart).toBe(0);
  expect(field.selectionEnd).toBe(field.value.length);

  expect(warnings).toContainEqual(
    expect.objectContaining({
      attributes: expect.objectContaining({
        "failure.surface": "agent_key.save",
        provider: PROVIDER_KEY_PROVIDER.CURSOR,
        "credential.kind": CREDENTIAL_SAVE_KIND.API_KEY,
        "rejection.stage": KEY_REJECTION_STAGE.SERVER,
        "rejection.reason": PROVIDER_KEY_REJECTION.INVALID,
      }),
    }),
  );
  expect(JSON.stringify(warnings)).not.toContain(SYNTHETIC_CURSOR_API_KEY);
});

test("pasting full claude setup-token terminal output extracts the token and sends only the clean token", async () => {
  const sent: AnyAct[] = [];
  fakeActs({
    act: (request: AnyAct): Promise<FakeActAnswer> => {
      sent.push(request);

      return Promise.resolve({ status: FAKE_ANSWER.DONE, value: { keys: [] } });
    },
  });
  handState(
    {},
    {
      account: signedInAs(ACCOUNT).account,
      [LIVE_READ.PROVIDER_KEYS]: { [ACCOUNT.id]: inShown({ rows: { keys: [] } }) },
    },
  );

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() =>
    root.render(
      withQueryClient(
        inShownWorkspace(createElement(AgentConnectSection, { onConnected: () => undefined })),
      ),
    ),
  );

  const add = await vi.waitFor(() =>
    requireElement(
      container.querySelector<HTMLButtonElement>('button[aria-label="Add to Claude"]'),
      "Add to Claude button",
    ),
  );

  act(() => add.click());

  const planOption = await vi.waitFor(() =>
    requireElement(
      [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((item) =>
        /Claude plan/i.test(item.textContent ?? ""),
      ),
      "Claude plan menu item",
    ),
  );

  act(() => planOption.click());

  const field = await vi.waitFor(() =>
    requireElement(
      container.querySelector<HTMLInputElement>('input[type="password"]'),
      "password input",
    ),
  );

  const terminalOutput = [
    "Your OAuth token (valid for 1 year):",
    "",
    SYNTHETIC_CLAUDE_SETUP_TOKEN.slice(0, 30),
    SYNTHETIC_CLAUDE_SETUP_TOKEN.slice(30),
    "",
    "Store this token securely.",
  ].join("\n");

  act(() => pasteInto(field, terminalOutput));

  await vi.waitFor(() =>
    expect(sent).toContainEqual({
      kind: ACT_KIND.PROVIDER_KEYS_SAVE,
      payload: {
        provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
        kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
        key: SYNTHETIC_CLAUDE_SETUP_TOKEN,
        add: true,
        workspaceId: SHOWN_WORKSPACE,
      },
    }),
  );
});

test("pasting an Anthropic API key into the Claude setup-token box shows actionable mix-up copy and logs structured client rejection without the secret", async () => {
  const warnings = captureSentryWarnings();
  const surfaceEvents: { name: string; properties?: object | undefined }[] = [];

  cleanups.push(
    fakeAppPlatform({
      ...QUIET_PANEL,
      recordSurfaceEvent: (name, properties) => {
        surfaceEvents.push({ name, properties });
      },
    }),
  );

  const sent: AnyAct[] = [];
  fakeActs({
    act: (request: AnyAct): Promise<FakeActAnswer> => {
      sent.push(request);

      return Promise.resolve({ status: FAKE_ANSWER.DONE, value: { keys: [] } });
    },
  });
  handState(
    {},
    {
      account: signedInAs(ACCOUNT).account,
      [LIVE_READ.PROVIDER_KEYS]: { [ACCOUNT.id]: inShown({ rows: { keys: [] } }) },
    },
  );

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() =>
    root.render(
      withQueryClient(
        inShownWorkspace(createElement(AgentConnectSection, { onConnected: () => undefined })),
      ),
    ),
  );

  const add = await vi.waitFor(() =>
    requireElement(
      container.querySelector<HTMLButtonElement>('button[aria-label="Add to Claude"]'),
      "Add to Claude button",
    ),
  );

  act(() => add.click());

  const planOption = await vi.waitFor(() =>
    requireElement(
      [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((item) =>
        /Claude plan/i.test(item.textContent ?? ""),
      ),
      "Claude plan menu item",
    ),
  );

  act(() => planOption.click());

  const field = await vi.waitFor(() =>
    requireElement(
      container.querySelector<HTMLInputElement>('input[type="password"]'),
      "password input",
    ),
  );

  act(() => pasteInto(field, SYNTHETIC_ANTHROPIC_API_KEY));

  await vi.waitFor(() =>
    expect(container.textContent ?? "").toMatch(/Anthropic API key.*API key/i),
  );
  expect(sent.filter((actItem) => actItem.kind === ACT_KIND.PROVIDER_KEYS_SAVE)).toEqual([]);

  expect(warnings).toContainEqual(
    expect.objectContaining({
      attributes: expect.objectContaining({
        "failure.surface": "agent_key.save",
        provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
        "credential.kind": CREDENTIAL_SAVE_KIND.SETUP_TOKEN,
        "rejection.stage": KEY_REJECTION_STAGE.CLIENT_FORMAT_CHECK,
        "rejection.reason": PASTED_KEY_REJECTION.WRONG_KIND,
      }),
    }),
  );

  const warningCountBeforeRerender = warnings.length;
  act(() =>
    root.render(
      withQueryClient(
        inShownWorkspace(createElement(AgentConnectSection, { onConnected: () => undefined })),
      ),
    ),
  );
  expect(warnings.length).toBe(warningCountBeforeRerender);

  expect(surfaceEvents).toContainEqual({
    name: PRODUCT_SURFACE_EVENT.PROVIDER_KEY_CLIENT_REJECT,
    properties: {
      provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
      credential_kind: CREDENTIAL_SAVE_KIND.SETUP_TOKEN,
      rejection_stage: KEY_REJECTION_STAGE.CLIENT_FORMAT_CHECK,
      rejection_reason: PASTED_KEY_REJECTION.WRONG_KIND,
    },
  });
  expect(JSON.stringify(warnings)).not.toContain(SYNTHETIC_ANTHROPIC_API_KEY);
  expect(JSON.stringify(surfaceEvents)).not.toContain(SYNTHETIC_ANTHROPIC_API_KEY);
});

function drawConnect(sent: AnyAct[], rows: ProviderKeysAnswer = { keys: [] }): HTMLElement {
  fakeActs({
    act: (request: AnyAct): Promise<FakeActAnswer> => {
      sent.push(request);

      return Promise.resolve({
        status: FAKE_ANSWER.DONE,
        value:
          request.kind === ACT_KIND.PROVIDER_KEYS_SAVE ||
          request.kind === ACT_KIND.PROVIDER_KEYS_REMOVE
            ? { keys: [] }
            : undefined,
      });
    },
  });
  handState(
    {},
    {
      account: signedInAs(ACCOUNT).account,
      [LIVE_READ.PROVIDER_KEYS]: { [ACCOUNT.id]: inShown({ rows }) },
    },
  );

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() =>
    root.render(
      withQueryClient(
        inShownWorkspace(createElement(AgentConnectSection, { onConnected: () => undefined })),
      ),
    ),
  );

  return container;
}

async function chooseAdd(
  container: HTMLElement,
  harness: string,
  ...path: readonly string[]
): Promise<void> {
  const add = await vi.waitFor(() =>
    requireElement(
      container.querySelector<HTMLButtonElement>(`button[aria-label="Add to ${harness}"]`),
      "the Add press",
    ),
  );

  await chooseFrom(add, ...path);
}

async function chooseFrom(door: HTMLButtonElement, ...path: readonly string[]): Promise<void> {
  act(() => door.click());

  for (const item of path) {
    const choice = await vi.waitFor(() =>
      requireElement(
        [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find(
          (each) => each.textContent === item,
        ),
        item,
      ),
    );

    act(() => choice.click());
  }
}

test("a custom endpoint asks for its base URL first and saves the auth token through it", async () => {
  const sent: AnyAct[] = [];
  const container = drawConnect(sent);

  await chooseAdd(container, "Claude", "Custom endpoint");

  const baseUrl = await vi.waitFor(() =>
    requireElement(
      container.querySelector<HTMLInputElement>('input[type="url"]'),
      "the base URL field",
    ),
  );

  expect(document.activeElement).toBe(baseUrl);
  expect(baseUrl.getAttribute("aria-required")).toBe("true");

  const tokenField = requireElement(
    container.querySelector<HTMLInputElement>('input[type="password"]'),
    "the auth token field",
  );

  expect(container.textContent).toContain("Auth token");

  act(() => typeInto(tokenField, "gateway-token"));
  act(() => tokenField.form?.requestSubmit());

  await vi.waitFor(() =>
    expect(container.textContent).toContain("Enter an http or https address."),
  );
  expect(sent.some((each) => each.kind === ACT_KIND.PROVIDER_KEYS_SAVE)).toBe(false);

  act(() => typeInto(baseUrl, "https://litellm.example.com"));
  act(() => tokenField.form?.requestSubmit());

  await vi.waitFor(() =>
    expect(sent.find((each) => each.kind === ACT_KIND.PROVIDER_KEYS_SAVE)?.payload).toEqual({
      provider: "anthropic",
      key: "gateway-token",
      baseUrl: "https://litellm.example.com",
      workspaceId: SHOWN_WORKSPACE,
    }),
  );
});

test("a plain API key opens without a base URL field", async () => {
  const container = drawConnect([]);

  await chooseAdd(container, "Claude", "API key");

  await vi.waitFor(() => expect(container.querySelector('input[type="password"]')).not.toBeNull());
  expect(container.querySelector('input[type="url"]')).toBeNull();
  expect(container.textContent).not.toContain("Auth token");
});

test("a Codex plan takes a usage cap from its menu, and Enter saves the one typed", async () => {
  const sent: AnyAct[] = [];
  fakeActs({
    act: (request: AnyAct): Promise<FakeActAnswer> => {
      sent.push(request);

      return Promise.resolve({ status: FAKE_ANSWER.DONE, value: { keys: [] } });
    },
  });
  handState(
    {},
    {
      account: signedInAs(ACCOUNT).account,
      [LIVE_READ.PROVIDER_KEYS]: {
        [ACCOUNT.id]: inShown({
          rows: {
            keys: [],
            subscriptions: [
              {
                provider: PROVIDER_KEY_PROVIDER.OPENAI,
                kind: PROVIDER_KEY_KIND.CHATGPT_OAUTH,
                id: "codex-plan",
                position: 0,
                hint: "dana@example.com",
                addedAt: 1,
                status: PROVIDER_KEY_STATUS.VERIFIED,
                statusAt: 1,
              },
            ],
          },
        }),
      },
    },
  );

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() =>
    root.render(
      withQueryClient(inShownWorkspace(createElement(AgentAuthSection, { signedIn: true }))),
    ),
  );

  const more = await vi.waitFor(() =>
    requireElement(
      container.querySelector<HTMLButtonElement>('button[aria-label="Codex plan actions"]'),
      "the Codex plan's menu",
    ),
  );

  act(() => more.click());

  const cap = await vi.waitFor(() =>
    requireElement(
      [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find(
        (each) => each.textContent === "Usage cap…",
      ),
      "Usage cap…",
    ),
  );

  act(() => cap.click());

  const toggle = await vi.waitFor(() =>
    requireElement(
      document.querySelector<HTMLElement>('[role="dialog"] [role="switch"]'),
      "Cap this plan",
    ),
  );

  act(() => toggle.click());

  const stopAt = await vi.waitFor(() =>
    requireElement(document.querySelector<HTMLInputElement>('[role="spinbutton"]'), "Stop at"),
  );

  act(() => {
    stopAt.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp", bubbles: true }));
  });
  expect(stopAt.value).toBe("90");

  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(stopAt, "63");
    stopAt.dispatchEvent(new Event("input", { bubbles: true }));
  });
  act(() => {
    stopAt.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
  });
  act(() => stopAt.form?.requestSubmit());

  await vi.waitFor(() =>
    expect(sent).toContainEqual({
      kind: ACT_KIND.SUBSCRIPTION_STOP_AT,
      payload: { subscriptionId: "codex-plan", stopAtPercent: 63, workspaceId: SHOWN_WORKSPACE },
    }),
  );
});

test.each([
  {
    what: "a plan",
    name: "Codex plan",
    kind: PROVIDER_KEY_KIND.CHATGPT_OAUTH,
    rows: (row: PausedRow) => ({
      keys: [],
      subscriptions: [{ ...row, kind: PROVIDER_KEY_KIND.CHATGPT_OAUTH, usageHeardAt: 1 }],
    }),
  },
  {
    what: "an API key",
    name: "Builds",
    kind: PROVIDER_KEY_KIND.API_KEY,
    rows: (row: PausedRow) => ({ keys: [{ ...row, label: "Builds" }] }),
  },
])(
  "$what pauses and resumes from its switch and keeps its reconnect or replace button",
  async ({ name, kind, rows }) => {
    const row: PausedRow = {
      provider: PROVIDER_KEY_PROVIDER.OPENAI,
      id: "credential",
      position: 0,
      hint: "…1234",
      addedAt: 1,
      status: PROVIDER_KEY_STATUS.INVALID,
      statusAt: 1,
    };

    const state = (forAgents?: boolean) => ({
      account: signedInAs(ACCOUNT).account,
      [LIVE_READ.PROVIDER_KEYS]: {
        [ACCOUNT.id]: inShown({
          rows: rows(forAgents === undefined ? row : { ...row, forAgents }),
        }),
      },
    });

    const sent: AnyAct[] = [];
    let failing = false;
    let landing = true;

    fakeActs({
      act: (request: AnyAct): Promise<FakeActAnswer> => {
        if (request.kind !== ACT_KIND.PROVIDER_KEY_FOR_AGENTS)
          return Promise.resolve({ status: FAKE_ANSWER.DONE, value: undefined });

        sent.push(request);

        if (failing)
          return Promise.resolve({ status: FAKE_ANSWER.DONE, value: { failure: "unanswered" } });

        const { forAgents } = request.payload;

        if (landing) writeExperiments({}, state(forAgents));

        return Promise.resolve({ status: FAKE_ANSWER.DONE, value: rows({ ...row, forAgents }) });
      },
    });
    handState({}, state());

    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    roots.push(root);
    act(() =>
      root.render(
        withQueryClient(inShownWorkspace(createElement(AgentAuthSection, { signedIn: true }))),
      ),
    );

    const toggle = await vi.waitFor(() =>
      requireElement(
        container.querySelector<HTMLElement>(`[role="switch"][aria-label="Use ${name}"]`),
        `the switch of ${name}`,
      ),
    );

    const fixes = () =>
      [...container.querySelectorAll("button")].filter((each) =>
        ["Reconnect", "Replace key"].includes(each.textContent ?? ""),
      ).length;

    const turned = (forAgents: boolean) => ({
      kind: ACT_KIND.PROVIDER_KEY_FOR_AGENTS,
      payload: {
        provider: PROVIDER_KEY_PROVIDER.OPENAI,
        kind,
        subscriptionId: "credential",
        forAgents,
        workspaceId: SHOWN_WORKSPACE,
      },
    });

    expect(toggle.getAttribute("aria-checked")).toBe("true");
    expect(fixes()).toBe(1);

    await act(async () => toggle.click());
    await vi.waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("false"));
    expect(fixes()).toBe(1);

    await act(async () => toggle.click());
    await vi.waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("true"));
    expect(sent).toEqual([turned(false), turned(true)]);

    landing = false;
    await act(async () => toggle.click());
    await vi.waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("false"));
    await act(async () => toggle.click());
    expect(sent.slice(2)).toEqual([turned(false), turned(true)]);
    await vi.waitFor(() => expect(toggle.getAttribute("aria-checked")).toBe("true"));

    failing = true;
    await act(async () => toggle.click());
    await vi.waitFor(() =>
      expect(container.textContent).toContain("Couldn't pause or resume it. Try again."),
    );
  },
);

test("a Gemini plan refreshes its usage from its menu and offers no usage cap", async () => {
  const plan = {
    provider: PROVIDER_KEY_PROVIDER.GOOGLE,
    kind: PROVIDER_KEY_KIND.GEMINI_PLAN,
    id: "gemini-plan",
    position: 0,
    hint: "Google AI",
    addedAt: 1,
    status: PROVIDER_KEY_STATUS.VERIFIED,
    statusAt: 1,
    usageHeardAt: 1,
  };

  cleanups.push(forgetToasts);

  const refreshed = { keys: [], subscriptions: [{ ...plan, usageHeardAt: 2 }] };
  const sent: AnyAct[] = [];
  fakeActs({
    act: (request: AnyAct): Promise<FakeActAnswer> => {
      sent.push(request);

      return Promise.resolve({ status: FAKE_ANSWER.DONE, value: refreshed });
    },
  });
  handState(
    {},
    {
      account: signedInAs(ACCOUNT).account,
      [LIVE_READ.PROVIDER_KEYS]: {
        [ACCOUNT.id]: inShown({
          rows: {
            keys: [],
            subscriptions: [plan],
          },
        }),
      },
    },
  );

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() =>
    root.render(
      withQueryClient(inShownWorkspace(createElement(AgentAuthSection, { signedIn: true }))),
    ),
  );

  const more = await vi.waitFor(() =>
    requireElement(
      container.querySelector<HTMLButtonElement>('button[aria-label$=" actions"]'),
      "the Gemini plan's menu",
    ),
  );

  act(() => more.click());

  const items = () => [...document.querySelectorAll<HTMLElement>("[role=menuitem]")];

  const refresh = await vi.waitFor(() =>
    requireElement(
      items().find((each) => each.textContent === "Refresh usage"),
      "Refresh usage",
    ),
  );

  expect(items().map((each) => each.textContent)).not.toContain("Usage cap…");
  act(() => refresh.click());

  await vi.waitFor(() =>
    expect(sent).toContainEqual({
      kind: ACT_KIND.PROVIDER_KEYS_REFRESH_USAGE,
      payload: { subscriptionId: "gemini-plan", workspaceId: SHOWN_WORKSPACE },
    }),
  );
});

test.each([
  { place: "Settings", section: createElement(AgentAuthSection, { signedIn: true }) },
  { place: "onboarding", section: createElement(AgentConnectSection) },
])(
  "an expired Gemini plan in $place drops its expired line while it signs in again, and shows it once canceled",
  async ({ section }) => {
    const plan = {
      provider: PROVIDER_KEY_PROVIDER.GOOGLE,
      kind: PROVIDER_KEY_KIND.GEMINI_PLAN,
      id: "gemini-plan",
      position: 0,
      hint: "Google AI",
      addedAt: 1,
      status: PROVIDER_KEY_STATUS.INVALID,
      statusAt: 1,
    };

    const login = { loginId: "login-1", intervalSeconds: 3, expiresAt: Date.now() + 600_000 };
    fakeActs({
      act: ({ kind }: AnyAct): Promise<FakeActAnswer> => {
        switch (kind) {
          case ACT_KIND.GEMINI_PLAN_START:
            return Promise.resolve({
              status: FAKE_ANSWER.DONE,
              value: { ...login, loginUrl: "https://accounts.google.com/o/oauth2/auth?state=abc" },
            });
          case ACT_KIND.GEMINI_PLAN_CODE:
            return Promise.resolve({
              status: FAKE_ANSWER.DONE,
              value: { outcome: GEMINI_PLAN_LOGIN.SIGNING_IN },
            });
          case ACT_KIND.GEMINI_PLAN_WAIT:
            return new Promise(() => {});
          default:
            return Promise.resolve({ status: FAKE_ANSWER.UNKNOWN_ACT });
        }
      },
    });
    handState(
      {},
      {
        account: signedInAs(ACCOUNT).account,
        [LIVE_READ.PROVIDER_KEYS]: {
          [ACCOUNT.id]: inShown({ rows: { keys: [], subscriptions: [plan] } }),
        },
      },
    );

    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    roots.push(root);
    act(() => root.render(withQueryClient(inShownWorkspace(section))));

    const press = async (words: string) => {
      const button = await vi.waitFor(() =>
        requireElement(
          [...container.querySelectorAll("button")].find((each) => each.textContent === words),
          words,
        ),
      );

      act(() => button.click());
    };

    await vi.waitFor(() => expect(container.textContent).toContain("Sign-in expired"));
    await press("Reconnect");

    const code = await act(() =>
      vi.waitFor(() =>
        requireElement(container.querySelector<HTMLInputElement>("form input"), "the code field"),
      ),
    );

    expect(container.textContent).not.toContain("Sign-in expired");
    act(() => typeInto(code, "4/code"));
    act(() => code.form?.requestSubmit());

    await act(() =>
      vi.waitFor(() => expect(container.textContent).toContain("Waiting for Gemini to sign in")),
    );
    expect(container.textContent).not.toContain("Sign-in expired");

    await press("Cancel");
    expect(container.textContent).toContain("Sign-in expired");
    expect(container.textContent).not.toContain("Waiting for Gemini to sign in");
  },
);

test("choosing Disconnect again after canceling removes the credential chosen last", async () => {
  const sent: AnyAct[] = [];

  const plan = (id: string, position: number, label: string) => ({
    provider: PROVIDER_KEY_PROVIDER.OPENAI,
    kind: PROVIDER_KEY_KIND.CHATGPT_OAUTH,
    id,
    position,
    label,
    hint: `${id}@example.com`,
    addedAt: 1,
    status: PROVIDER_KEY_STATUS.VERIFIED,
    statusAt: 1,
  });

  const container = drawConnect(sent, {
    keys: [],
    subscriptions: [plan("first-plan", 0, "First"), plan("second-plan", 1, "Second")],
  });

  const disconnect = async (name: string): Promise<HTMLElement> => {
    const door = await vi.waitFor(() =>
      requireElement(
        container.querySelector<HTMLButtonElement>('button[aria-label="Codex actions"]'),
        "the Codex menu",
      ),
    );

    await chooseFrom(door, "Disconnect", name);

    return vi.waitFor(() =>
      requireElement(document.querySelector<HTMLElement>('[role="alertdialog"]'), "the question"),
    );
  };

  const press = (dialog: HTMLElement, label: string) =>
    act(() =>
      requireElement(
        [...dialog.querySelectorAll("button")].find((each) => each.textContent === label),
        label,
      ).click(),
    );

  for (const name of ["First", "First"]) {
    press(await disconnect(name), "Cancel");
    await vi.waitFor(() => expect(document.querySelector('[role="alertdialog"]')).toBeNull());
  }

  press(await disconnect("Second"), "Disconnect Codex plan");

  await vi.waitFor(() =>
    expect(
      sent.flatMap((each) => (each.kind === ACT_KIND.PROVIDER_KEYS_REMOVE ? [each.payload] : [])),
    ).toEqual([expect.objectContaining({ subscriptionId: "second-plan" })]),
  );
});

test("a connected provider in Settings keeps its usage in view and holds other workspaces' connections in its Add menu", async () => {
  const { ANTHROPIC } = PROVIDER_KEY_PROVIDER;
  const now = Date.now();

  handState(
    {},
    {
      account: signedInAs(ACCOUNT).account,
      [LIVE_READ.PROVIDER_KEYS]: {
        [ACCOUNT.id]: inShown({
          rows: {
            keys: [],
            subscriptions: [
              {
                provider: ANTHROPIC,
                kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
                id: "team-plan",
                position: 0,
                label: "Team",
                hint: "",
                addedAt: 1,
                status: PROVIDER_KEY_STATUS.VERIFIED,
                statusAt: 1,
                usageWindows: [{ usedPercent: 38, windowMins: 300, resetsAt: now + 3_600_000 }],
                usageHeardAt: now,
              },
            ],
            availableConnections: [
              ...availableConnections,
              { ...availableConnections[0], id: "spare", provider: ANTHROPIC, label: "Spare" },
            ],
          },
        }),
      },
    },
  );

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() =>
    root.render(
      withQueryClient(inShownWorkspace(createElement(AgentAuthSection, { signedIn: true }))),
    ),
  );

  await vi.waitFor(() => expect(container.textContent).toContain("38%"));
  expect(container.textContent).not.toContain("Spare");

  await chooseAdd(container, "Claude");
  await vi.waitFor(() =>
    expect(
      [...document.querySelectorAll("[role=menuitem]")].map((item) => item.textContent),
    ).toEqual(["Claude plan", "API key", "Custom endpoint", "SpareP"]),
  );
  expect(
    [
      ...document.querySelectorAll(
        '[role=group][aria-label="From other workspaces"] [role=menuitem]',
      ),
    ].map((item) => item.textContent),
  ).toEqual(["SpareP"]);
  expect(document.querySelector('[role=menuitem][aria-label="Spare, Personal"]')).not.toBeNull();
});

test("a plan whose usage was never read holds its place with a skeleton until the read is heard or ends without one", async () => {
  const plan = (id: string, position: number) => ({
    provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
    kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
    id,
    position,
    label: id,
    hint: "",
    addedAt: 1,
    status: PROVIDER_KEY_STATUS.UNVERIFIED,
    statusAt: 1,
  });

  const heard = plan("Heard", 0);
  const failed = plan("Failed", 1);

  const down = { ...plan("Down", 2), status: PROVIDER_KEY_STATUS.INVALID };

  const limited = {
    ...plan("Limited", 3),
    status: PROVIDER_KEY_STATUS.LIMIT_REACHED,
    limitResetsAt: Date.now() + 3_600_000,
  };

  const reads = new Map([
    [heard.id, Promise.withResolvers<FakeActAnswer>()],
    [failed.id, Promise.withResolvers<FakeActAnswer>()],
    [limited.id, Promise.withResolvers<FakeActAnswer>()],
  ]);

  const asked: string[] = [];

  fakeActs({
    act: (request: AnyAct): Promise<FakeActAnswer> => {
      if (request.kind !== ACT_KIND.PROVIDER_KEYS_REFRESH_USAGE)
        return Promise.resolve({ status: FAKE_ANSWER.DONE, value: undefined });

      const { subscriptionId } = request.payload;
      asked.push(subscriptionId);

      return (
        reads.get(subscriptionId)?.promise ??
        Promise.reject(new Error(`Unexpected usage read of ${subscriptionId}`))
      );
    },
  });

  const state = (subscriptions: NonNullable<ProviderKeysAnswer["subscriptions"]>) => ({
    account: signedInAs(ACCOUNT).account,
    [LIVE_READ.PROVIDER_KEYS]: {
      [ACCOUNT.id]: inShown({ rows: { keys: [], subscriptions } }),
    },
  });

  handState({}, state([heard, failed, down, limited]));

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() =>
    root.render(
      withQueryClient(inShownWorkspace(createElement(AgentAuthSection, { signedIn: true }))),
    ),
  );

  const pending = () => container.querySelectorAll('[aria-busy="true"]');

  await vi.waitFor(() => expect(pending()).toHaveLength(3));
  expect(asked.toSorted()).toEqual([failed.id, heard.id, limited.id]);
  expect(container.textContent).toContain("At its limit, back at");

  await act(async () => reads.get(limited.id)?.reject(new Error("unread")));
  await vi.waitFor(() => expect(pending()).toHaveLength(2));
  expect(container.textContent).toContain("At its limit, back at");
  expect(container.querySelectorAll('[role="progressbar"]')).toHaveLength(0);

  await act(async () => reads.get(failed.id)?.reject(new Error("unread")));
  await vi.waitFor(() => expect(pending()).toHaveLength(1));

  const answer = {
    keys: [],
    subscriptions: [
      { ...heard, usageWindows: [{ usedPercent: 38, windowMins: 300 }], usageHeardAt: Date.now() },
      failed,
      down,
      limited,
    ],
  };

  await act(async () => {
    writeExperiments({}, state(answer.subscriptions));
    reads.get(heard.id)?.resolve({ status: FAKE_ANSWER.DONE, value: answer });
  });
  await vi.waitFor(() => expect(container.textContent).toContain("38%"));
  expect(pending()).toHaveLength(0);
  expect(asked).toHaveLength(3);
});

test("a refused key removal closes the question and shows its toast", async () => {
  const removal = Promise.withResolvers<FakeActAnswer>();
  const sent: AnyAct[] = [];
  fakeActs({
    act: (request: AnyAct): Promise<FakeActAnswer> => {
      sent.push(request);

      return request.kind === ACT_KIND.PROVIDER_KEYS_REMOVE
        ? removal.promise
        : Promise.resolve({ status: FAKE_ANSWER.DONE, value: undefined });
    },
  });
  handState(
    {},
    {
      account: signedInAs(ACCOUNT).account,
      [LIVE_READ.PROVIDER_KEYS]: {
        [ACCOUNT.id]: inShown({
          rows: {
            keys: [
              {
                provider: PROVIDER_KEY_PROVIDER.CURSOR,
                id: "spare-key",
                label: "Spare",
                hint: "mnop",
                addedAt: 1,
                status: PROVIDER_KEY_STATUS.VERIFIED,
                statusAt: 1,
              },
            ],
          },
        }),
      },
    },
  );

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() =>
    root.render(
      withQueryClient(
        inShownWorkspace(
          createElement(
            Fragment,
            null,
            createElement(AgentAuthSection, { signedIn: true }),
            createElement(ToastHost),
          ),
        ),
      ),
    ),
  );

  const menu = await vi.waitFor(() =>
    requireElement(
      container.querySelector<HTMLButtonElement>('button[aria-label="Spare actions"]'),
      "the key's menu",
    ),
  );

  await chooseFrom(menu, "Delete key");

  const confirm = await vi.waitFor(() =>
    requireElement(
      [...document.querySelectorAll<HTMLButtonElement>('[role="alertdialog"] button')].find(
        (each) => each.textContent === "Delete key",
      ),
      "Delete key",
    ),
  );

  act(() => confirm.click());

  await vi.waitFor(() => expect(document.querySelector('[role="alertdialog"]')).toBeNull());
  await vi.waitFor(() =>
    expect(sent.filter((each) => each.kind === ACT_KIND.PROVIDER_KEYS_REMOVE)).toEqual([
      expect.objectContaining({
        payload: expect.objectContaining({ subscriptionId: "spare-key" }),
      }),
    ]),
  );
  expect(standingToastWords()).toEqual([]);

  await act(async () => removal.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not now." }));

  await vi.waitFor(() =>
    expect(standingToastWords()).toEqual(["Couldn't delete the key. Try again."]),
  );
});

test.each([
  { status: PROVIDER_KEY_STATUS.VERIFIED, manual: false, complete: true },
  { status: PROVIDER_KEY_STATUS.VERIFIED, manual: true, complete: true },
  { status: PROVIDER_KEY_STATUS.LIMIT_REACHED, manual: true, complete: true },
  { status: PROVIDER_KEY_STATUS.VERIFIED, manual: false, complete: false },
])(
  "Add copies only the selected connection and keeps Step 2 open ($status, manual=$manual, complete=$complete)",
  async ({ status, manual, complete }) => {
    const sent: AnyAct[] = [];
    let refused = false;
    cleanups.push(
      divertDangerToasts(() => {
        refused = true;
      }),
    );

    const { ANTHROPIC, OPENAI } = PROVIDER_KEY_PROVIDER;

    const source = { workspaceId: "ws-personal", workspaceName: "Personal" };
    const second = { workspaceId: "ws-stage", workspaceName: "Stage" };

    const plan = {
      id: "engineering",
      provider: ANTHROPIC,
      kind: PROVIDER_KEY_KIND.CLAUDE_SETUP_TOKEN,
      label: "Engineering",
      addedAt: 1,
      hint: "",
      sources: [source, second],
    } as const;

    const key = {
      id: "builds",
      provider: OPENAI,
      kind: PROVIDER_KEY_KIND.API_KEY,
      addedAt: 2,
      label: "Builds",
      hint: "…1234",
      sources: [second],
    } as const;

    const googlePlan = {
      id: "personal-google",
      provider: PROVIDER_KEY_PROVIDER.GOOGLE,
      kind: PROVIDER_KEY_KIND.GEMINI_PLAN,
      addedAt: 3,
      email: "alice@example.com",
      hint: "",
      sources: [source],
    } as const;

    const availableConnections = [plan, key, googlePlan];

    const keys = manual
      ? [{ provider: ANTHROPIC, hint: "…", addedAt: 1, status, statusAt: 1 }]
      : [];

    const state = (rows: ProviderKeysAnswer) => ({
      account: signedInAs(ACCOUNT).account,
      [LIVE_READ.PROVIDER_KEYS]: { [ACCOUNT.id]: inShown({ rows }) },
    });

    fakeActs({
      act: (request: AnyAct): Promise<FakeActAnswer> => {
        sent.push(request);

        if (request.kind === ACT_KIND.WORKSPACE_CREATE)
          return Promise.resolve({ status: FAKE_ANSWER.DONE, value: { id: SHOWN_WORKSPACE } });

        if (request.kind === ACT_KIND.PROVIDER_KEYS_SAVE) {
          const copied = {
            keys,
            subscriptions: complete
              ? [{ ...plan, status, statusAt: 1, position: 1, forAgents: true }]
              : [],
            availableConnections: [key, googlePlan],
            connectedFromSource: complete ? [ANTHROPIC] : [],
          };

          writeExperiments({}, state(copied));

          return Promise.resolve({ status: FAKE_ANSWER.DONE, value: copied });
        }

        return Promise.resolve({ status: FAKE_ANSWER.DONE, value: undefined });
      },
    });
    handState({}, state({ keys: [], availableConnections }));
    const onClose = vi.fn();
    const container = document.createElement("div");
    document.body.append(container);
    const root = createRoot(container);
    roots.push(root);
    act(() =>
      root.render(
        withQueryClient(createElement(NewWorkspaceSteps, { tasks: tasksControl(), onClose })),
      ),
    );

    const button = (label: string) =>
      requireElement(
        [...container.querySelectorAll<HTMLButtonElement>("button")].find(
          (each) => each.textContent === label,
        ),
        label,
      );

    act(() =>
      typeInto(
        requireElement(
          container.querySelector<HTMLInputElement>('input:not([type="file"])'),
          "Workspace name",
        ),
        "Acme",
      ),
    );
    await act(async () => button("Create").click());
    await vi.waitFor(() =>
      expect(container.textContent).toMatch(
        /Claude.*Engineering.*Codex.*Builds.*…1234.*Gemini.*alice@example\.com.*Grok Build/,
      ),
    );
    expect(button("Skip").disabled).toBe(false);
    expect(container.textContent).not.toContain("Connect another agent");

    await chooseAdd(container, "Claude");

    const item = await vi.waitFor(() =>
      requireElement(document.querySelector<HTMLElement>('[role="menuitem"]'), "Add menu item"),
    );

    act(() => {
      item.dispatchEvent(
        new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true }),
      );
    });
    await vi.waitFor(() => expect(document.querySelector('[role="menuitem"]')).toBeNull());
    expect(onClose).not.toHaveBeenCalled();

    const cursor = requireElement(
      container.querySelector<HTMLButtonElement>('button[aria-label="Add to Grok Build"]'),
      "Add to Grok Build",
    );

    act(() => cursor.click());
    expect(container.querySelector('input[type="password"]')).not.toBeNull();

    if (!manual) act(() => button("Cancel").click());

    if (manual) {
      act(() => writeExperiments({}, state({ keys, availableConnections })));
      await vi.waitFor(() => expect(button("Continue").disabled).toBe(false));
    }

    const addPlan = () =>
      container.querySelectorAll<HTMLButtonElement>(
        'button[aria-label="Add Engineering from Personal, Stage"]',
      );

    expect(addPlan()).toHaveLength(1);
    await act(async () => requireElement(addPlan().item(0), "Add shared plan").click());
    await vi.waitFor(() =>
      expect(sent).toContainEqual({
        kind: ACT_KIND.PROVIDER_KEYS_SAVE,
        payload: {
          sourceWorkspaceId: source.workspaceId,
          workspaceId: SHOWN_WORKSPACE,
          providers: [ANTHROPIC],
          sourceCredentialId: plan.id,
        },
      }),
    );
    expect(refused).toBe(!complete);
    expect(container.textContent).toContain(SETUP_WORDS.AGENT);
    expect(addPlan()).toHaveLength(0);
    expect(container.querySelector('[aria-label="Add Builds from Stage"]')).not.toBeNull();

    if (manual) {
      expect(container.querySelector('input[type="password"]')).not.toBeNull();
      act(() => button("Cancel").click());
    }

    expect(container.querySelector('[aria-label="Add to Grok Build"]')).not.toBeNull();
    expect(button(complete ? "Continue" : "Skip").disabled).toBe(false);
  },
);

const sharedWorkspace = (id: string): Workspace => ({
  id,
  slug: id,
  name: id,
  role: WORKSPACE_ROLE.ADMIN,
  github: null,
});

test("a workspace key being typed is dropped when Settings moves to another workspace", async () => {
  const other = "workspace-other";
  const read = { rows: { keys: [] } };
  handState(
    {},
    {
      account: signedInAs(ACCOUNT).account,
      tasks: {
        ...IDLE_TASKS_VIEW,
        workspaces: [sharedWorkspace(SHOWN_WORKSPACE), sharedWorkspace(other)],
      },
      [LIVE_READ.PROVIDER_KEYS]: { [ACCOUNT.id]: { [SHOWN_WORKSPACE]: read, [other]: read } },
    },
  );

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);

  const draw = (value: string) =>
    act(() =>
      root.render(
        withQueryClient(
          createElement(
            PreferencesWorkspaceProvider,
            { value },
            createElement(WorkspaceApiKeysSection, { signedIn: true }),
          ),
        ),
      ),
    );

  draw(SHOWN_WORKSPACE);

  const add = await vi.waitFor(() =>
    requireElement(
      [...container.querySelectorAll("button")].find((each) => each.textContent === "Add API key"),
      "the Add API key press",
    ),
  );

  await chooseFrom(add, "Claude");

  const field = requireElement(
    container.querySelector<HTMLInputElement>('input[type="password"]'),
    "the key field",
  );

  act(() => typeInto(field, SYNTHETIC_ANTHROPIC_API_KEY));
  draw(other);

  expect(container.querySelector('input[type="password"]')).toBeNull();
  expect(container.textContent).toContain("API keys");
});

test("replacing a workspace key starts over when another admin replaces it first", async () => {
  const hand = (give: typeof handState, addedAt: number, baseUrl: string) =>
    give(
      {},
      {
        account: signedInAs(ACCOUNT).account,
        tasks: { ...IDLE_TASKS_VIEW, workspaces: [sharedWorkspace(SHOWN_WORKSPACE)] },
        [LIVE_READ.PROVIDER_KEYS]: {
          [ACCOUNT.id]: inShown({
            rows: {
              keys: [],
              workspaceKeys: [
                {
                  id: "shared-key",
                  provider: PROVIDER_KEY_PROVIDER.ANTHROPIC,
                  hint: "…1234",
                  addedAt,
                  status: PROVIDER_KEY_STATUS.INVALID,
                  statusAt: addedAt,
                  baseUrl,
                },
              ],
            },
          }),
        },
      },
    );

  hand(handState, 1, "https://one.example.com");

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() =>
    root.render(
      withQueryClient(inShownWorkspace(createElement(WorkspaceApiKeysSection, { signedIn: true }))),
    ),
  );

  const replace = await vi.waitFor(() =>
    requireElement(
      [...container.querySelectorAll("button")].find((each) => each.textContent === "Replace key"),
      "the Replace key press",
    ),
  );

  act(() => replace.click());

  const typed = () => [
    container.querySelector<HTMLInputElement>('input[type="url"]')?.value,
    container.querySelector<HTMLInputElement>('input[type="password"]')?.value,
  ];

  const field = requireElement(
    container.querySelector<HTMLInputElement>('input[type="password"]'),
    "the key field",
  );

  act(() => typeInto(field, "gateway-token"));
  expect(typed()).toEqual(["https://one.example.com", "gateway-token"]);

  act(() => hand(writeExperiments, 2, "https://two.example.com"));
  await vi.waitFor(() => expect(typed()).toEqual(["https://two.example.com", ""]));
});

function drawWorkspaceKeys(
  workspace: Partial<Workspace>,
  providers: readonly (typeof PROVIDER_KEY_PROVIDER)[keyof typeof PROVIDER_KEY_PROVIDER][] = [],
): HTMLElement {
  const workspaceKeys = providers.map((provider) => ({
    id: `shared-${provider}`,
    provider,
    hint: "…1234",
    addedAt: 1,
    status: PROVIDER_KEY_STATUS.VERIFIED,
    statusAt: 1,
  }));

  handState(
    {},
    {
      account: signedInAs(ACCOUNT).account,
      tasks: {
        ...IDLE_TASKS_VIEW,
        workspaces: [{ ...sharedWorkspace(SHOWN_WORKSPACE), name: "Acme", ...workspace }],
      },
      [LIVE_READ.PROVIDER_KEYS]: {
        [ACCOUNT.id]: inShown({ rows: { keys: [], workspaceKeys } }),
      },
    },
  );

  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  roots.push(root);
  act(() =>
    root.render(
      withQueryClient(inShownWorkspace(createElement(WorkspaceApiKeysSection, { signedIn: true }))),
    ),
  );

  return container;
}

const addKeyPress = (container: HTMLElement) =>
  [...container.querySelectorAll("button")].find((each) => each.textContent === "Add API key");

test("a team workspace with no keys draws one row, and Add API key opens the provider picked", async () => {
  const container = drawWorkspaceKeys({});

  await vi.waitFor(() => expect(container.textContent).toContain("No keys yet"));
  expect(container.textContent).toContain(
    "Shared with everyone in Acme. Fallback for coding agents, and used by managers switched to workspace keys.",
  );
  expect(container.textContent).not.toMatch(/Claude|Codex|Gemini|Grok Build/);

  await chooseFrom(requireElement(addKeyPress(container), "Add API key"), "Gemini");

  expect(container.textContent).toContain("Gemini");
  expect(container.textContent).not.toContain("No keys yet");
  expect(container.querySelector('input[type="password"]')).not.toBeNull();
});

test("a member sees that a team workspace has no keys, and no way to add one", async () => {
  const container = drawWorkspaceKeys({ role: WORKSPACE_ROLE.MEMBER });

  await vi.waitFor(() => expect(container.textContent).toContain("No keys yet"));
  expect(addKeyPress(container)).toBeUndefined();
});

test("a keyed team workspace draws only its keys, and Add API key offers the other providers", async () => {
  const container = drawWorkspaceKeys({}, [PROVIDER_KEY_PROVIDER.ANTHROPIC]);

  await vi.waitFor(() => expect(container.textContent).toContain("Claude"));
  expect(container.textContent).not.toMatch(/Codex|Gemini|Grok Build|No keys yet/);

  act(() => requireElement(addKeyPress(container), "Add API key").click());
  await vi.waitFor(() =>
    expect(
      [...document.querySelectorAll("[role=menuitem]")].map((each) => each.textContent).toSorted(),
    ).toEqual(["Codex", "Gemini", "Grok Build"]),
  );
});

test("a personal workspace hides workspace keys until it holds one", async () => {
  expect(drawWorkspaceKeys({ personal: true }).textContent).toBe("");

  const keyed = drawWorkspaceKeys({ personal: true }, [PROVIDER_KEY_PROVIDER.ANTHROPIC]);

  await vi.waitFor(() => expect(keyed.textContent).toContain("API keys"));
});

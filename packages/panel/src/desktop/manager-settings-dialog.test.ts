// @vitest-environment jsdom

import assert from "node:assert/strict";
import { AGENT_PERMISSION_MODE } from "@repo/features/agent-approval-wire";
import {
  AGENT_ENVIRONMENT_FAILURE,
  type AgentEnvironmentAnswerView,
} from "@repo/features/agent-environment-view";
import { AGENT_CALL_FAILURE } from "@repo/features/agent-view";
import {
  AGENT_CREDENTIAL_SOURCE,
  AGENT_KIND,
  AGENT_RUNTIME,
  AGENT_STATUS,
  type AgentPage,
  type AgentSummary,
  MANAGER_ROLE,
} from "@repo/features/agent-wire";
import type { BillingTokensAnswer } from "@repo/features/billing-wire";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import {
  INTEGRATION_PROVIDER,
  INTEGRATION_PROVIDER_LIST,
  INTEGRATION_STATUS,
  type IntegrationProvider,
  type IntegrationStatus,
} from "@repo/features/integration-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import { MANAGER_MEMBER_FAILURE } from "@repo/features/manager-members-view";
import { TASKS_READ } from "@repo/features/tasks-view";
import {
  WORKSPACE_ROLE,
  type Workspace,
  type WorkspaceMember,
} from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { SETTINGS_VIEW } from "@repo/settings/settings-views";
import { KeptPane } from "@repo/ui";
import { REPLAY_PRIVATE } from "@repo/ui/session-replay-marks";
import { MANAGER_BACKGROUND_KIND, MANAGER_PHOTO_REFUSAL } from "@repo/wire/agents";
import type { TiptapEditorHTMLElement } from "@tiptap/core";
import { Effect } from "effect";
import { act, type ComponentProps, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, expect, onTestFinished, test, vi } from "vitest";
import type { AgentActAnswer } from "../act.js";
import { EDITOR_ROOT_SELECTOR } from "../description-editor/contract.js";
import { installFlagClient } from "../feature-flags.js";
import { fixtureFlagClient } from "../feature-flags-fixture.js";
import { OpenSettingsProvider } from "../open-settings.js";
import { RENAME_FAILED } from "../tasks/agent-model.js";
import {
  type AnyAct,
  FAKE_ANSWER,
  type FakeActAnswer,
  fakeActs,
  heldUntilClosed,
} from "../testing/app-bridge.js";
import { handState, signedInAs, stateWith } from "../testing/app-state.js";
import { editorBundleLanded, installEditorLayout } from "../testing/composer.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { agentsControl } from "../testing/tasks-control.js";
import { ToastHost } from "../toast-host.js";
import { ManagerSettingsBody } from "./manager-settings-body.js";
import {
  type ManagerSettingsSubject,
  useManagerSettingsDialog,
} from "./manager-settings-dialog.js";
import type { ManagerSettingsPage } from "./manager-settings-page.js";
import { MANAGER_SETTINGS_SECTION } from "./manager-settings-section.js";
import { prefetchManagerSettings } from "./pages-on-demand.js";

const MANAGER: AgentSummary = {
  id: "5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b",
  taskId: null,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "Release manager",
  createdAt: 1,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
  kind: AGENT_KIND.MANAGER,
};

const ACTS = { archive: undefined, archiving: false, deletion: undefined };

const AGENTS = agentsControl();

beforeAll(async () => {
  installEditorLayout();
  await Promise.all([prefetchManagerSettings(), Effect.runPromise(editorBundleLanded)]);
});

let root: Root | undefined;

let ask: (() => void) | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  ask = undefined;
  document.body.innerHTML = "";
  vi.restoreAllMocks();
});

function Settings({ agent = MANAGER }: { agent?: AgentSummary }) {
  const settings = useManagerSettingsDialog(agent, AGENTS, ACTS, true);
  ask = settings.ask;

  return settings.dialog;
}

function dialogOpen(): boolean {
  return document.querySelector('[role="dialog"]') !== null;
}

test("a kept Manager's settings close when its page is hidden and stay closed when it is shown again", () => {
  fakeActs({ act: () => Promise.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not here." }) });
  root = createRoot(document.body.appendChild(document.createElement("div")));

  const draw = (shown: boolean) =>
    act(() =>
      root?.render(
        withQueryClient(createElement(KeptPane, { shown, children: createElement(Settings) })),
      ),
    );

  draw(true);
  act(() => ask?.());
  assert.equal(dialogOpen(), true);

  draw(false);
  draw(true);
  assert.equal(dialogOpen(), false);
});

const MANAGER_PAGE: AgentPage = {
  ...MANAGER,
  automationId: null,
  workspaceId: "workspace-1",
  repository: null,
  instructions: "Follow the release checklist.",
};

function settingsPage(instructions: string): ManagerSettingsPage {
  return {
    agent: { ...MANAGER_PAGE, instructions },
    kept: false,
    confirmFailed: false,
    failed: false,
    cause: undefined,
    retry: () => undefined,
  };
}

function drawBody(shown: Partial<ComponentProps<typeof ManagerSettingsBody>>): void {
  root ??= createRoot(document.body.appendChild(document.createElement("div")));

  act(() =>
    root?.render(
      withQueryClient(
        createElement(ManagerSettingsBody, {
          agent: MANAGER,
          agents: AGENTS,
          acts: ACTS,
          section: MANAGER_SETTINGS_SECTION.GENERAL,
          onClose: () => undefined,
          page: settingsPage("Follow the release checklist."),
          ...shown,
        }),
      ),
    ),
  );
}

function instructionsField(): TiptapEditorHTMLElement {
  const field = document.querySelector<TiptapEditorHTMLElement>(
    `${EDITOR_ROOT_SELECTOR}[aria-label="Instructions"]`,
  );

  if (field === null) throw new Error("Instructions editor not found");

  return field;
}

function typeInstructions(next: string): void {
  const { editor } = instructionsField();

  if (editor === undefined) throw new Error("Instructions editor is not running");
  act(() => {
    editor.view.dispatch(editor.state.tr.insertText(next, 1, editor.state.doc.content.size - 1));
  });
}

function buttonNamed(name: string): HTMLButtonElement | undefined {
  return [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (button) => button.textContent?.trim() === name,
  );
}

const SAVED_AGENT: AgentActAnswer = { agent: MANAGER };

test("Manager instructions hide Save and Cancel at rest and discard edits on Cancel", () => {
  const onInstructions = vi.fn((): Promise<AgentActAnswer> => Promise.resolve(SAVED_AGENT));
  drawBody({ agents: { ...AGENTS, onInstructions } });

  expect(buttonNamed("Cancel")).toBeUndefined();
  expect(buttonNamed("Save")).toBeUndefined();

  typeInstructions("Follow the release checklist. Double-check CI.");
  expect(buttonNamed("Cancel")).toBeDefined();
  expect(buttonNamed("Save")).toBeDefined();

  act(() => {
    const field = instructionsField();
    field.focus();
    field.blur();
    field.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
  });
  expect(onInstructions).not.toHaveBeenCalled();
  expect(buttonNamed("Save")).toBeDefined();

  act(() => {
    buttonNamed("Cancel")?.click();
  });

  expect(onInstructions).not.toHaveBeenCalled();
  expect(instructionsField().textContent).toBe("Follow the release checklist.");
  expect(buttonNamed("Cancel")).toBeUndefined();
  expect(buttonNamed("Save")).toBeUndefined();
});

function renameField(): HTMLInputElement | null {
  return document.querySelector('input[aria-label="Manager name"]');
}

async function typeName(next: string, key: string): Promise<void> {
  await press("Release manager");
  await type('input[aria-label="Manager name"]', next);
  await act(async () => {
    renameField()?.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  });
}

test("a Manager's name in General renames on Enter and is left alone on Escape", async () => {
  const sent = vi.fn((): Promise<AgentActAnswer> => Promise.resolve(SAVED_AGENT));
  const rename = { ...AGENTS.rename, options: { ...AGENTS.rename.options, mutationFn: sent } };
  drawBody({ agents: { ...AGENTS, rename } });

  await typeName("Ship lead", "Escape");
  expect(renameField()).toBeNull();
  expect(sent).not.toHaveBeenCalled();

  await typeName("Ship lead", "Enter");
  expect(renameField()).toBeNull();
  expect(sent).toHaveBeenCalledOnce();
});

const NAME = 'input[aria-label="Name"]';
const TITLE = 'input[aria-label="Title"]';

function personalNamesOn(): void {
  onTestFinished(installFlagClient(fixtureFlagClient([FEATURE_FLAG.MANAGER_PERSONAL_NAME])));
}

test.each([
  { flag: "off", client: fixtureFlagClient() },
  { flag: "not answered yet", client: undefined },
])("with the personal-name flag $flag, General has no Title row", ({ client }) => {
  if (client !== undefined) onTestFinished(installFlagClient(client));
  drawBody({ agent: { ...MANAGER, personalName: "Robin" } });

  expect(document.querySelector(TITLE)).toBeNull();
  expect(document.body.textContent).not.toContain("Robin");
  expect(buttonNamed("Release manager")).toBeDefined();
});

function fieldAt(selector: string): HTMLInputElement {
  const field = document.querySelector<HTMLInputElement>(selector);

  if (field === null) throw new Error(`${selector} not found`);

  return field;
}

async function keyOn(selector: string, key: string): Promise<void> {
  await act(async () => {
    fieldAt(selector).dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
  });
}

test("a Manager's name heads General, saves trimmed on Enter and clears when emptied, its title in a row", async () => {
  personalNamesOn();
  const sent: unknown[] = [];

  fakeActs({
    act: (request) => {
      if (request.kind !== ACT_KIND.AGENTS_MANAGER_CHANGE) {
        return Promise.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not here." });
      }

      sent.push(request.payload);

      return Promise.resolve({ status: FAKE_ANSWER.DONE, value: SAVED_AGENT });
    },
  });
  drawBody({});
  expect(fieldAt(TITLE).value).toBe("Release manager");

  await press("Add name");
  await type(NAME, "  Robin ");
  await keyOn(NAME, "Enter");
  await vi.waitFor(() => expect(sent).toEqual([{ agentId: MANAGER.id, personalName: "Robin" }]));

  drawBody({ agent: { ...MANAGER, personalName: "Robin" } });
  await press("Robin");
  await type(NAME, "Sam");
  await keyOn(NAME, "Escape");
  expect(buttonNamed("Robin")).toBeDefined();

  await press("Robin");
  await type(NAME, " ");
  await keyOn(NAME, "Enter");
  await vi.waitFor(() => expect(sent).toHaveLength(2));
  expect(sent[1]).toEqual({ agentId: MANAGER.id, personalName: null });
});

test("a name that was not saved says so and keeps what was typed", async () => {
  personalNamesOn();
  fakeActs({ act: () => Promise.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not here." }) });
  drawBody({});

  await press("Add name");
  await type(NAME, "Robin");
  await keyOn(NAME, "Enter");

  await vi.waitFor(() => expect(document.body.textContent).toContain("The name was not saved."));
  expect(fieldAt(NAME).value).toBe("Robin");
});

test("a Manager's title row saves trimmed on Enter and is left alone on Escape or when emptied", async () => {
  personalNamesOn();
  const sent = vi.fn((): Promise<AgentActAnswer> => Promise.resolve(SAVED_AGENT));
  const rename = { ...AGENTS.rename, options: { ...AGENTS.rename.options, mutationFn: sent } };
  drawBody({ agents: { ...AGENTS, rename } });

  await type(TITLE, "Ship lead");
  await keyOn(TITLE, "Escape");
  expect(fieldAt(TITLE).value).toBe("Release manager");

  await type(TITLE, " ");
  await keyOn(TITLE, "Enter");
  expect(fieldAt(TITLE).value).toBe("Release manager");
  expect(sent).not.toHaveBeenCalled();

  await type(TITLE, "  Ship lead ");
  await keyOn(TITLE, "Enter");
  expect(sent).toHaveBeenCalledOnce();
  expect(sent).toHaveBeenCalledWith({ agentId: MANAGER.id, title: "Ship lead" }, expect.anything());
});

test("a title that was not saved says so and keeps what was typed", async () => {
  personalNamesOn();
  const onRefused = vi.fn();
  drawBody({ agents: { ...AGENTS, rename: { ...AGENTS.rename, onRefused } } });

  await type(TITLE, "Ship lead");
  await keyOn(TITLE, "Enter");

  await vi.waitFor(() => expect(document.body.textContent).toContain(RENAME_FAILED));
  expect(fieldAt(TITLE).value).toBe("Ship lead");
  expect(onRefused).toHaveBeenCalledExactlyOnceWith(
    expect.objectContaining({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
    null,
    { subjectId: MANAGER.id, name: "Ship lead" },
  );
});

test("a Manager's face in General opens the face picker, and a pick is saved and closes it", async () => {
  const onFace = vi.fn((): Promise<AgentActAnswer> => Promise.resolve(SAVED_AGENT));
  const face = { character: MANAGER_FACE_CHARACTER.GHOST, color: MANAGER_FACE_COLOR.BLUE };
  drawBody({ agent: { ...MANAGER, face }, agents: { ...AGENTS, onFace } });

  const well = document.querySelector<HTMLElement>('button[aria-label^="Change face"]');
  await act(async () => well?.click());
  expect(well?.getAttribute("aria-expanded")).toBe("true");

  const pressIn = async (selector: string) => {
    const choice = document.querySelector<HTMLElement>(selector);
    expect(choice).toBeTruthy();
    await act(async () => choice?.click());
  };

  await vi.waitFor(() => expect(document.querySelector('button[aria-label="brain"]')).toBeTruthy());
  await pressIn('button[aria-label="brain"]');

  expect(onFace).toHaveBeenCalledExactlyOnceWith(MANAGER.id, {
    ...face,
    emoji: "🧠",
  });
  expect(well?.getAttribute("aria-expanded")).toBe("false");
});

const PHOTO = {
  kind: MANAGER_BACKGROUND_KIND.PHOTO,
  dark: "0197f3a0-0000-7000-8000-00000000000d",
  light: "0197f3a0-0000-7000-8000-00000000000d",
} as const;

const PRESIGNED = { upload: "signed", url: "https://storage.test/original", headers: {} };

function photoActs(
  answers: Partial<Record<AnyAct["kind"], Extract<FakeActAnswer, { value: unknown }>["value"]>>,
): Pick<AnyAct, "kind" | "payload">[] {
  const sent: Pick<AnyAct, "kind" | "payload">[] = [];

  fakeActs({
    act: ({ kind, payload }): Promise<FakeActAnswer> => {
      const value = answers[kind];

      if (value === undefined) {
        return Promise.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not here." });
      }

      sent.push({ kind, payload });

      return Promise.resolve({ status: FAKE_ANSWER.DONE, value });
    },
  });

  return sent;
}

function backgroundsOn(): void {
  onTestFinished(installFlagClient(fixtureFlagClient([FEATURE_FLAG.MANAGER_CHAT_BACKGROUNDS])));
}

function photoTile(label: string): HTMLButtonElement | null {
  return document.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`);
}

async function choosePhoto(file: File): Promise<void> {
  const input = document.querySelector<HTMLInputElement>('input[type="file"]');

  if (input === null) throw new Error("Photo input not found");
  Object.defineProperty(input, "files", { value: [file], configurable: true });
  await act(async () => input.dispatchEvent(new Event("change", { bubbles: true })));
}

test("a manager's background row is drawn only with its flag on", () => {
  drawBody({});
  expect(photoTile("Add photo")).toBeNull();

  act(() => backgroundsOn());
  expect(photoTile("Add photo")).not.toBeNull();
});

test("a chosen photo goes straight to storage and is then kept as the manager's background", async () => {
  backgroundsOn();

  const sent = photoActs({
    [ACT_KIND.AGENTS_ATTACHMENT_UPLOAD]: PRESIGNED,
    [ACT_KIND.AGENTS_MANAGER_CHANGE]: SAVED_AGENT,
  });

  const put = vi.fn(() => Promise.resolve(new Response(null, { status: 200 })));
  vi.stubGlobal("fetch", put);
  onTestFinished(() => void vi.unstubAllGlobals());
  drawBody({});
  const file = new File(["photo"], "beach.jpg", { type: "image/jpeg" });
  await choosePhoto(file);

  await vi.waitFor(() =>
    expect(sent).toEqual([
      {
        kind: ACT_KIND.AGENTS_ATTACHMENT_UPLOAD,
        payload: { agentId: MANAGER.id, mediaType: "image/jpeg", byteCount: 5 },
      },
      {
        kind: ACT_KIND.AGENTS_MANAGER_CHANGE,
        payload: { agentId: MANAGER.id, photo: { upload: "signed", mediaType: "image/jpeg" } },
      },
    ]),
  );
  expect(put).toHaveBeenCalledExactlyOnceWith(PRESIGNED.url, {
    method: "PUT",
    headers: {},
    body: file,
  });
  expect(document.querySelector('[role="alert"]')?.textContent ?? "").toBe("");
});

test.each([
  {
    file: new File(["photo"], "beach.heic"),
    answers: {
      [ACT_KIND.AGENTS_ATTACHMENT_UPLOAD]: {
        failure: AGENT_CALL_FAILURE.PHOTO_REFUSED,
        photoRefusal: MANAGER_PHOTO_REFUSAL.HEIC,
      },
    },
    words: "HEIC and AVIF photos aren't supported. Choose a JPEG, PNG, WebP, or GIF.",
  },
  {
    file: new File(["photo"], "beach.jpg", { type: "image/jpeg" }),
    answers: {
      [ACT_KIND.AGENTS_ATTACHMENT_UPLOAD]: PRESIGNED,
      [ACT_KIND.AGENTS_MANAGER_CHANGE]: {
        failure: AGENT_CALL_FAILURE.PHOTO_REFUSED,
        photoRefusal: MANAGER_PHOTO_REFUSAL.SMALL,
      },
    },
    words: "Choose a photo at least 480 pixels on each side.",
  },
  {
    file: new File(["photo"], "beach.jpg", { type: "image/jpeg" }),
    answers: {},
    words: "The photo was not saved.",
  },
])("a photo that is refused says why: $words", async ({ file, answers, words }) => {
  backgroundsOn();
  photoActs(answers);
  vi.stubGlobal("fetch", () => Promise.resolve(new Response(null, { status: 200 })));
  onTestFinished(() => void vi.unstubAllGlobals());
  drawBody({});
  await choosePhoto(file);

  await vi.waitFor(() => expect(document.body.textContent).toContain(words));
  expect(photoTile("Add photo")?.disabled).toBe(false);
});

test("a manager's photo is previewed from its own route and deleted only once confirmed", async () => {
  backgroundsOn();

  const sent = photoActs({
    [ACT_KIND.AGENTS_PICTURE]: { contentType: "image/webp", base64: "AAAA" },
    [ACT_KIND.AGENTS_MANAGER_CHANGE]: SAVED_AGENT,
  });

  drawBody({ agent: { ...MANAGER, background: PHOTO } });

  await vi.waitFor(() =>
    expect(document.querySelector(".ph-mask img")?.getAttribute("src")).toBe(
      "data:image/webp;base64,AAAA",
    ),
  );
  expect(document.querySelector<HTMLElement>(".ph-mask img")?.style.filter).toBe("");
  expect(document.querySelector(".ph-mask")?.parentElement?.children).toHaveLength(1);
  expect(sent).toEqual([
    {
      kind: ACT_KIND.AGENTS_PICTURE,
      payload: { agentId: MANAGER.id, pictureId: PHOTO.light, background: true },
    },
  ]);

  await act(async () => photoTile("Change photo")?.click());
  await vi.waitFor(() => expect(menuItem("Replace photo")).toBeDefined());
  await act(async () => menuItem("Delete photo")?.click());
  await vi.waitFor(() =>
    expect(document.body.textContent).toContain("Delete this background photo?"),
  );
  expect(sent).toHaveLength(1);

  await press("Delete photo");
  await vi.waitFor(() =>
    expect(sent[1]).toEqual({
      kind: ACT_KIND.AGENTS_MANAGER_CHANGE,
      payload: { agentId: MANAGER.id, background: null },
    }),
  );
});

test("a private Manager's and a Chief of Staff's settings each hold a Slack app", async () => {
  fakeActs({ act: () => Promise.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not here." }) });

  const draw = (agent: ManagerSettingsSubject) =>
    act(async () =>
      drawBody({
        agent,
        page: { ...settingsPage(""), agent: { ...MANAGER_PAGE, isPrivate: true } },
      }),
    );

  await draw(MANAGER);
  await vi.waitFor(() => expect(document.body.textContent).toContain("Slack app"));
  await draw({ ...MANAGER, managerRole: MANAGER_ROLE.CHIEF_OF_STAFF });
  await vi.waitFor(() => expect(document.body.textContent).toContain("Slack app"));
});

test("Manager instructions commit edits on Save, disable while pending, and hide actions on success", async () => {
  let resolveSave: ((answer: AgentActAnswer) => void) | undefined;

  const onInstructions = vi.fn(
    () =>
      new Promise<AgentActAnswer>((resolve) => {
        resolveSave = resolve;
      }),
  );

  drawBody({ agents: { ...AGENTS, onInstructions } });

  typeInstructions("  Verify all tests before merging.  ");
  act(() => {
    buttonNamed("Save")?.click();
  });

  expect(onInstructions).toHaveBeenCalledWith(MANAGER.id, "Verify all tests before merging.");
  expect(buttonNamed("Cancel")?.disabled).toBe(true);
  expect(buttonNamed("Saving")?.disabled).toBe(true);

  await act(async () => {
    resolveSave?.(SAVED_AGENT);
    await Promise.resolve();
  });

  expect(instructionsField().textContent).toBe("Verify all tests before merging.");
  expect(buttonNamed("Cancel")).toBeUndefined();
  expect(buttonNamed("Save")).toBeUndefined();
  expect(buttonNamed("Saving")).toBeUndefined();
});

test("Manager instructions that could not be read say so in General and read again on Try again", () => {
  const retry = vi.fn();
  drawBody({
    page: {
      agent: undefined,
      kept: false,
      confirmFailed: false,
      failed: true,
      cause: undefined,
      retry,
    },
  });

  expect(document.body.textContent).toContain("Couldn't load the instructions.");

  act(() => {
    buttonNamed("Try again")?.click();
  });

  expect(retry).toHaveBeenCalled();
});

const TEAM: Workspace = {
  id: "workspace-1",
  name: "Acme",
  role: WORKSPACE_ROLE.MEMBER,
  github: null,
};

const TOKEN = { name: "BANK_TOKEN", secret: true, createdAt: 1, updatedAt: 1 } as const;

const REFUSAL = "This Manager can't be found. It may be gone.";

function answersFor(
  isPrivate: boolean,
  save: () => AgentEnvironmentAnswerView,
  list: () => AgentEnvironmentAnswerView = () => ({ variables: [] }),
): (request: AnyAct) => Promise<FakeActAnswer> {
  return (request) => {
    if (request.kind === ACT_KIND.AGENTS_PAGE) {
      return Promise.resolve({
        status: FAKE_ANSWER.DONE,
        value: { agent: { ...MANAGER_PAGE, ...(isPrivate ? { isPrivate } : undefined) } },
      });
    }

    if (request.kind === ACT_KIND.AGENTS_ENVIRONMENT) {
      return Promise.resolve({ status: FAKE_ANSWER.DONE, value: list() });
    }

    if (request.kind === ACT_KIND.AGENTS_ENVIRONMENT_SAVE) {
      return Promise.resolve({ status: FAKE_ANSWER.DONE, value: save() });
    }

    return Promise.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not here." });
  };
}

async function openSettings(
  answer: (request: AnyAct) => Promise<FakeActAnswer>,
  workspaces: readonly Workspace[] = [TEAM],
  patch: Parameters<typeof handState>[1] = {},
  agent: AgentSummary = MANAGER,
): Promise<void> {
  fakeActs({ act: answer });
  handState(
    {},
    {
      tasks: { ...stateWith({}, {}).tasks, workspaces, workspacesStatus: TASKS_READ.READY },
      ...patch,
    },
  );
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () =>
    root?.render(
      withQueryClient(
        createElement(Fragment, null, createElement(Settings, { agent }), createElement(ToastHost)),
      ),
    ),
  );
  await act(async () => ask?.());
}

async function press(name: string): Promise<void> {
  await vi.waitFor(() => expect(buttonNamed(name)).toBeDefined());
  await act(async () => buttonNamed(name)?.click());
}

async function type(selector: string, next: string): Promise<void> {
  const field = document.querySelector<HTMLInputElement>(selector);

  if (field === null) throw new Error(`${selector} not found`);
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  await act(async () => {
    setter?.call(field, next);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

test("a public Manager's settings offer Sharing and Connections, a Chief of Staff's neither", async () => {
  const answer = answersFor(false, () => ({ variables: [] }));
  await openSettings(answer);
  expect(buttonNamed("Sharing")).toBeDefined();
  expect(buttonNamed("Connections")).toBeDefined();
  act(() => root?.unmount());

  await openSettings(answer, [TEAM], {}, { ...MANAGER, managerRole: MANAGER_ROLE.CHIEF_OF_STAFF });
  expect(buttonNamed("Automations")).toBeDefined();
  expect(buttonNamed("Sharing")).toBeUndefined();
  expect(buttonNamed("Connections")).toBeUndefined();
  expect(buttonNamed("Cloud environment")).toBeUndefined();
});

test("a private Manager's settings keep a secret whose save is refused in its dialog and list it once it is saved", async () => {
  let refusing = true;

  await openSettings(
    answersFor(
      true,
      () => (refusing ? { failure: AGENT_ENVIRONMENT_FAILURE.NOT_FOUND } : { variables: [TOKEN] }),
      () => ({ variables: refusing ? [] : [TOKEN] }),
    ),
  );
  await press("Cloud environment");
  await press("Add variables");
  await type('input[placeholder="NAME"]', TOKEN.name);
  await type('input[type="password"]', "weak");
  await press("Save");

  await vi.waitFor(() => expect(document.body.textContent).toContain(REFUSAL));
  expect(document.querySelector<HTMLInputElement>('input[type="password"]')?.value).toBe("weak");

  refusing = false;
  await press("Save");
  await vi.waitFor(() => expect(document.body.textContent).not.toContain(REFUSAL));
  await vi.waitFor(() => expect(document.body.textContent).toContain(TOKEN.name));
});

test("a private Manager's variables are listed while its workspace is missing from the workspace list", async () => {
  await openSettings(
    answersFor(
      true,
      () => ({ variables: [TOKEN] }),
      () => ({ variables: [TOKEN] }),
    ),
    [],
  );
  await press("Cloud environment");

  await vi.waitFor(() => expect(document.body.textContent).toContain(TOKEN.name));
});

const READER: WorkspaceMember = {
  userId: "user-ada",
  name: "Ada Reyes",
  email: "ada@example.com",
  role: WORKSPACE_ROLE.MEMBER,
};

const HEIR: WorkspaceMember = {
  userId: "user-grace",
  name: "Grace Lund",
  email: "grace@example.com",
  role: WORKSPACE_ROLE.MEMBER,
};

function rowMenu(): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[aria-label="${READER.name} actions"]`);
}

test("a member leaving a private Manager is asked before anything is sent", async () => {
  const removed: string[] = [];
  const shared = answersFor(true, () => ({ variables: [] }));

  const answer = (request: AnyAct): Promise<FakeActAnswer> => {
    if (request.kind === ACT_KIND.AGENTS_MEMBERS) {
      return Promise.resolve({
        status: FAKE_ANSWER.DONE,
        value: {
          agentId: MANAGER.id,
          members: [
            { userId: HEIR.userId, owner: true },
            { userId: READER.userId, owner: false },
          ],
          taskCount: 0,
        },
      });
    }

    if (request.kind === ACT_KIND.AGENTS_REMOVE_MEMBER) {
      removed.push(request.payload.userId);

      return Promise.resolve({
        status: FAKE_ANSWER.DONE,
        value: { agentId: MANAGER.id, members: [], taskCount: 0 },
      });
    }

    return shared(request);
  };

  await openSettings(answer, [TEAM], {
    account: signedInAs({ id: READER.userId, email: READER.email, name: READER.name }).account,
    [LIVE_READ.WORKSPACE_MEMBERS]: { [TEAM.id]: { rows: { members: [READER, HEIR] } } },
  });
  await press("Sharing");
  await vi.waitFor(() => expect(rowMenu()).not.toBeNull());
  await act(async () => rowMenu()?.click());
  await act(async () => menuItem("Remove access")?.click());

  await vi.waitFor(() => expect(document.body.textContent).toContain(`Leave ${MANAGER.title}?`));
  expect(removed).toEqual([]);
});

test("a Manager's owner has no actions beside their own name", async () => {
  const shared = answersFor(true, () => ({ variables: [] }));

  await openSettings(
    (request) =>
      request.kind === ACT_KIND.AGENTS_MEMBERS
        ? Promise.resolve({
            status: FAKE_ANSWER.DONE,
            value: {
              agentId: MANAGER.id,
              members: [
                { userId: READER.userId, owner: true },
                { userId: HEIR.userId, owner: false },
              ],
              taskCount: 0,
            },
          })
        : shared(request),
    [TEAM],
    {
      account: signedInAs({ id: READER.userId, email: READER.email, name: READER.name }).account,
      [LIVE_READ.WORKSPACE_MEMBERS]: { [TEAM.id]: { rows: { members: [READER, HEIR] } } },
    },
  );
  await press("Sharing");

  await vi.waitFor(() => expect(document.body.textContent).toContain(HEIR.email));
  expect(document.querySelector(`[aria-label="${HEIR.name} actions"]`)).not.toBeNull();
  expect(rowMenu()).toBeNull();
});

test("a Manager's Sharing says so when whether its agents may use the reader's machines can't be read", async () => {
  const shared = answersFor(true, () => ({ variables: [] }));

  await openSettings(async (request) => {
    if (request.kind === ACT_KIND.AGENTS_FOLLOWERS_FOLLOW) {
      return {
        status: FAKE_ANSWER.DONE,
        value: await heldUntilClosed(() => undefined, {
          slice: LIVE_READ.AGENT_FOLLOWERS,
          read: { failed: true },
        }),
      };
    }

    return request.kind === ACT_KIND.AGENTS_MEMBERS
      ? {
          status: FAKE_ANSWER.DONE,
          value: {
            agentId: MANAGER.id,
            members: [{ userId: READER.userId, owner: true }],
            taskCount: 0,
          },
        }
      : shared(request);
  });
  await press("Sharing");

  await vi.waitFor(() =>
    expect(document.body.textContent).toContain(
      "Couldn't load whether agents here may use your machines.",
    ),
  );
});

function menuItem(name: string): HTMLElement | undefined {
  return [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find(
    (item) => item.textContent?.trim() === name,
  );
}

test("removing Everyone makes a Manager private at once, and says why where it is refused", async () => {
  const made: string[] = [];
  const shared = answersFor(false, () => ({ variables: [] }));

  const answer = (request: AnyAct): Promise<FakeActAnswer> => {
    if (request.kind === ACT_KIND.AGENTS_MEMBERS) {
      return Promise.resolve({
        status: FAKE_ANSWER.DONE,
        value: {
          agentId: MANAGER.id,
          members: [{ userId: HEIR.userId, owner: true }],
          taskCount: 0,
        },
      });
    }

    if (request.kind !== ACT_KIND.AGENTS_MAKE_PRIVATE) return shared(request);
    made.push(request.payload.agentId);

    return Promise.resolve({
      status: FAKE_ANSWER.DONE,
      value: { failure: MANAGER_MEMBER_FAILURE.NOT_PERMITTED },
    });
  };

  await openSettings(answer, [TEAM], {
    account: signedInAs({ id: READER.userId, email: READER.email, name: READER.name }).account,
    [LIVE_READ.WORKSPACE_MEMBERS]: { [TEAM.id]: { rows: { members: [READER, HEIR] } } },
  });
  await press("Sharing");
  const everyone = `[aria-label="Everyone in ${TEAM.name} actions"]`;
  await vi.waitFor(() => expect(document.querySelector(everyone)).not.toBeNull());
  await act(async () => document.querySelector<HTMLElement>(everyone)?.click());
  await act(async () => menuItem("Remove access")?.click());
  await vi.waitFor(() => expect(document.body.textContent).toContain("left the workspace"));
  expect(made).toEqual([MANAGER.id]);
});

function connectionSwitch(name: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(`[role="switch"][aria-label="${name}"]`);
}

function connectionsAnswer(
  ownerId: string,
  sent: (readonly string[])[],
  saved: Promise<void> = Promise.resolve(),
  allowedFirst: readonly string[] = ["github"],
) {
  const shared = answersFor(true, () => ({ variables: [] }));
  let allowedServers = allowedFirst;

  return (request: AnyAct): Promise<FakeActAnswer> => {
    switch (request.kind) {
      case ACT_KIND.AGENTS_MEMBERS:
        return Promise.resolve({
          status: FAKE_ANSWER.DONE,
          value: {
            agentId: MANAGER.id,
            members: [
              { userId: ownerId, owner: true },
              { userId: ownerId === READER.userId ? HEIR.userId : READER.userId, owner: false },
            ],
            taskCount: 0,
          },
        });
      case ACT_KIND.AGENTS_ALLOW_SERVERS:
        sent.push(request.payload.allowedServers);

        return saved.then(() => {
          allowedServers = request.payload.allowedServers;

          return { status: FAKE_ANSWER.DONE, value: { allowedServers } };
        });
      case ACT_KIND.AGENTS_ALLOWED_SERVERS:
        return Promise.resolve({ status: FAKE_ANSWER.DONE, value: { allowedServers } });
      case ACT_KIND.CUSTOM_MCP_SERVERS_READ:
        return Promise.resolve({ status: FAKE_ANSWER.DONE, value: { servers: [] } });
      default:
        return shared(request);
    }
  };
}

const CONNECTED: ReadonlySet<IntegrationProvider> = new Set([
  INTEGRATION_PROVIDER.GITHUB,
  INTEGRATION_PROVIDER.LINEAR,
  INTEGRATION_PROVIDER.GMAIL,
]);

// SAFETY: every provider is listed.
const STANDINGS = Object.fromEntries(
  INTEGRATION_PROVIDER_LIST.map((provider) => [
    provider,
    CONNECTED.has(provider) ? INTEGRATION_STATUS.CONNECTED : INTEGRATION_STATUS.DISCONNECTED,
  ]),
) as Record<IntegrationProvider, IntegrationStatus>;

const CONNECTIONS_STATE: Parameters<typeof handState>[1] = {
  account: signedInAs({ id: READER.userId, email: READER.email, name: READER.name }).account,
  [LIVE_READ.WORKSPACE_MEMBERS]: { [TEAM.id]: { rows: { members: [READER, HEIR] } } },
  [LIVE_READ.INTEGRATIONS]: { [TEAM.id]: { rows: { integrations: STANDINGS } } },
};

test("a private Manager's owner turning on a second connection while the first is saving keeps both", async () => {
  const sent: (readonly string[])[] = [];
  const saved = Promise.withResolvers<void>();
  const answer = connectionsAnswer(READER.userId, sent, saved.promise);
  const on = (name: string) => connectionSwitch(name)?.getAttribute("aria-checked");
  await openSettings(answer, [TEAM], CONNECTIONS_STATE);
  await press("Connections");
  await vi.waitFor(() => expect(on("Linear")).toBe("false"));

  await act(async () => connectionSwitch("Linear")?.click());
  await vi.waitFor(() => expect(on("Linear")).toBe("true"));
  await act(async () => connectionSwitch("Gmail")?.click());
  await vi.waitFor(() => expect(on("Gmail")).toBe("true"));

  const shown = new Set<string>();
  const watch = new MutationObserver(() => shown.add(`${on("Linear")} ${on("Gmail")}`));
  watch.observe(document.body, { attributes: true, childList: true, subtree: true });
  await act(async () => saved.resolve());

  await vi.waitFor(() => expect(sent.at(-1)).toEqual(["github", "linear", "gmail"]));
  await vi.waitFor(() => expect([...shown]).toContain("true true"));
  watch.disconnect();
  expect([...shown]).toEqual(["true true"]);
});

test("a connection whose save is refused stays off when the next one is saved", async () => {
  const sent: (readonly string[])[] = [];
  const refused = Promise.withResolvers<FakeActAnswer>();
  const saving = connectionsAnswer(READER.userId, sent);
  let first = true;

  const answer = (request: AnyAct): Promise<FakeActAnswer> => {
    if (request.kind !== ACT_KIND.AGENTS_ALLOW_SERVERS || !first) return saving(request);
    first = false;

    return refused.promise;
  };

  await openSettings(answer, [TEAM], CONNECTIONS_STATE);
  await press("Connections");
  await vi.waitFor(() => expect(connectionSwitch("Linear")).not.toBeNull());
  await act(async () => connectionSwitch("Linear")?.click());
  await act(async () => connectionSwitch("Gmail")?.click());
  await act(async () =>
    refused.resolve({
      status: FAKE_ANSWER.DONE,
      value: { failure: MANAGER_MEMBER_FAILURE.UNANSWERED },
    }),
  );

  await vi.waitFor(() => expect(sent).toEqual([["github", "gmail"]]));
  await vi.waitFor(() =>
    expect(connectionSwitch("Linear")?.getAttribute("aria-checked")).toBe("false"),
  );
});

test("a private Manager's owner can turn off a connection they have since disconnected", async () => {
  const sent: (readonly string[])[] = [];
  const answer = connectionsAnswer(READER.userId, sent, undefined, ["github", "notion"]);
  await openSettings(answer, [TEAM], CONNECTIONS_STATE);
  await press("Connections");
  await vi.waitFor(() => expect(connectionSwitch("Notion")).not.toBeNull());

  await act(async () => connectionSwitch("Notion")?.click());
  await vi.waitFor(() => expect(sent).toEqual([["github"]]));
});

test("a member who does not own a private Manager sees only its connections and can't change them", async () => {
  const sent: (readonly string[])[] = [];
  await openSettings(connectionsAnswer(HEIR.userId, sent), [TEAM], CONNECTIONS_STATE);
  await press("Connections");
  await vi.waitFor(() => expect(connectionSwitch("GitHub")).not.toBeNull());
  expect(connectionSwitch("Linear")).toBeNull();
  expect(document.body.textContent).toContain(`${HEIR.name}’s connections`);

  await act(async () => connectionSwitch("GitHub")?.click());
  expect(sent).toEqual([]);
});

test("a Manager's usage names whose plans and keys it counts against: yours, its owner's by first name, or the workspace's", () => {
  root = createRoot(document.body.appendChild(document.createElement("div")));

  const usageOf = (change: Partial<AgentSummary>) => {
    act(() =>
      root?.render(
        withQueryClient(
          createElement(ManagerSettingsBody, {
            agent: { ...MANAGER, ...change },
            agents: { ...AGENTS, me: "user-dana" },
            acts: ACTS,
            section: MANAGER_SETTINGS_SECTION.GENERAL,
            onClose: () => undefined,
            page: { ...settingsPage(""), agent: { ...MANAGER_PAGE, ...change } },
          }),
        ),
      ),
    );

    const bar = document.querySelector('[aria-label="Usage"]');
    const options = [...(bar?.querySelectorAll('[role="radio"]') ?? [])];

    return {
      options: options.map((option) => option.textContent),
      chosen: options.find((option) => option.getAttribute("aria-checked") === "true")?.textContent,
      line: /(?:Counts against|Uses workspace)[^.]*\./u.exec(document.body.textContent ?? "")?.[0],
    };
  };

  const dana = { userId: "user-dana", name: "Dana Reyes" };
  const avery = { userId: "user-avery", name: "Avery Quinn" };

  expect(usageOf({ startedBy: dana })).toEqual({
    options: ["You", "Workspace"],
    chosen: "You",
    line: "Counts against your plans and keys.",
  });
  expect(usageOf({ startedBy: avery })).toEqual({
    options: ["Avery", "Workspace"],
    chosen: "Avery",
    line: "Counts against Avery's plans and keys.",
  });
  expect(usageOf({ startedBy: { ...avery, name: " " } })).toEqual({
    options: ["Owner", "Workspace"],
    chosen: "Owner",
    line: "Counts against the owner's plans and keys.",
  });
  expect(
    usageOf({ startedBy: avery, credentialSource: AGENT_CREDENTIAL_SOURCE.WORKSPACE }),
  ).toEqual({
    options: ["Avery", "Workspace"],
    chosen: "Workspace",
    line: "Uses workspace API keys in Settings › Agents.",
  });
});

function permissionsField(): HTMLElement | null {
  return document.querySelector<HTMLElement>('[role="combobox"][aria-label="Permissions"]');
}

async function permissionOptions(): Promise<HTMLElement[]> {
  await act(async () => permissionsField()?.click());

  return [...document.querySelectorAll<HTMLElement>('[role="option"]')];
}

test("a Manager's settings change its permission mode among those its harness takes, and say so when refused", async () => {
  HTMLElement.prototype.scrollIntoView = () => undefined;

  const onPermissionMode = vi.fn(
    (): Promise<AgentActAnswer> => Promise.resolve({ failure: AGENT_CALL_FAILURE.UNANSWERED }),
  );

  const draw = (change: Partial<AgentSummary>) =>
    drawBody({ agent: { ...MANAGER, ...change }, agents: { ...AGENTS, onPermissionMode } });

  draw({ runtime: AGENT_RUNTIME.CLAUDE_CODE });
  expect(permissionsField()?.textContent).toContain("Full access");

  const options = await permissionOptions();
  expect(options).toHaveLength(3);
  await act(async () =>
    options.find((option) => option.textContent?.includes("Ask for approval"))?.click(),
  );

  expect(onPermissionMode).toHaveBeenCalledWith(MANAGER.id, AGENT_PERMISSION_MODE.ASK);
  await vi.waitFor(() =>
    expect(document.body.textContent).toContain("The permission mode could not be changed."),
  );

  draw({ runtime: AGENT_RUNTIME.CURSOR, permissionMode: AGENT_PERMISSION_MODE.AUTO });
  expect(permissionsField()?.textContent).toContain("Approve for me");
  expect(await permissionOptions()).toHaveLength(2);

  draw({});
  expect(permissionsField()).toBeNull();
});

function managerTokens(managerAgentId: string | undefined, chatOnly: boolean): BillingTokensAnswer {
  const tokens = chatOnly ? 400_000 : 2_400_000;

  return {
    month: "2026-12",
    from: "2026-11-08",
    to: "2026-12-07",
    months: ["2026-12"],
    generatedAt: Date.parse("2026-12-07T15:00:00Z"),
    days: [
      { day: "2026-12-07", userId: "user-reader", model: "anthropic/claude-opus-5.5", tokens },
    ],
    repositories: [],
    agents: [],
    rows: [],
    managers:
      managerAgentId !== MANAGER.id
        ? []
        : [
            {
              agentId: MANAGER.id,
              title: MANAGER.title,
              userId: "user-reader",
              agents: chatOnly ? 1 : 8,
              inputTokens: tokens,
              outputTokens: 0,
              cachedInputTokens: 0,
              unpricedTokens: chatOnly ? 0 : 300_000,
              listPriceMicroUsd: chatOnly ? 1_200_000 : 7_830_000,
            },
          ],
  };
}

test("a Manager's Usage settings show the reader's own last 30 days, masked, with or without its agents, and open them in Settings", async () => {
  fakeActs({
    act: (request: AnyAct): Promise<FakeActAnswer> =>
      Promise.resolve(
        request.kind === ACT_KIND.WORKSPACE_BILLING_TOKENS
          ? {
              status: FAKE_ANSWER.DONE,
              value: managerTokens(
                request.payload.managerAgentId,
                request.payload.includeAgents === false,
              ),
            }
          : { status: FAKE_ANSWER.REFUSED, reason: "Not here." },
      ),
  });

  const member: Workspace = {
    id: MANAGER_PAGE.workspaceId,
    name: "Acme",
    role: WORKSPACE_ROLE.MEMBER,
    github: null,
  };

  handState(
    {},
    {
      tasks: {
        ...stateWith({}, {}).tasks,
        workspaces: [member],
        workspacesStatus: TASKS_READ.READY,
      },
    },
  );

  const opened = vi.fn();
  const onClose = vi.fn();
  root = createRoot(document.body.appendChild(document.createElement("div")));

  act(() =>
    root?.render(
      withQueryClient(
        createElement(
          OpenSettingsProvider,
          { value: opened },
          createElement(ManagerSettingsBody, {
            agent: MANAGER,
            agents: AGENTS,
            acts: ACTS,
            section: MANAGER_SETTINGS_SECTION.USAGE,
            onClose,
            page: settingsPage(""),
          }),
        ),
      ),
    ),
  );

  const included = "2.4M tokens · ~$7.83 · 300K unpriced";
  await vi.waitFor(() => expect(document.body.textContent).toContain(included));
  expect(document.body.textContent).toContain("Your last 30 days");
  expect(document.body.textContent).toContain(
    "Counts this manager's chat and the agents it started.",
  );

  const totals = [...document.querySelectorAll("*")].findLast(
    (each) => each.textContent === included,
  );

  expect(totals?.closest(`.${REPLAY_PRIVATE}`)).not.toBeNull();

  const toggle = document.querySelector<HTMLElement>(
    '[role="switch"][aria-label="Include agents"]',
  );

  expect(toggle?.getAttribute("aria-checked")).toBe("true");
  act(() => toggle?.click());

  await vi.waitFor(() => expect(document.body.textContent).toContain("400K tokens · ~$1.20"));
  expect(document.body.textContent).toContain("Counts this manager's chat only.");
  expect(document.body.textContent).not.toContain(included);

  act(() => buttonNamed("Open in Settings")?.click());
  expect(onClose).toHaveBeenCalledOnce();
  expect(opened).toHaveBeenCalledWith({
    page: SETTINGS_VIEW.USAGE,
    workspaceId: MANAGER_PAGE.workspaceId,
    usageManager: { agentId: MANAGER.id, title: MANAGER.title },
  });
});

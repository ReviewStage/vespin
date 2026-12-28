import { AGENT_STATUS, type ListedAgent } from "@repo/features/agent-wire";
import {
  AUTOMATION_CALL_FAILURE,
  AUTOMATION_FOLLOW,
  type AutomationCallFailure,
  type AutomationCreateParams,
  type AutomationWorkspaceRunsOlderView,
} from "@repo/features/automation-view";
import {
  AUTOMATION_ACTION,
  AUTOMATION_DEFAULT_GUARDS,
  AUTOMATION_RUN_STATUS,
  AUTOMATION_SCOPE,
  AUTOMATION_TRIGGER,
  type AutomationRunSummary,
  type AutomationSummary,
  type AutomationWorkspaceRun,
} from "@repo/features/automation-wire";
import { CHAPTERS_MODEL_DEFAULT } from "@repo/features/chapters-model-choice";
import { readerZone } from "@repo/features/date-mention";
import {
  INTEGRATION_PROVIDER,
  INTEGRATION_PROVIDER_LIST,
  INTEGRATION_STATUS,
  type IntegrationProvider,
  type IntegrationStatus,
} from "@repo/features/integration-wire";
import type { WorkspaceSlackBotChannels } from "@repo/features/slack-bot-wire";
import { IDLE_TASKS_VIEW, TASKS_READ } from "@repo/features/tasks-view";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { PortActPayload } from "@repo/host/contract";
import { createMemoryHistory, useRouter } from "@tanstack/react-router";
import type { TiptapEditorHTMLElement } from "@tiptap/core";
import { Effect } from "effect";
import { act, createElement, Fragment, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, assert, beforeAll, beforeEach, vi } from "vitest";
import { useAutomationsRoute } from "../automations-route.js";
import { EDITOR_ROOT_SELECTOR } from "../description-editor/contract.js";
import { AutomationsPage } from "../desktop/automations-page.js";
import { OpenFeedbackProvider } from "../open-feedback.js";
import { usePlaceLeave } from "../places/place-leave.js";
import { useAutomationsDoor } from "../places/routed-doors.js";
import { ProposalEditProvider, useProposalEdit } from "../proposal-edit.js";
import { SHELL_ROOM, type ShellRoom } from "../shell-room.js";
import { AUTOMATIONS_PAGE, type AutomationsPlace } from "../tasks/automations-place.js";
import { ToastHost } from "../toast-host.js";
import { type AnyAct, FAKE_ANSWER, type FakeActAnswer, fakeActs } from "./app-bridge.js";
import { copyingInto, fakeAppPlatform, QUIET_PANEL } from "./app-platform.js";
import {
  type HostReadsHanded,
  handHostReads,
  holdAutomations,
  holdIntegrations,
  stateWith,
  type WrittenTasksView,
} from "./app-state.js";
import { editorBundleLanded, installEditorLayout } from "./composer.js";
import { settleQueries, withQueryClient } from "./copy-feedback.js";
import { installScrollIntoView } from "./scroll-into-view.js";
import { tasksControl } from "./tasks-control.js";
import { type TestWindowRouter, windowRouter } from "./window-router.js";

export const WORKSPACE: Workspace = {
  id: "workspace-acme",
  name: "Acme",
  role: WORKSPACE_ROLE.MEMBER,
  github: null,
};

export function automation(n: number, patch: Partial<AutomationSummary> = {}): AutomationSummary {
  return {
    id: `3f0e6f5c-7d1a-4f6e-9a55-${String(n).padStart(12, "0")}`,
    taskId: null,
    taskName: null,
    workspaceId: WORKSPACE.id,
    name: `Automation ${n}`,
    enabled: true,
    pausedReason: null,
    trigger: { kind: AUTOMATION_TRIGGER.SCHEDULE, cron: "0 9 * * 1-5", timezone: readerZone() },
    action: { kind: AUTOMATION_ACTION.AGENT, prompt: "Triage today's issues." },
    guards: AUTOMATION_DEFAULT_GUARDS,
    nextRunAt: null,
    lastRun: null,
    createdAt: 1,
    repositories: ["acme/ledger"],
    ...patch,
  };
}

export const SWEEP = automation(1, {
  name: "Nightly flaky-test sweep",
  scope: AUTOMATION_SCOPE.WORKSPACE,
});

const DIGEST = automation(2, {
  name: "Morning digest",
  scope: AUTOMATION_SCOPE.PERSONAL,
  mine: true,
});

const FAILING = automation(3, {
  name: "Dependency bumps",
  scope: AUTOMATION_SCOPE.WORKSPACE,
  lastRun: {
    id: "1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f",
    firing: { kind: AUTOMATION_TRIGGER.SCHEDULE, dueAt: 2 },
    status: AUTOMATION_RUN_STATUS.FAILED,
    reason: "unavailable",
    agent: null,
    firedAt: 2,
    settledAt: 3,
  },
});

const CATALOG = [
  {
    id: "anthropic/claude-opus-5.5",
    name: "Claude Opus 5.5",
    provider: "anthropic",
    efforts: ["low", "high"],
  },
] as const;

const DEFAULT_CHOICE = { model: "anthropic/claude-opus-5.5", effort: "high" };

const CI_DIGEST = {
  id: "8c1a6a4f-3d2e-4d8b-8b66-6f4c7a2e3b21",
  taskId: "9d2b7b5a-4e3f-4e9c-9c77-7a5d8b3f4c32",
  workspaceId: WORKSPACE.id,
  repository: "acme/ledger",
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "CI digest",
  createdAt: 1,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
} as const satisfies ListedAgent;

function tasksView(): WrittenTasksView {
  return {
    ...IDLE_TASKS_VIEW,
    listStatus: TASKS_READ.READY,
    listAnswered: true,
    listed: true,
    taskAgents: [CI_DIGEST, ...(world.liveAgents ?? [])],
    workspaces: [WORKSPACE],
  };
}

function holdChoices(): void {
  handHostReads({
    models: { rows: { models: CATALOG } },
    preferences: {
      rows: {
        agent: DEFAULT_CHOICE,
        chaptersModel: CHAPTERS_MODEL_DEFAULT,
        sounds: { list: [], choices: { finish: undefined, ask: undefined } },
      },
    },
  });
}

export function layIntegrations(workspaceId: string): void {
  world.deliverIntegrations({
    [workspaceId]: {
      rows: {
        linear: { configured: false, organizations: [] },
        sentry: {
          configured: true,
          installations: [{ installationId: "a1b2c3d4-0000-4000-8000-000000000001" }],
        },
        slack: {
          configured: true,
          ...(world.slackChannels === undefined
            ? undefined
            : { team: { id: "T0ACME", name: "Acme" } }),
        },
      },
    },
  });
}

export const MADE_SECRET = "whsec-fixture-made-once";
export const ROTATED_SECRET = "whsec-fixture-rotated-once";

class AutomationsWorld {
  root: Root | undefined;
  standing: AutomationSummary[] = [];
  changes: PortActPayload<typeof ACT_KIND.AUTOMATIONS_CHANGE>[] = [];
  slackChannels: WorkspaceSlackBotChannels["channels"] | undefined;
  editProposal: ReturnType<typeof useProposalEdit>;
  creates: AutomationCreateParams[] = [];
  runs: AutomationRunSummary[] = [];
  workspaceRuns: AutomationWorkspaceRun[] = [];
  olderRunsAnswers: AutomationWorkspaceRunsOlderView[] = [];
  olderRunsAsked = 0;
  runRequests: {
    readonly automationId: string;
    readonly payload?: string | undefined;
    readonly replayRunId?: string | undefined;
  }[] = [];
  runHeld = false;
  answerRun: ((failure: AutomationCallFailure) => void) | undefined;
  liveAgents: ListedAgent[] | undefined;
  integrationsFollowed = new Set<string>();
  deliverIntegrations: HostReadsHanded["deliverIntegrations"] = () => undefined;
  slackInstalls: string[] = [];
  secretsAsked: string[] = [];
  copied: string[] = [];
  windowPath: () => string = () => "";
  back: () => void = () => undefined;
  resize: (room: ShellRoom) => void = () => undefined;
}

export const world = new AutomationsWorld();

let host: ReturnType<typeof holdAutomations>;

beforeAll(() => Effect.runPromise(editorBundleLanded));

beforeEach(() => {
  installScrollIntoView();
  installEditorLayout();
  world.secretsAsked = [];
  world.copied = [];
  fakeAppPlatform({ ...QUIET_PANEL, ...copyingInto(world.copied) });
  world.standing = [DIGEST, SWEEP, FAILING];
  world.changes = [];
  world.slackChannels = undefined;
  world.creates = [];
  world.runs = [];
  world.workspaceRuns = [];
  world.olderRunsAnswers = [];
  world.olderRunsAsked = 0;
  world.runRequests = [];
  world.runHeld = false;
  world.answerRun = undefined;
  world.liveAgents = undefined;
  world.slackInstalls = [];
  world.integrationsFollowed = new Set();
  fakeActs({
    requestAppState: () => Promise.resolve(stateWith({}, { tasks: tasksView() })),
    act: (request: AnyAct): Promise<FakeActAnswer> => {
      if (request.kind === ACT_KIND.AUTOMATIONS_CHANGE) {
        world.changes.push(request.payload);
        const { automationId, change } = request.payload;
        const was = world.standing.find((each) => each.id === automationId);
        assert.ok(was, `no automation ${automationId}`);
        const automation = { ...was, ...change };
        world.standing = world.standing.map((each) =>
          each.id === automationId ? automation : each,
        );
        host.lay();

        return Promise.resolve({ status: FAKE_ANSWER.DONE, value: { automation } });
      }

      if (request.kind === ACT_KIND.AUTOMATIONS_CREATE) {
        world.creates.push(request.payload);

        const { workspaceId, name, trigger, action, scope, repositories, archiveSuccessful } =
          request.payload;

        const hooked = trigger.kind === AUTOMATION_TRIGGER.WEBHOOK;

        const made = automation(42, {
          workspaceId: workspaceId ?? WORKSPACE.id,
          name,
          trigger,
          action,
          scope: scope ?? AUTOMATION_SCOPE.PERSONAL,
          repositories: repositories ?? [],
          archiveSuccessful: archiveSuccessful ?? true,
          ...(hooked
            ? { webhookUrl: "https://vespin.dev/api/automations/made/webhook" }
            : undefined),
        });

        const value = hooked
          ? { automation: made, webhookSecret: MADE_SECRET }
          : { automation: made };

        world.standing = [made, ...world.standing];
        host.lay();

        return Promise.resolve({ status: FAKE_ANSWER.DONE, value });
      }

      if (request.kind === ACT_KIND.AUTOMATIONS_WORKSPACE_RUNS_OLDER) {
        world.olderRunsAsked += 1;
        const value = world.olderRunsAnswers.shift() ?? { more: false };

        return Promise.resolve({ status: FAKE_ANSWER.DONE, value });
      }

      if (request.kind === ACT_KIND.AUTOMATIONS_RUN) {
        world.runRequests.push({
          automationId: request.payload.automationId,
          payload: request.payload.payload,
          replayRunId: request.payload.replayRunId,
        });

        if (world.runHeld) {
          return new Promise((resolve) => {
            world.answerRun = (failure) =>
              resolve({ status: FAKE_ANSWER.DONE, value: { failure } });
          });
        }

        const made = {
          id: "6e7f8091-a2b3-4c4d-8e5f-60718293a4b5",
          firing: { kind: "manual" },
          status: AUTOMATION_RUN_STATUS.STARTED,
          reason: null,
          agent: { id: CI_DIGEST.id, title: null, status: "starting" },
          firedAt: 5,
          settledAt: 5,
        } as const;

        world.runs = [made, ...world.runs];

        return Promise.resolve({ status: FAKE_ANSWER.DONE, value: { run: made } });
      }

      if (request.kind === ACT_KIND.AUTOMATIONS_NEW_WEBHOOK_SECRET) {
        world.secretsAsked.push(request.payload.automationId);
        const automation = world.standing.find((each) => each.id === request.payload.automationId);

        const value =
          automation === undefined
            ? { failure: AUTOMATION_CALL_FAILURE.NOT_FOUND }
            : { automation, webhookSecret: ROTATED_SECRET };

        return Promise.resolve({ status: FAKE_ANSWER.DONE, value });
      }

      if (request.kind === ACT_KIND.WORKSPACE_INTEGRATIONS_FOLLOW) {
        const { workspaceId } = request.payload;

        if (!world.integrationsFollowed.has(workspaceId)) {
          world.integrationsFollowed.add(workspaceId);
          void Promise.resolve().then(() => layIntegrations(workspaceId));
        }

        return Promise.resolve({ status: FAKE_ANSWER.UNKNOWN_ACT });
      }

      if (request.kind === ACT_KIND.WORKSPACE_INTEGRATIONS_RETRY) {
        layIntegrations(request.payload.workspaceId);

        return Promise.resolve({ status: FAKE_ANSWER.DONE, value: undefined });
      }

      if (request.kind === ACT_KIND.WORKSPACE_SLACK_CHANNELS_READ) {
        return Promise.resolve({
          status: FAKE_ANSWER.DONE,
          value: { channels: world.slackChannels ?? [] },
        });
      }

      if (request.kind === ACT_KIND.WORKSPACE_SLACK_BOT_INSTALL) {
        world.slackInstalls.push(request.payload.workspaceId);

        return Promise.resolve({ status: FAKE_ANSWER.DONE, value: undefined });
      }

      return Promise.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not in this test." });
    },
  });
  const reads = handHostReads({});
  world.deliverIntegrations = reads.deliverIntegrations;
  host = holdAutomations(reads.deliverAutomations, {
    [AUTOMATION_FOLLOW.WORKSPACE]: (workspaceId) => ({
      rows: world.standing.filter((each) => each.workspaceId === workspaceId),
    }),
    [AUTOMATION_FOLLOW.WORKSPACE_RUNS]: () => ({ rows: world.workspaceRuns }),
    [AUTOMATION_FOLLOW.RUNS]: () => ({ rows: world.runs }),
  });
  holdIntegrations(() => {
    const integrations = Object.fromEntries(
      INTEGRATION_PROVIDER_LIST.map((provider) => [
        provider,
        provider === INTEGRATION_PROVIDER.LINEAR || provider === INTEGRATION_PROVIDER.SENTRY
          ? INTEGRATION_STATUS.CONNECTED
          : INTEGRATION_STATUS.DISCONNECTED,
      ]),
    );

    // SAFETY: every provider on the list is given a status above, which is the whole of the record.
    return {
      rows: { integrations: integrations as Record<IntegrationProvider, IntegrationStatus> },
    };
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  act(() => world.root?.unmount());
  world.root = undefined;
  document.body.innerHTML = "";
  document.head.innerHTML = "";
});

function routerAt(place: AutomationsPlace): TestWindowRouter {
  return windowRouter(createMemoryHistory({ initialEntries: [automationsAddress(place)] }));
}

export async function settle(): Promise<void> {
  const ticks = () =>
    act(async () => {
      for (let tick = 0; tick < 12; tick += 1) await Promise.resolve();
    });

  await ticks();
  await settleQueries(ticks);

  await vi.waitFor(() => {
    const text = document.body.textContent ?? "";
    assert.strictEqual(
      text.includes("Loading your automations") ||
        text.includes("Loading the automation") ||
        text.includes("Loading the runs") ||
        text.includes("Loading its runs"),
      false,
    );
  });
}

function automationRows(page: HTMLElement): Element[] {
  return [...page.querySelectorAll(".automation-group li")];
}

export function rowOf(page: HTMLElement, name: string): Element {
  const row = automationRows(page).find(
    (each) => each.querySelector(".automation-row-name")?.textContent === name,
  );

  assert.ok(row, `no row for ${name}`);

  return row;
}

const PERSONAL: Workspace = { ...WORKSPACE, id: "workspace-personal", name: "Ada" };

function automationsAddress(place: AutomationsPlace): string {
  const under = `/${WORKSPACE.id}`;

  switch (place.kind) {
    case AUTOMATIONS_PAGE.LIST:
      return `${under}/automations`;
    case AUTOMATIONS_PAGE.RUNS:
      return `${under}/automations/runs`;
    case AUTOMATIONS_PAGE.NEW:
      return place.target === undefined
        ? `${under}/automations/new`
        : `${under}/automations/new?target=${place.target}`;
    case AUTOMATIONS_PAGE.EDIT:
      if (place.editor === true) return `${under}/automation/${place.automationId}/edit`;

      return place.runId === undefined
        ? `${under}/automation/${place.automationId}`
        : `${under}/automation/${place.automationId}/run/${place.runId}`;
  }
}

function ProposalDoor(): null {
  world.editProposal = useProposalEdit();

  return null;
}

export function mountPages(
  start: AutomationsPlace,
  workspace: Workspace = WORKSPACE,
  startRoom: ShellRoom = SHELL_ROOM.WIDE,
): HTMLElement {
  holdChoices();
  const pagesRouter = routerAt(start);
  world.back = () => pagesRouter.history.back();

  function Pages() {
    const [room, setRoom] = useState(startRoom);
    world.resize = setRoom;
    const { onRuns } = useAutomationsRoute({ narrow: room === SHELL_ROOM.NARROW });
    const placeLeave = usePlaceLeave(() => undefined);
    const router = useRouter();

    const arriveAt = (href: string, landed: () => void) =>
      placeLeave.arrive(() => void router.navigate({ href }), landed);

    const tasks = tasksControl({
      placeLeave,
      onAutomationRuns: onRuns,
      agentView: {
        agentId: undefined,
        onOpen: (agentId: string) =>
          arriveAt(`/${WORKSPACE.slug}/agent/${agentId}`, () => undefined),
      },
      agentsCarried: world.liveAgents !== undefined,
      workspace,
      workspaces: [PERSONAL, WORKSPACE],
    });

    const base = tasks.newTask;
    const automations = useAutomationsDoor(tasks);
    world.windowPath = () => router.history.location.pathname;

    const page = createElement(AutomationsPage, {
      tasks: {
        ...tasks,
        newTask: {
          ...base,
          repositoriesIn: () => ({
            ...base.repositoriesIn(workspace.id),
            scope: workspace.id,
            recent: () =>
              workspace.id === WORKSPACE.id ? ["acme/ledger", "acme/web"] : ["beta/app"],
          }),
        },
      },
      room,
    });

    return createElement(ProposalEditProvider, {
      tasks,
      openAutomations: automations.open,
      children: createElement(Fragment, null, createElement(ProposalDoor), page),
    });
  }

  const container = document.createElement("div");
  document.body.append(container);
  world.root = createRoot(container);
  act(() =>
    world.root?.render(
      pagesRouter.provide(
        withQueryClient(
          createElement(
            OpenFeedbackProvider,
            { value: () => undefined },
            createElement(Fragment, null, createElement(Pages), createElement(ToastHost)),
          ),
        ),
      ),
    ),
  );

  return container;
}

export function button(name: string): HTMLButtonElement {
  const found = [...document.querySelectorAll<HTMLButtonElement>("button")].find(
    (each) => each.textContent === name || each.getAttribute("aria-label") === name,
  );

  assert.ok(found, `no button ${name}`);

  return found;
}

function promptEditor(page: HTMLElement): TiptapEditorHTMLElement {
  const prompt = page.querySelector(".automation-prompt") ?? assert.fail("no prompt");
  const element = prompt.querySelector<TiptapEditorHTMLElement>(EDITOR_ROOT_SELECTOR);
  assert.ok(element, "the prompt's editor is mounted");

  return element;
}

export function writePrompt(page: HTMLElement, words: string): void {
  const { editor } = promptEditor(page);
  assert.ok(editor, "the prompt's editor is running");
  act(() => {
    editor.view.dispatch(editor.state.tr.insertText(words, 1, editor.state.doc.content.size - 1));
  });
}

export function type(field: HTMLInputElement | HTMLTextAreaElement | null, value: string): void {
  assert.ok(field, "the field is drawn");

  const prototype =
    field instanceof HTMLTextAreaElement
      ? HTMLTextAreaElement.prototype
      : HTMLInputElement.prototype;

  const setter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
  act(() => {
    setter?.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

function picker(page: HTMLElement, label: string): HTMLButtonElement {
  const found = page.querySelector<HTMLButtonElement>(
    `button[aria-label^="${label}: "], button[role=combobox][aria-label="${label}"]`,
  );

  assert.ok(found, `no picker ${label}`);

  return found;
}

export function pick(page: HTMLElement, label: string, option: string): void {
  act(() => picker(page, label).click());

  const row = [...document.querySelectorAll<HTMLButtonElement>("[role=option]")].find(
    (each) =>
      each.querySelector(".ui-combobox-option-label, .ui-select__text")?.textContent === option,
  );

  assert.ok(row, `no ${option} in ${label}`);
  act(() => row.click());
}

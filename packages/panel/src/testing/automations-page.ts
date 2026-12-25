import type { AgentSummary, ListedAgent } from "@repo/features/agent-wire";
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
import type { WorkspaceSentry } from "@repo/features/sentry-install-wire";
import type { WorkspaceSlackBotChannels } from "@repo/features/slack-bot-wire";
import { IDLE_TASKS_VIEW, TASKS_READ } from "@repo/features/tasks-view";
import { WORKSPACE_ROLE, type Workspace } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { type AppWorkspaceIntegrations, NO_KEYS_HELD } from "@repo/host/app-state";
import type { Experiment } from "@repo/settings";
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
import { type ShellLeaveAsk, usePlaceLeave } from "../places/place-leave.js";
import { useAutomationsDoor, useBoardDoor } from "../places/routed-doors.js";
import { ProposalEditProvider, useProposalEdit } from "../proposal-edit.js";
import { SHELL_ROOM } from "../shell-room.js";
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

const DIGEST_TASK = "2b4d6f8a-0c1e-4a3b-9d5f-7a9c1e3b5d7f";

const CI_DIGEST = {
  id: "8c1a6a4f-3d2e-4d8b-8b66-6f4c7a2e3b21",
  taskId: DIGEST_TASK,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "CI digest",
  createdAt: 1,
  status: "completed",
  turnId: null,
} as const;

const LEDGER_TASK = "9d2b7b5a-4e3f-4e9c-9c77-7a5d8b3f4c32";

function onLedger(agent: AgentSummary): ListedAgent {
  return { ...agent, taskId: LEDGER_TASK, workspaceId: WORKSPACE.id, repository: "acme/ledger" };
}

function tasksView(): WrittenTasksView {
  const read: WrittenTasksView = IDLE_TASKS_VIEW;

  const listed: WrittenTasksView = world.agentListRefused
    ? { ...read, listStatus: TASKS_READ.FAILED }
    : {
        ...read,
        listStatus: TASKS_READ.READY,
        listAnswered: true,
        listed: true,
        taskAgents: carriedAgents(),
      };

  const workspaced = { ...listed, workspaces: [WORKSPACE] };

  return world.workspacesRefused
    ? { ...workspaced, workspacesStatus: TASKS_READ.FAILED }
    : workspaced;
}

function carriedAgents(): readonly ListedAgent[] {
  const live = world.liveAgents ?? [];
  const ids = new Set(live.map((agent) => agent.id));

  return [...world.workspaceAgents.filter((agent) => !ids.has(agent.id)), ...live];
}

function layStanding(): void {
  host.lay();
}

const modelsHeld = () =>
  world.catalogRefused
    ? { failed: true as const }
    : {
        rows: {
          models: CATALOG.map((model) =>
            world.catalogUnconnected ? { ...model, credentialMissing: true } : model,
          ),
        },
      };

function holdChoices(): void {
  world.deliverModels = handHostReads({
    models: modelsHeld(),
    preferences: world.defaultRefused
      ? { failed: true }
      : {
          rows: {
            agent: DEFAULT_CHOICE,
            chaptersModel: CHAPTERS_MODEL_DEFAULT,
            sounds: { list: [], choices: { finish: undefined, ask: undefined } },
          },
        },
  }).deliverModels;
}

export function layIntegrations(workspaceId: string): void {
  const read =
    world.sentryRefusals > 0
      ? { failed: true as const }
      : {
          rows: {
            linear: { configured: false, organizations: [] },
            sentry: world.sentryRead,
            slack: {
              configured: true,
              ...(world.slackChannels === undefined
                ? undefined
                : { team: { id: "T0ACME", name: "Acme" } }),
            },
          },
        };

  if (world.sentryRefusals > 0) world.sentryRefusals -= 1;
  world.workspaceIntegrations = { ...world.workspaceIntegrations, [workspaceId]: read };
  world.deliverIntegrations(world.workspaceIntegrations);
}

export const MADE_SECRET = "whsec-fixture-made-once";
export const ROTATED_SECRET = "whsec-fixture-rotated-once";

class AutomationsWorld {
  root: Root | undefined;
  standing: AutomationSummary[] = [];
  listRefusals = 0;
  listHeld = false;
  unlisted = false;
  heldChanges: (() => void)[] | undefined;
  changes: unknown[] = [];
  slackChannels: WorkspaceSlackBotChannels["channels"] | undefined;
  editProposal: ReturnType<typeof useProposalEdit>;
  creates: AutomationCreateParams[] = [];
  deletes: string[] = [];
  agentsAsked: unknown[] = [];
  workspaceAgents: readonly ListedAgent[] = [];
  agentsFound: (words: string) => readonly AgentSummary[] = () => [];
  runs: AutomationRunSummary[] = [];
  workspaceRuns: AutomationWorkspaceRun[] = [];
  olderRunsAnswers: AutomationWorkspaceRunsOlderView[] = [];
  olderRunsAsked = 0;
  runsAsked: string[] = [];
  runRequests: {
    readonly automationId: string;
    readonly payload?: string | undefined;
    readonly replayRunId?: string | undefined;
  }[] = [];
  runsHeld = false;
  runHeld = false;
  answerRun: ((failure: AutomationCallFailure) => void) | undefined;
  runRefusal: AutomationCallFailure | undefined;
  agentsOpened: string[] = [];
  agentsShown: string[] = [];
  liveAgents: ListedAgent[] | undefined;
  defaultRefused = false;
  catalogReads = 0;
  catalogRefused = false;
  catalogUnconnected = false;
  agentListRefused = false;
  workspacesRefused = false;
  tasksRefreshes = 0;
  deliverTasks: (next: WrittenTasksView) => void = () => undefined;
  deliverModels: HostReadsHanded["deliverModels"] = () => undefined;
  agentSearchRefused = false;
  noRecent = false;
  integrationsHeld = false;
  integrationsRefusals = 0;
  sentryRead: WorkspaceSentry = {
    configured: true,
    installations: [{ installationId: "a1b2c3d4-0000-4000-8000-000000000001" }],
  };
  sentryRefusals = 0;
  integrationsFollowed = new Set<string>();
  workspaceIntegrations: AppWorkspaceIntegrations = NO_KEYS_HELD;
  deliverIntegrations: HostReadsHanded["deliverIntegrations"] = () => undefined;
  sentryInstalls: string[] = [];
  slackInstalls: string[] = [];
  changeRefusal: AutomationCallFailure | undefined;
  deleteRefusal: AutomationCallFailure | undefined;
  secretsAsked: string[] = [];
  copied: string[] = [];
  feedbackAbout: Experiment[] = [];
  pageRouter: TestWindowRouter | undefined;
  windowPath: () => string = () => "";
  openBoard: () => void = () => undefined;
  places: AutomationsPlace[] = [];
  deletedNow: (automationId: string) => boolean = () => false;
  shellAsk: ShellLeaveAsk | undefined;
  sendTo: (place: AutomationsPlace) => void = () => undefined;
  back: () => void = () => undefined;
  moveTo: (workspace: Workspace) => void = () => undefined;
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
  world.feedbackAbout = [];
  world.standing = [DIGEST, SWEEP, FAILING];
  world.listRefusals = 0;
  world.listHeld = false;
  world.unlisted = false;
  world.heldChanges = undefined;
  world.changes = [];
  world.slackChannels = undefined;
  world.creates = [];
  world.deletes = [];
  world.agentsAsked = [];
  world.workspaceAgents = [onLedger(CI_DIGEST)];
  world.agentsFound = () => [];
  world.runs = [];
  world.workspaceRuns = [];
  world.olderRunsAnswers = [];
  world.olderRunsAsked = 0;
  world.runsAsked = [];
  world.runRequests = [];
  world.runsHeld = false;
  world.runHeld = false;
  world.answerRun = undefined;
  world.runRefusal = undefined;
  world.agentsOpened = [];
  world.agentsShown = [];
  world.liveAgents = undefined;
  world.defaultRefused = false;
  world.catalogReads = 0;
  world.catalogRefused = false;
  world.catalogUnconnected = false;
  world.workspacesRefused = false;
  world.tasksRefreshes = 0;
  world.agentListRefused = false;
  world.agentSearchRefused = false;
  world.changeRefusal = undefined;
  world.deleteRefusal = undefined;
  world.noRecent = false;
  world.integrationsHeld = false;
  world.integrationsRefusals = 0;
  world.sentryRead = {
    configured: true,
    installations: [{ installationId: "a1b2c3d4-0000-4000-8000-000000000001" }],
  };
  world.sentryInstalls = [];
  world.slackInstalls = [];
  world.sentryRefusals = 0;
  world.integrationsFollowed = new Set();
  world.workspaceIntegrations = NO_KEYS_HELD;
  fakeActs({
    requestAppState: () => Promise.resolve(stateWith({}, { tasks: tasksView() })),
    act: (request: AnyAct): Promise<FakeActAnswer> => {
      if (request.kind === ACT_KIND.AUTOMATIONS_CHANGE) {
        world.changes.push(request.payload);
        const { automationId, change } = request.payload;
        const was = world.standing.find((each) => each.id === automationId);

        if (world.changeRefusal !== undefined || was === undefined) {
          const failure = world.changeRefusal ?? AUTOMATION_CALL_FAILURE.NOT_FOUND;

          return Promise.resolve({ status: FAKE_ANSWER.DONE, value: { failure } });
        }

        const automation = { ...was, ...change };
        world.standing = world.standing.map((each) =>
          each.id === automationId ? automation : each,
        );
        layStanding();
        const done = { status: FAKE_ANSWER.DONE, value: { automation } } as const;

        if (world.heldChanges === undefined) return Promise.resolve(done);
        const held = world.heldChanges;

        return new Promise((resolve) => held.push(() => resolve(done)));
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
        layStanding();

        return Promise.resolve({ status: FAKE_ANSWER.DONE, value });
      }

      if (request.kind === ACT_KIND.AUTOMATIONS_WORKSPACE_RUNS_OLDER) {
        world.olderRunsAsked += 1;
        const value = world.olderRunsAnswers.shift() ?? { more: false };

        return Promise.resolve({ status: FAKE_ANSWER.DONE, value });
      }

      if (request.kind === ACT_KIND.AUTOMATIONS_RUN) {
        world.runsAsked.push(request.payload.automationId);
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

        if (world.runRefusal !== undefined) {
          return Promise.resolve({
            status: FAKE_ANSWER.DONE,
            value: { failure: world.runRefusal },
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

      if (request.kind === ACT_KIND.WORKSPACE_SENTRY_INSTALL) {
        world.sentryInstalls.push(request.payload.workspaceId);

        return Promise.resolve({ status: FAKE_ANSWER.DONE, value: undefined });
      }

      if (request.kind === ACT_KIND.AUTOMATIONS_DELETE) {
        if (world.deleteRefusal !== undefined) {
          return Promise.resolve({
            status: FAKE_ANSWER.DONE,
            value: { failure: world.deleteRefusal },
          });
        }

        world.deletes.push(request.payload.automationId);
        world.standing = world.standing.filter((each) => each.id !== request.payload.automationId);
        layStanding();

        return Promise.resolve({ status: FAKE_ANSWER.DONE, value: { deleted: true } });
      }

      if (request.kind === ACT_KIND.AGENTS_MODELS_RETRY) {
        world.catalogReads += 1;
        world.deliverModels(modelsHeld());

        return Promise.resolve({ status: FAKE_ANSWER.DONE, value: undefined });
      }

      if (request.kind === ACT_KIND.AGENTS_WORKSPACE_LIST) {
        world.agentsAsked.push(request.payload);

        if (world.agentSearchRefused) {
          return Promise.resolve({
            status: FAKE_ANSWER.DONE,
            value: { failure: AUTOMATION_CALL_FAILURE.UNANSWERED },
          });
        }

        return Promise.resolve({
          status: FAKE_ANSWER.DONE,
          value: { agents: world.agentsFound(request.payload.words ?? "") },
        });
      }

      if (request.kind === ACT_KIND.TASKS_REFRESH) {
        world.tasksRefreshes += 1;
        world.agentListRefused = false;
        world.deliverTasks(tasksView());

        return Promise.resolve({ status: FAKE_ANSWER.DONE, value: undefined });
      }

      return Promise.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not in this test." });
    },
  });
  const reads = handHostReads({});
  world.deliverIntegrations = reads.deliverIntegrations;
  world.deliverTasks = reads.deliverTasks;
  host = holdAutomations(reads.deliverAutomations, {
    [AUTOMATION_FOLLOW.WORKSPACE]: (workspaceId) => {
      if (world.listHeld) return undefined;

      if (world.listRefusals > 0) {
        world.listRefusals -= 1;

        return { failed: true };
      }

      return { rows: world.standing.filter((each) => each.workspaceId === workspaceId) };
    },
    [AUTOMATION_FOLLOW.WORKSPACE_RUNS]: () => ({ rows: world.workspaceRuns }),
    [AUTOMATION_FOLLOW.RUNS]: () => (world.runsHeld ? undefined : { rows: world.runs }),
  });
  holdIntegrations(() => {
    if (world.integrationsHeld) return undefined;

    if (world.integrationsRefusals > 0) {
      world.integrationsRefusals -= 1;

      return { failed: true };
    }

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

  if (world.listHeld || world.unlisted) return;
  await vi.waitFor(() => {
    const text = document.body.textContent ?? "";
    assert.strictEqual(
      text.includes("Loading your automations") ||
        text.includes("Loading the automation") ||
        (!world.runsHeld &&
          (text.includes("Loading the runs") || text.includes("Loading its runs"))),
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
      return place.runId === undefined
        ? `${under}/automation/${place.automationId}`
        : `${under}/automation/${place.automationId}/run/${place.runId}`;
  }
}

function placeOfAddress(path: string): AutomationsPlace | undefined {
  const [, , head, id, tail, runId] = path.split("/");

  if (head === "automations") {
    if (id === undefined) return { kind: AUTOMATIONS_PAGE.LIST };

    if (id === "runs") return { kind: AUTOMATIONS_PAGE.RUNS };

    return id === "new" ? { kind: AUTOMATIONS_PAGE.NEW } : undefined;
  }

  if (head !== "automation" || id === undefined) return undefined;

  return tail === "run" && runId !== undefined
    ? { kind: AUTOMATIONS_PAGE.EDIT, automationId: id, runId }
    : { kind: AUTOMATIONS_PAGE.EDIT, automationId: id };
}

function ProposalDoor(): null {
  world.editProposal = useProposalEdit();

  return null;
}

export function mountPages(start: AutomationsPlace, workspace: Workspace = WORKSPACE): HTMLElement {
  holdChoices();
  world.unlisted = false;
  world.places = [start];
  world.shellAsk = undefined;
  const pagesRouter = routerAt(start);
  pagesRouter.history.subscribe(({ location }) => {
    const landed = placeOfAddress(location.pathname);

    if (landed !== undefined) world.places.push(landed);
  });
  world.sendTo = (place) => pagesRouter.history.push(automationsAddress(place));
  world.back = () => pagesRouter.history.back();

  function Pages() {
    world.deletedNow = useAutomationsRoute({ narrow: false }).deletedNow;
    const [listed, setListed] = useState(workspace);
    world.moveTo = setListed;

    const placeLeave = usePlaceLeave((ask) => {
      world.shellAsk = ask;
    });

    const router = useRouter();

    const arriveAt = (href: string, landed: () => void) =>
      placeLeave.arrive(() => void router.navigate({ href }), landed);

    const tasks = tasksControl({
      placeLeave,
      agentView: {
        agentId: undefined,
        onOpen: (agentId: string) =>
          arriveAt(`/${WORKSPACE.slug}/agent/${agentId}`, () => world.agentsOpened.push(agentId)),
      },
      agentsCarried: world.liveAgents !== undefined,
      onShowAgent: (taskId: string, agentId: string) =>
        world.agentsShown.push(`${taskId} ${agentId}`),
      workspace: listed,
      workspaces: [PERSONAL, WORKSPACE],
    });

    const base = tasks.newTask;
    const automations = useAutomationsDoor(tasks);
    const board = useBoardDoor(tasks);
    world.windowPath = () => router.history.location.pathname;
    world.openBoard = board.open;

    const page = createElement(AutomationsPage, {
      tasks: {
        ...tasks,
        newTask: {
          ...base,
          repositoriesIn: () => ({
            ...base.repositoriesIn(listed.id),
            scope: listed.id,
            recent: () =>
              world.noRecent
                ? []
                : listed.id === WORKSPACE.id
                  ? ["acme/ledger", "acme/web"]
                  : ["beta/app"],
          }),
        },
      },
      room: SHELL_ROOM.WIDE,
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
            { value: (about: Experiment) => world.feedbackAbout.push(about) },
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

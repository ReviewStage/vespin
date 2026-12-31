// @vitest-environment jsdom

import {
  AGENT_KIND,
  AGENT_MILESTONE,
  AGENT_STATUS,
  CHECK_SUMMARY,
  type ListedAgent,
  PULL_REQUEST_STATE,
} from "@repo/features/agent-wire";
import type { BillingTokensAnswer } from "@repo/features/billing-wire";
import { MANAGER_FACE_CHARACTER, MANAGER_FACE_COLOR } from "@repo/features/manager-face";
import { TASK_STATUS, type TaskSummary } from "@repo/features/task-wire";
import { IDLE_TASKS_VIEW, type ListedTasksView, TASKS_READ } from "@repo/features/tasks-view";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import { REPLAY_PRIVATE } from "@repo/ui/session-replay-marks";
import { act } from "react";
import { afterEach, beforeAll, beforeEach, expect, test, vi } from "vitest";
import { type AnyAct, FAKE_ANSWER, fakeActs } from "../testing/app-bridge.js";
import { handState } from "../testing/app-state.js";
import { drawAppWindow, letAppWindowGo, settleWindow } from "../testing/app-window.js";
import { testQueryClientNow } from "../testing/copy-feedback.js";
import { installScrollIntoView } from "../testing/scroll-into-view.js";
import { prefetchAgentPlaces } from "./pages-on-demand.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const NOW = Date.parse("2026-12-07T15:00:00Z");

const ACME = {
  id: "workspace-acme",
  name: "Acme",
  slug: "acme",
  role: WORKSPACE_ROLE.MEMBER,
  github: null,
};

const MANAGER: ListedAgent = {
  id: "5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b",
  taskId: null,
  workspaceId: ACME.id,
  repository: null,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "Release manager",
  createdAt: NOW - 60_000,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
  kind: AGENT_KIND.MANAGER,
  startedBy: { userId: "user-reader", name: "Dana Reyes" },
};

const TASK_NAME = "Quarterly roadmap";

const AGENT_NAME = "Rotate the vault";

const PULL_REQUEST_TITLE = "Rotate the launch codes";

const PULL_REQUEST_NUMBER = 4242;

const PULL_REQUEST_URL = `https://github.com/acme/launch/pull/${PULL_REQUEST_NUMBER}`;

const CHECK_NAME = "vault rotation";

const CHEVRON = "button[aria-label$=' steps']";

function taskOf(at: number): TaskSummary {
  return {
    id: `task-${at}`,
    workspaceId: ACME.id,
    name: `${TASK_NAME} ${at}`,
    createdAt: NOW - 60_000,
    updatedAt: NOW - 60_000,
    repository: null,
    status: TASK_STATUS.IN_PROGRESS,
  };
}

const { kind: _kind, ...STANDING } = MANAGER;

function coderOf(task: TaskSummary, at: number): ListedAgent {
  return {
    ...STANDING,
    id: `7a8b9c0d-1e2f-4a3b-8c4d-5e6f7a8b9c0${at}`,
    taskId: task.id,
    title: `${AGENT_NAME} ${at}`,
    startedByAgentId: MANAGER.id,
    runStartedAt: NOW - 60_000,
    settledAt: NOW - 30_000,
    milestones: [
      { kind: AGENT_MILESTONE.STARTED, at: NOW - 60_000 },
      {
        kind: AGENT_MILESTONE.CHECKS_FAILED,
        at: NOW - 50_000,
        number: PULL_REQUEST_NUMBER,
        failedChecks: [CHECK_NAME],
      },
    ],
  };
}

const TASKS: readonly TaskSummary[] = Array.from({ length: 7 }, (_, at) => taskOf(at));

const CODERS: readonly ListedAgent[] = TASKS.map(coderOf);

const SHIPPED = taskOf(0);

const LISTED: ListedTasksView = {
  ...IDLE_TASKS_VIEW,
  listStatus: TASKS_READ.READY,
  listed: true,
  workspaces: [ACME],
  tasks: TASKS,
  taskAgents: [MANAGER, ...CODERS],
  agentPullRequests: [
    {
      agentId: coderOf(SHIPPED, 0).id,
      taskId: SHIPPED.id,
      pullRequest: {
        number: PULL_REQUEST_NUMBER,
        title: PULL_REQUEST_TITLE,
        url: PULL_REQUEST_URL,
        state: PULL_REQUEST_STATE.OPEN,
        checks: CHECK_SUMMARY.NONE,
        additions: 12,
        deletions: 3,
        changedFiles: 2,
      },
    },
  ],
};

beforeAll(() => prefetchAgentPlaces());

beforeEach(() => {
  installScrollIntoView();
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
  vi.restoreAllMocks();
});

async function drawOverview(
  listed = LISTED,
  usage?: (managerAgentId: string | undefined) => BillingTokensAnswer,
): Promise<HTMLElement> {
  fakeActs({
    act: (request: AnyAct) =>
      Promise.resolve(
        usage !== undefined && request.kind === ACT_KIND.WORKSPACE_BILLING_TOKENS
          ? { status: FAKE_ANSWER.DONE, value: usage(request.payload.managerAgentId) }
          : { status: FAKE_ANSWER.REFUSED, reason: "Not here." },
      ),
  });
  handState({}, { tasks: listed });
  const visit = await drawAppWindow();
  await visit(`/${ACME.slug}/agent/${MANAGER.id}`);

  const tab = [...document.querySelectorAll<HTMLElement>("[role='tab']")].find(
    (each) => each.textContent === "Overview",
  );

  if (tab === undefined) throw new Error("No Overview tab is drawn.");
  act(() => tab.click());
  await settleWindow();

  const page = document.querySelector<HTMLElement>(".manager-overview-columns")?.parentElement;

  if (page === null || page === undefined) throw new Error("No Manager overview is drawn.");

  return page;
}

function sectionOf(page: HTMLElement, label: string): HTMLElement {
  const section = page.querySelector<HTMLElement>(`[aria-label="${label}"]`);

  if (section === null) throw new Error(`No ${label} list is drawn.`);

  return section;
}

function wordsIn(within: HTMLElement, words: string): readonly Element[] {
  const found = [...within.querySelectorAll("*")].filter(
    (each) =>
      each.children.length === 0 && (each.textContent ?? "").replace(/\s+/g, " ").includes(words),
  );

  if (found.length === 0) throw new Error(`No ${words} is drawn.`);

  return found;
}

function masked(element: Element | null): boolean {
  return element?.closest(`.${REPLAY_PRIVATE}`) != null;
}

function pullRequestIn(agents: HTMLElement): HTMLElement {
  const link = agents.querySelector<HTMLElement>(`a[href="${PULL_REQUEST_URL}"]`);

  if (link === null) throw new Error("No pull request is drawn on an agent's card.");

  return link;
}

test("a Manager's overview shows its lists' fixed cells in a replay and masks every name", async () => {
  const page = await drawOverview();
  const agents = sectionOf(page, "Agents");
  const openTasks = sectionOf(page, "Open tasks");

  for (const each of [agents, openTasks]) {
    const times = [...each.querySelectorAll("time")];

    expect(times.length).toBeGreaterThan(0);
    expect(times.map(masked)).not.toContain(true);
  }

  const pullRequest = pullRequestIn(agents);

  expect(wordsIn(pullRequest, `#${PULL_REQUEST_NUMBER}`).map(masked)).toEqual([false]);
  expect(masked(pullRequest.querySelector("[data-pull-request-mark]"))).toBe(false);
  expect(wordsIn(agents, AGENT_NAME).map(masked)).not.toContain(false);
  expect(wordsIn(openTasks, TASK_NAME).map(masked)).not.toContain(false);

  const more = [...page.querySelectorAll("button")].filter((button) =>
    /^Show \d+ more$/.test(button.textContent ?? ""),
  );

  expect(more.length).toBeGreaterThan(0);
  expect(more.map(masked)).not.toContain(true);
});

test("an agent's chevron opens and closes its steps, whose check names a replay masks", async () => {
  const page = await drawOverview();
  const agents = sectionOf(page, "Agents");
  const chevron = agents.querySelector<HTMLElement>(CHEVRON);

  if (chevron === null) throw new Error("No chevron is drawn on an agent's row.");
  expect(agents.textContent).not.toContain(CHECK_NAME);

  act(() => chevron.click());
  expect(wordsIn(agents, CHECK_NAME).map(masked)).not.toContain(false);
  expect([...agents.querySelectorAll("time")].map(masked)).not.toContain(true);

  act(() => chevron.click());
  expect(agents.textContent).not.toContain(CHECK_NAME);
});

test("a failed agent's row drops its failed mark while its steps show the failure", async () => {
  const [first] = CODERS;

  if (first === undefined) throw new Error("No agent is staged.");

  const failed: ListedAgent = {
    ...first,
    status: AGENT_STATUS.FAILED,
    milestones: [{ kind: AGENT_MILESTONE.FAILED, at: NOW - 30_000 }],
  };

  const page = await drawOverview({ ...LISTED, taskAgents: [MANAGER, failed] });
  const agents = sectionOf(page, "Agents");
  const chevron = agents.querySelector<HTMLElement>(CHEVRON);
  const marks = () => agents.querySelectorAll('[aria-label="Failed"]').length;

  expect(marks()).toBe(1);
  act(() => chevron?.click());
  expect(wordsIn(agents, "Failed")).toHaveLength(1);
  expect(marks()).toBe(1);
});

test("an agent with no steps has no chevron", async () => {
  const bare = CODERS.map(({ milestones: _milestones, ...coder }) => coder);
  const page = await drawOverview({ ...LISTED, taskAgents: [MANAGER, ...bare] });

  expect(sectionOf(page, "Agents").querySelector(CHEVRON)).toBeNull();
});

test("a member's overview shows their own usage under the manager, masked, and opens it in Settings", async () => {
  const usage = (managerAgentId: string | undefined): BillingTokensAnswer => ({
    month: "2026-12",
    from: "2026-11-08",
    to: "2026-12-07",
    months: ["2026-12"],
    generatedAt: NOW,
    days: [
      {
        day: "2026-12-07",
        userId: "user-reader",
        model: "anthropic/claude-opus-5.5",
        tokens: 2_400_000,
      },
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
              agents: 8,
              inputTokens: 2_000_000,
              outputTokens: 400_000,
              cachedInputTokens: 1_000_000,
              unpricedTokens: 300_000,
              listPriceMicroUsd: 7_830_000,
            },
          ],
  });

  const faced: ListedAgent = {
    ...MANAGER,
    face: {
      character: MANAGER_FACE_CHARACTER.PLANET,
      color: MANAGER_FACE_COLOR.BLUE,
      emoji: "🚀",
    },
  };

  const page = await drawOverview({ ...LISTED, taskAgents: [faced, ...CODERS] }, usage);
  const card = sectionOf(page, "Your usage · last 30 days");

  await vi.waitFor(() => expect(card.textContent).toContain("Opus 5.5"));
  expect(page.querySelector("section")).toBe(card);

  const totals = "2.4M tokens · ~$7.83 · 300K unpriced";
  expect(wordsIn(card, totals).map(masked)).toEqual([true]);

  const legend = [...card.querySelectorAll("*")].filter((each) => each.textContent === "Opus 5.5");

  expect(legend.length).toBeGreaterThan(0);
  expect(masked(legend.at(-1) ?? null)).toBe(true);

  const open = [...card.querySelectorAll("button")].find(
    (each) => each.textContent === "Open in Settings",
  );

  act(() => open?.click());
  await vi.waitFor(() =>
    expect(
      document.querySelector('button[aria-label="Manager: Release manager"]')?.textContent,
    ).toContain("🚀"),
  );
});

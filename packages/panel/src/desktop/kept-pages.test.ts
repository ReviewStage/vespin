// @vitest-environment jsdom

import { AGENT_KIND, AGENT_STATUS, type ListedAgent } from "@repo/features/agent-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { IDLE_TASKS_VIEW, type ListedTasksView, TASKS_READ } from "@repo/features/tasks-view";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppHostRead, AppManagerChat } from "@repo/host/app-state";
import { HOST_ACTS } from "@repo/host/contract";
import { ACT } from "@repo/sync";
import { act } from "react";
import { afterEach, beforeAll, beforeEach, expect, onTestFinished, test, vi } from "vitest";
import {
  installPanelSpanRecorder,
  PANEL_SPAN,
  type PanelSpan,
  PRESS_PAGE,
  PRESS_PAGE_ATTRIBUTE,
} from "../panel-spans.js";
import { FAKE_ANSWER, fakeActs } from "../testing/app-bridge.js";
import { handState } from "../testing/app-state.js";
import { drawAppWindow, layAppState, letAppWindowGo, settleWindow } from "../testing/app-window.js";
import { testQueryClientNow } from "../testing/copy-feedback.js";
import { fakeEventTiming, paintTimed, pressRow } from "../testing/row-press-timing.js";
import { installScrollIntoView } from "../testing/scroll-into-view.js";
import { prefetchAgentPlaces } from "./pages-on-demand.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

interface SentAct {
  readonly kind: string;
  readonly payload: unknown;
}

const READER = "user-reader";

const ACME = {
  id: "workspace-acme",
  name: "Acme",
  slug: "acme",
  role: WORKSPACE_ROLE.MEMBER,
  github: null,
};

const WRITES: ReadonlySet<string> = new Set(
  Object.values(HOST_ACTS)
    .filter((each) => "door" in each && each.door !== ACT.READ)
    .map((each) => each.kind),
);

const MANAGER: ListedAgent = {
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
  startedBy: { userId: READER, name: "Dana Reyes" },
  saidAt: 5_000,
  readThrough: 5_000,
};

const SECOND_MANAGER: ListedAgent = {
  ...MANAGER,
  id: "6f7a8b9c-0d1e-4f2a-9b3c-4d5e6f7a8b9c",
  title: "Support manager",
};

const TASK_IDS = [
  "7b0f5f3e-2c1d-4c7a-9a55-5e3b6f1d2a10",
  "8c1a6a4f-3d2e-4d8b-8b66-6f4c7a2e3b21",
  "9d2b7b50-4e3f-4e9c-9c77-7a5d8b3f4c32",
  "0e3c8c61-5f40-4fad-ad88-8b6e9c405d43",
  "1f4d9d72-6051-40be-be99-9c7fad516e54",
  "2a5eae83-7162-41cf-cfaa-ad80be627f65",
  "3b6fbf94-8273-42d0-90bb-be91cf738076",
  "4c70c0a5-9384-43e1-81cc-cfa2d0849187",
] as const;

const PAGES_HELD = 8;

function titlesOf(taskIds: readonly string[]): readonly string[] {
  return taskIds.map((_, at) => `Task ${String(at + 1)}`);
}

function said(seq: number): ManagerChatLiveMessage {
  return {
    id: seq.toString(16).padStart(8, "0"),
    seq,
    clientKey: `key-${String(seq)}`,
    authorKind: MANAGER_CHAT_AUTHOR.AGENT,
    authorUserId: null,
    authorName: "Release manager",
    text: `Step ${String(seq)}.`,
    attachments: [],
    threadRoot: null,
    broadcast: false,
    turnId: null,
    lineId: null,
    createdAt: seq * 1_000,
    editedAt: null,
  };
}

function chatThrough(newest: number) {
  const messages = Array.from({ length: newest }, (_, at) => said(newest - at));

  const kept: AppHostRead<AppManagerChat> = { rows: { messages }, kept: true };

  return { [MANAGER.id]: kept };
}

function listed(activeTaskId: string | undefined, saidAt: number): ListedTasksView {
  const view: ListedTasksView = {
    ...IDLE_TASKS_VIEW,
    listStatus: TASKS_READ.READY,
    workspaces: [ACME],
    tasks: TASK_IDS.map((id, at) => ({
      id,
      workspaceId: ACME.id,
      name: `Task ${String(at + 1)}`,
      createdAt: 1,
      updatedAt: 2,
      repository: null,
      agents: { total: 0, working: 0, pullRequestTotal: 0 },
    })),
    taskAgents: [{ ...MANAGER, saidAt }, SECOND_MANAGER],
  };

  return activeTaskId === undefined ? view : { ...view, activeTaskId };
}

const OUT_OF_REACH = "[aria-hidden='true']";

function pageTitles(): readonly HTMLElement[] {
  return [...document.querySelectorAll("h1")].filter((title) => title.closest("[hidden]") === null);
}

function pageOnScreen(): readonly (string | null)[] {
  return pageTitles()
    .filter((title) => title.closest(OUT_OF_REACH) === null)
    .map((title) => title.textContent);
}

function pagesOutOfReach(): readonly (string | null)[] {
  return pageTitles()
    .filter((title) => title.closest(OUT_OF_REACH) !== null)
    .map((title) => title.textContent)
    .toSorted();
}

function readable(words: string): boolean {
  return [...document.querySelectorAll("p")].some(
    (line) => line.textContent === words && line.closest(OUT_OF_REACH) === null,
  );
}

function writesNaming(sent: readonly SentAct[], subject: string): readonly SentAct[] {
  return sent.filter(
    (each) => WRITES.has(each.kind) && JSON.stringify(each.payload).includes(subject),
  );
}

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

async function drawApp(sent: SentAct[]): Promise<(address: string) => Promise<void>> {
  fakeActs({
    act: (request) => {
      sent.push({
        kind: request.kind,
        payload: "payload" in request ? request.payload : undefined,
      });

      if (request.kind === ACT_KIND.TASKS_SELECT) {
        const { taskId } = request.payload;
        void layAppState((now) => ({
          tasks: { ...now.tasks, activeTaskId: taskId },
        }));

        return Promise.resolve({ status: FAKE_ANSWER.DONE, value: true });
      }

      return Promise.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not here." });
    },
  });

  handState({}, { tasks: listed(undefined, 5_000), [LIVE_READ.MANAGER_CHAT]: chatThrough(5) });

  return drawAppWindow();
}

test("a kept page that is hidden is out of the reader's reach, writes nothing while its reads change, and stands caught up on a revisit", async () => {
  const sent: SentAct[] = [];
  const visit = await drawApp(sent);

  await visit(`/${ACME.slug}/agent/${MANAGER.id}`);
  await visit(`/${ACME.slug}/task/${TASK_IDS[0]}`);
  await visit(`/${ACME.slug}/task/${TASK_IDS[1]}`);

  expect(pageOnScreen()).toEqual(["Task 2"]);
  expect(pagesOutOfReach()).toEqual(["Release manager", "Task 1"]);
  expect(readable("Step 5.")).toBe(false);

  act(() => window.dispatchEvent(new Event("pointermove")));
  await settleWindow();
  const whileHidden = sent.length;
  await layAppState(() => ({
    tasks: listed(TASK_IDS[1], 6_000),
    [LIVE_READ.MANAGER_CHAT]: chatThrough(6),
  }));
  act(() => window.dispatchEvent(new Event("blur")));
  act(() => window.dispatchEvent(new Event("focus")));
  await settleWindow();

  expect(sent.slice(whileHidden).filter((each) => WRITES.has(each.kind))).toEqual([]);

  await visit(`/${ACME.slug}/agent/${MANAGER.id}`);

  expect(pageOnScreen()).toEqual(["Release manager"]);
  expect(pagesOutOfReach()).toEqual(["Task 1", "Task 2"]);
  expect(readable("Step 6.")).toBe(true);
  expect(writesNaming(sent.slice(whileHidden), MANAGER.id)).not.toEqual([]);
});

test("a kept agent page that task pages push out writes nothing for its agent as it is let go", async () => {
  const sent: SentAct[] = [];
  const visit = await drawApp(sent);

  await visit(`/${ACME.slug}/agent/${MANAGER.id}`);
  await visit(`/${ACME.slug}/task/${TASK_IDS[0]}`);
  const letGo = sent.length;

  for (const taskId of TASK_IDS.slice(1, PAGES_HELD)) await visit(`/${ACME.slug}/task/${taskId}`);

  expect(writesNaming(sent.slice(letGo), MANAGER.id)).toEqual([]);
  expect(pageOnScreen()).toEqual([`Task ${String(PAGES_HELD)}`]);
  expect(pagesOutOfReach()).toEqual(titlesOf(TASK_IDS.slice(0, PAGES_HELD - 1)));
});

test("a kept agent page whose place goes to another agent writes nothing for the agent it held", async () => {
  const sent: SentAct[] = [];
  const visit = await drawApp(sent);

  await visit(`/${ACME.slug}/agent/${MANAGER.id}`);

  const tasks = TASK_IDS.slice(0, PAGES_HELD - 1);

  for (const taskId of tasks) await visit(`/${ACME.slug}/task/${taskId}`);

  const letGo = sent.length;
  await visit(`/${ACME.slug}/agent/${SECOND_MANAGER.id}`);

  expect(writesNaming(sent.slice(letGo), MANAGER.id)).toEqual([]);
  expect(writesNaming(sent.slice(letGo), SECOND_MANAGER.id)).not.toEqual([]);
  expect(pageOnScreen()).toEqual(["Support manager"]);
  expect(pagesOutOfReach()).toEqual(titlesOf(tasks));
});

test("a row press says whether its page was held or built, and nothing where the page did not change", async () => {
  fakeEventTiming();
  const spans: PanelSpan[] = [];
  onTestFinished(installPanelSpanRecorder((span) => spans.push(span)));
  const visit = await drawApp([]);

  const press = async (address: string) => {
    const startTime = performance.now();
    pressRow(startTime);
    await visit(address);
    paintTimed({ startTime, processingEnd: performance.now() });
    const pressed = spans.findLast((span) => span.name === PANEL_SPAN.ROW_PRESS);

    return pressed?.attributes()[PRESS_PAGE_ATTRIBUTE];
  };

  const [first, second] = TASK_IDS.map((id) => `/${ACME.slug}/task/${id}`);

  expect(await press(first ?? "")).toBe(PRESS_PAGE.COLD);
  expect(await press(second ?? "")).toBe(PRESS_PAGE.COLD);
  expect(await press(first ?? "")).toBe(PRESS_PAGE.HELD);
  expect(await press(`/${ACME.slug}/drafts`)).toBeUndefined();
});

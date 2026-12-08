// @vitest-environment jsdom

import assert from "node:assert/strict";
import { AGENT_KIND, AGENT_STATUS, type ListedAgent } from "@repo/features/agent-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import { IDLE_TASKS_VIEW, type ListedTasksView, TASKS_READ } from "@repo/features/tasks-view";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppHostRead, AppManagerChat, AppStateSnapshot } from "@repo/host/app-state";
import { HOST_ACTS } from "@repo/host/contract";
import { ACT } from "@repo/sync";
import { createMemoryHistory } from "@tanstack/react-router";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, test, vi } from "vitest";
import { FAKE_ANSWER, fakeActs, fakeAppBridge, fakeAppBridgeCalls } from "../testing/app-bridge.js";
import { DESKTOP_LINKS, fakeAppPlatform, QUIET_PANEL } from "../testing/app-platform.js";
import { handState } from "../testing/app-state.js";
import {
  readAppState,
  settleQueries,
  testQueryClientNow,
  withQueryClient,
  writeAppState,
} from "../testing/copy-feedback.js";
import { installScrollIntoView } from "../testing/scroll-into-view.js";
import { windowRouter } from "../testing/window-router.js";

declare global {
  var IS_REACT_ACT_ENVIRONMENT: boolean | undefined;
}

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

interface FiberType {
  readonly name?: string;
  readonly type?: FiberType;
  readonly render?: FiberType;
}

interface FiberProps {
  readonly shown?: boolean;
  readonly active?: boolean;
  readonly tasks?: { readonly shown?: boolean } | null;
}

interface Fiber {
  readonly type: FiberType | null;
  readonly memoizedProps: FiberProps | null;
  readonly stateNode: object | null;
  readonly child: Fiber | null;
  readonly sibling: Fiber | null;
}

interface HostRootFiber {
  readonly stateNode: { readonly current: Fiber };
}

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

const SHOWN_PROPS = ["shown", "active"] as const;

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
] as const;

let root: Root | undefined;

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

function committedTree(element: Element): Fiber | null {
  for (let at: Element | null = element; at !== null; at = at.parentElement) {
    const container = Object.entries(at).find(([key]) => key.startsWith("__reactContainer"))?.[1];

    if (container === undefined) continue;

    // SAFETY: React keeps a root container's host root fiber under its `__reactContainer` key, typed here only as far as this test reads it.
    return (container as HostRootFiber).stateNode.current;
  }

  return null;
}

function fiberIn(tree: Fiber | null, element: Element): Fiber | null {
  for (let child = tree?.child ?? null; child !== null; child = child.sibling) {
    if (child.stateNode === element) return child;
    const found = fiberIn(child, element);

    if (found !== null) return found;
  }

  return null;
}

function fiberOf(element: Element): Fiber | null {
  return fiberIn(committedTree(element), element);
}

function nameOf(type: FiberType | null | undefined): string {
  if (type?.name !== undefined && type.name !== "") return type.name;
  const inner = type?.type ?? type?.render;

  return inner === undefined ? "element" : `memo(${nameOf(inner)})`;
}

function shownBeneath(fiber: Fiber | null, found: Set<string>): Set<string> {
  for (let child = fiber?.child ?? null; child !== null; child = child.sibling) {
    const props = child.memoizedProps;

    for (const name of SHOWN_PROPS) {
      if (props?.[name] === true) found.add(`${nameOf(child.type)}.${name}`);
    }

    if (props?.tasks?.shown === true) found.add(`${nameOf(child.type)}.tasks.shown`);
    shownBeneath(child, found);
  }

  return found;
}

function shownInHiddenPanes(): readonly string[] {
  const found = new Set<string>();

  for (const pane of document.querySelectorAll(".ui-kept-pane[data-kept-hidden]")) {
    shownBeneath(fiberOf(pane), found);
  }

  return [...found];
}

function hiddenPanes(): number {
  return document.querySelectorAll(".ui-kept-pane[data-kept-hidden]").length;
}

const FLUSHES = 8;

async function settle(): Promise<void> {
  for (let flush = 0; flush < FLUSHES; flush += 1) {
    await settleQueries();
    await act(async () => undefined);
  }
}

function lay(patch: (now: AppStateSnapshot) => Partial<AppStateSnapshot>): Promise<void> {
  return readAppState().then((now) => {
    act(() => writeAppState({ ...now, ...patch(now), version: now.version + 1 }));
  });
}

function writesNaming(sent: readonly SentAct[], subject: string): readonly SentAct[] {
  return sent.filter(
    (each) => WRITES.has(each.kind) && JSON.stringify(each.payload).includes(subject),
  );
}

beforeEach(() => {
  installScrollIntoView();
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  vi.spyOn(globalThis, "requestAnimationFrame").mockImplementation((frame) => {
    queueMicrotask(() => frame(performance.now()));

    return 0;
  });
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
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
        void lay((now) => ({
          tasks: { ...now.tasks, activeTaskId: taskId },
        }));

        return Promise.resolve({ status: FAKE_ANSWER.DONE, value: true });
      }

      return Promise.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not here." });
    },
  });

  handState({}, { tasks: listed(undefined, 5_000), [LIVE_READ.MANAGER_CHAT]: chatThrough(5) });

  fakeAppBridge({
    ...fakeAppBridgeCalls(),
    onShowLink: () => () => undefined,
    onChime: () => () => undefined,
    notifyReady: () => () => undefined,
    onVoiceCallPress: () => () => undefined,
  });

  fakeAppPlatform({ ...QUIET_PANEL, ...DESKTOP_LINKS, applySessionReplay: () => undefined });
  const router = windowRouter(createMemoryHistory({ initialEntries: ["/app"] }));
  root = createRoot(document.body.appendChild(document.createElement("div")));
  act(() => root?.render(withQueryClient(router.drawn())));
  await settle();

  return async (address: string) => {
    act(() => router.history.push(address));
    await settle();
  };
}

test("a kept page that is hidden is drawn as not shown, writes nothing while its reads change or when it is let go, and is drawn as shown again on a revisit", async () => {
  const sent: SentAct[] = [];
  const visit = await drawApp(sent);

  await visit(`/${ACME.slug}/agent/${MANAGER.id}`);
  await visit(`/${ACME.slug}/task/${TASK_IDS[0]}`);
  await visit(`/${ACME.slug}/task/${TASK_IDS[1]}`);

  assert.equal(hiddenPanes(), 2);
  assert.deepEqual(shownInHiddenPanes(), []);

  const whileHidden = sent.length;
  await lay(() => ({
    tasks: listed(TASK_IDS[1], 6_000),
    [LIVE_READ.MANAGER_CHAT]: chatThrough(6),
  }));
  act(() => window.dispatchEvent(new Event("blur")));
  act(() => window.dispatchEvent(new Event("focus")));
  await settle();

  assert.deepEqual(
    sent.slice(whileHidden).filter((each) => WRITES.has(each.kind)),
    [],
  );

  await visit(`/${ACME.slug}/agent/${MANAGER.id}`);

  assert.deepEqual(shownInHiddenPanes(), []);
  assert.notEqual(writesNaming(sent.slice(whileHidden), MANAGER.id).length, 0);

  await visit(`/${ACME.slug}/task/${TASK_IDS[0]}`);
  const letGo = sent.length;

  for (const taskId of TASK_IDS.slice(1)) await visit(`/${ACME.slug}/task/${taskId}`);

  assert.deepEqual(writesNaming(sent.slice(letGo), MANAGER.id), []);
  assert.deepEqual(shownInHiddenPanes(), []);
});

test("a kept agent page whose place goes to another agent writes nothing for the agent it held", async () => {
  const sent: SentAct[] = [];
  const visit = await drawApp(sent);

  await visit(`/${ACME.slug}/agent/${MANAGER.id}`);

  for (const taskId of TASK_IDS.slice(0, 2)) await visit(`/${ACME.slug}/task/${taskId}`);

  const letGo = sent.length;
  await visit(`/${ACME.slug}/agent/${SECOND_MANAGER.id}`);

  assert.deepEqual(writesNaming(sent.slice(letGo), MANAGER.id), []);
  assert.notEqual(writesNaming(sent.slice(letGo), SECOND_MANAGER.id).length, 0);
  assert.deepEqual(shownInHiddenPanes(), []);
});

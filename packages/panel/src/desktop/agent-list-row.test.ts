// @vitest-environment jsdom

import assert from "node:assert/strict";
import { AGENT_CALL_FAILURE, type SendingMessage } from "@repo/features/agent-view";
import {
  AGENT_KIND,
  AGENT_STATUS,
  type AgentSummary,
  CHECK_SUMMARY,
  type ListedAgent,
  MANAGER_ROLE,
  PULL_REQUEST_STATE,
} from "@repo/features/agent-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { ACT_KIND } from "@repo/host/acts";
import { OWN_TRANSCRIPT } from "@repo/host/app-state";
import { type ViewPointed, WARM_VIEW } from "@repo/host/warm-view";
import { REPLAY_PRIVATE } from "@repo/ui/session-replay-marks";
import { mount, mountRoot } from "@repo/ui/testing/mount";
import { TURN_STATUS } from "@repo/wire";
import { act, type ComponentProps, createElement, type ReactElement } from "react";
import { afterEach, expect, test, vi } from "vitest";
import { AgentCard, listedRowSubject } from "../tasks/agent-ref.js";
import { type HandedDrop, useHandedDrops } from "../tasks/handed-drops.js";
import type { AgentsControl } from "../tasks/use-agents.js";
import { fakeActPort } from "../testing/app-bridge.js";
import { stateWith } from "../testing/app-state.js";
import { withQueryClient, writeAppState } from "../testing/copy-feedback.js";
import { agentsControl } from "../testing/tasks-control.js";
import { AGENT_ROW_LOOK, AgentListRow } from "./agent-list-row.js";

const AT = Date.parse("2026-12-07T15:00:00Z");

function coder(id: string, title: string): AgentSummary {
  return {
    id,
    taskId: `task-${id}`,
    model: "anthropic/claude-opus-5.5",
    effort: "high",
    title,
    createdAt: AT,
    status: AGENT_STATUS.COMPLETED,
    turnId: null,
  };
}

const REFUSED = coder("8c1a6a4f-3d2e-4d8b-8b66-6f4c7a2e3b21", "Fix the tile");
const OPEN = coder("2b7e1d0c-9f8a-4c6b-a5d4-3e2f1a0b9c8d", "Rebase the docs");
const DELIVERED = coder("5d4c3b2a-1f0e-4d9c-8b7a-6f5e4d3c2b1a", "Bump the pins");

afterEach(() => {
  vi.useRealTimers();
});

function sending(agent: AgentSummary, refused: boolean): SendingMessage {
  return {
    id: `line-${agent.id}`,
    clientKey: `key-${agent.id}`,
    text: "Rebase on main",
    sentAt: AT,
    steers: false,
    ...(agent.taskId === null ? undefined : { taskId: agent.taskId }),
    ...(refused ? { refused: { failure: AGENT_CALL_FAILURE.UNANSWERED } } : undefined),
  };
}

function heldWith(message: SendingMessage) {
  return { [OWN_TRANSCRIPT]: { rows: { messages: [], pages: 1, sending: [message] } } };
}

function rowOf(
  agent: AgentSummary,
  agents: AgentsControl,
  shown: Partial<ComponentProps<typeof AgentListRow>> = {},
): ReactElement {
  const at = shown.at ?? AT;

  return createElement(AgentListRow, {
    key: agent.id,
    agent,
    agents,
    shown: true,
    subject: listedRowSubject(agent, at, agents),
    at,
    card: undefined,
    pullRequest: undefined,
    chosen: undefined,
    current: false,
    look: AGENT_ROW_LOOK.SIDEBAR,
    onPress: () => undefined,
    onOpenPullRequest: () => undefined,
    ...shown,
  });
}

function drawSidebarRow(
  agent: AgentSummary,
  shown: Partial<ComponentProps<typeof AgentListRow>> = {},
): HTMLElement {
  writeAppState(stateWith({}, {}));

  return mount(withQueryClient(rowOf(agent, agentsControl(), shown)));
}

function drawnRows(): (agent: AgentSummary) => boolean {
  writeAppState(
    stateWith(
      {},
      {
        [LIVE_READ.TRANSCRIPT]: {
          [REFUSED.id]: heldWith(sending(REFUSED, true)),
          [OPEN.id]: heldWith(sending(OPEN, true)),
          [DELIVERED.id]: heldWith(sending(DELIVERED, false)),
        },
      },
    ),
  );
  const agents = agentsControl();

  const container = mount(
    withQueryClient(
      createElement(
        "div",
        null,
        [REFUSED, OPEN, DELIVERED].map((agent) =>
          rowOf(agent, agents, { current: agent === OPEN }),
        ),
      ),
    ),
  );

  return (agent) => {
    const item =
      [...container.querySelectorAll("li")].find((each) =>
        each.textContent?.includes(agent.title ?? ""),
      ) ?? assert.fail(`no ${agent.title} row`);

    return item.querySelector('[role="img"][aria-label="Not delivered"]') !== null;
  };
}

test("a sidebar agent row whose message was refused is marked Not delivered until it is open", () => {
  const marked = drawnRows();

  assert.equal(marked(REFUSED), true);
  assert.equal(marked(OPEN), false, "the open agent shows its refusal on the line itself");
  assert.equal(marked(DELIVERED), false);
});

test("the Chief of Staff's sidebar row is marked as only theirs and offers a new agent in it", () => {
  const chief: ListedAgent = {
    ...coder("7f6e5d4c-3b2a-4190-8f7e-6d5c4b3a2f10", "Chief of Staff"),
    taskId: null,
    kind: AGENT_KIND.MANAGER,
    managerRole: MANAGER_ROLE.CHIEF_OF_STAFF,
    isPrivate: true,
    workspaceId: "0a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
    repository: null,
  };

  const container = drawSidebarRow(chief);

  expect(
    container.querySelector('button[aria-label="New agent in Chief of Staff"]'),
  ).not.toBeNull();
  expect(container.querySelector('[role="img"][aria-label="Only you"]')).not.toBeNull();
});

test("the card of an agent held at a usage cap says when it resets, and does not count it as working", () => {
  vi.useFakeTimers({ now: AT, toFake: ["Date"] });
  const agents = agentsControl();

  const held: AgentSummary = {
    ...coder("9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d", "Send the digest"),
    status: AGENT_STATUS.RUNNING,
    runStartedAt: AT - 60_000,
    turn: {
      id: "5d9f3b7c-2e4a-4f6b-8c8d-3e5f7a9b1c2d",
      queuedAt: AT,
      status: TURN_STATUS.QUEUED,
      waitsUntil: AT + 47 * 60_000,
      waitsOnCap: true,
    },
  };

  const container = mount(
    withQueryClient(
      createElement(AgentCard, { subject: listedRowSubject(held, AT, agents), models: [] }),
    ),
  );

  expect(container.textContent).toContain("At usage cap. Resets ");
  expect(container.textContent).not.toContain("Working");
  expect(container.querySelector('[aria-label="Working"]')).toBeNull();
});

test.each(Object.values(AGENT_ROW_LOOK))(
  "a %s row of an agent held at a usage cap says when it resets in place of its age",
  (look) => {
    vi.useFakeTimers({ now: AT, toFake: ["Date"] });
    const rested = coder("9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d", "Send the digest");

    const held: AgentSummary = {
      ...rested,
      status: AGENT_STATUS.RUNNING,
      turn: {
        id: "5d9f3b7c-2e4a-4f6b-8c8d-3e5f7a9b1c2d",
        queuedAt: AT,
        status: TURN_STATUS.QUEUED,
        waitsUntil: AT + 47 * 60_000,
        waitsOnCap: true,
      },
    };

    const at = AT - 4 * 60 * 60_000;

    writeAppState(stateWith({}, {}));
    const agents = agentsControl();
    const row = (agent: AgentSummary) => withQueryClient(rowOf(agent, agents, { at, look }));
    const { container, root } = mountRoot(row(held));
    expect(container.textContent).toContain("in 47m");
    expect(container.textContent).toContain("At usage cap. Resets ");
    expect(container.textContent).not.toContain("4h");

    vi.setSystemTime(AT + 50 * 60_000);
    act(() => root.render(row({ ...held })));
    expect(container.textContent).not.toContain("ago");

    act(() => root.render(row(rested)));
    expect(container.textContent).not.toContain("in 47m");
    expect(container.textContent).toContain("4h");
  },
);

function dropFile(on: Element, file: File): void {
  for (const type of ["dragover", "drop"]) {
    const event = new Event(type, { bubbles: true, cancelable: true });
    Object.defineProperty(event, "dataTransfer", {
      value: { types: ["Files"], files: [file], dropEffect: "none", getData: () => "" },
    });
    act(() => {
      on.dispatchEvent(event);
    });
  }
}

function Chat({ agentId, took }: { agentId: string; took: string[] }): null {
  useHandedDrops(
    agentId,
    (drop: HandedDrop) => {
      took.push(...drop.files.map((file) => file.name));

      return true;
    },
    true,
  );

  return null;
}

function droppedOnRow(agent: AgentSummary) {
  writeAppState(stateWith({}, {}));
  const agents = agentsControl();
  const took: string[] = [];
  let opened = false;

  const drawn = () =>
    withQueryClient(
      createElement(
        "div",
        null,
        rowOf(agent, agents, {
          onPress: () => {
            opened = true;
          },
        }),
        opened ? createElement(Chat, { agentId: agent.id, took }) : null,
      ),
    );

  const { container, root } = mountRoot(drawn());
  const row = container.querySelector("li button");
  expect(row).toBeInstanceOf(HTMLButtonElement);

  if (row !== null) dropFile(row, new File(["png"], "mockup.png", { type: "image/png" }));
  act(() => root.render(drawn()));

  return { opened, took };
}

test("a file dropped on a coding agent's sidebar row opens that agent with the file in its chat", () => {
  expect(droppedOnRow(OPEN)).toEqual({ opened: true, took: ["mockup.png"] });
});

test("a continued coding agent's row takes no drop, since its tab has no box to take it", () => {
  const continued: AgentSummary = {
    ...coder("3e2d1c0b-4a5f-4e6d-9c8b-7a6f5e4d3c2b", "Ship the tile"),
    continuedBy: [{ agentId: "9a8b7c6d-5e4f-4a3b-8c2d-1e0f9a8b7c6d", title: null, forked: false }],
  };

  expect(droppedOnRow(continued)).toEqual({ opened: false, took: [] });
});

function maskedWords(container: HTMLElement): readonly (string | null)[] {
  return [...container.querySelectorAll(`.${REPLAY_PRIVATE}`)].map((each) => each.textContent);
}

test("a sidebar agent row shows its waiting count and time in a replay, never its name", () => {
  const row = drawSidebarRow(
    coder("6b5a4f3e-2d1c-4b0a-9f8e-7d6c5b4a3f2e", "Fix the flaky login test"),
    { waits: 2 },
  );

  expect(row.querySelector("time")?.closest(`.${REPLAY_PRIVATE}`)).toBeNull();
  expect(row.querySelector(".ui-row-count")?.closest(`.${REPLAY_PRIVATE}`)).toBeNull();
  expect(maskedWords(row)).toContain("Fix the flaky login test");
});

test("a replay masks the name a member gave their Chief of Staff", () => {
  const chief = drawSidebarRow({
    ...coder("7c6b5a4f-3e2d-4c1b-8a9f-8e7d6c5b4a3f", "Friday"),
    kind: AGENT_KIND.MANAGER,
    managerRole: MANAGER_ROLE.CHIEF_OF_STAFF,
  });

  expect(maskedWords(chief)).toContain("Friday");
});

function markedFailed(
  agent: AgentSummary,
  parent?: Pick<ComponentProps<typeof AgentListRow>, "started" | "fold">,
): boolean {
  return drawSidebarRow(agent, parent).querySelector('[aria-label*="ailed"]') !== null;
}

test("a failed agent's sidebar row is marked failed until another agent continues it, and a fork leaves the mark", () => {
  const failed: AgentSummary = {
    ...coder("1c2d3e4f-5a6b-4c7d-8e9f-0a1b2c3d4e5f", "Fix the scroll jump"),
    status: AGENT_STATUS.FAILED,
  };

  const by = { agentId: "2d3e4f5a-6b7c-4d8e-9f0a-1b2c3d4e5f6a", title: null };

  expect(markedFailed(failed)).toBe(true);
  expect(markedFailed({ ...failed, continuedBy: [{ ...by, forked: true }] })).toBe(true);
  expect(markedFailed({ ...failed, continuedBy: [{ ...by, forked: false }] })).toBe(false);
});

test("an agent's row is marked for a failed agent it started only while that agent is folded away, and for its own failure always", () => {
  const parent = coder("4e5f6a7b-8c9d-4e0f-8a1b-2c3d4e5f6a7b", "Split the importer");
  const started = { working: 0, failed: 1 };
  const fold = (open: boolean) => ({ open, label: "Agents", onOpenChange: () => undefined });

  expect(markedFailed(parent, { started, fold: fold(false) })).toBe(true);
  expect(markedFailed(parent, { started, fold: fold(true) })).toBe(false);
  expect(
    markedFailed({ ...parent, status: AGENT_STATUS.FAILED }, { started, fold: fold(true) }),
  ).toBe(true);
});

test("pointing at a row's pull request asks the host to warm it, and leaving takes that back", () => {
  const pointed: ViewPointed[] = [];

  fakeActPort({
    [ACT_KIND.VIEW_WARM]: (payload) => {
      pointed.push(payload);

      return Promise.resolve();
    },
  });

  const listed = { ...OPEN, workspaceId: "workspace-acme" };

  const row = drawSidebarRow(listed, {
    pullRequest: {
      url: "https://github.com/acme/relay/pull/42",
      number: 42,
      title: "Rebase the docs",
      state: PULL_REQUEST_STATE.OPEN,
      checks: CHECK_SUMMARY.NONE,
      additions: 1,
      deletions: 1,
      changedFiles: 1,
    },
  });

  const chip = row.querySelector("[data-pull-request-state]") ?? assert.fail("no chip");

  act(() => {
    chip.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
    chip.dispatchEvent(new PointerEvent("pointerout", { bubbles: true }));
  });

  const view = {
    kind: WARM_VIEW.PULL_REQUEST,
    workspaceId: "workspace-acme",
    repository: "acme/relay",
    number: 42,
  };

  assert.deepEqual(pointed, [{ view }, {}]);
});

test("pointing at or focusing an agent's row asks the host to warm its task, and the open agent's row asks nothing", () => {
  const pointed: ViewPointed[] = [];

  fakeActPort({
    [ACT_KIND.VIEW_WARM]: (payload) => {
      pointed.push(payload);

      return Promise.resolve();
    },
  });

  const pointAt = (row: HTMLElement) => {
    const press = row.querySelector(".ui-list-row-main") ?? assert.fail("no press");

    act(() => {
      press.dispatchEvent(new PointerEvent("pointerover", { bubbles: true }));
      press.dispatchEvent(new PointerEvent("pointerout", { bubbles: true }));
      press.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
      press.dispatchEvent(new FocusEvent("focusout", { bubbles: true }));
    });
  };

  pointAt(drawSidebarRow(OPEN));
  const view = { kind: WARM_VIEW.TASK, taskId: `task-${OPEN.id}` };
  assert.deepEqual(pointed.splice(0), [{ view }, {}, { view }, {}]);

  pointAt(drawSidebarRow(OPEN, { current: true }));
  assert.deepEqual(pointed, []);
});

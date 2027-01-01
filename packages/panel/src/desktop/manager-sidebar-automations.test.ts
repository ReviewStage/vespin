// @vitest-environment jsdom

import { AUTOMATION_CALL_FAILURE, AUTOMATION_FOLLOW } from "@repo/features/automation-view";
import {
  AUTOMATION_SCOPE,
  AUTOMATION_TARGET,
  AUTOMATION_TRIGGER,
  type AutomationSummary,
  GITHUB_TRIGGER_EVENT,
} from "@repo/features/automation-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { PortActPayload } from "@repo/host/contract";
import { createMemoryHistory } from "@tanstack/react-router";
import { act, createElement, Fragment } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, assert, expect, onTestFinished, test } from "vitest";
import { type AnyAct, FAKE_ANSWER, type FakeActAnswer, fakeActs } from "../testing/app-bridge.js";
import { handHostReads, holdAutomations } from "../testing/app-state.js";
import { automation, button, settle, WORKSPACE } from "../testing/automations-page.js";
import { withQueryClient } from "../testing/copy-feedback.js";
import { tasksControl } from "../testing/tasks-control.js";
import { windowRouter } from "../testing/window-router.js";
import { ManagerSidebarAutomations, NewManagerAutomation } from "./manager-sidebar-automations.js";

const MANAGER = "5e6f7a8b-9c0d-4e1f-8a2b-3c4d5e6f7a8b";
const OTHER_MANAGER = "9a8b9c0d-1e2f-4a3b-8c4d-5e6f7a8b9c09";

const aimedAt = (agentId: string) => ({ kind: AUTOMATION_TARGET.SAME_AGENT, agentId }) as const;

const NOTES = automation(1, {
  name: "Weekly release notes",
  scope: AUTOMATION_SCOPE.WORKSPACE,
  target: aimedAt(MANAGER),
});

const CHECKS = automation(2, {
  name: "Failed checks on main",
  scope: AUTOMATION_SCOPE.WORKSPACE,
  trigger: { kind: AUTOMATION_TRIGGER.GITHUB, event: GITHUB_TRIGGER_EVENT.CHECK_FAILED },
  enabled: false,
  target: aimedAt(MANAGER),
});

const ELSEWHERE = [
  automation(3, { name: "Another manager's sweep", target: aimedAt(OTHER_MANAGER) }),
  automation(4, { name: "A new agent's sweep", target: { kind: AUTOMATION_TARGET.NEW_AGENT } }),
];

afterEach(() => window.localStorage.clear());

async function drawTab(listed: readonly AutomationSummary[]) {
  let standing = listed;
  const changes: PortActPayload<typeof ACT_KIND.AUTOMATIONS_CHANGE>[] = [];
  const runs: string[] = [];

  fakeActs({
    act: (request: AnyAct): Promise<FakeActAnswer> => {
      if (request.kind === ACT_KIND.AUTOMATIONS_RUN) {
        runs.push(request.payload.automationId);

        return Promise.resolve({
          status: FAKE_ANSWER.DONE,
          value: { failure: AUTOMATION_CALL_FAILURE.NOT_FOUND },
        });
      }

      if (request.kind !== ACT_KIND.AUTOMATIONS_CHANGE) {
        return Promise.resolve({ status: FAKE_ANSWER.REFUSED, reason: "Not in this test." });
      }

      const { automationId, change } = request.payload;
      const was = standing.find((each) => each.id === automationId);
      assert.ok(was, `no automation ${automationId}`);
      const changed = { ...was, ...change };
      changes.push(request.payload);
      standing = standing.map((each) => (each === was ? changed : each));
      host.lay();

      return Promise.resolve({ status: FAKE_ANSWER.DONE, value: { automation: changed } });
    },
  });

  const host = holdAutomations(handHostReads({}).deliverAutomations, {
    [AUTOMATION_FOLLOW.WORKSPACE]: () => ({ rows: standing }),
  });

  const router = windowRouter(
    createMemoryHistory({ initialEntries: [`/${WORKSPACE.id}/agent/${MANAGER}`] }),
  );

  const props = { tasks: tasksControl({ workspace: WORKSPACE }), managerId: MANAGER };
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  onTestFinished(() => act(() => root.unmount()));
  act(() =>
    root.render(
      router.provide(
        withQueryClient(
          createElement(
            Fragment,
            null,
            createElement(NewManagerAutomation, props),
            createElement(ManagerSidebarAutomations, props),
          ),
        ),
      ),
    ),
  );
  await settle();

  const names = () =>
    [...container.querySelectorAll(".automation-row-name")].map((each) => each.textContent);

  const press = async (name: string) => {
    act(() => button(name).click());
    await settle();
  };

  return { container, names, press, changes, runs, href: () => router.history.location.href };
}

test("lists the automations sent to this manager, each with its trigger, and no other's", async () => {
  const { container, names } = await drawTab([NOTES, CHECKS, ...ELSEWHERE]);

  expect(names().toSorted()).toEqual([CHECKS.name, NOTES.name]);
  expect(container.textContent).toContain("Weekdays at 9:00");
  expect(container.textContent).toContain("Hasn't run yet");
});

test("says only No automations when none is sent to this manager", async () => {
  const { container, names } = await drawTab(ELSEWHERE);

  expect(names()).toEqual([]);
  expect(container.textContent).toBe("No automations");
});

test("a row's switch turns its automation on and off", async () => {
  const { container, press, changes } = await drawTab([NOTES, CHECKS]);

  const checked = () =>
    container.querySelector(`[aria-label$="${CHECKS.name}"][role="switch"]`)?.ariaChecked;

  await press(`Turn on ${CHECKS.name}`);
  expect(changes).toEqual([{ automationId: CHECKS.id, change: { enabled: true } }]);

  await press(`Turn off ${CHECKS.name}`);
  expect(changes.at(-1)).toEqual({ automationId: CHECKS.id, change: { enabled: false } });
  expect(checked()).not.toBe("true");
});

test("a row opens its automation, and New automation opens one already sent to this manager", async () => {
  const { container, press, href } = await drawTab([NOTES]);

  act(() => container.querySelector<HTMLElement>(".ui-list-row-main")?.click());
  await settle();
  expect(href()).toBe(`/${WORKSPACE.id}/automation/${NOTES.id}`);

  await press("New automation");
  expect(href()).toBe(`/${WORKSPACE.id}/automations/new?target=${MANAGER}`);
});

test("a row's menu runs its automation now", async () => {
  const { container, runs } = await drawTab([NOTES]);

  act(() => {
    container
      .querySelector(".ui-list-row")
      ?.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
  });
  await settle();

  const runNow = [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')].find((each) =>
    each.textContent?.includes("Run now"),
  );

  assert.ok(runNow, "the menu offers Run now");
  act(() => runNow.click());
  await settle();
  expect(runs).toEqual([NOTES.id]);
});

// @vitest-environment jsdom

import assert from "node:assert/strict";
import { AGENT_KIND, AGENT_STATUS, type ListedAgent } from "@repo/features/agent-wire";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { FEATURE_FLAG } from "@repo/features/feature-flags";
import { LIVE_READ } from "@repo/features/live-wire";
import { PAGE_OWNER, PAGE_SHOWER, type PageLine } from "@repo/features/page-wire";
import { IDLE_TASKS_VIEW } from "@repo/features/tasks-view";
import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, onTestFinished, test } from "vitest";
import { installFlagClient } from "../feature-flags.js";
import { fixtureFlagClient } from "../feature-flags-fixture.js";
import { fakeAppBridge, fakeAppBridgeCalls } from "../testing/app-bridge.js";
import { handState, stateWith } from "../testing/app-state.js";
import { settleQueries, withQueryClient, writeAppState } from "../testing/copy-feedback.js";
import { ChipOrLink } from "./mention-chip.js";
import { useKnownNames, useNamesOf } from "./use-known-names.js";

const PAGE_ID = "6e8a0c2d-4f6b-4c8d-9e0f-2a4c6e8a0b1d";

const ITEM_ID = "7f9b1d3e-5a7c-4d9e-8f1a-3b5d7f9a1c2e";

let root: Root | undefined;

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
});

function pageTitled(title: string): PageLine {
  return {
    id: PAGE_ID,
    title,
    version: 1,
    at: 1,
    shownBy: { kind: PAGE_SHOWER.AGENT, agentId: "agent-alerts" },
  };
}

function holdPage(title: string): void {
  writeAppState(
    stateWith(
      {},
      {
        [LIVE_READ.PAGES]: {
          [PAGE_OWNER.TASK]: { alerts: { rows: [pageTitled(title)] } },
          [PAGE_OWNER.AGENT]: {},
        },
      },
    ),
  );
}

function PageName({ named }: { named: (name: string | undefined) => void }): null {
  named(
    useNamesOf({ kind: ENTITY_KIND.PAGE, taskId: "alerts", pageId: PAGE_ID }).pages.get(PAGE_ID),
  );

  return null;
}

test("a page's chip is named by its page's title as the window's state renames it", async () => {
  const names: (string | undefined)[] = [];
  holdPage("Alert funnel");
  root = createRoot(document.createElement("div"));
  act(() =>
    root?.render(withQueryClient(createElement(PageName, { named: (name) => names.push(name) }))),
  );
  await settleQueries();
  act(() => holdPage("Alert flow"));
  await settleQueries();

  assert.equal(names.at(-1), "Alert flow");
});

function ItemName({ named }: { named: (name: string | undefined) => void }): null {
  named(
    useNamesOf({ kind: ENTITY_KIND.INBOX_ITEM, taskId: "alerts", itemId: ITEM_ID }).inboxItems.get(
      ITEM_ID,
    ),
  );

  return null;
}

test("an Inbox thread's chip names the mention its stored title opens with", async () => {
  const names: (string | undefined)[] = [];
  writeAppState(
    stateWith(
      {},
      {
        inbox: {
          waiting: [
            {
              taskId: "alerts",
              items: [
                {
                  id: ITEM_ID,
                  agentId: "agent-alerts",
                  title:
                    "[@Grace Hopper](https://vespin.dev/acme/person/user-grace) approve the alert?",
                  postedAt: 1,
                },
              ],
            },
          ],
          tasks: [],
          failedRuns: [],
        },
      },
    ),
  );
  root = createRoot(document.createElement("div"));
  act(() =>
    root?.render(withQueryClient(createElement(ItemName, { named: (name) => names.push(name) }))),
  );
  await settleQueries();

  assert.equal(names.at(-1), "Grace Hopper approve the alert?");
});

const MANAGER: ListedAgent = {
  id: "3c1f6a2e-8b4d-4f7a-9e2c-5d6b7a8c9e0f",
  taskId: null,
  workspaceId: "workspace-acme",
  repository: null,
  model: "anthropic/claude-opus-5.5",
  effort: "high",
  title: "Performance",
  createdAt: 1,
  status: AGENT_STATUS.COMPLETED,
  turnId: null,
  kind: AGENT_KIND.MANAGER,
};

function ManagerName({ named }: { named: (name: string | undefined) => void }): null {
  named(useKnownNames().agents.get(MANAGER.id));

  return null;
}

test.each([
  ["its personal name alone", "Alex", true, "Alex"],
  ["its title while it has no personal name", null, true, "Performance"],
  ["its title while personal names are off", "Alex", false, "Performance"],
])("a Manager's chip and known name show %s", async (_, personalName, on, shown) => {
  const flags = fixtureFlagClient();
  onTestFinished(installFlagClient(flags));
  const known: (string | undefined)[] = [];
  const tasks = { ...IDLE_TASKS_VIEW, taskAgents: [{ ...MANAGER, personalName }] };
  handState({}, { tasks });
  fakeAppBridge({ ...fakeAppBridgeCalls(), wantTaskListRows: () => () => undefined });
  const host = document.createElement("div");
  root = createRoot(host);
  act(() =>
    root?.render(
      withQueryClient(
        createElement(
          Fragment,
          null,
          createElement(ChipOrLink, {
            href: `https://vespin.dev/acme/agent/${MANAGER.id}`,
            words: "Release",
            doors: {
              holder: undefined,
              place: { workspace: "acme", repository: null },
              anchors: new Set<string>(),
              onOpenTask: () => undefined,
              onOpenFile: undefined,
            },
          }),
          createElement(ManagerName, { named: (name) => known.push(name) }),
        ),
      ),
    ),
  );
  await settleQueries();
  act(() => flags.updateEarlyAccessFeatureEnrollment(FEATURE_FLAG.MANAGER_PERSONAL_NAME, on));
  await settleQueries();

  assert.equal(host.textContent, `agent ${shown}`);
  assert.equal(known.at(-1), shown);
});

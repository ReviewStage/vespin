// @vitest-environment jsdom

import assert from "node:assert/strict";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { LIVE_READ } from "@repo/features/live-wire";
import { PAGE_OWNER, PAGE_SHOWER, type PageLine } from "@repo/features/page-wire";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, test } from "vitest";
import { stateWith } from "../testing/app-state.js";
import { settleQueries, withQueryClient, writeAppState } from "../testing/copy-feedback.js";
import { useNamesOf } from "./use-known-names.js";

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

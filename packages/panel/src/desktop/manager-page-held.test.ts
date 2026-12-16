// @vitest-environment jsdom

import assert from "node:assert/strict";
import { MANAGER_VIEW } from "@repo/features/manager-overview-model";
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { beforeAll, expect, test } from "vitest";
import type { ManagerStep } from "../places/task-step.js";
import { handState, stateWith } from "../testing/app-state.js";
import { settleQueries, withQueryClient } from "../testing/copy-feedback.js";
import { ManagerPageHeld, ManagerPagesHeld, useManagerStep } from "./manager-page-held.js";

beforeAll(() => {
  globalThis.IS_REACT_ACT_ENVIRONMENT = true;
});

test.each([MANAGER_VIEW.INBOX, MANAGER_VIEW.CHAT_PINS])(
  "a step back to the %s tab stands the thread it had open beside it, or none",
  (view) => {
    const held = new ManagerPageHeld();
    held.besideThread.setState(() => "newer-root");

    held.stand({ view, threads: { agentId: "manager", itemId: "older-root" } });
    assert.equal(held.besideThread.state, "older-root");

    held.stand({ view, threads: undefined });
    assert.equal(held.besideThread.state, undefined);
  },
);

test.each([true, false])(
  "a Manager held on Transcript is stepped through history as Transcript only in Developer mode (%s)",
  async (developer) => {
    const settings = stateWith({}, {}).settings ?? assert.fail("the idle document has settings");
    handState(
      {},
      { settings: { ...settings, stored: { ...settings.stored, developerMode: developer } } },
    );
    const pages = new ManagerPagesHeld();
    pages.of("manager").view.setState(() => MANAGER_VIEW.TRANSCRIPT);
    const steps: (ManagerStep | undefined)[] = [];

    function Stepped(): null {
      steps.push(useManagerStep(pages, "manager", undefined));

      return null;
    }

    const root = createRoot(document.body.appendChild(document.createElement("div")));
    act(() => root.render(withQueryClient(createElement(Stepped))));
    await settleQueries();

    expect(steps.at(-1)?.view).toBe(developer ? MANAGER_VIEW.TRANSCRIPT : MANAGER_VIEW.MESSAGES);
    act(() => root.unmount());
  },
);

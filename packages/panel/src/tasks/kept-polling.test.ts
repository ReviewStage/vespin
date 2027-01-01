// @vitest-environment jsdom

import assert from "node:assert/strict";
import { AGENT_VIEWING } from "@repo/features/agent-viewers-wire";
import { ACT_KIND } from "@repo/host/acts";
import { KeptPane } from "@repo/ui";
import { Duration } from "effect";
import { act, createElement, type FunctionComponent, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, test, vi } from "vitest";
import { QueryProvider, queryClient } from "../query-client.js";
import { fakeActPort } from "../testing/app-bridge.js";
import { AgentViewers } from "./agent-viewers.js";
import { useWorkspaceMachines } from "./workspace-machines.js";

const asked: string[] = [];

const MACHINES_EVERY_MS = Duration.toMillis(Duration.seconds(30));

let root: Root | undefined;

beforeEach(() => {
  vi.useFakeTimers();
  asked.length = 0;
  fakeActPort({
    [ACT_KIND.AGENTS_VIEWERS]: async ({ agentId }) => {
      asked.push(ACT_KIND.AGENTS_VIEWERS);

      return { agentId, viewers: [] };
    },
    [ACT_KIND.WORKSPACE_MACHINES_READ]: async () => {
      asked.push(ACT_KIND.WORKSPACE_MACHINES_READ);

      return { machines: [] };
    },
  });
});

afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  queryClient.clear();
  vi.useRealTimers();
});

function Viewers() {
  return createElement(AgentViewers, { agentId: "agent-seats" });
}

function Machines() {
  useWorkspaceMachines("workspace-acme");

  return null;
}

async function drawKept(page: ReactElement, shown: boolean) {
  root ??= createRoot(document.createElement("div"));
  await act(async () => {
    root?.render(
      createElement(QueryProvider, null, createElement(KeptPane, { shown, children: page })),
    );
    await vi.advanceTimersByTimeAsync(0);
  });
}

async function pollsOnlyWhileShown(page: FunctionComponent, kind: string, everyMs: number) {
  const draw = (shown: boolean) => drawKept(createElement(page), shown);
  const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
  const reads = () => asked.filter((each) => each === kind).length;

  await draw(true);
  assert.equal(reads(), 1);
  await pass(everyMs);
  assert.equal(reads(), 2);

  await draw(false);
  await pass(everyMs * 5);
  await act(async () => {
    window.dispatchEvent(new Event("focus"));
    await vi.advanceTimersByTimeAsync(0);
  });
  assert.equal(reads(), 2);

  await draw(true);
  assert.equal(reads(), 3);
  await pass(everyMs);
  assert.equal(reads(), 4);
}

test("a kept page asks who is viewing its agent only while shown, and at once when shown again", () =>
  pollsOnlyWhileShown(Viewers, ACT_KIND.AGENTS_VIEWERS, AGENT_VIEWING.BEAT_EVERY_MS));

test("a kept page reads its workspace's machines only while shown, and at once when shown again", () =>
  pollsOnlyWhileShown(Machines, ACT_KIND.WORKSPACE_MACHINES_READ, MACHINES_EVERY_MS));

test("a reader that asks for no machines never redraws as its kept page hides and shows", async () => {
  let draws = 0;

  function Unasked() {
    draws += 1;
    useWorkspaceMachines("workspace-acme", false);

    return null;
  }

  const page = createElement(Unasked);

  await drawKept(page, true);
  const drawn = draws;

  await drawKept(page, false);
  await drawKept(page, true);
  assert.equal(draws, drawn);
  assert.deepEqual(asked, []);
});

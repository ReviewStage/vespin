// @vitest-environment jsdom

import type { QueuedMessage } from "@repo/features/agent-queue-wire";
import { taskListFollowing } from "@repo/host/task-list-following";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { TaskListCollectionsProvider } from "../task-list-collections.js";
import { fakeAppPlatform, QUIET_PANEL } from "../testing/app-platform.js";
import { AgentQueueDock } from "./agent-queue-dock.js";

const MESSAGES: readonly QueuedMessage[] = [
  { id: "queued-tests", text: "Run the tests", queuedBy: "" },
  { id: "queued-docs", text: "Update the docs", queuedBy: "", editing: true },
];

const roots: Root[] = [];

beforeEach(() => {
  fakeAppPlatform(QUIET_PANEL);
});

afterEach(() => {
  for (const root of roots.splice(0)) act(() => root.unmount());
  document.body.replaceChildren();
});

test("the queue counts its messages, masks their words, acts on each, and folds", () => {
  const onSteer = vi.fn();
  const onEdit = vi.fn();
  const onCancelEdit = vi.fn();
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  roots.push(root);

  act(() =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: new QueryClient() },
        createElement(TaskListCollectionsProvider, {
          collections: taskListFollowing().collections,
          children: createElement(AgentQueueDock, {
            messages: MESSAGES,
            paused: undefined,
            editing: undefined,
            onMove: vi.fn(),
            onSteer,
            onEdit,
            onCancelEdit,
            onDelete: vi.fn(),
            onResume: vi.fn(),
          }),
        }),
      ),
    ),
  );

  const summary = host.querySelector("summary");
  const [first, second] = host.querySelectorAll("li");

  const press = (row: Element | undefined, name: string) => {
    const button = [...(row?.querySelectorAll("button") ?? [])].find(
      (each) => each.textContent === name || each.getAttribute("aria-label") === name,
    );

    act(() => button?.click());
  };

  expect(summary?.textContent).toBe("2 queued");
  expect(first?.querySelector(".ph-mask")?.textContent).toBe("Run the tests");
  press(first, "Steer");
  press(first, "Edit");
  press(second, "Cancel");
  expect(onSteer).toHaveBeenCalledExactlyOnceWith(MESSAGES[0]);
  expect(onEdit).toHaveBeenCalledExactlyOnceWith(MESSAGES[0]);
  expect(onCancelEdit).toHaveBeenCalledExactlyOnceWith(MESSAGES[1]);

  act(() => summary?.click());
  expect(host.querySelectorAll("li")).toHaveLength(0);
});

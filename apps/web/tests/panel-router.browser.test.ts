import { createPanelRouter } from "@repo/panel/panel-router";
import { QueryClient } from "@tanstack/react-query";
import {
  createMemoryHistory,
  type HistoryState,
  Outlet,
  RouterProvider,
} from "@tanstack/react-router";
import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, onTestFinished, test, vi } from "vitest";

const DRAFTS = "/acme/drafts";
const SEARCH = "/acme/search";
const ROWS = 20;
const ROW_DRAW_MS = 8;

function SlowRow(): null {
  const drawnAt = performance.now() + ROW_DRAW_MS;

  while (performance.now() < drawnAt);

  return null;
}

function SearchPage(): React.JSX.Element {
  return createElement(
    "main",
    null,
    SEARCH,
    Array.from({ length: ROWS }, (_, row) => createElement(SlowRow, { key: row })),
  );
}

async function openedOn(href: string, state?: HistoryState) {
  const entries = createMemoryHistory({ initialEntries: [href] });

  if (state !== undefined) entries.replace(href, state);
  const router = createPanelRouter(entries, new QueryClient());
  const { routesById } = router;
  routesById.__root__.update({ component: Outlet });
  routesById["/places"].update({ component: Outlet });
  routesById["/places/$workspace/drafts"].update({
    component: () => createElement("main", null, DRAFTS),
  });
  routesById["/places/$workspace/search"].update({ component: SearchPage });

  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  root.render(createElement(RouterProvider, { router }));

  onTestFinished(() => {
    root.unmount();
    container.remove();
  });

  await vi.waitFor(() => expect(container.textContent).toBe(href));

  return { container, entries, router };
}

test("a move to another route draws its page before the next frame paints, however slow the page", async () => {
  const { container, router } = await openedOn(DRAFTS);
  const painted: { readonly routed: string | undefined; readonly drawn: string | null }[] = [];

  let frame = requestAnimationFrame(function paint() {
    painted.push({
      routed: router.state.matches.at(-1)?.pathname,
      drawn: container.textContent,
    });
    frame = requestAnimationFrame(paint);
  });

  onTestFinished(() => cancelAnimationFrame(frame));

  await router.navigate({ to: "/$workspace/search", params: { workspace: "acme" } });
  await vi.waitFor(() => expect(painted.at(-1)?.drawn).toBe(SEARCH));

  expect(painted.filter(({ routed, drawn }) => routed !== drawn)).toEqual([]);
});

test("a move to the place already standing keeps its history entry and the state on it", async () => {
  const step = { index: 3, place: { kind: "routed", address: DRAFTS } } as const;
  const { entries, router } = await openedOn(DRAFTS, { step });
  const standing = entries.location;

  await router.navigate({ to: "/$workspace/drafts", params: { workspace: "acme" } });

  expect(entries.length).toBe(1);
  expect(entries.location.state).toEqual(standing.state);
  expect(router.state.location.state.step).toEqual(step);
});

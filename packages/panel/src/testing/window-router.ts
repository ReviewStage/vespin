import { PANEL_PATH } from "@repo/features/link-home";
import {
  createMemoryHistory,
  RouterContextProvider,
  type RouterHistory,
} from "@tanstack/react-router";
import { createElement, type ReactElement } from "react";
import { createPanelRouter, PanelRouterProvider } from "../panel-router.js";
import { RoutedExitsProvider } from "../places/routed-exits.js";
import { testQueryClientNow } from "./copy-feedback.js";

export interface TestWindowRouter {
  readonly history: RouterHistory;
  readonly addresses: () => readonly string[];
  readonly at: () => number;
  readonly pendingAt: () => string | undefined;
  readonly provide: (element: ReactElement) => ReactElement;
  readonly drawn: () => ReactElement;
}

export function windowRouter(
  history: RouterHistory = createMemoryHistory({ initialEntries: [PANEL_PATH] }),
): TestWindowRouter {
  const router = createPanelRouter(history, testQueryClientNow());
  history.subscribe(() => router.updateLatestLocation());
  let entries: readonly string[] = [history.location.href];
  let at = 0;
  const clamp = (to: number) => Math.min(Math.max(to, 0), entries.length - 1);
  history.subscribe(({ location, action }) => {
    switch (action.type) {
      case "PUSH":
        entries = [...entries.slice(0, at + 1), location.href];
        at = entries.length - 1;

        return;
      case "REPLACE":
        entries = entries.with(at, location.href);

        return;
      case "BACK":
        at = clamp(at - 1);

        return;
      case "FORWARD":
        at = clamp(at + 1);

        return;
      case "GO":
        at = clamp(at + action.index);

        return;
    }
  });

  return {
    history,
    addresses: () => entries,
    at: () => at,
    pendingAt: () => (router.state.status === "pending" ? router.state.location.href : undefined),
    provide: (element) =>
      createElement(RouterContextProvider, {
        router,
        children: createElement(RoutedExitsProvider, null, element),
      }),
    drawn: () => createElement(PanelRouterProvider, { router }),
  };
}

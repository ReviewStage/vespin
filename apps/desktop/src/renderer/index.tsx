import { PANEL_PATH } from "@repo/features/link-home";
import { createPanelRouter, PanelRouterProvider } from "@repo/panel/panel-router";
import { queryClient } from "@repo/panel/query-client";
import { createMemoryHistory } from "@tanstack/react-router";
import { mountWindow } from "./window-root";

const ROUTE_KEY = "app.route";

const history = createMemoryHistory({
  initialEntries: [window.sessionStorage.getItem(ROUTE_KEY) ?? PANEL_PATH],
});

history.subscribe(() => window.sessionStorage.setItem(ROUTE_KEY, history.location.href));

const router = createPanelRouter(history, queryClient);

mountWindow(<PanelRouterProvider router={router} />, { timesStart: true });

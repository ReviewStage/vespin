import { PANEL_PATH } from "@repo/features/link-home";
import { createPanelRouter, PanelRouterProvider } from "@repo/panel/panel-router";
import { queryClient } from "@repo/panel/query-client";
import { createMemoryHistory } from "@tanstack/react-router";
import { mountWindow } from "./window-root";

const router = createPanelRouter(
  createMemoryHistory({ initialEntries: [PANEL_PATH] }),
  queryClient,
);

mountWindow(<PanelRouterProvider router={router} />, { timesStart: true });

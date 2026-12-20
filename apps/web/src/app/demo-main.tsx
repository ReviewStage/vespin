import "./app.css";
import { PANEL_PATH } from "@repo/features/link-home";
import { RUN_PROFILE } from "@repo/host/app-state";
import { createMemoryHistory } from "@tanstack/react-router";
import { DEMO_HTTP_CLIENT } from "./demo-http";
import { mountWebApp } from "./web-root";
import { webSentryBuild } from "./web-sentry";

const rootElement = document.getElementById("root");

if (!rootElement) throw new Error("The demo's root element is missing");

void mountWebApp(rootElement, {
  history: createMemoryHistory({ initialEntries: [PANEL_PATH] }),
  fixture: { profile: RUN_PROFILE.DEMO },
  httpClient: DEMO_HTTP_CLIENT,
  sentry: { ...webSentryBuild(), dsn: "" },
});

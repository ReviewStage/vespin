import { PANEL_PATH } from "@repo/features/link-home";
import { createPanelRouter, PanelRouterProvider } from "@repo/panel/panel-router";
import { queryClient } from "@repo/panel/query-client";
import { createMemoryHistory, type HistoryLocation } from "@tanstack/react-router";
import { Option, Schema } from "effect";
import { SharePickerHost } from "./share-picker/share-picker-host";
import { mountWindow } from "./window-root";

const ROUTE_KEY = "app.route";

const keptRoute = Schema.fromJsonString(
  Schema.Struct({ href: Schema.String, step: Schema.optional(Schema.Unknown) }),
);

function readRoute(): Option.Option<typeof keptRoute.Type> {
  try {
    return Schema.decodeUnknownOption(keptRoute)(window.sessionStorage.getItem(ROUTE_KEY));
  } catch {
    return Option.none();
  }
}

function keepRoute(location: HistoryLocation): void {
  try {
    const state: { readonly __TSR_index: number; readonly step?: unknown } = location.state;
    const route = { href: location.href, step: state.step };

    window.sessionStorage.setItem(ROUTE_KEY, Schema.encodeSync(keptRoute)(route));
  } catch {}
}

const route = readRoute();

const history = createMemoryHistory({
  initialEntries: [Option.match(route, { onNone: () => PANEL_PATH, onSome: ({ href }) => href })],
});

if (Option.isSome(route) && route.value.step !== undefined) {
  history.replace(route.value.href, { step: route.value.step });
}

history.subscribe(() => keepRoute(history.location));

const router = createPanelRouter(history, queryClient);

mountWindow(
  <>
    <PanelRouterProvider router={router} />
    <SharePickerHost />
  </>,
  { timesStart: true },
);

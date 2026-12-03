import {
  currentTaskPath,
  linkOf,
  type ReadLink,
  readShownLink,
  type ShownLink,
} from "@repo/features/link-grammar";
import { LINK_ORIGIN, PANEL_PATH } from "@repo/features/link-home";
import type { AppBridge } from "@repo/host/bridge";
import { opensAtItsRoute } from "@repo/panel/places/link-places";
import { savesStep } from "@repo/panel/places/window-steps";
import type { HistoryLocation, RouterHistory } from "@tanstack/react-router";

const PANEL_PATHS: ReadonlySet<string> = new Set([PANEL_PATH, `${PANEL_PATH}.html`]);

function linkHere(here: HistoryLocation): ShownLink | undefined {
  if (PANEL_PATHS.has(here.pathname.replace(/\/$/u, ""))) return undefined;

  return readShownLink(`${LINK_ORIGIN}${here.href}`);
}

function routedHere(link: ShownLink | undefined): link is ReadLink {
  return link !== undefined && "workspace" in link && opensAtItsRoute(link);
}

function addressOfLink(link: ReadLink, here: HistoryLocation): string {
  const url = new URL(linkOf(link.place, link.workspace));
  const own = new Set(url.searchParams.keys());

  for (const [key, value] of new URLSearchParams(here.search)) {
    if (!own.has(key)) url.searchParams.append(key, value);
  }

  const hash = url.hash === "" ? here.hash : url.hash;

  return `${url.pathname}${url.search}${hash}`;
}

function standAt(history: RouterHistory, address: string): void {
  if (address === history.location.href) return;
  history.replace(address, history.location.state);
  history.flush();
}

export function withLoadLink(bridge: AppBridge, history: RouterHistory): AppBridge {
  standAt(history, currentTaskPath(history.location.href));
  const here = savesStep(history.location) ? undefined : linkHere(history.location);

  if (routedHere(here)) standAt(history, addressOfLink(here, history.location));
  let loaded = routedHere(here) ? undefined : here;

  return {
    ...bridge,
    onShowLink: (listener) => {
      const stop = bridge.onShowLink(listener);

      const stopLanding = history.subscribe(({ location, action }) => {
        if (action.type === "PUSH" || action.type === "REPLACE" || savesStep(location)) return;
        const link = linkHere(location);

        if (link !== undefined && !routedHere(link)) listener(link);
      });

      const waiting = loaded;
      loaded = undefined;

      if (waiting !== undefined) listener(waiting);

      return () => {
        stop();
        stopLanding();
      };
    },
  };
}

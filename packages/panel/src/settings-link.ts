import type { Workspace } from "@repo/features/workspace-wire";
import {
  SETTINGS_VIEW,
  type SettingsLink,
  type SettingsSubPage,
  type SettingsView,
  settingsSubNamed,
  settingsViewNamed,
} from "@repo/settings/settings-views";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { useSettingsMachineStore } from "./places/routed-exits.js";
import { ROUTED_PLACE, useWindowPlace } from "./places/routed-places.js";

/**
 * settings-link.ts -- Settings as the router stands it: the page, whether its list stands, the workspace its address names, and the navigation a Settings link makes.
 *
 * Settings is a routed place (`panel-router.tsx`): its address is
 * `/<workspace>/settings`, its list, `/<workspace>/settings/<page>`, a
 * page, and `/<workspace>/settings/<page>/<sub>`, a page of that page's
 * own, as Workspace's GitHub, or the same under `/app` while the window
 * lists no workspace. What it shows is read from that address alone, so
 * going back to an entry shows what it showed: the page, Profile on its
 * list, which a wide room draws beside it, a page of its own only on its
 * page's address, and the workspace the Workspace page shows, the one its
 * address names, else the one the sidebar lists. The sidebar is left as it
 * was, because the task open behind Settings must still be the listed
 * workspace's when Back returns to it.
 *
 * Every Open Settings press names where it leads as a `SettingsLink`, which
 * is one navigation: entering Settings is a step after the place it was
 * opened from, and each page turned is a step after the one before, as a
 * narrow room's page opened from its list is, so Back returns to the page
 * last shown, and leaving Settings goes back past all of its pages to where
 * it was opened from (`WindowHistory`'s `away`). In a wide room, which draws
 * the page beside its list, the page already shown asked for again takes
 * the step standing in place, so its list's Profile pressed is no second
 * step of one screen. Its section is looked for by the door once its move
 * lands (`app.tsx`'s `goSettings`), and given up on quietly where it is not
 * drawn.
 */

/** Settings as the router stands it, and the doors that move it. */
export interface SettingsRoute {
  /** Whether Settings stands. */
  readonly standing: boolean;
  /** The page shown: the one its address names, else Profile, which it opens on. */
  readonly view: SettingsView;
  /** The page of the page's own its address names, as Workspace's GitHub, else none. */
  readonly sub: SettingsSubPage | undefined;
  /** Whether its page list stands rather than a page, which only a narrow room draws apart. */
  readonly listed: boolean;
  /** The workspace its address names, else the one the sidebar lists. */
  readonly workspaceId: string | undefined;
  /** The address of its page list, while it stands. */
  readonly listAddress: string | undefined;
  /** The address of the page a page of its own stands over, while one does. */
  readonly pageAddress: string | undefined;
  /** Goes to the page in Settings `link` names, under its workspace; its section is the door's to look for once the move lands. */
  readonly open: (link: SettingsLink) => void;
  /** Stands its page list in the page's place. */
  readonly list: () => void;
  /** Stands the page in the place of the page of its own over it. */
  readonly up: () => void;
}

/** The route of a pairing's link, `/connect/<code>`, which Settings' Hosts page opens from. */
const PAIRING_ROUTE = "/places/connect/$code";

/** Settings as the router stands it, over the account's `workspaces`, the sidebar listing `listedId`, in a room `narrow` or not. */
export function useSettingsRoute(input: {
  workspaces: readonly Workspace[];
  listedId: string | undefined;
  narrow: boolean;
}): SettingsRoute {
  const { workspaces, listedId, narrow } = input;
  const router = useRouter();
  const navigate = useNavigate();
  const here = useWindowPlace();
  const landings = useSettingsMachineStore();
  const standing = here.place === ROUTED_PLACE.SETTINGS;
  const { params } = here;
  const slug = standing ? params.workspace : undefined;
  const page = standing ? params.page : undefined;
  const named = workspaces.find((each) => each.slug === slug)?.id;
  const workspaceId = named ?? listedId;
  const listed = standing && page === undefined;
  const view = settingsViewNamed(page) ?? SETTINGS_VIEW.ACCOUNT;
  // Note that a page of the page's own stands only on its page's address, never on the list behind it.
  const sub = page === undefined ? undefined : settingsSubNamed(view, params.sub);

  const listAddress = !standing
    ? undefined
    : slug === undefined
      ? router.buildLocation({ to: "/app/settings" }).href
      : router.buildLocation({ to: "/$workspace/settings", params: { workspace: slug } }).href;

  const pageAddress =
    sub === undefined || page === undefined
      ? undefined
      : slug === undefined
        ? router.buildLocation({ to: "/app/settings/$page", params: { page } }).href
        : router.buildLocation({
            to: "/$workspace/settings/$page",
            params: { workspace: slug, page },
          }).href;

  // Settings goes under the workspace a link named, else the one it stands under, else the one the sidebar lists.
  const slugFor = (workspace: string | undefined): string | undefined =>
    workspaces.find((each) => each.id === workspace)?.slug ?? slug;

  const go = (
    to: string | undefined,
    under: string | undefined,
    replace: boolean,
    within?: SettingsSubPage,
  ) => {
    if (under === undefined) {
      if (to === undefined) void navigate({ to: "/app/settings", replace });
      else if (within !== undefined) {
        void navigate({
          to: "/app/settings/$page/$sub",
          params: { page: to, sub: within },
          replace,
        });
      } else void navigate({ to: "/app/settings/$page", params: { page: to }, replace });

      return;
    }

    if (to === undefined) {
      void navigate({ to: "/$workspace/settings", params: { workspace: under }, replace });
    } else if (within !== undefined) {
      void navigate({
        to: "/$workspace/settings/$page/$sub",
        params: { workspace: under, page: to, sub: within },
        replace,
      });
    } else {
      void navigate({
        to: "/$workspace/settings/$page",
        params: { workspace: under, page: to },
        replace,
      });
    }
  };

  const open = (link: SettingsLink) => {
    const { machineId } = link;

    // Note that a machine asked for again lands again, on the page already standing too, and a link naming none lands on none.
    landings.setState((held) => {
      const asks = held.asks + 1;

      return { asks, at: machineId === undefined ? undefined : { machineId, ask: asks } };
    });

    // Note that entering Settings in a narrow room stands it on its page list, which a link to the list keeps.
    const to = link.listed === true ? undefined : link.page;
    const within = to === undefined ? undefined : link.sub;
    const under = slugFor(link.workspaceId ?? workspaceId ?? listedId);

    // Note that a wide room's page already shown, under the workspace standing, is the screen standing.
    const shown =
      standing && !narrow && to === view && within === sub && under === slug && to !== undefined;

    // Note that Settings opened from a pairing's link loaded at its own address takes that entry's step in place, since the
    // link names no place to come back to.
    go(to, under, shown || here.leaf === PAIRING_ROUTE, within);
  };

  const list = () => {
    if (standing) go(undefined, slug, true);
  };

  const up = () => {
    if (sub !== undefined) go(page, slug, true);
  };

  return { standing, view, sub, listed, workspaceId, listAddress, pageAddress, open, list, up };
}

import { type Workspace, workspaceOfSlug } from "@repo/features/workspace-wire";
import {
  SETTINGS_VIEW,
  type SettingsLink,
  type SettingsSubPage,
  type SettingsView,
  settingsSubNamed,
  settingsViewNamed,
} from "@repo/settings/settings-views";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { useSettingsMachineStore, useSettingsUsageStore } from "./places/routed-exits.js";
import { ROUTED_PLACE, useWindowPlace } from "./places/routed-places.js";

export interface SettingsRoute {
  readonly standing: boolean;
  readonly view: SettingsView;
  readonly sub: SettingsSubPage | undefined;
  readonly listed: boolean;
  readonly workspaceId: string | undefined;
  readonly listAddress: string | undefined;
  readonly pageAddress: string | undefined;
  readonly open: (link: SettingsLink) => void;
  readonly list: () => void;
  readonly up: () => void;
}

const PAIRING_ROUTE = "/places/connect/$code";

export function useSettingsPreload(): (workspace: string | undefined) => void {
  const router = useRouter();

  return (workspace) => {
    void (workspace === undefined
      ? router.preloadRoute({ to: "/app/settings" })
      : router.preloadRoute({ to: "/$workspace/settings", params: { workspace } }));
  };
}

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
  const usageLandings = useSettingsUsageStore();
  const standing = here.place === ROUTED_PLACE.SETTINGS;
  const { params } = here;
  const slug = standing ? params.workspace : undefined;
  const page = standing ? params.page : undefined;
  const named = slug === undefined ? undefined : workspaceOfSlug(workspaces, slug)?.id;
  const workspaceId = named ?? listedId;
  const listed = standing && page === undefined;
  const view = settingsViewNamed(page) ?? SETTINGS_VIEW.ACCOUNT;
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
    const { machineId, usageManager } = link;
    const linked = link.workspaceId ?? workspaceId ?? listedId;

    landings.setState((held) => {
      const asks = held.asks + 1;

      return { asks, at: machineId === undefined ? undefined : { machineId, ask: asks } };
    });

    usageLandings.setState((held) => {
      const asks = held.asks + 1;

      return {
        asks,
        at:
          usageManager === undefined || linked === undefined
            ? undefined
            : { workspaceId: linked, manager: usageManager, ask: asks },
      };
    });

    const to = link.listed === true ? undefined : link.page;
    const within = to === undefined ? undefined : link.sub;
    const under = slugFor(linked);

    const shown =
      standing && !narrow && to === view && within === sub && under === slug && to !== undefined;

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

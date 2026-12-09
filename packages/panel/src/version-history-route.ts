import { type RegisteredRouter, useNavigate, useRouter } from "@tanstack/react-router";
import { useRoutedExits } from "./places/routed-exits.js";
import { ROUTED_PLACE, routedPlaceOf, useWindowPlaceAt } from "./places/routed-places.js";
import { type RouteAccess, useRouteAccess } from "./route-gates.js";
import type { HistorySpot } from "./tasks/use-description-history.js";

const VERSION_PAGE = {
  LIST: "list",
  VERSION: "version",
  SECTIONS: "sections",
  SECTION: "section",
} as const;

type VersionPage = (typeof VERSION_PAGE)[keyof typeof VERSION_PAGE];

const VERSION_LEAF = {
  "/version-history/$workspace/task/$taskId/versions": VERSION_PAGE.LIST,
  "/version-history/$workspace/task/$taskId/version/$revision/": VERSION_PAGE.VERSION,
  "/version-history/$workspace/task/$taskId/version/$revision/sections": VERSION_PAGE.SECTIONS,
  "/version-history/$workspace/task/$taskId/version/$revision/section/$heading":
    VERSION_PAGE.SECTION,
} as const;

const VERSION_LIST: HistorySpot = { revision: undefined, opened: undefined, listed: true };

function revisionOf(step: string | undefined): number | undefined {
  const revision = Number(step);

  return Number.isSafeInteger(revision) ? revision : undefined;
}

function spotOf(
  leaf: string | undefined,
  params: Readonly<Record<string, string | undefined>>,
): HistorySpot | undefined {
  const page: VersionPage | undefined = Object.entries(VERSION_LEAF).find(
    ([id]) => id === leaf,
  )?.[1];

  if (page === undefined) return undefined;

  if (page === VERSION_PAGE.LIST) return VERSION_LIST;
  const revision = revisionOf(params.revision);

  if (revision === undefined) return VERSION_LIST;

  switch (page) {
    case VERSION_PAGE.VERSION:
      return { revision, opened: undefined, listed: false };
    case VERSION_PAGE.SECTIONS:
      return { revision, opened: { seq: revision, heading: undefined }, listed: true };
    case VERSION_PAGE.SECTION:
      return { revision, opened: { seq: revision, heading: params.heading }, listed: false };
  }
}

function addressOf(
  router: RegisteredRouter,
  spot: HistorySpot,
  workspace: string,
  taskId: string,
): string {
  const { revision, opened } = spot;

  if (revision !== undefined && opened !== undefined) {
    const seq = String(opened.seq);

    if (opened.heading === undefined || spot.listed === true) {
      return router.buildLocation({
        to: "/$workspace/task/$taskId/version/$revision/sections",
        params: { workspace, taskId, revision: seq },
      }).href;
    }

    return router.buildLocation({
      to: "/$workspace/task/$taskId/version/$revision/section/$heading",
      params: { workspace, taskId, revision: seq, heading: opened.heading },
    }).href;
  }

  if (revision === undefined || spot.listed === true) {
    return router.buildLocation({
      to: "/$workspace/task/$taskId/versions",
      params: { workspace, taskId },
    }).href;
  }

  return router.buildLocation({
    to: "/$workspace/task/$taskId/version/$revision",
    params: { workspace, taskId, revision: String(revision) },
  }).href;
}

export interface VersionHistoryRoute {
  readonly open: boolean;
  readonly workspace: string | undefined;
  readonly task: string | undefined;
  readonly spot: HistorySpot | undefined;
  readonly listAddress: string | undefined;
  readonly onOpen: (workspace: string, task: string, spot?: HistorySpot) => void;
  readonly onMove: (spot: HistorySpot) => void;
  readonly onClose: () => void;
  readonly onGiveWay: () => void;
  readonly onPreload: (workspace: string, task: string) => void;
}

function standingOf(
  leaf: string | undefined,
  params: Readonly<Record<string, string | undefined>>,
): { readonly workspace: string; readonly task: string; readonly spot: HistorySpot } | undefined {
  const spot = spotOf(leaf, params);
  const { workspace, taskId } = params;

  if (spot === undefined || workspace === undefined || taskId === undefined) return undefined;

  return { workspace, task: taskId, spot };
}

function standingNowOf(
  router: ReturnType<typeof useRouter>,
  access: RouteAccess,
): ReturnType<typeof standingOf> {
  const matches = router.matchRoutes(router.history.location.pathname);

  if (routedPlaceOf(matches, access) !== ROUTED_PLACE.VERSION_HISTORY) return undefined;
  const last = matches.at(-1);

  return standingOf(last?.routeId, last?.params ?? {});
}

export function useVersionHistoryExits(): Pick<VersionHistoryRoute, "onGiveWay" | "onPreload"> {
  const router = useRouter();
  const navigate = useNavigate();
  const access = useRouteAccess();

  const onGiveWay = () => {
    const now = standingNowOf(router, access);

    if (now === undefined) return;
    void navigate({
      to: "/$workspace/task/$taskId",
      params: { workspace: now.workspace, taskId: now.task },
      replace: true,
    });
  };

  const onPreload = (into: string, named: string) =>
    void router.preloadRoute({
      to: "/$workspace/task/$taskId/versions",
      params: { workspace: into, taskId: named },
    });

  return { onGiveWay, onPreload };
}

export function useVersionHistoryRoute(input: { narrow: boolean }): VersionHistoryRoute {
  const exits = useRoutedExits();
  const router = useRouter();
  const navigate = useNavigate();
  const here = useWindowPlaceAt(ROUTED_PLACE.VERSION_HISTORY);
  const access = useRouteAccess();
  const { onGiveWay, onPreload } = useVersionHistoryExits();
  const standing = here === undefined ? undefined : standingOf(here.leaf, here.params);

  const standingNow = () => standingNowOf(router, access);

  const go = (href: string, replace: boolean) => {
    if (href === router.history.location.href) {
      exits.stay();

      return;
    }

    void navigate({ href, replace });
  };

  const onOpen = (into: string, named: string, at: HistorySpot = VERSION_LIST) => {
    const now = standingNow();
    const same = now?.workspace === into && now.task === named;
    go(addressOf(router, at, into, named), same);
  };

  const onMove = (to: HistorySpot) => {
    const now = standingNow();

    if (now === undefined) return;
    const opensItem = input.narrow && now.spot.listed === true && to.listed !== true;
    go(addressOf(router, to, now.workspace, now.task), !opensItem);
  };

  const listAddress =
    standing === undefined || standing.spot.listed === true
      ? undefined
      : addressOf(router, { ...standing.spot, listed: true }, standing.workspace, standing.task);

  return {
    open: standing !== undefined,
    workspace: standing?.workspace,
    task: standing?.task,
    spot: standing?.spot,
    listAddress,
    onOpen,
    onMove,
    onClose: () => exits.leave(),
    onGiveWay,
    onPreload,
  };
}

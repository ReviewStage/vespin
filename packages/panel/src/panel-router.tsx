import type { PANEL_PATH } from "@repo/features/link-home";
import { SETTINGS_VIEW, settingsPageFoldedInto } from "@repo/settings/settings-views";
import { ScrollPlacesContext } from "@repo/ui";
import { ReloadState } from "@repo/ui/error-boundary";
import { loadMarkdown, markdownLoaded } from "@repo/ui/markdown-load";
import type { WireBoundaryInput } from "@repo/wire";
import type { QueryClient } from "@tanstack/react-query";
import {
  type AnyRoute,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  type ErrorComponentProps,
  notFound,
  type RouterHistory,
  RouterProvider,
  redirect,
  useMatch,
  useRouter,
} from "@tanstack/react-router";
import { Schema } from "effect";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { App } from "./app.js";
import {
  AdminRouteLoading,
  AgentPlace,
  AutomationsRouteLoading,
  BoardRouteLoading,
  HomePlace,
  InboxPlace,
  PersonRouteLoading,
  SettingsRouteLoading,
  ShellPlaces,
  StatePlace,
  UnknownWorkspacePlace,
  VersionHistoryRouteLoading,
} from "./desktop/desktop-shell.js";
import { DraftsPlace } from "./desktop/drafts-place.js";
import {
  PLACE_ON_DEMAND,
  type PlaceOnDemand,
  prefetchAgentPlaces,
  prefetchDescriptionComments,
} from "./desktop/pages-on-demand.js";
import { SearchPlace } from "./desktop/search-place.js";
import { notePlaceAsked, notePlaceDrawn } from "./panel-spans.js";
import { DocumentPlaces } from "./places/scroll-kept.js";
import { movesNowhere } from "./places/window-steps.js";
import {
  adminRouteStands,
  pathUnder,
  type RouteAccess,
  routeAccessIn,
  sameRouteAccess,
  settingsPageRouteStands,
  settingsSubRouteStands,
  UNREAD_ROUTE_ACCESS,
  useRouteAccess,
  workspaceRouteStands,
} from "./route-gates.js";
import { noteSurfaceNavigation } from "./surface-open-span.js";

const taskSearchSchema = Schema.toStandardSchemaV1(
  Schema.StructWithRest(Schema.Struct({ comment: Schema.optionalKey(Schema.String) }), [
    Schema.Record(Schema.String, Schema.String),
  ]),
);

function readSearch(search: string): Record<string, string> {
  return Object.fromEntries(new URLSearchParams(search));
}

function writeSearch(search: Readonly<Record<string, WireBoundaryInput>>): string {
  const written = new URLSearchParams(
    Object.entries(search).flatMap(([key, value]) =>
      value === undefined ? [] : [[key, String(value)]],
    ),
  ).toString();

  return written === "" ? "" : `?${written}`;
}

/** @public */
export interface PanelRouterContext {
  readonly queryClient: QueryClient;
  readonly access: RouteAccess;
}

function reloadDocument(): void {
  location.reload();
}

function RouteFailed({ reset }: ErrorComponentProps): React.JSX.Element {
  const router = useRouter();
  const loadFailed = useMatch({ strict: false, select: (match) => match.status === "error" });

  const reload = () => {
    if (loadFailed) {
      reloadDocument();

      return;
    }

    reset();
    void router.invalidate();
  };

  return <ReloadState onReload={reload} />;
}

const LAZY_ROUTE = {
  pendingMs: 0,
  pendingMinMs: 0,
  errorComponent: RouteFailed,
} as const;

const rootRoute = createRootRouteWithContext<PanelRouterContext>()({ component: App });

function markdownFirst(): Promise<void> | undefined {
  return markdownLoaded() ? undefined : loadMarkdown();
}

const placesRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "places",
  component: ShellPlaces,
});

const appRoute = createRoute({
  getParentRoute: () => placesRoute,
  path: "/app" satisfies typeof PANEL_PATH,
  component: HomePlace,
});

const connectRoute = createRoute({
  getParentRoute: () => placesRoute,
  path: "/connect/$code",
  component: StatePlace,
});

const workspaceRoute = createRoute({ getParentRoute: () => placesRoute, path: "/$workspace" });

const homeRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "/",
  beforeLoad: ({ context, params }) => {
    if (workspaceRouteStands(params.workspace, context.access)) return;
    throw notFound();
  },
  component: HomePlace,
  notFoundComponent: UnknownWorkspacePlace,
});

const boardRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "tasks",
  beforeLoad: ({ context, params }) => {
    if (workspaceRouteStands(params.workspace, context.access)) return;
    throw redirect({ to: "/$workspace", params: { workspace: params.workspace }, replace: true });
  },
  pendingComponent: BoardRouteLoading,
  ...LAZY_ROUTE,
}).lazy(() => import("./desktop/board-route.lazy.js").then((loaded) => loaded.boardLazyRoute));

const draftsRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "drafts",
  beforeLoad: ({ context, params }) => {
    if (workspaceRouteStands(params.workspace, context.access)) return;
    throw redirect({ to: "/$workspace", params: { workspace: params.workspace }, replace: true });
  },
  component: DraftsPlace,
});

const searchRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "search",
  beforeLoad: ({ context, params }) => {
    if (workspaceRouteStands(params.workspace, context.access)) return;
    throw redirect({ to: "/$workspace", params: { workspace: params.workspace }, replace: true });
  },
  component: SearchPlace,
});

const machinesRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "machines",
  beforeLoad: ({ context, params }) => {
    if (!workspaceRouteStands(params.workspace, context.access)) {
      throw redirect({ to: "/$workspace", params: { workspace: params.workspace }, replace: true });
    }

    throw redirect({
      to: "/$workspace/settings/$page",
      params: { workspace: params.workspace, page: SETTINGS_VIEW.MACHINES },
      replace: true,
    });
  },
});

const taskRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "task/$taskId",
  component: StatePlace,
  loader: markdownFirst,
});

const taskIndexRoute = createRoute({
  getParentRoute: () => taskRoute,
  path: "/",
  validateSearch: taskSearchSchema,
});

const taskPageRoute = createRoute({
  getParentRoute: () => taskRoute,
  path: "page/$pageId",
  validateSearch: taskSearchSchema,
});

const taskFileRoute = createRoute({
  getParentRoute: () => taskRoute,
  path: "files/$mediaId",
  validateSearch: taskSearchSchema,
});

const taskInboxItemRoute = createRoute({ getParentRoute: () => taskRoute, path: "inbox/$itemId" });

const taskInboxMessageRoute = createRoute({
  getParentRoute: () => taskRoute,
  path: "inbox/$itemId/message/$messageId",
});

const taskAgentRoute = createRoute({ getParentRoute: () => taskRoute, path: "agent/$agentId" });

const taskAgentIndexRoute = createRoute({ getParentRoute: () => taskAgentRoute, path: "/" });

const taskAgentWorkerRoute = createRoute({
  getParentRoute: () => taskAgentRoute,
  path: "worker/$callId",
});

const taskAgentChangesRoute = createRoute({
  getParentRoute: () => taskAgentRoute,
  path: "changes",
});

const taskAgentChangesIndexRoute = createRoute({
  getParentRoute: () => taskAgentChangesRoute,
  path: "/",
});

const taskAgentThreadRoute = createRoute({
  getParentRoute: () => taskAgentChangesRoute,
  path: "$view/thread/$threadId",
});

const taskAgentMessageRoute = createRoute({
  getParentRoute: () => taskAgentRoute,
  path: "message/$messageId",
});

const agentRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "agent/$agentId",
  component: AgentPlace,
  loader: markdownFirst,
});

const mailSearchSchema = Schema.toStandardSchemaV1(
  Schema.Struct({ thread: Schema.optionalKey(Schema.String) }),
);

const agentIndexRoute = createRoute({
  getParentRoute: () => agentRoute,
  path: "/",
  validateSearch: mailSearchSchema,
});

const agentWorkerRoute = createRoute({ getParentRoute: () => agentRoute, path: "worker/$callId" });

const agentChangesRoute = createRoute({ getParentRoute: () => agentRoute, path: "changes" });

const agentChangesIndexRoute = createRoute({ getParentRoute: () => agentChangesRoute, path: "/" });

const agentThreadRoute = createRoute({
  getParentRoute: () => agentChangesRoute,
  path: "$view/thread/$threadId",
});

const agentMessageRoute = createRoute({
  getParentRoute: () => agentRoute,
  path: "message/$messageId",
});

const agentPageRoute = createRoute({
  getParentRoute: () => agentRoute,
  path: "page/$pageId",
  validateSearch: taskSearchSchema,
});

const agentFileRoute = createRoute({
  getParentRoute: () => agentRoute,
  path: "files/$mediaId",
  validateSearch: taskSearchSchema,
});

const agentInboxItemRoute = createRoute({
  getParentRoute: () => agentRoute,
  path: "inbox/$itemId",
});

const agentInboxMessageRoute = createRoute({
  getParentRoute: () => agentRoute,
  path: "inbox/$itemId/message/$messageId",
});

const inboxRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "inbox",
  beforeLoad: ({ context, params, location }) => {
    const { listed } = context.access;

    if (!context.access.inbox) {
      throw redirect({ to: "/$workspace", params: { workspace: params.workspace }, replace: true });
    }

    if (workspaceRouteStands(params.workspace, context.access) || listed === undefined) return;
    throw redirect({
      href: `${pathUnder(location.pathname, listed)}${location.searchStr}`,
      replace: true,
    });
  },
  component: InboxPlace,
  loader: markdownFirst,
});

const inboxIndexRoute = createRoute({
  getParentRoute: () => inboxRoute,
  path: "/",
  validateSearch: mailSearchSchema,
});

const inboxTaskRoute = createRoute({ getParentRoute: () => inboxRoute, path: "task/$taskId" });

const inboxItemSearchSchema = Schema.toStandardSchemaV1(
  Schema.Record(Schema.String, Schema.String),
);

const inboxItemRoute = createRoute({
  getParentRoute: () => inboxRoute,
  path: "$itemId",
  validateSearch: inboxItemSearchSchema,
});

const inboxMessageRoute = createRoute({
  getParentRoute: () => inboxRoute,
  path: "$itemId/message/$messageId",
});

const automationPagesRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  id: "automation-pages",
  beforeLoad: ({ context, params, location }) => {
    const { listed } = context.access;

    if (workspaceRouteStands(params.workspace, context.access) || listed === undefined) return;
    throw redirect({ href: pathUnder(location.pathname, listed), replace: true });
  },
  pendingComponent: AutomationsRouteLoading,
  loader: markdownFirst,
  ...LAZY_ROUTE,
}).lazy(() =>
  import("./desktop/automations-route.lazy.js").then((loaded) => loaded.automationsLazyRoute),
);

const automationsRoute = createRoute({
  getParentRoute: () => automationPagesRoute,
  path: "automations",
});

const automationsIndexRoute = createRoute({ getParentRoute: () => automationsRoute, path: "/" });

const automationsRunsRoute = createRoute({ getParentRoute: () => automationsRoute, path: "runs" });

const automationsNewSearchSchema = Schema.toStandardSchemaV1(
  Schema.StructWithRest(
    Schema.Struct({
      preset: Schema.optionalKey(Schema.String),
      target: Schema.optionalKey(Schema.String),
      proposal: Schema.optionalKey(Schema.String),
    }),
    [Schema.Record(Schema.String, Schema.String)],
  ),
);

const automationsNewRoute = createRoute({
  getParentRoute: () => automationsRoute,
  path: "new",
  validateSearch: automationsNewSearchSchema,
});

const automationRoute = createRoute({
  getParentRoute: () => automationPagesRoute,
  path: "automation/$automationId",
});

const automationIndexRoute = createRoute({ getParentRoute: () => automationRoute, path: "/" });

const automationRunsRoute = createRoute({ getParentRoute: () => automationRoute, path: "runs" });

const automationRunRoute = createRoute({
  getParentRoute: () => automationRoute,
  path: "run/$runId",
});

const personRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "person/$userId",
  beforeLoad: ({ context, params }) => {
    const { listed } = context.access;

    if (workspaceRouteStands(params.workspace, context.access) || listed === undefined) return;
    throw redirect({
      to: "/$workspace/person/$userId",
      params: { workspace: listed, userId: params.userId },
      replace: true,
    });
  },
  pendingComponent: PersonRouteLoading,
  loader: markdownFirst,
  ...LAZY_ROUTE,
}).lazy(() => import("./desktop/person-route.lazy.js").then((loaded) => loaded.personLazyRoute));

const adminRoute = createRoute({
  getParentRoute: () => workspaceRoute,
  path: "admin",
  beforeLoad: ({ context, params }) => {
    if (adminRouteStands(context.access)) return;
    throw redirect({ to: "/$workspace", params: { workspace: params.workspace }, replace: true });
  },
  pendingComponent: AdminRouteLoading,
  ...LAZY_ROUTE,
}).lazy(() => import("./desktop/admin-route.lazy.js").then((loaded) => loaded.adminLazyRoute));

const adminIndexRoute = createRoute({ getParentRoute: () => adminRoute, path: "/" });

const adminSectionRoute = createRoute({ getParentRoute: () => adminRoute, path: "$section" });

const adminUserRoute = createRoute({ getParentRoute: () => adminRoute, path: "user/$userId" });

const adminWorkspaceRoute = createRoute({
  getParentRoute: () => adminRoute,
  path: "workspace/$workspaceId",
});

const adminDayRoute = createRoute({ getParentRoute: () => adminRoute, path: "day/$day" });

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/$workspace/settings",
  pendingComponent: SettingsRouteLoading,
  loader: markdownFirst,
  ...LAZY_ROUTE,
}).lazy(() =>
  import("./desktop/settings-route.lazy.js").then((loaded) => loaded.settingsLazyRoute),
);

const settingsIndexRoute = createRoute({ getParentRoute: () => settingsRoute, path: "/" });

const settingsPageRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "$page",
  beforeLoad: ({ context, params }) => {
    const folded = settingsPageFoldedInto(params.page);

    if (folded !== undefined) {
      throw redirect({
        to: "/$workspace/settings/$page",
        params: { workspace: params.workspace, page: folded },
        replace: true,
      });
    }

    if (settingsPageRouteStands(params.page, context.access, params.workspace)) return;
    throw redirect({
      to: "/$workspace/settings/$page",
      params: { workspace: params.workspace, page: SETTINGS_VIEW.ACCOUNT },
      replace: true,
    });
  },
});

const settingsSubPageRoute = createRoute({
  getParentRoute: () => settingsRoute,
  path: "$page/$sub",
  beforeLoad: ({ context, params }) => {
    const folded = settingsPageFoldedInto(params.page);

    if (folded !== undefined) {
      throw redirect({
        to: "/$workspace/settings/$page/$sub",
        params: { workspace: params.workspace, page: folded, sub: params.sub },
        replace: true,
      });
    }

    if (!settingsPageRouteStands(params.page, context.access, params.workspace)) {
      throw redirect({
        to: "/$workspace/settings/$page",
        params: { workspace: params.workspace, page: SETTINGS_VIEW.ACCOUNT },
        replace: true,
      });
    }

    if (settingsSubRouteStands(params.page, params.sub)) return;
    throw redirect({
      to: "/$workspace/settings/$page",
      params: { workspace: params.workspace, page: params.page },
      replace: true,
    });
  },
});

const versionHistoryRoute = createRoute({
  getParentRoute: () => rootRoute,
  id: "version-history",
  pendingComponent: VersionHistoryRouteLoading,
  loader: markdownFirst,
  ...LAZY_ROUTE,
}).lazy(() =>
  import("./desktop/version-history-route.lazy.js").then(
    (loaded) => loaded.versionHistoryLazyRoute,
  ),
);

const taskVersionsRoute = createRoute({
  getParentRoute: () => versionHistoryRoute,
  path: "/$workspace/task/$taskId/versions",
});

const taskVersionRoute = createRoute({
  getParentRoute: () => versionHistoryRoute,
  path: "/$workspace/task/$taskId/version/$revision",
});

const taskVersionIndexRoute = createRoute({ getParentRoute: () => taskVersionRoute, path: "/" });

const taskVersionSectionsRoute = createRoute({
  getParentRoute: () => taskVersionRoute,
  path: "sections",
});

const taskVersionSectionRoute = createRoute({
  getParentRoute: () => taskVersionRoute,
  path: "section/$heading",
});

const appSettingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/app/settings" satisfies `${typeof PANEL_PATH}/settings`,
  pendingComponent: SettingsRouteLoading,
  loader: markdownFirst,
  ...LAZY_ROUTE,
}).lazy(() =>
  import("./desktop/settings-route.lazy.js").then((loaded) => loaded.appSettingsLazyRoute),
);

const appSettingsIndexRoute = createRoute({ getParentRoute: () => appSettingsRoute, path: "/" });

const appSettingsPageRoute = createRoute({
  getParentRoute: () => appSettingsRoute,
  path: "$page",
  beforeLoad: ({ context, params }) => {
    const folded = settingsPageFoldedInto(params.page);

    if (folded !== undefined) {
      throw redirect({ to: "/app/settings/$page", params: { page: folded }, replace: true });
    }

    if (settingsPageRouteStands(params.page, context.access)) return;
    throw redirect({
      to: "/app/settings/$page",
      params: { page: SETTINGS_VIEW.ACCOUNT },
      replace: true,
    });
  },
});

const appSettingsSubPageRoute = createRoute({
  getParentRoute: () => appSettingsRoute,
  path: "$page/$sub",
  beforeLoad: ({ context, params }) => {
    const folded = settingsPageFoldedInto(params.page);

    if (folded !== undefined) {
      throw redirect({
        to: "/app/settings/$page/$sub",
        params: { page: folded, sub: params.sub },
        replace: true,
      });
    }

    if (!settingsPageRouteStands(params.page, context.access)) {
      throw redirect({
        to: "/app/settings/$page",
        params: { page: SETTINGS_VIEW.ACCOUNT },
        replace: true,
      });
    }

    if (settingsSubRouteStands(params.page, params.sub)) return;
    throw redirect({ to: "/app/settings/$page", params: { page: params.page }, replace: true });
  },
});

const nowhereRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "$",
  beforeLoad: () => {
    throw redirect({ to: "/app", replace: true });
  },
});

const routeTree = rootRoute.addChildren([
  placesRoute.addChildren([
    appRoute,
    connectRoute,
    workspaceRoute.addChildren([
      homeRoute,
      boardRoute,
      machinesRoute,
      taskRoute.addChildren([
        taskIndexRoute,
        taskPageRoute,
        taskFileRoute,
        taskInboxItemRoute,
        taskInboxMessageRoute,
        taskAgentRoute.addChildren([
          taskAgentIndexRoute,
          taskAgentWorkerRoute,
          taskAgentChangesRoute.addChildren([taskAgentChangesIndexRoute, taskAgentThreadRoute]),
          taskAgentMessageRoute,
        ]),
      ]),
      agentRoute.addChildren([
        agentIndexRoute,
        agentWorkerRoute,
        agentChangesRoute.addChildren([agentChangesIndexRoute, agentThreadRoute]),
        agentMessageRoute,
        agentPageRoute,
        agentFileRoute,
        agentInboxItemRoute,
        agentInboxMessageRoute,
      ]),
      inboxRoute.addChildren([inboxIndexRoute, inboxTaskRoute, inboxItemRoute, inboxMessageRoute]),
      automationPagesRoute.addChildren([
        automationsRoute.addChildren([
          automationsIndexRoute,
          automationsRunsRoute,
          automationsNewRoute,
        ]),
        automationRoute.addChildren([
          automationIndexRoute,
          automationRunsRoute,
          automationRunRoute,
        ]),
      ]),
      personRoute,
      draftsRoute,
      searchRoute,
      adminRoute.addChildren([
        adminIndexRoute,
        adminSectionRoute,
        adminUserRoute,
        adminWorkspaceRoute,
        adminDayRoute,
      ]),
    ]),
  ]),
  versionHistoryRoute.addChildren([
    taskVersionsRoute,
    taskVersionRoute.addChildren([
      taskVersionIndexRoute,
      taskVersionSectionsRoute,
      taskVersionSectionRoute,
    ]),
  ]),
  settingsRoute.addChildren([settingsIndexRoute, settingsPageRoute, settingsSubPageRoute]),
  appSettingsRoute.addChildren([
    appSettingsIndexRoute,
    appSettingsPageRoute,
    appSettingsSubPageRoute,
  ]),
  nowhereRoute,
]);

type MatchesCommit = ReturnType<typeof createRouter>["startTransition"];

interface RoutesShown {
  startTransition: MatchesCommit;
  readonly state: { readonly matches: readonly { readonly routeId: string }[] };
}

function sameRoutes(
  shown: readonly { readonly routeId: string }[],
  next: readonly { readonly routeId: string }[],
): boolean {
  return (
    shown.length === next.length && shown.every((match, at) => match.routeId === next[at]?.routeId)
  );
}

function commitNewRoutesAtOnce(router: RoutesShown): void {
  let given = router.startTransition;

  Object.defineProperty(router, "startTransition", {
    configurable: true,
    get: () => given,
    set: (next: MatchesCommit) => {
      given = (draw, expected) => {
        if (sameRoutes(router.state.matches, expected)) return next(draw, expected);

        return flushSync(() => next(() => flushSync(draw), expected));
      };
    },
  });
}

export function createPanelRouter(history: RouterHistory, queryClient: QueryClient) {
  const router = createRouter({
    routeTree,
    history,
    context: { queryClient, access: UNREAD_ROUTE_ACCESS },
    parseSearch: readSearch,
    stringifySearch: writeSearch,
  });

  commitNewRoutesAtOnce(router);

  const commit = router.commitLocation;
  router.commitLocation = (next) =>
    commit(
      movesNowhere(router.latestLocation, next)
        ? { ...next, state: router.latestLocation.state }
        : next,
    );

  return router;
}

export type PanelRouter = ReturnType<typeof createPanelRouter>;

const PLACES_DRAWN_ON_DEMAND: ReadonlyMap<AnyRoute, PlaceOnDemand> = new Map<
  AnyRoute,
  PlaceOnDemand
>([
  [agentRoute, PLACE_ON_DEMAND.PAGE],
  [taskIndexRoute, PLACE_ON_DEMAND.TAB],
  [taskAgentRoute, PLACE_ON_DEMAND.TAB],
  [inboxRoute, PLACE_ON_DEMAND.CHAT],
]);

export function loadRouteChunksAt(router: PanelRouter, pathname: string): Promise<void> {
  const [matchedRoutes] = router.getMatchedRoutes(pathname);

  const landing = matchedRoutes
    .map((route) => PLACES_DRAWN_ON_DEMAND.get(route))
    .find((place) => place !== undefined);

  if (landing !== undefined) void prefetchAgentPlaces(landing);

  if (matchedRoutes.includes(taskRoute)) void prefetchDescriptionComments().catch(() => undefined);

  const drawsMarkdown = matchedRoutes.some((route) => route.options.loader === markdownFirst);

  return Promise.all([
    ...matchedRoutes.map((route) => router.loadRouteChunk(route)),
    ...(drawsMarkdown ? [loadMarkdown()] : []),
  ]).then(
    () => undefined,
    () => undefined,
  );
}

export interface LandingRoute {
  readonly access: RouteAccess;
  readonly loaded: Promise<void>;
  readonly release: () => void;
}

export function landRoute(router: PanelRouter): LandingRoute {
  const access = routeAccessIn(router.options.context.queryClient);
  router.update({ ...router.options, context: { ...router.options.context, access } });
  const release = router.history.subscribe(() => router.load());

  return { access, loaded: router.load(), release };
}

export function PanelRouterProvider({
  router,
  landing,
}: {
  router: PanelRouter;
  landing?: LandingRoute | undefined;
}): React.JSX.Element {
  const access = useRouteAccess();
  const asked = useRef(landing?.access ?? access);
  useLayoutEffect(() => landing?.release(), [landing]);
  useEffect(() => {
    const stopAsked = router.subscribe("onBeforeNavigate", (moved) => {
      notePlaceAsked();
      noteSurfaceNavigation(moved);
    });

    const stopDrawn = router.subscribe("onRendered", notePlaceDrawn);

    return () => {
      stopAsked();
      stopDrawn();
    };
  }, [router]);
  useEffect(() => {
    if (sameRouteAccess(asked.current, access)) return;
    asked.current = access;
    void router.invalidate();
  }, [router, access]);

  const [documentPlaces] = useState(() => new DocumentPlaces(router.history));
  useEffect(
    () => documentPlaces.follow((heard) => router.subscribe("onRendered", heard)),
    [documentPlaces, router],
  );

  return (
    <ScrollPlacesContext value={documentPlaces}>
      <RouterProvider router={router} context={{ access }} />
    </ScrollPlacesContext>
  );
}

declare module "@tanstack/react-router" {
  interface Register {
    router: PanelRouter;
  }
}

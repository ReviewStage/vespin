import {
  type CommentHolder,
  type CommentSubject,
  commentPlace,
  decodedStep,
  fragmentAnchor,
  isLinkDestination,
  LINK_DESTINATION,
  type LinkDestination,
  type LinkDestinationKind,
  linkOf,
  machineOfFragment,
  type ReadLink,
} from "@repo/features/link-grammar";
import type { WireBoundaryInput } from "@repo/wire";
import type { HistoryLocation, RegisteredRouter, RouteIds } from "@tanstack/react-router";
import { Predicate } from "effect";
import { FIRST_ENTRY_STATE } from "./history-entry.js";
import { type PlaceParams, placeParamsOf } from "./place-params.js";

export type PanelRouteId = RouteIds<RegisteredRouter["routeTree"]>;

interface LinkAddress {
  readonly params: PlaceParams;
  readonly search: Readonly<Record<string, WireBoundaryInput>>;
  readonly hash: string;
}

interface LinkDestinationDeclaration {
  readonly kind: LinkDestinationKind;
  readonly routes: readonly PanelRouteId[];
  readonly ownPlaceRoutes?: readonly PanelRouteId[];
  readonly lands?: (place: LinkDestination) => boolean;
  readonly read: (at: LinkAddress) => LinkDestination | undefined;
  readonly onStandingTask: OnStandingTask;
}

export const ON_STANDING_TASK = {
  BESIDE: "beside",
  OVERVIEW: "overview",
  GO: "go",
} as const;

export type OnStandingTask = (typeof ON_STANDING_TASK)[keyof typeof ON_STANDING_TASK];

function commentOf(search: LinkAddress["search"]): string | undefined {
  const { comment } = search;

  return Predicate.isString(comment) ? comment : undefined;
}

function commentHolderOf({ taskId, agentId }: PlaceParams): CommentHolder | undefined {
  if (taskId !== undefined) return { taskId: taskId };

  return agentId === undefined ? undefined : { agentId };
}

function commentSubjectOf({ pageId, mediaId }: PlaceParams): CommentSubject | undefined {
  if (pageId !== undefined) return { pageId };

  return mediaId === undefined ? undefined : { mediaId };
}

function agentPlaceOf(params: PlaceParams, fields: Readonly<Record<string, WireBoundaryInput>>) {
  const { workspace, taskId, agentId } = params;

  if (workspace === undefined || agentId === undefined) return undefined;
  const place = { ...fields, ...(taskId !== undefined && { taskId: taskId }), agentId };

  return isLinkDestination(place) ? place : undefined;
}

function placeOf(fields: Readonly<Record<string, WireBoundaryInput>>): LinkDestination | undefined {
  return isLinkDestination(fields) ? fields : undefined;
}

function taskPlaceOf({ params, search, hash }: LinkAddress): LinkDestination | undefined {
  if (params.taskId === undefined || commentOf(search) !== undefined || hash !== "") {
    return undefined;
  }

  return placeOf({ kind: LINK_DESTINATION.TASK, taskId: params.taskId });
}

function inboxItemOf({
  taskId,
  agentId,
  itemId,
  messageId,
}: PlaceParams): LinkDestination | undefined {
  const item = {
    kind: LINK_DESTINATION.INBOX_ITEM,
    itemId,
    ...(messageId !== undefined && { messageId }),
  };

  if (taskId !== undefined) return placeOf({ ...item, taskId: taskId });

  return placeOf(agentId === undefined ? item : { ...item, agentId });
}

function adminOf({ userId, workspaceId, day, section }: PlaceParams): LinkDestination | undefined {
  const view =
    userId !== undefined
      ? { userId }
      : workspaceId !== undefined
        ? { workspaceId }
        : day !== undefined
          ? { day }
          : section !== undefined
            ? { section }
            : {};

  return placeOf({ kind: LINK_DESTINATION.ADMIN, ...view });
}

export const LINK_ROUTED_PLACE = {
  COMMENT: {
    kind: LINK_DESTINATION.COMMENT,
    onStandingTask: ON_STANDING_TASK.OVERVIEW,
    routes: [
      "/places/$workspace/task/$taskId/",
      "/places/$workspace/task/$taskId/page/$pageId",
      "/places/$workspace/task/$taskId/files/$mediaId",
      "/places/$workspace/agent/$agentId/page/$pageId",
      "/places/$workspace/agent/$agentId/files/$mediaId",
    ],
    read: ({ params, search }) => {
      const threadId = commentOf(search);
      const holder = commentHolderOf(params);

      return threadId === undefined || holder === undefined
        ? undefined
        : commentPlace(holder, threadId, commentSubjectOf(params));
    },
  },
  SECTION: {
    kind: LINK_DESTINATION.SECTION,
    onStandingTask: ON_STANDING_TASK.OVERVIEW,
    routes: ["/places/$workspace/task/$taskId/"],
    read: ({ params, search, hash }) => {
      const anchor = decodedStep(hash)?.toLowerCase();

      if (params.taskId === undefined || commentOf(search) !== undefined) return undefined;

      return anchor === undefined || anchor === ""
        ? undefined
        : { kind: LINK_DESTINATION.SECTION, taskId: params.taskId, anchor };
    },
  },
  PAGE: {
    kind: LINK_DESTINATION.PAGE,
    onStandingTask: ON_STANDING_TASK.BESIDE,
    routes: [
      "/places/$workspace/task/$taskId/page/$pageId",
      "/places/$workspace/agent/$agentId/page/$pageId",
    ],
    read: ({ params, hash }) => {
      const { taskId, agentId, pageId } = params;
      const anchor = fragmentAnchor(hash);
      const at = anchor === undefined ? {} : { anchor };

      if (pageId === undefined) return undefined;

      if (taskId !== undefined)
        return { kind: LINK_DESTINATION.PAGE, taskId: taskId, pageId, ...at };

      return agentId === undefined
        ? undefined
        : { kind: LINK_DESTINATION.PAGE, agentId, pageId, ...at };
    },
  },
  AGENT: {
    kind: LINK_DESTINATION.AGENT,
    onStandingTask: ON_STANDING_TASK.GO,
    routes: ["/places/$workspace/task/$taskId/agent/$agentId/"],
    ownPlaceRoutes: ["/places/$workspace/agent/$agentId/"],
    lands: (place) => "taskId" in place,
    read: ({ params }) => agentPlaceOf(params, { kind: LINK_DESTINATION.AGENT }),
  },
  MESSAGE: {
    kind: LINK_DESTINATION.MESSAGE,
    onStandingTask: ON_STANDING_TASK.GO,
    routes: [
      "/places/$workspace/task/$taskId/agent/$agentId/message/$messageId",
      "/places/$workspace/agent/$agentId/message/$messageId",
    ],
    read: ({ params }) =>
      agentPlaceOf(params, { kind: LINK_DESTINATION.MESSAGE, messageId: params.messageId }),
  },
  WORKER: {
    kind: LINK_DESTINATION.WORKER,
    onStandingTask: ON_STANDING_TASK.BESIDE,
    routes: [
      "/places/$workspace/task/$taskId/agent/$agentId/worker/$callId",
      "/places/$workspace/agent/$agentId/worker/$callId",
    ],
    read: ({ params }) =>
      agentPlaceOf(params, { kind: LINK_DESTINATION.WORKER, callId: params.callId }),
  },
  CHANGES: {
    kind: LINK_DESTINATION.CHANGES,
    onStandingTask: ON_STANDING_TASK.BESIDE,
    routes: [
      "/places/$workspace/task/$taskId/agent/$agentId/changes/",
      "/places/$workspace/agent/$agentId/changes/",
    ],
    read: ({ params }) => agentPlaceOf(params, { kind: LINK_DESTINATION.CHANGES }),
  },
  PULL_REQUEST_THREAD: {
    kind: LINK_DESTINATION.PULL_REQUEST_THREAD,
    onStandingTask: ON_STANDING_TASK.BESIDE,
    routes: [
      "/places/$workspace/task/$taskId/agent/$agentId/changes/$view/thread/$threadId",
      "/places/$workspace/agent/$agentId/changes/$view/thread/$threadId",
    ],
    read: ({ params }) =>
      agentPlaceOf(params, {
        kind: LINK_DESTINATION.PULL_REQUEST_THREAD,
        threadId: params.threadId,
        view: params.view,
      }),
  },
  TASK: {
    kind: LINK_DESTINATION.TASK,
    onStandingTask: ON_STANDING_TASK.OVERVIEW,
    routes: [],
    ownPlaceRoutes: ["/places/$workspace/task/$taskId/"],
    read: taskPlaceOf,
  },
  VERSION: {
    kind: LINK_DESTINATION.VERSION,
    onStandingTask: ON_STANDING_TASK.GO,
    routes: [],
    ownPlaceRoutes: ["/version-history/$workspace/task/$taskId/version/$revision/"],
    read: ({ params }) =>
      placeOf({
        kind: LINK_DESTINATION.VERSION,
        taskId: params.taskId,
        revision: Number(params.revision),
      }),
  },
  HOME: {
    kind: LINK_DESTINATION.HOME,
    onStandingTask: ON_STANDING_TASK.GO,
    routes: [],
    ownPlaceRoutes: ["/places/$workspace/"],
    read: () => ({ kind: LINK_DESTINATION.HOME }),
  },
  BOARD: {
    kind: LINK_DESTINATION.BOARD,
    onStandingTask: ON_STANDING_TASK.GO,
    routes: [],
    ownPlaceRoutes: ["/places/$workspace/tasks"],
    read: () => ({ kind: LINK_DESTINATION.BOARD }),
  },
  PERSON: {
    kind: LINK_DESTINATION.PERSON,
    onStandingTask: ON_STANDING_TASK.GO,
    routes: [],
    ownPlaceRoutes: ["/places/$workspace/person/$userId"],
    read: ({ params, hash }) => {
      const machineId = machineOfFragment(hash);

      return placeOf({
        kind: LINK_DESTINATION.PERSON,
        userId: params.userId,
        ...(machineId !== undefined && { machineId }),
      });
    },
  },
  INBOX: {
    kind: LINK_DESTINATION.INBOX,
    onStandingTask: ON_STANDING_TASK.GO,
    routes: [],
    ownPlaceRoutes: ["/places/$workspace/inbox/", "/places/$workspace/inbox/task/$taskId"],
    read: () => ({ kind: LINK_DESTINATION.INBOX }),
  },
  INBOX_ITEM: {
    kind: LINK_DESTINATION.INBOX_ITEM,
    onStandingTask: ON_STANDING_TASK.GO,
    routes: [
      "/places/$workspace/inbox/$itemId/message/$messageId",
      "/places/$workspace/task/$taskId/inbox/$itemId/message/$messageId",
      "/places/$workspace/agent/$agentId/inbox/$itemId/message/$messageId",
    ],
    ownPlaceRoutes: [
      "/places/$workspace/inbox/$itemId",
      "/places/$workspace/task/$taskId/inbox/$itemId",
      "/places/$workspace/agent/$agentId/inbox/$itemId",
    ],
    read: ({ params }) => inboxItemOf(params),
  },
  AUTOMATIONS: {
    kind: LINK_DESTINATION.AUTOMATIONS,
    onStandingTask: ON_STANDING_TASK.GO,
    routes: [],
    ownPlaceRoutes: ["/places/$workspace/automation-pages/automations/"],
    read: () => ({ kind: LINK_DESTINATION.AUTOMATIONS }),
  },
  AUTOMATION: {
    kind: LINK_DESTINATION.AUTOMATION,
    onStandingTask: ON_STANDING_TASK.GO,
    routes: [],
    ownPlaceRoutes: ["/places/$workspace/automation-pages/automation/$automationId/"],
    read: ({ params }) =>
      placeOf({ kind: LINK_DESTINATION.AUTOMATION, automationId: params.automationId }),
  },
  AUTOMATION_RUN: {
    kind: LINK_DESTINATION.AUTOMATION_RUN,
    onStandingTask: ON_STANDING_TASK.GO,
    routes: [],
    ownPlaceRoutes: ["/places/$workspace/automation-pages/automation/$automationId/run/$runId"],
    read: ({ params }) =>
      placeOf({
        kind: LINK_DESTINATION.AUTOMATION_RUN,
        automationId: params.automationId,
        runId: params.runId,
      }),
  },
  ADMIN: {
    kind: LINK_DESTINATION.ADMIN,
    onStandingTask: ON_STANDING_TASK.GO,
    routes: [],
    ownPlaceRoutes: [
      "/places/$workspace/admin/",
      "/places/$workspace/admin/$section",
      "/places/$workspace/admin/user/$userId",
      "/places/$workspace/admin/workspace/$workspaceId",
      "/places/$workspace/admin/day/$day",
    ],
    read: ({ params }) => adminOf(params),
  },
} as const satisfies { readonly [Name in string]: LinkDestinationDeclaration };

const DECLARATIONS: readonly LinkDestinationDeclaration[] = Object.values(LINK_ROUTED_PLACE);

export interface RoutedLink {
  readonly name: LinkDestinationName;
  readonly declared: (typeof LINK_ROUTED_PLACE)[keyof typeof LINK_ROUTED_PLACE];
  readonly link: ReadLink;
}

export type LinkRouter = Pick<RegisteredRouter, "matchRoutes" | "parseLocation" | "history">;

export type LinkDestinationName = keyof typeof LINK_ROUTED_PLACE;

function readsAt(declared: LinkDestinationDeclaration, id: string, landing: boolean): boolean {
  const own = landing ? [] : (declared.ownPlaceRoutes ?? []);

  return [...declared.routes, ...own].some((each) => each === id);
}

function routedAt(
  router: LinkRouter,
  location: HistoryLocation,
  landing: boolean,
): RoutedLink | undefined {
  const { pathname, search } = router.parseLocation(location);
  const matches = router.matchRoutes(pathname, search);
  const leaf = matches.at(-1);

  if (leaf === undefined) return undefined;
  const params = placeParamsOf(matches);
  const hash = location.hash.replace(/^#/u, "");
  const at: LinkAddress = { params, search: leaf.search, hash };

  for (const [name, declared] of Object.entries(LINK_ROUTED_PLACE)) {
    if (!readsAt(declared, leaf.routeId, landing)) continue;
    const place = declared.read(at);

    if (place !== undefined && params.workspace !== undefined && isPlaceName(name)) {
      return { name, declared, link: { workspace: params.workspace, place } };
    }
  }

  return undefined;
}

function isPlaceName(name: string): name is LinkDestinationName {
  return name in LINK_ROUTED_PLACE;
}

function locationOf(url: URL): HistoryLocation {
  const { pathname, search, hash } = url;

  return { href: `${pathname}${search}${hash}`, pathname, search, hash, state: FIRST_ENTRY_STATE };
}

function standingWorkspace(router: LinkRouter): string | undefined {
  return placeParamsOf(router.matchRoutes(router.history.location.pathname)).workspace;
}

export function routedLinkOf(
  router: LinkRouter,
  link: ReadLink,
  standingIn: string | undefined,
): RoutedLink | undefined {
  const under = link.workspace === "" ? standingIn : link.workspace;

  if (under === undefined || under === "") return undefined;
  const routed = routedAt(router, locationOf(new URL(linkOf(link.place, under))), false);

  return routed === undefined
    ? undefined
    : { ...routed, link: { ...routed.link, workspace: link.workspace } };
}

export function routedPressOf(router: LinkRouter, link: ReadLink): RoutedLink | undefined {
  return routedLinkOf(router, link, standingWorkspace(router));
}

export function opensAtItsRoute(link: ReadLink): boolean {
  const declared: LinkDestinationDeclaration | undefined = DECLARATIONS.find(
    (each) => each.kind === link.place.kind,
  );

  if (declared === undefined || declared.routes.length === 0) return false;

  return declared.lands?.(link.place) ?? true;
}

export function onTasksTab(
  place: LinkDestination,
  standingTask: string | undefined,
): OnStandingTask {
  const standing = standingTask !== undefined && "taskId" in place && place.taskId === standingTask;

  const declared: LinkDestinationDeclaration | undefined = DECLARATIONS.find(
    (each) => each.kind === place.kind,
  );

  return standing && declared !== undefined ? declared.onStandingTask : ON_STANDING_TASK.GO;
}

export function landedLinkOf(
  router: LinkRouter,
  location: HistoryLocation,
): RoutedLink | undefined {
  return routedAt(router, location, true);
}

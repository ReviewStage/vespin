import {
  LINK_DESTINATION,
  type LinkDestination,
  type NumberedAddress,
  openableLinkOf,
  pageOfPlace,
  pageOnAgentTask,
  type ReadLink,
  taskNumberOf,
  withTaskId,
} from "@repo/features/link-grammar";
import {
  type DescriptionMention,
  MENTION_KIND,
  type MentionLines,
} from "@repo/features/mention-link";
import type { PagePlace } from "@repo/features/page-wire";
import { isGitHubAddress } from "@repo/host/acts";
import type { TaskListCollections } from "@repo/host/task-list-following";
import { type QueryClient, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "@tanstack/react-router";
import {
  createContext,
  createElement,
  type MouseEvent,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
} from "react";
import { appPlatform } from "../app-platform.js";
import type { LinkDestinationName, LinkRouter } from "../places/link-places.js";
import {
  ADDRESS,
  type Address,
  addressOf,
  beside,
  go,
  HERE,
  NOTHING,
  placeAddress,
  ROUTE,
  type Route,
  THING,
} from "../places/pressed-address.js";
import { type Holding, pullRequestBeside } from "../places/pull-request-beside.js";
import { useSteadyDoor } from "../steady-door.js";
import { useTaskListCollections } from "../task-list-collections.js";
import { askPageComment, askPageSection } from "./page-section-ask.js";
import { listedPullRequestOf } from "./pull-request-link.js";
import { pullRequestsOnGitHubNow } from "./pull-request-opens.js";
import { numberedTaskIdNow } from "./use-link-standing.js";

export type PagesHere = {
  readonly kind: typeof HERE.TASK | typeof HERE.INBOX_ITEM;
  readonly agentId?: string | undefined;
} & Holding;

export interface Listed {
  readonly tasks: Parameters<typeof listedPullRequestOf>[1];
  readonly onOpen: (taskId: string, pullRequest: NumberedAddress) => void;
}

const OpenLinkContext = createContext<((link: ReadLink) => void) | undefined>(undefined);

export const OpenLinkProvider = OpenLinkContext.Provider;

export type OpenHere = (href: string) => boolean;

export type OpenAddressHere = (address: Address) => boolean;

const OpenHereContext = createContext<OpenAddressHere | undefined>(undefined);

export const OpenAddressesHere = OpenHereContext.Provider;

function ofLinks(open: OpenHere): OpenAddressHere {
  return (address) => address.href !== undefined && open(address.href);
}

export function OpenHereFirst({
  open,
  children,
}: {
  open: OpenHere;
  children: ReactNode;
}): ReactNode {
  const around = useContext(OpenHereContext);

  const first = useCallback<OpenAddressHere>(
    (address) => ofLinks(open)(address) || around?.(address) === true,
    [open, around],
  );

  return createElement(OpenHereContext.Provider, { value: first }, children);
}

export function OnLeavingHere({
  leaving,
  children,
}: {
  leaving: (address: Address) => void;
  children: ReactNode;
}): ReactNode {
  const around = useContext(OpenHereContext);

  const open = useCallback<OpenAddressHere>(
    (address) => {
      if (around?.(address) === true) return true;
      leaving(address);

      return false;
    },
    [around, leaving],
  );

  return createElement(OpenHereContext.Provider, { value: open }, children);
}

type ListedTasksReader = () => Listed;

const ListedTasksContext = createContext<ListedTasksReader | undefined>(undefined);

export function ListedPullRequests({
  onOpen,
  children,
}: {
  onOpen: Listed["onOpen"];
  children: ReactNode;
}): ReactNode {
  const { taskPullRequests, tasks } = useTaskListCollections();

  const read = useSteadyDoor(
    (): Listed => ({
      tasks: taskPullRequests.toArray.filter(({ taskId }) => tasks.has(taskId)),
      onOpen,
    }),
  );

  return createElement(ListedTasksContext.Provider, { value: read }, children);
}

export function PullRequestsOnGitHub({ children }: { children: ReactNode }): ReactNode {
  const around = useContext(OpenHereContext);

  const open = useCallback<OpenAddressHere>(
    (address) => address.kind !== ADDRESS.PULL_REQUEST && around?.(address) === true,
    [around],
  );

  return createElement(
    OpenHereContext.Provider,
    { value: around === undefined ? undefined : open },
    createElement(ListedTasksContext.Provider, { value: undefined }, children),
  );
}

type PagePlaceBeside = (place: LinkDestination, here: PagesHere) => Route;

function pageBeside(at: LinkDestination, here: PagesHere): Route {
  if (at.kind !== LINK_DESTINATION.PAGE || taskNumberOf(at) !== undefined) return NOTHING;

  if ("agentId" in at) {
    return here.agentId === undefined && here.kind !== HERE.INBOX_ITEM
      ? NOTHING
      : beside({ kind: THING.PAGE, pageId: at.pageId, place: { agentId: at.agentId } });
  }

  if (at.taskId === here.taskId) return NOTHING;
  const place: PagePlace = { taskId: at.taskId };

  return beside({ kind: THING.PAGE, pageId: at.pageId, place });
}

const PAGE_BESIDE: Readonly<Partial<Record<LinkDestinationName, PagePlaceBeside>>> = {
  PAGE: pageBeside,
  COMMENT: (at, here) => {
    const page = at.kind === LINK_DESTINATION.COMMENT ? pageOfPlace(at) : undefined;

    return page === undefined ? NOTHING : pageBeside(page, here);
  },
};

function routedPlaceOf(address: Address): LinkDestination | undefined {
  return address.kind === ADDRESS.PLACE ? address.routed?.link.place : undefined;
}

function pageAnchorOf(address: Address): string | undefined {
  const place = routedPlaceOf(address);

  return place?.kind === LINK_DESTINATION.PAGE ? place.anchor : undefined;
}

function pageThreadOf(address: Address): string | undefined {
  const place = routedPlaceOf(address);

  return place?.kind === LINK_DESTINATION.COMMENT ? place.threadId : undefined;
}

function besidePages(address: Address, here: PagesHere): Route {
  switch (address.kind) {
    case ADDRESS.PLACE: {
      const { routed } = address;

      return routed === undefined
        ? NOTHING
        : (PAGE_BESIDE[routed.name]?.(routed.link.place, here) ?? NOTHING);
    }

    case ADDRESS.PULL_REQUEST:
      return pullRequestBeside(address, here);
    case ADDRESS.FILE:
      return address.repository === undefined || here.workspaceId === undefined
        ? NOTHING
        : beside({
            kind: THING.FILE,
            path: address.path,
            lines: address.lines,
            repository: address.repository,
          });
    default:
      return NOTHING;
  }
}

export function openPullRequestsHere(
  here: PagesHere,
  open: (pullRequest: NumberedAddress) => void,
  openPage: (pageId: string, place: PagePlace) => void,
  openFile?: (path: string, lines: MentionLines | undefined, repository: string) => void,
): OpenAddressHere {
  return (address) => {
    const routed = besidePages(address, here);

    if (routed.kind !== ROUTE.BESIDE) return false;
    const { thing } = routed;

    if (thing.kind === THING.PAGE && thing.place !== undefined) {
      const anchor = pageAnchorOf(address);

      const threadId = pageThreadOf(address);

      if (anchor !== undefined) askPageSection(thing.pageId, anchor);

      if (threadId !== undefined) askPageComment(thing.pageId, threadId);
      openPage(thing.pageId, thing.place);

      return true;
    }

    if (thing.kind === THING.FILE) {
      if (thing.repository === undefined || openFile === undefined) return false;
      openFile(thing.path, thing.lines, thing.repository);

      return true;
    }

    if (thing.kind !== THING.PULL_REQUEST) return false;
    open(thing.pullRequest);

    return true;
  };
}

function placeOfMention(mention: DescriptionMention): LinkDestination {
  return mention.kind === MENTION_KIND.TASK
    ? { kind: LINK_DESTINATION.TASK, taskId: mention.taskId }
    : { kind: LINK_DESTINATION.SECTION, taskId: mention.taskId, anchor: mention.anchor };
}

function byListedPlace(
  link: ReadLink,
  client: QueryClient,
  collections: TaskListCollections,
): ReadLink {
  const number = taskNumberOf(link.place);

  const taskId =
    number === undefined
      ? undefined
      : numberedTaskIdNow(client, collections)({ workspace: link.workspace, number });

  const place = taskId === undefined ? link.place : withTaskId(link.place, taskId);

  return {
    ...link,
    place: pageOnAgentTask(place, (agentId) => collections.agents.get(agentId)?.taskId),
  };
}

function external(address: Address): Route {
  return address.href === undefined ? NOTHING : { kind: ROUTE.EXTERNAL, href: address.href };
}

function throughWindow(address: Address, opensPlaces: boolean, listed: Listed | undefined): Route {
  if (!opensPlaces) return external(address);

  if (address.kind === ADDRESS.PLACE) return go(address.link);

  if (address.kind !== ADDRESS.PULL_REQUEST || address.onGitHub === true || listed === undefined) {
    return external(address);
  }

  const opened = listedPullRequestOf(address.href, listed.tasks);

  return opened === undefined
    ? external(address)
    : {
        kind: ROUTE.ON_TASK,
        taskId: opened.taskId,
        pullRequest: { repository: address.repository, number: address.number },
      };
}

function withListedAgent(address: Address, listed: Listed | undefined, onGitHub: boolean): Address {
  if (address.kind !== ADDRESS.PULL_REQUEST) return address;
  const named = { ...address, onGitHub };

  if (listed === undefined) return named;

  return { ...named, listed: listedPullRequestOf(address.href, listed.tasks) };
}

function openAddress(
  address: Address,
  doors: {
    readonly openPlace: ((link: ReadLink) => void) | undefined;
    readonly openHere: OpenAddressHere | undefined;
    readonly listed: ListedTasksReader | undefined;
    readonly onGitHub: boolean;
  },
): void {
  const { openPlace, openHere, listed, onGitHub } = doors;
  const listing = listed?.();
  const named = withListedAgent(address, listing, onGitHub);

  if (openHere?.(named) === true) return;
  const routed = throughWindow(named, openPlace !== undefined, listing);

  if (routed.kind === ROUTE.GO) {
    openPlace?.(routed.link);
  } else if (routed.kind === ROUTE.ON_TASK) {
    listing?.onOpen(routed.taskId, routed.pullRequest);
  } else if (routed.kind !== ROUTE.EXTERNAL) {
    return;
  } else if (isGitHubAddress(routed.href)) {
    appPlatform().openGitHub(routed.href);
  } else {
    appPlatform().openWeb(routed.href);
  }
}

function useLinkRouter(): LinkRouter | undefined {
  const router: LinkRouter | undefined = useRouter({ warn: false });

  return router ?? undefined;
}

export function useOpenTask(): ((mention: DescriptionMention) => void) | undefined {
  const open = useOpenPlace();

  return useMemo(
    () =>
      open === undefined
        ? undefined
        : (mention: DescriptionMention) => open(placeOfMention(mention)),
    [open],
  );
}

export function useOpenPlace(): ((place: LinkDestination) => void) | undefined {
  const openPlace = useContext(OpenLinkContext);
  const openHere = useContext(OpenHereContext);
  const router = useLinkRouter();

  return useMemo(
    () =>
      openPlace === undefined
        ? undefined
        : (place: LinkDestination) =>
            openAddress(placeAddress({ workspace: "", place }, router), {
              openPlace,
              openHere,
              listed: undefined,
              onGitHub: false,
            }),
    [openPlace, openHere, router],
  );
}

export function opensAsLink(href: string): boolean {
  return openableLinkOf(href) !== undefined;
}

export function useOpenLink(): (href: string) => void {
  const openPlace = useContext(OpenLinkContext);
  const openHere = useContext(OpenHereContext);
  const listed = useContext(ListedTasksContext);
  const queryClient = useQueryClient();
  const collections = useTaskListCollections();
  const router = useLinkRouter();

  return useCallback(
    (href: string) =>
      openAddress(
        addressOf(href, router, (link) => byListedPlace(link, queryClient, collections)),
        { openPlace, openHere, listed, onGitHub: pullRequestsOnGitHubNow(queryClient) },
      ),
    [openPlace, openHere, listed, queryClient, collections, router],
  );
}

export function linkPressOf(
  open: (href: string) => void,
  href: string,
): (event: MouseEvent<HTMLAnchorElement>) => void {
  return (event) => {
    event.preventDefault();
    open(href);
  };
}

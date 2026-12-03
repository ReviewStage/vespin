import { LINK_DESTINATION, type LinkDestination, taskNumberOf } from "@repo/features/link-grammar";
import type { PagePlace } from "@repo/features/page-wire";
import type { LinkDestinationName } from "./places/link-places.js";
import {
  ADDRESS,
  type Address,
  beside,
  go,
  type HERE,
  NOTHING,
  type PlaceAddress,
  type Route,
  THING,
} from "./places/pressed-address.js";
import { type Holding, ofRepository, pullRequestBeside } from "./places/pull-request-beside.js";

export type InboxItemHere = {
  readonly kind: typeof HERE.INBOX_ITEM;
  readonly chosen: boolean;
  readonly taskId: string | undefined;
} & Holding;

type ItemPlaceBeside = (place: LinkDestination, workspace: string, here: InboxItemHere) => Route;

function holdsAgent(
  at: { readonly taskId?: string | undefined; readonly agentId: string },
  taskId: string | undefined,
  agentIds: readonly string[] | undefined,
): boolean {
  return at.taskId === undefined ? agentIds?.includes(at.agentId) === true : at.taskId === taskId;
}

const ITEM_BESIDE: Readonly<Partial<Record<LinkDestinationName, ItemPlaceBeside>>> = {
  PAGE: (at, _workspace, here) => {
    if (at.kind !== LINK_DESTINATION.PAGE || taskNumberOf(at) !== undefined) return NOTHING;

    if (!("taskId" in at)) return NOTHING;
    const own = at.taskId === here.taskId;
    const place: PagePlace = { taskId: at.taskId };

    return beside(
      own
        ? { kind: THING.PAGE, pageId: at.pageId }
        : { kind: THING.PAGE, pageId: at.pageId, place },
    );
  },
  CHANGES: (at, _workspace, here) =>
    at.kind === LINK_DESTINATION.CHANGES &&
    holdsAgent(at, here.taskId, here.heldIds ?? here.agentIds)
      ? beside({ kind: THING.CHANGES, agentId: at.agentId })
      : NOTHING,
  PULL_REQUEST_THREAD: (at, _workspace, here) =>
    at.kind === LINK_DESTINATION.PULL_REQUEST_THREAD &&
    holdsAgent(at, here.taskId, here.heldIds ?? here.agentIds)
      ? beside({ kind: THING.THREAD, agentId: at.agentId, threadId: at.threadId, view: at.view })
      : NOTHING,
  INBOX_ITEM: (at, _workspace, here) => {
    if (at.kind !== LINK_DESTINATION.INBOX_ITEM) return NOTHING;
    const { itemId } = at;

    if ("taskId" in at) {
      return beside({ kind: THING.INBOX_ITEM, itemId, taskId: at.taskId, agentId: undefined });
    }

    if (!("agentId" in at)) return NOTHING;
    const { agentId } = at;

    return here.taskId !== undefined && (here.heldIds ?? here.agentIds)?.includes(agentId) === true
      ? beside({ kind: THING.INBOX_ITEM, itemId, taskId: here.taskId, agentId })
      : NOTHING;
  },
  AGENT: (at, workspace, here) => {
    if (at.kind !== LINK_DESTINATION.AGENT) return NOTHING;

    if (here.taskId === undefined || !holdsAgent(at, here.taskId, here.heldIds ?? here.agentIds)) {
      return NOTHING;
    }

    return go({
      workspace,
      place: { kind: LINK_DESTINATION.AGENT, taskId: here.taskId, agentId: at.agentId },
    });
  },
};

const TASKLESS_BESIDE: ReadonlySet<LinkDestinationName> = new Set(["PAGE"]);

function fileBeside(
  address: Extract<Address, { readonly kind: typeof ADDRESS.FILE }>,
  here: Holding,
): Route {
  const { path, lines, repository } = address;

  if (repository === undefined) {
    return here.repository !== null && here.repository !== undefined
      ? beside({ kind: THING.FILE, path, lines })
      : NOTHING;
  }

  return ofRepository(repository, here.repository)
    ? beside({ kind: THING.FILE, path, lines })
    : beside({ kind: THING.FILE, path, lines, repository });
}

function itemPlace(address: PlaceAddress, here: InboxItemHere): Route {
  const { routed } = address;

  if (routed === undefined) return NOTHING;
  const { place, workspace } = routed.link;

  return ITEM_BESIDE[routed.name]?.(place, workspace, here) ?? NOTHING;
}

export function besideItem(address: Address, here: InboxItemHere): Route {
  if (!here.chosen) return NOTHING;

  if (here.taskId === undefined) {
    return address.kind === ADDRESS.PLACE &&
      address.routed !== undefined &&
      TASKLESS_BESIDE.has(address.routed.name)
      ? itemPlace(address, here)
      : NOTHING;
  }

  switch (address.kind) {
    case ADDRESS.PLACE:
      return itemPlace(address, here);
    case ADDRESS.PULL_REQUEST:
      return pullRequestBeside(address, here);
    case ADDRESS.FILE:
      return fileBeside(address, here);
    case ADDRESS.WEB:
      return NOTHING;
  }
}

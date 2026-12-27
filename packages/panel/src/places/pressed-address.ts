import {
  LINK_DESTINATION,
  type NumberedAddress,
  type PullRequestThreadView,
  pullRequestAddressOf,
  type ReadLink,
  readLink,
} from "@repo/features/link-grammar";
import {
  decodeMention,
  MENTION_KIND,
  type MentionLines,
  pageRepositoryOf,
} from "@repo/features/mention-link";
import type { PagePlace } from "@repo/features/page-wire";
import type { ListedPullRequestOwner } from "../tasks/pull-request-link.js";
import { type LinkRouter, type RoutedLink, routedPressOf } from "./link-places.js";

export const ADDRESS = {
  PLACE: "place",
  PULL_REQUEST: "pull-request",
  FILE: "file",
  WEB: "web",
} as const;

export type Address =
  | {
      readonly kind: typeof ADDRESS.PLACE;
      readonly link: ReadLink;
      readonly routed: RoutedLink | undefined;
      readonly href?: string;
    }
  | {
      readonly kind: typeof ADDRESS.PULL_REQUEST;
      readonly href: string;
      readonly repository: string;
      readonly number: number;
      readonly listed: ListedPullRequestOwner | undefined;
      readonly onGitHub?: boolean;
    }
  | {
      readonly kind: typeof ADDRESS.FILE;
      readonly href: string;
      readonly repository: string | undefined;
      readonly path: string;
      readonly lines: MentionLines | undefined;
    }
  | { readonly kind: typeof ADDRESS.WEB; readonly href: string };

export type PlaceAddress = Extract<Address, { readonly kind: typeof ADDRESS.PLACE }>;

export const HERE = {
  INBOX_ITEM: "inbox-item",
  TASK: "task",
} as const;

export const THING = {
  FILE: "file",
  PAGE: "page",
  CHANGES: "changes",
  PULL_REQUEST: "pull-request",
  THREAD: "thread",
  WORKER: "worker",
  INBOX_ITEM: "inbox-item",
} as const;

export type Thing =
  | {
      readonly kind: typeof THING.FILE;
      readonly path: string;
      readonly lines: MentionLines | undefined;
      readonly repository?: string;
    }
  | {
      readonly kind: typeof THING.PAGE;
      readonly pageId: string;
      readonly place?: PagePlace;
    }
  | { readonly kind: typeof THING.CHANGES; readonly agentId: string }
  | { readonly kind: typeof THING.PULL_REQUEST; readonly pullRequest: NumberedAddress }
  | {
      readonly kind: typeof THING.THREAD;
      readonly agentId: string;
      readonly threadId: string;
      readonly view: PullRequestThreadView;
    }
  | { readonly kind: typeof THING.WORKER; readonly agentId: string; readonly callId: string }
  | {
      readonly kind: typeof THING.INBOX_ITEM;
      readonly itemId: string;
      readonly taskId: string;
      readonly agentId: string | undefined;
    };

export const ROUTE = {
  BESIDE: "beside",
  GO: "go",
  EXTERNAL: "external",
  NOTHING: "nothing",
  ON_TASK: "on-task",
} as const;

export type Route =
  | { readonly kind: typeof ROUTE.BESIDE; readonly thing: Thing }
  | { readonly kind: typeof ROUTE.GO; readonly link: ReadLink }
  | { readonly kind: typeof ROUTE.EXTERNAL; readonly href: string }
  | { readonly kind: typeof ROUTE.NOTHING }
  | {
      readonly kind: typeof ROUTE.ON_TASK;
      readonly taskId: string;
      readonly pullRequest: NumberedAddress;
    };

export const NOTHING: Route = { kind: ROUTE.NOTHING };

function mentionedLinkOf(mention: ReturnType<typeof decodeMention>): ReadLink | undefined {
  switch (mention?.kind) {
    case MENTION_KIND.TASK:
      return { workspace: "", place: { kind: LINK_DESTINATION.TASK, taskId: mention.taskId } };
    case MENTION_KIND.SECTION:
      return {
        workspace: "",
        place: { kind: LINK_DESTINATION.SECTION, taskId: mention.taskId, anchor: mention.anchor },
      };
    default:
      return undefined;
  }
}

export function beside(thing: Thing): Route {
  return { kind: ROUTE.BESIDE, thing };
}

export function go(link: ReadLink): Route {
  return { kind: ROUTE.GO, link };
}

export function placeAddress(
  link: ReadLink,
  router: LinkRouter | undefined,
  href?: string,
): PlaceAddress {
  const routed = router === undefined ? undefined : routedPressOf(router, link);

  return { kind: ADDRESS.PLACE, link, routed, ...(href !== undefined && { href }) };
}

export function addressOf(
  href: string,
  router: LinkRouter | undefined,
  settle: (link: ReadLink) => ReadLink = (link) => link,
): Address {
  const link = readLink(href);

  if (link !== undefined) return placeAddress(settle(link), router, href);
  const pullRequest = pullRequestAddressOf(href);

  if (pullRequest !== undefined) {
    return { kind: ADDRESS.PULL_REQUEST, href, ...pullRequest, listed: undefined };
  }

  const repository = pageRepositoryOf(href);
  const mention = decodeMention(href, repository ?? null);

  if (mention?.kind === MENTION_KIND.FILE) {
    return { kind: ADDRESS.FILE, href, repository, path: mention.path, lines: mention.lines };
  }

  const mentioned = mentionedLinkOf(mention);

  return mentioned === undefined
    ? { kind: ADDRESS.WEB, href }
    : placeAddress(settle(mentioned), router, href);
}

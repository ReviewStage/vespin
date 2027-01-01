import {
  PRODUCT_DROP_REASON,
  PRODUCT_DROP_SOURCE,
  PRODUCT_EVENT,
  PRODUCT_PUSH_KIND,
  type ProductDropReason,
  type ProductDropSource,
  type ProductEvent,
  type ProductPushKind,
} from "@repo/features/analytics";
import {
  type InboxPush,
  type InboxPushRequest,
  inboxPushKindOfRequest,
  inboxPushOfRequest,
  PUSH_KIND,
} from "@repo/features/inbox-push-wire";
import { readShownLink } from "@repo/features/link-grammar";
import { isLinkHome, RESERVED_WORKSPACE_SLUGS } from "@repo/features/link-home";
import { parsedUrl } from "@repo/features/parsed-url";

export interface DroppedOpen {
  readonly source: ProductDropSource;
  readonly reason: ProductDropReason;
  readonly pushKind?: ProductPushKind;
}

interface DroppedOpenSeams {
  readonly keep: (dropped: DroppedOpen) => void;
  readonly capture: (event: ProductEvent) => void;
  readonly build: { readonly app_build: string } | undefined;
}

export const PUSH_KIND_COUNTED = {
  [PUSH_KIND.ASK]: PRODUCT_PUSH_KIND.ASK,
  [PUSH_KIND.POST]: PRODUCT_PUSH_KIND.POST,
  [PUSH_KIND.RUN_FAILED]: PRODUCT_PUSH_KIND.RUN_FAILED,
  [PUSH_KIND.REMINDER]: PRODUCT_PUSH_KIND.REMINDER,
  [PUSH_KIND.SETTLED]: PRODUCT_PUSH_KIND.SETTLED,
} as const satisfies Record<InboxPush["kind"], ProductPushKind>;

export const UNREADABLE_LINK: DroppedOpen = {
  source: PRODUCT_DROP_SOURCE.DEEP_LINK,
  reason: PRODUCT_DROP_REASON.INVALID,
};

export function pushDropped(request: InboxPushRequest): DroppedOpen {
  const source = PRODUCT_DROP_SOURCE.PUSH;
  const kind = inboxPushKindOfRequest(request);

  if (kind === undefined) return { source, reason: PRODUCT_DROP_REASON.UNRECOGNIZED };

  const stale = inboxPushOfRequest(request)?.kind === PUSH_KIND.SETTLED;

  return {
    source,
    reason: stale ? PRODUCT_DROP_REASON.STALE : PRODUCT_DROP_REASON.INVALID,
    pushKind: PUSH_KIND_COUNTED[kind],
  };
}

export function deepLinkDropped(address: string): DroppedOpen | undefined {
  const source = PRODUCT_DROP_SOURCE.DEEP_LINK;

  if (readShownLink(address) !== undefined) return { source, reason: PRODUCT_DROP_REASON.FALLBACK };
  const url = parsedUrl(address);

  return url !== undefined && isLinkHome(url)
    ? { source, reason: PRODUCT_DROP_REASON.UNRECOGNIZED }
    : undefined;
}

export function tappedLinkDropped(address: string): DroppedOpen | undefined {
  const url = parsedUrl(address);

  if (url?.protocol !== "https:") return undefined;
  const slug = url.pathname.split("/")[1] ?? "";
  const siteFile = slug.includes(".");
  const sitePage = slug === "" || siteFile || RESERVED_WORKSPACE_SLUGS.has(slug.toLowerCase());

  return sitePage ? undefined : deepLinkDropped(address);
}

export function droppedOpenCrumb({ source, reason, pushKind }: DroppedOpen) {
  return {
    category: "open.dropped",
    level: "warning",
    message: `${source} ${reason}`,
    data: { source, reason, ...(pushKind === undefined ? undefined : { push_kind: pushKind }) },
  } as const;
}

export function droppedOpens({ keep, capture, build }: DroppedOpenSeams) {
  return (dropped: DroppedOpen | undefined): void => {
    if (dropped === undefined) return;
    const { source, reason, pushKind } = dropped;

    keep(dropped);
    capture({
      name: PRODUCT_EVENT.OPEN_DROPPED,
      at: Date.now(),
      properties: {
        drop_source: source,
        drop_reason: reason,
        ...(pushKind === undefined ? undefined : { push_kind: pushKind }),
        ...build,
      },
    });
  };
}

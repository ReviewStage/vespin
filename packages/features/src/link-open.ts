import type { UnparsedWireValue } from "@repo/wire";
import { Schema } from "effect";
import { iosAppRouteOfAddress, iosHostConnectCode } from "./ios-app-links.js";
import { openTargetOf } from "./open-address.js";
import { parsedUrl } from "./parsed-url.js";
import { PRODUCT_NAME } from "./product-name.js";

export const LINK_OPEN = {
  BROWSER: "browser",
  MAC_APP: "mac-app",
} as const;

export type LinkOpen = (typeof LINK_OPEN)[keyof typeof LINK_OPEN];

export const LINK_OPEN_LIST: readonly LinkOpen[] = [LINK_OPEN.BROWSER, LINK_OPEN.MAC_APP];

export const LINK_OPEN_LABEL = {
  [LINK_OPEN.BROWSER]: "Browser",
  [LINK_OPEN.MAC_APP]: "Desktop app",
} as const satisfies Record<LinkOpen, string>;

export const OPEN_IN_MAC_APP = "Open in the Mac app";

export const OPEN_IN_APP = `Open in ${PRODUCT_NAME}`;

export const LINK_PLATFORM = {
  MAC: "mac",
  IOS: "ios",
  OTHER: "other",
} as const;

export type LinkPlatform = (typeof LINK_PLATFORM)[keyof typeof LINK_PLATFORM];

export function linkPlatformOf(userAgent: string, maxTouchPoints: number): LinkPlatform {
  if (/\b(?:iPhone|iPad|iPod)\b/u.test(userAgent)) return LINK_PLATFORM.IOS;

  if (/\bMacintosh\b/u.test(userAgent)) {
    return maxTouchPoints > 1 ? LINK_PLATFORM.IOS : LINK_PLATFORM.MAC;
  }

  return LINK_PLATFORM.OTHER;
}

const STAY_ON_WEB = { QUERY: "stay", VALUE: "web" } as const;

export function stayingOnWeb(link: string): string {
  const url = new URL(link);
  url.searchParams.set(STAY_ON_WEB.QUERY, STAY_ON_WEB.VALUE);

  return url.href;
}

export function withoutStayOnWeb(address: string): string | undefined {
  const url = parsedUrl(address);

  if (url?.searchParams.get(STAY_ON_WEB.QUERY) !== STAY_ON_WEB.VALUE) return undefined;
  url.searchParams.delete(STAY_ON_WEB.QUERY);

  return url.href;
}

const readsLinkOpen = Schema.is(Schema.Literals(LINK_OPEN_LIST));

export function isLinkOpen(value: UnparsedWireValue): value is LinkOpen {
  return readsLinkOpen(value);
}

export function linkOpenTarget(
  preference: LinkOpen,
  platform: LinkPlatform,
  address: string,
): string | undefined {
  if (preference !== LINK_OPEN.MAC_APP || platform !== LINK_PLATFORM.MAC) return undefined;
  const url = parsedUrl(address);

  return url === undefined ? undefined : openTargetOf(url.pathname, url.hash, url.search)?.appLink;
}

export function iosAppLinkTarget(platform: LinkPlatform, address: string): string | undefined {
  if (platform !== LINK_PLATFORM.IOS) return undefined;
  const url = parsedUrl(address);

  if (url === undefined) return undefined;
  const target = openTargetOf(url.pathname, url.hash, url.search);

  if (target === undefined) return undefined;

  if (
    iosAppRouteOfAddress(target.appLink, undefined) === undefined &&
    iosHostConnectCode(target.appLink) === undefined
  ) {
    return undefined;
  }

  return target.appLink;
}

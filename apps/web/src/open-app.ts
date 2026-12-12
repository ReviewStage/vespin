import { APP_HOME_LINK, IOS_APP_HOME_LINK } from "@repo/features/link-home";
import {
  LINK_PLATFORM,
  type LinkPlatform,
  OPEN_IN_APP,
  OPEN_IN_MAC_APP,
} from "@repo/features/link-open";
import { PRODUCT_NAME } from "@repo/features/product-name";
import type { AuthAction } from "@repo/ui";
import { browserLinkPlatform } from "./link-platform";

export const OPEN_APP = `Open ${PRODUCT_NAME}`;

function openMacApp(platform: LinkPlatform): AuthAction | undefined {
  return platform === LINK_PLATFORM.MAC
    ? { label: OPEN_IN_MAC_APP, href: APP_HOME_LINK }
    : undefined;
}

export function openNativeApp(platform: LinkPlatform): AuthAction | undefined {
  if (platform === LINK_PLATFORM.MAC) return { label: OPEN_IN_MAC_APP, href: APP_HOME_LINK };

  if (platform === LINK_PLATFORM.IOS) return { label: OPEN_IN_APP, href: IOS_APP_HOME_LINK };

  return undefined;
}

export function openAppFromMac(): AuthAction | undefined {
  return openMacApp(browserLinkPlatform());
}

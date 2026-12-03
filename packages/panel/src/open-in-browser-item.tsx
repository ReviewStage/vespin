import {
  LINK_DESTINATION,
  type LinkDestination,
  linkOf,
  readLink,
} from "@repo/features/link-grammar";
import { stayingOnWeb } from "@repo/features/link-open";
import { VERB } from "@repo/features/words";
import { GLYPH } from "@repo/ui/icons";
import { appPlatform } from "./app-platform.js";
import type { MenuAction } from "./desktop/action-menu.js";

type PageLinkDestination = Extract<LinkDestination, { kind: typeof LINK_DESTINATION.PAGE }>;

export function openPageInBrowserItem(place: PageLinkDestination, workspace: string): MenuAction {
  return {
    label: VERB.OPEN_IN_BROWSER,
    icon: <GLYPH.OPEN_EXTERNALLY />,
    onSelect: () => appPlatform().openWeb(stayingOnWeb(linkOf(place, workspace))),
  };
}

export function linkedPageInBrowserItem(href: string): MenuAction | undefined {
  const read = readLink(href);

  return read?.place.kind === LINK_DESTINATION.PAGE
    ? openPageInBrowserItem(read.place, read.workspace)
    : undefined;
}

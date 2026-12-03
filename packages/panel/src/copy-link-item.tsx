import { LINK_DESTINATION, type LinkDestination, linkOf } from "@repo/features/link-grammar";
import { APP_COMMAND, type KeyedCommand } from "@repo/settings/shortcuts";
import { createContext, useContext } from "react";
import { appPlatform, opensTabs } from "./app-platform.js";
import { commandAction, PANEL_COMMAND } from "./command-items.js";
import { LINK_COPY, useCopyToast } from "./copy-feedback.js";
import type { MenuAction } from "./desktop/action-menu.js";
import {
  SHORTCUT_SUBJECT,
  shortcutSubject,
  useKeyPrinted,
  useShortcutTarget,
} from "./shortcut-target.js";
import { useNumberedPlace } from "./tasks/use-link-standing.js";

const COPY_LINK_KEYS: readonly KeyedCommand[] = [APP_COMMAND.COPY_LINK];

const LinkWorkspaceContext = createContext<string | undefined>(undefined);

export const LinkWorkspaceProvider = LinkWorkspaceContext.Provider;

export function useLinkWorkspace(): string | undefined {
  return useContext(LinkWorkspaceContext);
}

export function useHoldChordLinks(outside: string | undefined, inPanel: string | undefined): void {
  useShortcutTarget(
    outside === undefined ? undefined : shortcutSubject(SHORTCUT_SUBJECT.LINK, outside),
    COPY_LINK_KEYS,
  );
  useShortcutTarget(
    inPanel === undefined ? undefined : shortcutSubject(SHORTCUT_SUBJECT.LINK, inPanel),
    COPY_LINK_KEYS,
  );
}

export function openInTabOf(link: string): (() => void) | undefined {
  return opensTabs() ? () => appPlatform().openInTab?.(link) : undefined;
}

export function linkItems(
  copy: (words: string, label: string) => void,
  link: string,
): MenuAction[] {
  const subject = shortcutSubject(SHORTCUT_SUBJECT.LINK, link);

  const copied = commandAction(
    PANEL_COMMAND.COPY_LINK,
    () => copy(link, LINK_COPY.COPIED),
    subject,
  );

  const open = openInTabOf(link);

  return open === undefined
    ? [copied]
    : [copied, commandAction(PANEL_COMMAND.OPEN_IN_NEW_TAB, open, subject)];
}

export function useCopyLink(): ((place: LinkDestination) => void) | undefined {
  const workspace = useContext(LinkWorkspaceContext);
  const copy = useCopyToast();
  const numbered = useNumberedPlace();

  return workspace === undefined
    ? undefined
    : (place) => copy(linkOf(numbered(place, workspace), workspace), LINK_COPY.COPIED);
}

export function usePlaceLink(): (place: LinkDestination) => string | undefined {
  const workspace = useContext(LinkWorkspaceContext);
  const numbered = useNumberedPlace();

  return (place) =>
    workspace === undefined ? undefined : linkOf(numbered(place, workspace), workspace);
}

export function useLinkItems(): (place: LinkDestination) => MenuAction[] {
  const linkOfPlace = usePlaceLink();
  const copy = useCopyToast();
  const printed = useKeyPrinted(APP_COMMAND.COPY_LINK);

  return (place) => {
    const link = linkOfPlace(place);

    if (link === undefined) return [];
    printed(shortcutSubject(SHORTCUT_SUBJECT.LINK, link));

    return linkItems(copy, link);
  };
}

export function useOpenInTab(): (place: LinkDestination) => (() => void) | undefined {
  const linkOfPlace = usePlaceLink();

  return (place) => {
    const link = linkOfPlace(place);

    return link === undefined ? undefined : openInTabOf(link);
  };
}

export function agentPlace(agentId: string): LinkDestination {
  return { kind: LINK_DESTINATION.AGENT, agentId };
}

import { LINK_DESTINATION, type LinkDestination, type ReadLink } from "@repo/features/link-grammar";
import type { Workspace } from "@repo/features/workspace-wire";
import type { SettingsSubPage, SettingsView } from "@repo/settings/settings-views";
import type { AdminView } from "./admin/routing.js";
import type { RoutedPlace } from "./places/routed-places.js";
import type { InboxChoice } from "./tasks/use-tasks-tab.js";

export const LINK_THING = {
  HOME: "Home",
  BOARD: "Tasks",
  TASK: "task",
  VERSION: "version",
  PAGE: "page",
  AGENT: "agent",
  WORKER: "worker",
  INBOX: "Inbox",
  INBOX_ITEM: "Inbox item",
  AUTOMATIONS: "Automations",
  AUTOMATION: "automation",
  SETTINGS: "settings page",
  PERSON: "profile",
  ADMIN: "Admin",
  ADMIN_PAGE: "admin page",
} as const;

export type LinkThing = (typeof LINK_THING)[keyof typeof LINK_THING];

export interface LinkAtHand {
  readonly link: ReadLink;
  readonly thing: LinkThing;
  readonly name?: string | undefined;
  readonly step?: boolean;
}

export interface WindowAt {
  readonly settings:
    | {
        readonly view: SettingsView;
        readonly sub?: SettingsSubPage | undefined;
        readonly workspace: Workspace | undefined;
        readonly listed?: boolean;
      }
    | undefined;
  readonly sidePanelFocused: boolean;
  readonly place?: RoutedPlace | undefined;
  readonly admin?: AdminView | undefined;
  readonly underRouted?: boolean;
  readonly narrow?: boolean;
}

export function slugOf(workspaces: readonly Workspace[], workspaceId: string | undefined): string {
  const home = workspaces.find((each) => each.id === workspaceId);

  return home?.slug ?? workspaceId ?? "";
}

export function inboxItemPlace(chosen: InboxChoice): LinkDestination {
  return { kind: LINK_DESTINATION.INBOX_ITEM, itemId: chosen.itemId };
}

export function agentPageLinks(listed: string, agentId: string): readonly LinkAtHand[] {
  return [
    {
      link: { workspace: listed, place: { kind: LINK_DESTINATION.AGENT, agentId } },
      thing: LINK_THING.AGENT,
      step: true,
    },
  ];
}

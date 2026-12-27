import { ENTITY_KIND } from "@repo/features/entity-kind";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import { BarItem, BarItems, MENU_KEEPS_CLEAR, SearchIcon } from "@repo/ui";
import { raiseKeyboard } from "@repo/ui/command";
import { GLYPH } from "@repo/ui/icons";
import { InboxIcon, ListTodoIcon } from "lucide-react";
import { useAdminView } from "../admin/admin-route.js";
import { type AdminView, adminSection } from "../admin/routing.js";
import { runAppCommand } from "../app-commands.js";
import { useAutomationsPlace } from "../automations-route.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { HOME_WORDS } from "../history-titles.js";
import { type InboxView, useInboxView } from "../inbox-route.js";
import { useAutomationsDoor, useBoardDoor, useInboxDoor } from "../places/routed-doors.js";
import { ROUTED_PLACE, type RoutedPlace, useWindowPlace } from "../places/routed-places.js";
import { SHELL_ROOM, type ShellRoom } from "../shell-room.js";
import { type AutomationsPlace, automationsTab } from "../tasks/automations-place.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { useInboxViewCount } from "./places-waiting.js";

export interface BarStanding {
  readonly place: RoutedPlace | undefined;
  readonly inbox: Pick<InboxView, "open" | "chosen">;
  readonly automations: AutomationsPlace | undefined;
  readonly admin: AdminView;
}

export function useBarStanding(tasks: Parameters<typeof useInboxView>[0]): BarStanding {
  const { place } = useWindowPlace();
  const automations = useAutomationsPlace();

  return {
    place,
    inbox: useInboxView(tasks),
    automations: automations.open ? automations.place : undefined,
    admin: useAdminView(),
  };
}

export function mobileBarShown(
  room: ShellRoom,
  tasks: TasksControl,
  standing: BarStanding,
): boolean {
  if (room !== SHELL_ROOM.NARROW || !tasks.signedIn) return false;
  const { agentView } = tasks;
  const { place, inbox, automations } = standing;

  if (inbox.open) return inbox.chosen === undefined;

  if (agentView.agentId !== undefined) return false;

  if (
    place === ROUTED_PLACE.PERSON ||
    place === ROUTED_PLACE.DRAFTS ||
    place === ROUTED_PLACE.SEARCH
  )
    return false;

  if (place === ROUTED_PLACE.BOARD) return true;

  if (automations !== undefined) return automationsTab(automations);

  if (place === ROUTED_PLACE.ADMIN) return adminSection(standing.admin);

  return tasks.atHome;
}

export function MobileBar({
  tasks,
  leave,
  searching = false,
}: {
  tasks: TasksControl;
  leave?: (() => void) | undefined;
  searching?: boolean | undefined;
}): React.JSX.Element {
  const board = useBoardDoor(tasks);
  const inbox = useInboxDoor(tasks);
  const automations = useAutomationsDoor(tasks);
  const { place } = useWindowPlace();
  const automationsOpen = useAutomationsPlace().open;
  const boardOpen = place === ROUTED_PLACE.BOARD;
  const among = leave === undefined;
  const inInbox = among && place === ROUTED_PLACE.INBOX;
  const inTasks = among && !inInbox && boardOpen;
  const inAutomations = among && !inInbox && automationsOpen;
  const inboxCount = useInboxViewCount(tasks);

  const go = (open: () => void) => () => {
    leave?.();
    open();
  };

  return (
    <nav
      className="mobile-bar flex items-center gap-ui-12 bg-ground px-ui-12 py-ui-8"
      aria-label="Places"
      {...MENU_KEEPS_CLEAR}
    >
      <BarItems>
        <BarItem icon={<GLYPH.HOME />} current={among && tasks.atHome} onPress={go(tasks.onGoHome)}>
          {HOME_WORDS}
        </BarItem>
        <BarItem
          icon={<InboxIcon />}
          current={inInbox}
          count={inboxCount.count}
          onPress={go(inbox.open)}
        >
          Inbox
        </BarItem>
        <BarItem icon={<ListTodoIcon />} current={inTasks} onPress={go(board.open)}>
          Tasks
        </BarItem>
        <BarItem
          icon={<EntityGlyph kind={ENTITY_KIND.AUTOMATIONS} />}
          current={inAutomations}
          onPress={go(() => automations.open())}
        >
          Automations
        </BarItem>
        <BarItem
          icon={<SearchIcon />}
          current={searching}
          onPress={
            searching
              ? () => undefined
              : go(() => {
                  raiseKeyboard();
                  runAppCommand(APP_COMMAND.COMMAND_PALETTE);
                })
          }
        >
          Search
        </BarItem>
      </BarItems>
    </nav>
  );
}

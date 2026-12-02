import { ENTITY_KIND } from "@repo/features/entity-kind";
import { APP_COMMAND } from "@repo/settings/shortcuts";
import { BarAction, BarItem, BarItems, MENU_KEEPS_CLEAR, PlusIcon, SearchIcon } from "@repo/ui";
import { raiseKeyboard } from "@repo/ui/command";
import { GLYPH } from "@repo/ui/icons";
import { ReplayUnmask } from "@repo/ui/session-replay-marks";
import { InboxIcon, ListTodoIcon } from "lucide-react";
import { useAdminView } from "../admin/admin-route.js";
import { type AdminView, adminSection } from "../admin/routing.js";
import { runAppCommand } from "../app-commands.js";
import { useAutomationsPlace } from "../automations-route.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { useInboxOn } from "../inbox-on.js";
import { type InboxView, useInboxView } from "../inbox-route.js";
import { useAutomationsDoor, useBoardDoor, useInboxDoor } from "../places/routed-doors.js";
import { ROUTED_PLACE, type RoutedPlace, useWindowPlace } from "../places/routed-places.js";
import { SHELL_ROOM, type ShellRoom } from "../shell-room.js";
import { type AutomationsPlace, automationsTab } from "../tasks/automations-place.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { useChiefOfStaff } from "../tasks/workspace-managers.js";
import { useInboxViewCount } from "./places-waiting.js";

export interface BarStanding {
  readonly place: RoutedPlace | undefined;
  readonly inbox: Pick<InboxView, "open" | "chosen">;
  readonly automations: AutomationsPlace | undefined;
  readonly admin: AdminView;
  readonly chief: string | undefined;
}

const CHIEF_OF_STAFF = { NAME: "Chief of Staff", SHORT: "Chief" } as const;

export function useBarStanding(
  tasks: Pick<TasksControl, "workspace" | "me" | "signedIn" | "agentsCarried">,
): BarStanding {
  const { place } = useWindowPlace();
  const automations = useAutomationsPlace();
  const chief = useChiefOfStaff(tasks.workspace?.id, tasks.me, tasks.signedIn, tasks.agentsCarried);

  return {
    place,
    inbox: useInboxView(tasks),
    automations: automations.open ? automations.place : undefined,
    admin: useAdminView(),
    chief: chief.agent?.id,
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

  if (agentView.agentId !== undefined) return agentView.agentId === standing.chief;

  if (place === ROUTED_PLACE.PERSON) return false;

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
  const inboxOn = useInboxOn();

  const chief = useChiefOfStaff(
    tasks.workspace?.id,
    tasks.me,
    tasks.signedIn,
    tasks.agentsCarried,
  ).agent;

  const inChief =
    among && (chief === undefined ? tasks.atHome : tasks.agentView.agentId === chief.id);

  const openChief = chief === undefined ? tasks.onGoHome : () => tasks.agentView.onOpen(chief.id);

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
      <ReplayUnmask>
        <BarItems>
          <BarItem
            icon={<GLYPH.MANAGER />}
            label={CHIEF_OF_STAFF.NAME}
            current={inChief}
            onPress={go(openChief)}
          >
            {CHIEF_OF_STAFF.SHORT}
          </BarItem>
          {inboxOn ? (
            <BarItem
              icon={<InboxIcon />}
              current={inInbox}
              count={inboxCount}
              onPress={go(inbox.open)}
            >
              Inbox
            </BarItem>
          ) : null}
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
        <BarAction
          icon={<PlusIcon />}
          label="New task"
          disabled={!tasks.signedIn}
          onPress={go(tasks.newTask.onOpen)}
        />
      </ReplayUnmask>
    </nav>
  );
}

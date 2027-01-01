import { DEFAULT_AUTOMATIONS_ORDER } from "@repo/features/automation-list-model";
import { READING_AUTOMATIONS } from "@repo/features/automation-words";
import { FAILURE_SURFACE } from "@repo/features/shown-failure";
import {
  DETAIL_PAGE_INSET,
  DetailPage,
  EmptyState,
  ERROR_STATE_PLACEMENT,
  ErrorState,
  IconButton,
  PAGE_FRAME,
  PAGE_WIDTH,
  Tooltip,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import { unreadShown } from "../failure-report.js";
import { useAutomationsDoor } from "../places/routed-doors.js";
import { AUTOMATIONS_PAGE } from "../tasks/automations-place.js";
import type { TasksControl } from "../tasks/use-tasks-tab.js";
import { AutomationRows } from "./automations-page.js";
import { MANAGER_SIDEBAR_TAB } from "./manager-page-held.js";
import { MANAGER_SIDEBAR_LOOK } from "./manager-sidebar.js";
import { RowsSkeleton } from "./person-frame.js";
import { useManagerAutomations } from "./use-automations.js";

const LOOK = MANAGER_SIDEBAR_LOOK[MANAGER_SIDEBAR_TAB.AUTOMATIONS];

const WORDS = {
  NEW: "New automation",
  NONE: "No automations",
  UNREAD: "Couldn't load the automations.",
} as const;

interface ManagerAutomationsProps {
  tasks: TasksControl;
  managerId: string;
}

export function NewManagerAutomation({
  tasks,
  managerId,
}: ManagerAutomationsProps): React.JSX.Element {
  const door = useAutomationsDoor(tasks);

  return (
    <Tooltip label={WORDS.NEW} fixedCopy>
      <IconButton
        icon={<GLYPH.ADD />}
        label={WORDS.NEW}
        disabled={tasks.workspace === undefined}
        onClick={() => door.open({ kind: AUTOMATIONS_PAGE.NEW, target: managerId })}
      />
    </Tooltip>
  );
}

export function ManagerSidebarAutomations({
  tasks,
  managerId,
}: ManagerAutomationsProps): React.JSX.Element {
  const { workspace } = tasks;
  const door = useAutomationsDoor(tasks);
  const { read, reload } = useManagerAutomations(workspace?.id, managerId);

  if (read !== undefined && "failure" in read) {
    return (
      <ErrorState
        failure={unreadShown(FAILURE_SURFACE.AUTOMATIONS_READ)}
        onRetry={reload}
        placement={ERROR_STATE_PLACEMENT.CENTERED}
      >
        {WORDS.UNREAD}
      </ErrorState>
    );
  }

  if (read?.automations.length === 0) return <EmptyState icon={LOOK.icon}>{WORDS.NONE}</EmptyState>;

  return (
    <DetailPage
      frame={PAGE_FRAME.TOOLBAR}
      subject={managerId}
      label={LOOK.label}
      width={PAGE_WIDTH.FULL}
      inset={DETAIL_PAGE_INSET.READING}
    >
      {read === undefined ? (
        <RowsSkeleton label={READING_AUTOMATIONS} />
      ) : (
        <AutomationRows
          listed={read.automations}
          order={DEFAULT_AUTOMATIONS_ORDER}
          workspace={workspace}
          narrow
          switches
          onOpen={({ id }) => door.open({ kind: AUTOMATIONS_PAGE.EDIT, automationId: id })}
          onDeleted={() => undefined}
        />
      )}
    </DetailPage>
  );
}

import { LINK_ORIGIN } from "@repo/features/link-home";
import { stayingOnWeb } from "@repo/features/link-open";
import { VERB } from "@repo/features/words";
import { HOST_CAPABILITY } from "@repo/settings";
import type { UpdateControl } from "@repo/settings/settings-controls";
import {
  UPDATE_ROW_ACTION,
  type UpdateRow,
  updateNeededLine,
  updateRow,
} from "@repo/settings/update-row";
import {
  EMPTY_STATE_ACTION_LOOK,
  EmptyState,
  type EmptyStateAction,
  ExternalIcon,
  ScrollArea,
  UpdateIcon,
} from "@repo/ui";
import { useQuery } from "@tanstack/react-query";
import { appPlatform } from "../app-platform.js";
import { appStateQuery, selectCapability } from "../use-app-state.js";

const UPDATE_NEEDED_WORDS = {
  TITLE: "Update required",
  CHECK: "Check for updates",
  CHECK_AGAIN: "Check again",
  CHECKING: "Checking for updates",
  RESTART: "Restart to update",
  DOWNLOAD: "Download",
  MOVE: "Move to Applications",
} as const;

function updatePress(row: UpdateRow, updates: UpdateControl): EmptyStateAction | undefined {
  const look = EMPTY_STATE_ACTION_LOOK.PRIMARY;

  switch (row.action) {
    case UPDATE_ROW_ACTION.NONE:
    case UPDATE_ROW_ACTION.DOWNLOADING:
      return undefined;
    case UPDATE_ROW_ACTION.RESTART:
      return { label: UPDATE_NEEDED_WORDS.RESTART, look, onClick: updates.onInstall };
    case UPDATE_ROW_ACTION.GET:
      return {
        label: UPDATE_NEEDED_WORDS.DOWNLOAD,
        look,
        icon: <ExternalIcon />,
        onClick: updates.onOpenLatest,
      };
    case UPDATE_ROW_ACTION.MOVE:
      return { label: UPDATE_NEEDED_WORDS.MOVE, look, onClick: updates.onMoveToApplications };
    default:
      return {
        label:
          row.current || row.action === UPDATE_ROW_ACTION.RETRY
            ? UPDATE_NEEDED_WORDS.CHECK_AGAIN
            : UPDATE_NEEDED_WORDS.CHECK,
        look,
        turns: row.action === UPDATE_ROW_ACTION.RETRY,
        onClick: () => void updates.onCheck(),
        busy: row.action === UPDATE_ROW_ACTION.CHECKING ? UPDATE_NEEDED_WORDS.CHECKING : undefined,
      };
  }
}

const OPEN_IN_BROWSER: EmptyStateAction = {
  label: VERB.OPEN_IN_BROWSER,
  icon: <ExternalIcon />,
  onClick: () => appPlatform().openWeb(stayingOnWeb(`${LINK_ORIGIN}/`)),
};

export function useUpdateNeeded(): boolean {
  const offered =
    useQuery({ ...appStateQuery, select: selectCapability(HOST_CAPABILITY.UPDATES) }).data === true;

  const needed =
    useQuery({ ...appStateQuery, select: (state) => state.network.updateNeeded }).data === true;

  return offered && needed;
}

export function UpdateNeeded({ updates }: { updates: UpdateControl }): React.JSX.Element {
  const row = updateRow(updates.update, updates.build);
  const line = updateNeededLine(updates.update, updates.build);

  return (
    <ScrollArea>
      <div className="desktop-onboarding relative flex min-h-full flex-col">
        <div className="desktop-drag-strip absolute inset-x-0 top-0" />
        <EmptyState
          icon={<UpdateIcon />}
          title={UPDATE_NEEDED_WORDS.TITLE}
          replayUnmasked
          action={updatePress(row, updates)}
          secondary={OPEN_IN_BROWSER}
        >
          {line}
        </EmptyState>
      </div>
    </ScrollArea>
  );
}

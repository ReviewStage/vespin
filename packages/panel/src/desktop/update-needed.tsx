import { LINK_ORIGIN } from "@repo/features/link-home";
import { stayingOnWeb } from "@repo/features/link-open";
import { BUILD_TOO_OLD_WORDS, VERB } from "@repo/features/words";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { EXPERIMENT, HOST_CAPABILITY } from "@repo/settings";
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
import { reloadAsAsked, useReloadAskedWhole } from "../update-toast.js";
import { appStateQuery, selectCapability } from "../use-app-state.js";
import { useWorkspaceExperiment } from "../workspace-experiments.js";

const UPDATE_NEEDED_WORDS = {
  TITLE: "Update required",
  CHECK: "Check for updates",
  CHECK_AGAIN: "Check again",
  CHECKING: "Checking for updates",
  RESTART: "Restart to update",
  DOWNLOAD: "Download",
  MOVE: "Move to Applications",
  RELOAD: "Reload",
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

const RELOAD: EmptyStateAction = {
  label: UPDATE_NEEDED_WORDS.RELOAD,
  look: EMPTY_STATE_ACTION_LOOK.PRIMARY,
  onClick: reloadAsAsked,
};

const selectOnline = (state: AppStateSnapshot): boolean => state.network.online;

function useUpdatesOffered(): boolean {
  return (
    useQuery({ ...appStateQuery, select: selectCapability(HOST_CAPABILITY.UPDATES) }).data === true
  );
}

export function useUpdateNeeded(workspaceId: string | undefined): boolean {
  const offered = useUpdatesOffered();
  const unified = useWorkspaceExperiment(workspaceId, EXPERIMENT.UNIFIED_SURFACES);

  const needed =
    useQuery({ ...appStateQuery, select: (state) => state.network.updateNeeded }).data === true;

  return needed && (offered || unified);
}

export function UpdateNeeded({ updates }: { updates: UpdateControl }): React.JSX.Element {
  const offered = useUpdatesOffered();
  const online = useQuery({ ...appStateQuery, select: selectOnline }).data !== false;
  const row = updateRow(updates.update, updates.build);

  const line = offered
    ? updateNeededLine(updates.update, updates.build)
    : `${BUILD_TOO_OLD_WORDS}.`;

  useReloadAskedWhole(!offered);

  return (
    <ScrollArea>
      <div className="desktop-onboarding relative flex min-h-full flex-col">
        <div className="desktop-drag-strip absolute inset-x-0 top-0" />
        <EmptyState
          icon={<UpdateIcon />}
          title={UPDATE_NEEDED_WORDS.TITLE}
          replayUnmasked
          action={offered ? updatePress(row, updates) : online ? RELOAD : undefined}
          secondary={offered ? OPEN_IN_BROWSER : undefined}
        >
          {line}
        </EmptyState>
      </div>
    </ScrollArea>
  );
}

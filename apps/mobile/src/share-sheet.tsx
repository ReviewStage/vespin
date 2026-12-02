import { signedInAccountId } from "@repo/credentials/snapshot";
import { CLIENT_PLATFORM } from "@repo/features/client-identity";
import { shareDestinationsOf } from "@repo/features/ios-share-destinations";
import {
  SHARE_DRAFT_PICTURE_FILES,
  type ShareDestinations,
  type ShareDraftPictureFile,
  shareDraftOf,
  shareSnapshotOf,
  snapshotDestinationsOf,
} from "@repo/features/ios-share-wire";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectAccount, selectRepositoryList, selectWorkspaces } from "@repo/host/app-state-reads";
import { WINDOW_READ, windowRows } from "@repo/host/read-window";
import { AGENT_WINDOW, TASK_WINDOW } from "@repo/host/task-list-windows";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { AppState } from "react-native";
import {
  APP_GROUP_FILE,
  readAppGroupFile,
  removeAppGroupFile,
  writeAppGroupFile,
} from "./app-group.js";
import { useAwayFromFront } from "./away-from-front.js";
import { useChosenWorkspace } from "./chosen-workspace.js";
import { appStateQuery } from "./host/app-state-query.js";
import { SERVICE_ORIGIN } from "./host/compose-mobile.js";
import { APP_VERSION } from "./host/host-provider.js";
import { useChosenInbox } from "./inbox/use-inbox.js";
import { useAgentWindowRead, useRecentTasksRead, useTaskWindowRead } from "./tasks/task-windows.js";

const SHARE_SERVICE = {
  origin: SERVICE_ORIGIN,
  client: { platform: CLIENT_PLATFORM.IOS, version: APP_VERSION },
};

function useShareReads() {
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const chosenId = useChosenWorkspace(workspaces).chosen?.id;
  const recent = useRecentTasksRead();

  const agentsRead = useAgentWindowRead(
    chosenId !== undefined
      ? { kind: AGENT_WINDOW.WORKSPACE, workspaceId: chosenId, archived: false }
      : undefined,
  );

  const agents = windowRows(agentsRead);

  const agentTaskIds = useMemo(
    () => [...new Set(agents.flatMap(({ taskId }) => (taskId === null ? [] : [taskId])))],
    [agents],
  );

  const onTasks = useTaskWindowRead(
    agentTaskIds.length === 0 ? undefined : { kind: TASK_WINDOW.IDS, ids: agentTaskIds },
  );

  const tasks = useMemo(() => {
    if (recent.status !== WINDOW_READ.ROWS) return undefined;

    if (chosenId !== undefined && agentsRead.status !== WINDOW_READ.ROWS) return undefined;

    if (agentTaskIds.length > 0 && onTasks.status !== WINDOW_READ.ROWS) return undefined;
    const ids = new Set(recent.rows.map(({ id }) => id));

    return [...recent.rows, ...windowRows(onTasks).filter(({ id }) => !ids.has(id))];
  }, [recent, chosenId, agentsRead.status, agentTaskIds.length, onTasks]);

  const { groups: inbox, read: inboxRead } = useChosenInbox();

  const destinations = useMemo(
    () =>
      chosenId === undefined || tasks === undefined || !inboxRead
        ? undefined
        : shareDestinationsOf({ workspaceId: chosenId, agents, tasks, inbox }),
    [chosenId, agents, tasks, inbox, inboxRead],
  );

  return { chosenId, tasks, destinations, inboxRead };
}

export function useShareDestinations(): ShareDestinations | undefined {
  const { chosenId, destinations } = useShareReads();
  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });

  const kept = useKeptDestinations(
    signedInAccountId(account),
    chosenId,
    destinations === undefined,
  );

  return destinations ?? kept;
}

function useKeptDestinations(
  accountId: string | undefined,
  chosenId: string | undefined,
  wanted: boolean,
): ShareDestinations | undefined {
  const kept = useMemo(() => {
    if (!wanted || accountId === undefined) return undefined;
    const json = readAppGroupFile(APP_GROUP_FILE.SHARE_SNAPSHOT);

    return json === undefined ? undefined : snapshotDestinationsOf(json, accountId);
  }, [wanted, accountId]);

  return chosenId === undefined || kept?.workspaceId === chosenId ? kept : undefined;
}

function useSnapshotJson(accountId: string): string | undefined {
  const { chosenId, tasks, destinations, inboxRead } = useShareReads();
  const kept = useKeptDestinations(accountId, chosenId, !inboxRead);
  const places = inboxRead ? destinations : kept;

  const select = useCallback(
    (state: AppStateSnapshot) =>
      tasks === undefined
        ? undefined
        : JSON.stringify(
            shareSnapshotOf(
              accountId,
              chosenId,
              state.tasks.workspaces,
              tasks,
              (workspaceId) =>
                selectRepositoryList(workspaceId)(state)?.rows?.repositories.map(
                  ({ fullName }) => fullName,
                ),
              SHARE_SERVICE,
              places,
            ),
          ),
    [accountId, chosenId, tasks, places],
  );

  return useQuery({ ...appStateQuery, select }).data;
}

function SnapshotWriter({ accountId }: { readonly accountId: string }) {
  const snapshot = useSnapshotJson(accountId);
  useEffect(() => {
    if (snapshot !== undefined) writeAppGroupFile(APP_GROUP_FILE.SHARE_SNAPSHOT, snapshot);
  }, [snapshot]);

  return null;
}

export function ShareSheetSnapshot() {
  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });
  const accountId = signedInAccountId(account);
  const away = useAwayFromFront();

  return away && accountId !== undefined ? <SnapshotWriter accountId={accountId} /> : null;
}

function removeDraftPictures(kept: readonly ShareDraftPictureFile[] = []): void {
  for (const name of SHARE_DRAFT_PICTURE_FILES) if (!kept.includes(name)) removeAppGroupFile(name);
}

function useOpenDraft(accountId: string | undefined): void {
  const router = useRouter();
  useEffect(() => {
    if (accountId === undefined) return undefined;

    const open = () => {
      const kept = readAppGroupFile(APP_GROUP_FILE.SHARE_DRAFT);

      // Note that a draft the share sheet removed after it was read is being replaced, so it is left, its pictures with it, for the next time the app comes forward, as its sweep would take the new draft's.
      if (kept === undefined || !removeAppGroupFile(APP_GROUP_FILE.SHARE_DRAFT)) return;
      const draft = shareDraftOf(kept, accountId);
      removeDraftPictures(draft?.pictures);

      if (draft === undefined) return;

      const pictures =
        draft.pictures === undefined || draft.pictures.length === 0
          ? undefined
          : { pictures: JSON.stringify(draft.pictures) };

      if (draft.destinations !== undefined && draft.destinations.length > 0) {
        router.push({
          pathname: "/share",
          params: {
            prompt: draft.prompt,
            destinations: JSON.stringify(draft.destinations),
            ...pictures,
            ...(draft.repository === undefined ? undefined : { repository: draft.repository }),
            ...(draft.keys === undefined ? undefined : { keys: JSON.stringify(draft.keys) }),
            ...(draft.taskId === undefined ? undefined : { taskId: draft.taskId }),
          },
        });

        return;
      }

      router.push({
        pathname: "/start-task",
        params: {
          prompt: draft.prompt,
          ...pictures,
          ...(draft.workspaceId === undefined ? undefined : { workspace: draft.workspaceId }),
          ...(draft.repository === undefined ? undefined : { repository: draft.repository }),
        },
      });
    };

    open();

    const listening = AppState.addEventListener("change", (state) => {
      if (state === "active") open();
    });

    return () => listening.remove();
  }, [accountId, router]);
}

export function useShareSheet(updateNeeded: boolean): void {
  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });
  const accountId = signedInAccountId(account);
  const signedInBefore = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (accountId === undefined && signedInBefore.current !== undefined) {
      removeAppGroupFile(APP_GROUP_FILE.SHARE_SNAPSHOT);
      removeAppGroupFile(APP_GROUP_FILE.SHARE_DRAFT);
      removeDraftPictures();
    }

    signedInBefore.current = accountId;
  }, [accountId]);
  useOpenDraft(updateNeeded ? undefined : accountId);
}

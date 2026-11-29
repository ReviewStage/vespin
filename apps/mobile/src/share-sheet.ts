/**
 * share-sheet.ts -- the app's half of the share extension (`share-extension/`): the snapshot of workspaces, repositories, and where a share may go that its sheet offers, kept current in the App Group, and the draft it kept, opened as New task once the app comes forward.
 *
 * The extension runs with no host, so it reads what New task would offer,
 * and where its Start is sent, from the snapshot the app writes
 * (`@repo/features/ios-share-wire`) whenever what it holds changes, or,
 * where the task list is kept on disk, as the app leaves the foreground
 * (`useOutsideRead`), and whenever the snapshot written was read for another
 * account or workspace than the phone's now, as an iPad's Split View shares
 * from the app beside it without the app ever leaving. Where it
 * can't start the task itself (`@repo/host`'s `issued-token-account-source.ts`), it keeps
 * what the member wrote as a draft
 * the app opens New task on, prefilled, each time it comes forward with an
 * account signed in and no update holding the app; until then it stays. A draft kept under another account is dropped. A
 * sign-out removes both files, so nothing of the account stays where the
 * extension reads.
 */

import { signedInAccountId } from "@repo/credentials/snapshot";
import { CLIENT_PLATFORM } from "@repo/features/client-identity";
import { shareDestinationsOf } from "@repo/features/ios-share-destinations";
import {
  SHARE_DRAFT_PICTURE_FILES,
  type ShareDestinations,
  type ShareDraftPictureFile,
  type ShareSnapshotFor,
  shareDraftOf,
  shareSnapshotFor,
  shareSnapshotOf,
} from "@repo/features/ios-share-wire";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectAccount, selectRepositoryList, selectWorkspaces } from "@repo/host/app-state-reads";
import { WINDOW_READ, windowRows } from "@repo/host/read-window";
import { AGENT_WINDOW, TASK_WINDOW } from "@repo/host/task-list-windows";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState } from "react-native";
import {
  APP_GROUP_FILE,
  readAppGroupFile,
  removeAppGroupFile,
  writeAppGroupFile,
} from "./app-group.js";
import { useChosenWorkspace } from "./chosen-workspace.js";
import { appStateQuery } from "./host/app-state-query.js";
import { SERVICE_ORIGIN } from "./host/compose-mobile.js";
import { APP_VERSION, useTaskListRowsSource } from "./host/host-provider.js";
import { useChosenInbox } from "./inbox/use-inbox.js";
import { useOutsideRead } from "./outside-read.js";
import { useSplashReleased } from "./splash.js";
import { useAgentWindowRead, useRecentTasksRead, useTaskWindowRead } from "./tasks/task-windows.js";

/** Where the share sheet's Start goes, named as this build. */
const SHARE_SERVICE = {
  origin: SERVICE_ORIGIN,
  client: { platform: CLIENT_PLATFORM.IOS, version: APP_VERSION },
};

/**
 * What the snapshot is read from, once `reading`: the workspace the phone
 * works in, the tasks it names, and where a share may go there. Note that
 * each is a window of the list (`@repo/host/task-list-windows`) rather than
 * the whole of it, since a read of every task held the launch's first frame
 * at an account's size: the tasks a list newest started first leads with,
 * which hold every open task and the newest repositories
 * (`newestRepositories`), the workspace's agents not archived, which every
 * agent and Manager a share may go to stands among, and the tasks those
 * agents are on, which name their rows (`shareDestinationsOf`). Where a
 * share may go is read from the lists the Inbox reads (`useChosenInbox`).
 */
function useShareReads(reading: boolean) {
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const chosenId = useChosenWorkspace(workspaces).chosen?.id;
  const recent = useRecentTasksRead(reading);

  const agentsRead = useAgentWindowRead(
    reading && chosenId !== undefined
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

  // Note that nothing is read off the tasks until their windows have been read, so the share sheet never offers an empty list of repositories.
  const tasks = useMemo(() => {
    if (recent.status !== WINDOW_READ.ROWS) return undefined;

    if (chosenId !== undefined && agentsRead.status !== WINDOW_READ.ROWS) return undefined;

    if (agentTaskIds.length > 0 && onTasks.status !== WINDOW_READ.ROWS) return undefined;
    const ids = new Set(recent.rows.map(({ id }) => id));

    return [...recent.rows, ...windowRows(onTasks).filter(({ id }) => !ids.has(id))];
  }, [recent, chosenId, agentsRead.status, agentTaskIds.length, onTasks]);

  const { groups: inbox } = useChosenInbox();

  const destinations = useMemo(
    () =>
      chosenId === undefined || tasks === undefined
        ? undefined
        : shareDestinationsOf({ workspaceId: chosenId, agents, tasks, inbox }),
    [chosenId, agents, tasks, inbox],
  );

  const failed = [recent, agentsRead, onTasks].some((read) => read.status === WINDOW_READ.FAILED);

  // Note that a read asked again holds the rows it last answered until it answers anew, which a snapshot written at once must not take for the list as it stands.
  const settled = [
    recent,
    ...(chosenId === undefined ? [] : [agentsRead]),
    ...(agentTaskIds.length === 0 ? [] : [onTasks]),
  ].every((read) => read.status === WINDOW_READ.ROWS && read.settled);

  return { chosenId, tasks, destinations, failed, settled };
}

/** Where a share may go in the workspace the phone works in, read as the snapshot reads it, for the share page the app opens a draft on. */
export function useShareDestinations(): ShareDestinations | undefined {
  return useShareReads(true).destinations;
}

/** The snapshot's JSON as last read (`useSnapshotJson`), and whether a window it reads was refused. */
interface SnapshotRead {
  readonly snapshot: string | undefined;
  readonly failed: boolean;
}

/**
 * The snapshot's JSON for the account signed in, read off the document as it
 * changes; none while none is, and whether a window it reads was refused.
 * Note that it is read only once the launch's first screen stands
 * (`useShareReads`), and the snapshot written at the last launch stands
 * until then. Where the task list is kept on disk, it is read only while
 * `due`, since its windows are the account's whole list and every move of it
 * would draw them again while the app stands in front.
 */
function useSnapshotJson(accountId: string | undefined, due: boolean): SnapshotRead {
  const { stored } = useTaskListRowsSource();
  const drawn = useSplashReleased();
  const reading = stored ? due && drawn && accountId !== undefined : drawn;
  const read = useShareReads(reading);
  const { chosenId, destinations, failed } = read;
  const tasks = stored && !read.settled ? undefined : read.tasks;

  const select = useCallback(
    (state: AppStateSnapshot) =>
      accountId === undefined || tasks === undefined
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
              destinations,
            ),
          ),
    [accountId, chosenId, tasks, destinations],
  );

  return { snapshot: useQuery({ ...appStateQuery, select }).data, failed };
}

/** Removes every picture file a draft may have kept but those in `kept`. */
function removeDraftPictures(kept: readonly ShareDraftPictureFile[] = []): void {
  for (const name of SHARE_DRAFT_PICTURE_FILES) if (!kept.includes(name)) removeAppGroupFile(name);
}

/**
 * Opens the draft the share sheet kept for `accountId`, where one stands, and
 * removes it: on the share page again where it names the places ticked
 * (`/share`), else on New task. Its pictures go by their files' names, which
 * the page reads from the group and deletes; a picture file no draft for this
 * account names is removed here.
 */
function useOpenDraft(accountId: string | undefined): void {
  const router = useRouter();
  useEffect(() => {
    if (accountId === undefined) return undefined;

    const open = () => {
      const kept = readAppGroupFile(APP_GROUP_FILE.SHARE_DRAFT);

      if (kept === undefined) return;
      removeAppGroupFile(APP_GROUP_FILE.SHARE_DRAFT);
      const draft = shareDraftOf(kept, accountId);
      removeDraftPictures(draft?.pictures);

      if (draft === undefined) return;

      const pictures =
        draft.pictures === undefined || draft.pictures.length === 0
          ? undefined
          : { pictures: JSON.stringify(draft.pictures) };

      // Note that a draft the share page kept opens the page again on the places it ticked, and one the Swift sheet kept opens New task.
      if (draft.destinations !== undefined && draft.destinations.length > 0) {
        router.push({
          pathname: "/share",
          params: {
            prompt: draft.prompt,
            destinations: JSON.stringify(draft.destinations),
            ...pictures,
            ...(draft.repository === undefined ? undefined : { repository: draft.repository }),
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

/**
 * Keeps the share sheet's snapshot current while an account is signed in,
 * opens New task on a draft it kept, unless the update screen holds the app
 * (`updateNeeded`), where New task cannot open, and removes both once the account
 * signs out. Note that the files are removed on the change from signed in to
 * out, never on a launch's first read before the account is restored, which
 * would drop a draft kept while the app was closed.
 */
export function useShareSheet(updateNeeded: boolean): void {
  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });
  const accountId = signedInAccountId(account);
  const outside = useOutsideRead();
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const chosenId = useChosenWorkspace(workspaces).chosen?.id;

  // Note that the snapshot a last launch wrote stands until the account or the workspace the phone works in moves away from it, so a launch reads nothing for it.
  const [wroteFor, setWroteFor] = useState<ShareSnapshotFor | undefined>(() =>
    shareSnapshotFor(readAppGroupFile(APP_GROUP_FILE.SHARE_SNAPSHOT)),
  );

  const stale =
    accountId !== undefined &&
    (wroteFor?.accountId !== accountId || wroteFor?.chosenWorkspaceId !== chosenId);

  const { snapshot, failed } = useSnapshotJson(accountId, outside.due || stale);
  const signedInBefore = useRef<string | undefined>(undefined);
  // Note that a snapshot read for the app leaving or for a move of the account or workspace lets its windows go once written, as a refused read does.
  useEffect(() => {
    if (snapshot === undefined && !failed) return;

    if (snapshot !== undefined) writeAppGroupFile(APP_GROUP_FILE.SHARE_SNAPSHOT, snapshot);

    if (accountId !== undefined) {
      setWroteFor({
        accountId,
        ...(chosenId === undefined ? undefined : { chosenWorkspaceId: chosenId }),
      });
    }

    if (outside.due) outside.written();
  }, [snapshot, failed, outside, accountId, chosenId]);
  useEffect(() => {
    if (accountId === undefined && signedInBefore.current !== undefined) {
      removeAppGroupFile(APP_GROUP_FILE.SHARE_SNAPSHOT);
      removeAppGroupFile(APP_GROUP_FILE.SHARE_DRAFT);
      removeDraftPictures();
      setWroteFor(undefined);
    }

    signedInBefore.current = accountId;
  }, [accountId]);
  useOpenDraft(updateNeeded ? undefined : accountId);
}

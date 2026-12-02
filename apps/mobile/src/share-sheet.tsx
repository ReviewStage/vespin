/**
 * share-sheet.tsx -- the app's half of the share extension (`share-extension/`): the snapshot of workspaces, repositories, and where a share may go that its sheet offers, written to the App Group as the app leaves the front, and the draft it kept, opened as New task once the app comes forward.
 *
 * The extension runs with no host, so it reads what New task would offer,
 * and where its Start is sent, from the snapshot the app writes
 * (`@repo/features/ios-share-wire`). The sheet opens only over another app,
 * so its reads stand only while this one is out of front, and the snapshot
 * is written as they answer and again as what they hold moves; nothing of
 * it is read in front, a launch's first frames among it, but the places it
 * names, which the app's own share page draws until its lists answer. Where it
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

/** Where the share sheet's Start goes, named as this build. */
const SHARE_SERVICE = {
  origin: SERVICE_ORIGIN,
  client: { platform: CLIENT_PLATFORM.IOS, version: APP_VERSION },
};

/**
 * What the snapshot is read from: the workspace the phone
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

  // Note that nothing is read off the tasks until their windows have been read, so the share sheet never offers an empty list of repositories.
  const tasks = useMemo(() => {
    if (recent.status !== WINDOW_READ.ROWS) return undefined;

    if (chosenId !== undefined && agentsRead.status !== WINDOW_READ.ROWS) return undefined;

    if (agentTaskIds.length > 0 && onTasks.status !== WINDOW_READ.ROWS) return undefined;
    const ids = new Set(recent.rows.map(({ id }) => id));

    return [...recent.rows, ...windowRows(onTasks).filter(({ id }) => !ids.has(id))];
  }, [recent, chosenId, agentsRead.status, agentTaskIds.length, onTasks]);

  const { groups: inbox, read: inboxRead } = useChosenInbox();

  // Note that nothing is offered until the Inbox's rows are read too, so a thread never drops out of the places while they load, nor a snapshot is written without it.
  const destinations = useMemo(
    () =>
      chosenId === undefined || tasks === undefined || !inboxRead
        ? undefined
        : shareDestinationsOf({ workspaceId: chosenId, agents, tasks, inbox }),
    [chosenId, agents, tasks, inbox, inboxRead],
  );

  return { chosenId, tasks, destinations, inboxRead };
}

/**
 * Where a share may go in the workspace the phone works in, read as the
 * snapshot reads it, for the share page the app opens a draft on. Note that
 * until the lists it is read from answer, the page draws the places the
 * snapshot last written names, as the share sheet itself does, so its places
 * and Send stand on the first frame; one kept for another workspace than
 * the phone now works in is left out.
 */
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

/**
 * Where a share might go as the snapshot last written for `accountId` says,
 * read once while `wanted`, as the live places have not been read: none
 * where it names another workspace than `chosenId` the phone works in, or
 * none at all.
 */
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

/**
 * The snapshot's JSON for `accountId`, read off the document as it changes;
 * none until the tasks it names have been read. Note that until the Inbox's
 * rows are read too, it carries the places the snapshot last written named
 * for the same account and workspace, so the account and its workspaces are
 * written at once, as the share sheet needs them to start a task, and no
 * thread drops out of its places meanwhile.
 */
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

/** Writes the snapshot for `accountId` as its reads answer, and again each time it moves; mounted only while the app is out of front (`ShareSheetSnapshot`). */
function SnapshotWriter({ accountId }: { readonly accountId: string }) {
  const snapshot = useSnapshotJson(accountId);
  useEffect(() => {
    if (snapshot !== undefined) writeAppGroupFile(APP_GROUP_FILE.SHARE_SNAPSHOT, snapshot);
  }, [snapshot]);

  return null;
}

/**
 * Keeps the share sheet's snapshot for the account signed in, read and
 * written only while the app is out of front, where the sheet may open
 * (`useAwayFromFront`), and let go as it comes back. Note that until the app
 * first leaves the front, the snapshot written at an earlier launch stands,
 * and that a sheet opened over another app beside this one in front, as an
 * iPad's Split View stands them, reads the one written as it last left.
 */
export function ShareSheetSnapshot() {
  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });
  const accountId = signedInAccountId(account);
  const away = useAwayFromFront();

  return away && accountId !== undefined ? <SnapshotWriter accountId={accountId} /> : null;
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
 * Opens New task on a draft the share sheet kept while an account is signed
 * in, unless the update screen holds the app (`updateNeeded`), where New task
 * cannot open, and removes the snapshot and the draft once the account signs
 * out. Note that the files are removed on the change from signed in to out,
 * never on a launch's first read before the account is restored, which would
 * drop a draft kept while the app was closed.
 */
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

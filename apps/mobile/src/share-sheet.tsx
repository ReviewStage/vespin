import { signedInAccountId } from "@repo/credentials/snapshot";
import { TRANSCRIPT_KIND } from "@repo/features/agent-view";
import { CLIENT_PLATFORM } from "@repo/features/client-identity";
import {
  keptShareChats,
  SHARE_CHAT_KIND,
  type ShareChat,
  snapshotChatsOf,
} from "@repo/features/ios-share-chats";
import { shareDestinationsOf } from "@repo/features/ios-share-destinations";
import {
  SHARE_DESTINATION_KIND,
  SHARE_DRAFT_PICTURE_FILES,
  type ShareDestination,
  type ShareDestinations,
  type ShareDraftPictureFile,
  shareDraftOf,
  shareSnapshotOf,
  snapshotDestinationsOf,
} from "@repo/features/ios-share-wire";
import type { AppStateSnapshot } from "@repo/host/app-state";
import {
  selectAccount,
  selectManagerChat,
  selectTranscript,
  selectWorkspaces,
} from "@repo/host/app-state-reads";
import { WINDOW_READ, windowRows } from "@repo/host/read-window";
import { AGENT_WINDOW, TASK_WINDOW } from "@repo/host/task-list-windows";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { useEffect, useMemo, useRef, useState } from "react";
import { AppState } from "react-native";
import { askChief } from "./agents/chief-ask.js";
import { useChiefOfStaff } from "./agents/use-managers.js";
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
import { useChosenInbox } from "./inbox/inbox-groups.js";
import { useMemberPictureUrls } from "./member-pictures.js";
import { draftPictureUris } from "./share/draft-pictures.js";
import { clearManagerSuggestions, seedManagerSuggestions } from "./share-suggestion.js";
import { useAgentWindowRead, useRecentTasksRead, useTaskWindowRead } from "./tasks/task-windows.js";

const SHARE_SERVICE = {
  origin: SERVICE_ORIGIN,
  client: { platform: CLIENT_PLATFORM.IOS, version: APP_VERSION },
};

function useShareReads() {
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });
  const chosen = useChosenWorkspace(workspaces).chosen;
  const chosenId = chosen?.id;
  const { agent: chief, listed: chiefListed } = useChiefOfStaff(chosenId);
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
      chosenId === undefined || tasks === undefined || !inboxRead || !chiefListed
        ? undefined
        : shareDestinationsOf({ workspaceId: chosenId, chief, agents, tasks, inbox }),
    [chosenId, chief, chiefListed, agents, tasks, inbox, inboxRead],
  );

  return {
    chosenId,
    workspaceName: chosen?.name,
    tasks,
    destinations,
    placesRead: inboxRead && chiefListed,
  };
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

function heldChat(state: AppStateSnapshot, place: ShareDestination): ShareChat | undefined {
  const managerChat =
    place.kind === SHARE_DESTINATION_KIND.MANAGER
      ? selectManagerChat(place.id)(state)?.rows
      : undefined;

  const chat: ShareChat | undefined =
    place.kind === SHARE_DESTINATION_KIND.MANAGER
      ? {
          kind: SHARE_CHAT_KIND.MANAGER,
          messages: managerChat?.messages ?? [],
          asks: managerChat?.asks,
        }
      : place.kind === SHARE_DESTINATION_KIND.AGENT
        ? {
            kind: SHARE_CHAT_KIND.AGENT,
            messages:
              selectTranscript({ kind: TRANSCRIPT_KIND.AGENT, agentId: place.id })(state)?.rows
                ?.messages ?? [],
          }
        : undefined;

  return chat?.messages.length === 0 ? undefined : chat;
}

function placesOf(places: ShareDestinations | undefined): readonly ShareDestination[] {
  return [...(places?.chief === undefined ? [] : [places.chief]), ...(places?.rows ?? [])];
}

function heldChatsOf(
  state: AppStateSnapshot,
  places: ShareDestinations | undefined,
): ReadonlyMap<string, ShareChat> {
  return new Map(
    placesOf(places).flatMap((place) => {
      const chat = heldChat(state, place);

      return chat === undefined ? [] : [[place.id, chat] as const];
    }),
  );
}

function useKeptChats(accountId: string, places: ShareDestinations | undefined) {
  const [before] = useState((): ReadonlyMap<string, ShareChat> => {
    const json = readAppGroupFile(APP_GROUP_FILE.SHARE_SNAPSHOT);

    return json === undefined ? new Map() : snapshotChatsOf(json, accountId);
  });

  const select = useMemo(() => {
    const ids = placesOf(places).map(({ id }) => id);

    return (state: AppStateSnapshot) => keptShareChats(ids, heldChatsOf(state, places), before);
  }, [places, before]);

  return useQuery({ ...appStateQuery, select }).data;
}

export function useShareChats(
  places: ShareDestinations | undefined,
): ReadonlyMap<string, ShareChat> | undefined {
  const select = useMemo(() => (state: AppStateSnapshot) => heldChatsOf(state, places), [places]);

  return useQuery({ ...appStateQuery, select, structuralSharing: false }).data;
}

function useSnapshotState(accountId: string) {
  const { chosenId, workspaceName, tasks, destinations, placesRead } = useShareReads();
  const kept = useKeptDestinations(accountId, chosenId, !placesRead);
  const places = placesRead ? destinations : kept;
  const chats = useKeptChats(accountId, places);
  const pictures = useMemberPictureUrls();

  const snapshot = useMemo(
    () =>
      tasks === undefined
        ? undefined
        : JSON.stringify(
            shareSnapshotOf(accountId, workspaceName, SHARE_SERVICE, places, pictures, chats),
          ),
    [accountId, workspaceName, tasks, places, pictures, chats],
  );

  return { snapshot, destinations };
}

function SnapshotWriter({ accountId }: { readonly accountId: string }) {
  const { snapshot, destinations } = useSnapshotState(accountId);
  useEffect(() => {
    if (snapshot !== undefined) writeAppGroupFile(APP_GROUP_FILE.SHARE_SNAPSHOT, snapshot);
  }, [snapshot]);
  useEffect(() => {
    if (destinations !== undefined) seedManagerSuggestions(destinations);
  }, [destinations]);

  return null;
}

export function ShareSheetSnapshot() {
  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });
  const accountId = signedInAccountId(account);
  const away = useAwayFromFront();

  return away && accountId !== undefined ? (
    <SnapshotWriter key={accountId} accountId={accountId} />
  ) : null;
}

function removeDraftPictures(kept: readonly ShareDraftPictureFile[] = []): void {
  for (const name of SHARE_DRAFT_PICTURE_FILES) if (!kept.includes(name)) removeAppGroupFile(name);
}

export function useOpenKeptShare(tabInFront: boolean): void {
  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });
  const accountId = signedInAccountId(account);
  const router = useRouter();
  useEffect(() => {
    if (accountId === undefined || !tabInFront) return undefined;

    const open = () => {
      const kept = readAppGroupFile(APP_GROUP_FILE.SHARE_DRAFT);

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
            ...(draft.thread === undefined ? undefined : { thread: draft.thread }),
            ...(draft.keys === undefined ? undefined : { keys: JSON.stringify(draft.keys) }),
          },
        });

        return;
      }

      askChief({ words: draft.prompt, pictures: draftPictureUris(draft.pictures ?? []) });
    };

    open();

    const listening = AppState.addEventListener("change", (state) => {
      if (state === "active") open();
    });

    return () => listening.remove();
  }, [accountId, tabInFront, router]);
}

export function useShareSheetSignOut(): void {
  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });
  const accountId = signedInAccountId(account);
  const signedInBefore = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (accountId === undefined && signedInBefore.current !== undefined) {
      removeAppGroupFile(APP_GROUP_FILE.SHARE_SNAPSHOT);
      removeAppGroupFile(APP_GROUP_FILE.SHARE_DRAFT);
      removeDraftPictures();
      clearManagerSuggestions();
    }

    signedInBefore.current = accountId;
  }, [accountId]);
}

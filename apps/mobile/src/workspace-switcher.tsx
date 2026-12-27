import { LINK_DESTINATION, linkOf } from "@repo/features/link-grammar";
import { LIVE_READ } from "@repo/features/live-wire";
import {
  waitingInOthers,
  workspaceSharedWords,
  workspaceSwitcherLine,
} from "@repo/features/workspace-tile";
import type { Workspace } from "@repo/features/workspace-wire";
import type { AppStateSnapshot } from "@repo/host/app-state";
import {
  selectAdminAccess,
  selectWorkspaceOrder,
  selectWorkspaces,
} from "@repo/host/app-state-reads";
import { inWorkspaceOrder } from "@repo/settings";
import {
  adminAction,
  MARK_SIZE,
  newWorkspaceAction,
  type SwitcherWorkspace,
  type WorkspaceSwitcher,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { type ComponentProps, useCallback, useMemo } from "react";
import { useChosenWorkspace } from "./chosen-workspace.js";
import { appStateQuery } from "./host/app-state-query.js";
import { useInboxWaitingIn } from "./inbox/inbox-groups.js";
import { type MenuPictures, menuAddress, useMenuPictures } from "./menu-photos.js";
import { openInSafari } from "./open-link.js";

const NO_WORKSPACES: readonly Workspace[] = [];

export type SwitcherProps = ComponentProps<typeof WorkspaceSwitcher>;

export function selectPhotos(
  state: AppStateSnapshot,
): AppStateSnapshot[typeof LIVE_READ.WORKSPACE_PHOTOS] {
  return state[LIVE_READ.WORKSPACE_PHOTOS];
}

export function switcherWorkspace(
  workspace: Workspace,
  first: boolean,
  photos: AppStateSnapshot[typeof LIVE_READ.WORKSPACE_PHOTOS] | undefined,
  pictures?: MenuPictures,
  waiting = 0,
): SwitcherWorkspace {
  const held = photos?.[workspace.id]?.rows;

  const photo =
    workspace.photoVersion !== undefined && held?.version === workspace.photoVersion
      ? held.url
      : undefined;

  const picture = workspace.photoVersion === undefined ? workspace.pictureUrl : undefined;
  const address = menuPictureAddress(photo, picture);
  const menuPhoto = address === undefined ? undefined : pictures?.fileOf(address);
  const menuPhotoComing = address !== undefined && pictures?.coming(address) === true;
  const missed = pictures !== undefined && menuPhoto === undefined && !menuPhotoComing;

  return {
    id: workspace.id,
    name: workspace.name,
    line: workspaceSwitcherLine(workspaceSharedWords(workspace.memberCount, first), waiting),
    photo: missed ? undefined : photo,
    picture: missed ? undefined : picture,
    menuPhoto,
    menuPhotoComing,
    waiting: waiting > 0,
  };
}

export function useWorkspaceMark(): (workspace: Workspace) => SwitcherWorkspace {
  const { data: photos } = useQuery({ ...appStateQuery, select: selectPhotos });

  return useCallback((workspace) => switcherWorkspace(workspace, false, photos), [photos]);
}

function menuPictureAddress(photo: string | undefined, picture: string | undefined) {
  return photo ?? menuAddress(picture, MARK_SIZE.BAR_FACE);
}

export function useWorkspaceSwitcher(): SwitcherProps | undefined {
  const router = useRouter();

  const { data: workspaces = NO_WORKSPACES } = useQuery({
    ...appStateQuery,
    select: selectWorkspaces,
  });

  const { data: order } = useQuery({ ...appStateQuery, select: selectWorkspaceOrder });
  const listed = useMemo(() => inWorkspaceOrder(workspaces, order), [workspaces, order]);
  const { data: photos } = useQuery({ ...appStateQuery, select: selectPhotos });
  const admin = useQuery({ ...appStateQuery, select: selectAdminAccess }).data === true;

  const { chosen, choose } = useChosenWorkspace(workspaces);
  const ids = useMemo(() => listed.map((workspace) => workspace.id), [listed]);
  const totals = useInboxWaitingIn(ids);

  const addresses = useMemo(
    () =>
      workspaces.flatMap((workspace) => {
        const { photo, picture } = switcherWorkspace(workspace, false, photos);
        const address = menuPictureAddress(photo, picture);

        return address === undefined ? [] : [address];
      }),
    [workspaces, photos],
  );

  const pictures = useMenuPictures(addresses);

  return useMemo(() => {
    if (chosen === undefined) return undefined;
    const first = workspaces[0]?.id;

    const totalOf = new Map(ids.map((id, at) => [id, totals[at] ?? 0]));
    const waiting = waitingInOthers(ids, chosen.id, (id) => totalOf.get(id) ?? 0);

    return {
      workspaces: listed.map((workspace, at) =>
        switcherWorkspace(
          workspace,
          workspace.id === first,
          photos,
          pictures,
          waiting.counts[at] ?? 0,
        ),
      ),
      chosen: switcherWorkspace(chosen, chosen.id === first, photos, pictures),
      waitingElsewhere: waiting.elsewhere,
      onChoose: choose,
      actions: [
        newWorkspaceAction(() => router.push("/new-workspace")),
        ...(admin
          ? [
              adminAction(() =>
                openInSafari(linkOf({ kind: LINK_DESTINATION.ADMIN }, chosen.slug ?? chosen.id)),
              ),
            ]
          : []),
      ],
    };
  }, [workspaces, listed, ids, totals, photos, chosen, choose, router, pictures, admin]);
}

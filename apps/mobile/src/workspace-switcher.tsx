import { ACCOUNT_STATUS } from "@repo/credentials/snapshot";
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
  selectAccount,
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
  workspaceSettingsAction,
} from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { type ComponentProps, useMemo } from "react";
import { useChosenWorkspace } from "./chosen-workspace.js";
import { appStateQuery } from "./host/app-state-query.js";
import { useInboxWaitingIn } from "./inbox/inbox-groups.js";
import { useInboxShown } from "./inbox/inbox-shown.js";
import { type MenuPictures, menuAddress, useMenuPictures } from "./menu-photos.js";
import { openInSafari } from "./open-link.js";
import { SETTINGS_ROUTE, useOpenSettings, useSettingsAccount } from "./settings-button.js";

const SIGNED_IN_PART = " · ";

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
  };
}

function menuPictureAddress(photo: string | undefined, picture: string | undefined) {
  return photo ?? menuAddress(picture, MARK_SIZE.BAR_FACE);
}

export function useWorkspaceSwitcher(): SwitcherProps | undefined {
  const router = useRouter();
  const openSettings = useOpenSettings();
  const account = useSettingsAccount();

  const { data: workspaces = NO_WORKSPACES } = useQuery({
    ...appStateQuery,
    select: selectWorkspaces,
  });

  const { data: order } = useQuery({ ...appStateQuery, select: selectWorkspaceOrder });
  const listed = useMemo(() => inWorkspaceOrder(workspaces, order), [workspaces, order]);
  const { data: photos } = useQuery({ ...appStateQuery, select: selectPhotos });
  const admin = useQuery({ ...appStateQuery, select: selectAdminAccess }).data === true;
  const { data: signedInAccount } = useQuery({ ...appStateQuery, select: selectAccount });

  const signedInAs =
    signedInAccount?.status !== ACCOUNT_STATUS.SIGNED_IN
      ? undefined
      : signedInAccount.name === undefined
        ? signedInAccount.email
        : `${signedInAccount.name}${SIGNED_IN_PART}${signedInAccount.email}`;

  const { chosen, choose } = useChosenWorkspace(workspaces);
  const ids = useMemo(() => listed.map((workspace) => workspace.id), [listed]);
  const totals = useInboxWaitingIn(ids);
  const shown = useInboxShown();
  const signedIn = account !== undefined;
  const accountName = account?.name;
  const accountPicture = account?.picture;

  const addresses = useMemo(() => {
    const held = workspaces.flatMap((workspace) => {
      const { photo, picture } = switcherWorkspace(workspace, false, photos);
      const address = menuPictureAddress(photo, picture);

      return address === undefined ? [] : [address];
    });

    const own = menuAddress(accountPicture);

    return own === undefined ? held : [...held, own];
  }, [workspaces, photos, accountPicture]);

  const pictures = useMenuPictures(addresses);
  const ownAddress = menuAddress(accountPicture);
  const accountMenuPhoto = ownAddress === undefined ? undefined : pictures.fileOf(ownAddress);

  return useMemo(() => {
    if (chosen === undefined) return undefined;
    const first = workspaces[0]?.id;

    const totalOf = new Map(ids.map((id, at) => [id, shown ? (totals[at] ?? 0) : 0]));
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
      account: signedIn
        ? {
            name: accountName ?? "",
            signedInAs,
            picture: accountPicture,
            menuPhoto: accountMenuPhoto,
            onPress: () => openSettings(),
          }
        : undefined,
      actions: [
        newWorkspaceAction(() => router.push("/new-workspace")),
        workspaceSettingsAction(() => openSettings(SETTINGS_ROUTE.WORKSPACE)),
        ...(admin
          ? [
              adminAction(() =>
                openInSafari(linkOf({ kind: LINK_DESTINATION.ADMIN }, chosen.slug ?? chosen.id)),
              ),
            ]
          : []),
      ],
    };
  }, [
    workspaces,
    listed,
    ids,
    totals,
    shown,
    photos,
    chosen,
    choose,
    signedIn,
    accountName,
    accountPicture,
    openSettings,
    router,
    pictures,
    accountMenuPhoto,
    admin,
    signedInAs,
  ]);
}

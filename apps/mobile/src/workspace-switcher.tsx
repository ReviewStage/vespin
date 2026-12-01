// workspace-switcher.tsx -- the workspace the phone works in as a tab's root names it: its tile at the bar's leading edge, opening the system's menu of every workspace, New workspace, Workspace settings, and for an admin Admin, then the account opening Settings.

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
import { selectAccount, selectAdminAccess, selectWorkspaces } from "@repo/host/app-state-reads";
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

/** What parts the account's name from its address in the line that heads its row. */
const SIGNED_IN_PART = " · ";

/** No workspaces read yet, one list for every render. */
const NO_WORKSPACES: readonly Workspace[] = [];

/** What the switcher is drawn from, which a tab's root bar draws it by. */
export type SwitcherProps = ComponentProps<typeof WorkspaceSwitcher>;

/** Each workspace's photo as the host holds it, by the workspace. */
export function selectPhotos(
  state: AppStateSnapshot,
): AppStateSnapshot[typeof LIVE_READ.WORKSPACE_PHOTOS] {
  return state[LIVE_READ.WORKSPACE_PHOTOS];
}

/**
 * A workspace as its tile and its row in the switcher's list draw it, as the panel's are
 * (`workspace-tile.tsx`, `workspace-switcher.tsx`): its photo where the host
 * holds the one at the version the list names, else its owner's picture
 * where it has no photo, else its letter; and who shares it, the account's
 * first workspace said as its own while no one else is in it, then how many
 * threads wait on the reader there where `waiting` counts any.
 */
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
  // Note that a picture whose file could not be kept stands as the letter, because the tile in a SwiftUI bar draws only a kept file, and a picture that could not be fetched as a file would not draw as an address either.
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

/** What a workspace's picture is kept as a file from, which its menu row and its bar's tile draw: its photo as held, else its owner's picture at the bar tile's size; none for a workspace that draws its letter. */
function menuPictureAddress(photo: string | undefined, picture: string | undefined) {
  return photo ?? menuAddress(picture, MARK_SIZE.BAR_FACE);
}

/**
 * The switcher's workspaces, the chosen one, the account, and its acts: a
 * choice is kept as the phone's (`chosen-workspace.ts`), which the Inbox, its
 * count, Tasks, and New task follow at once; the account opens Settings on
 * its main list, as Notion's one workspace button does, so the bar holds no
 * photo of its own beside it; New workspace opens its sheet, Workspace
 * settings opens Settings on the chosen workspace's page, and Admin, offered
 * to an admin alone as the panel's switcher offers it, opens Admin on
 * vespin.dev in Safari, since the app draws no Admin of its own. A landscape iPad's
 * sidebar draws it without the account, which its foot holds instead. Each
 * workspace's photo and the account's are kept as files for the menu to
 * draw. Each other workspace says how many threads wait on the reader there,
 * and the button is marked while any does (`waitingInOthers`), since the
 * app's badge counts every workspace's threads and the Inbox the chosen
 * one's alone; none while the member keeps no Inbox. None before the
 * account's workspaces are read.
 */
export function useWorkspaceSwitcher(): SwitcherProps | undefined {
  const router = useRouter();
  const openSettings = useOpenSettings();
  const account = useSettingsAccount();

  const { data: workspaces = NO_WORKSPACES } = useQuery({
    ...appStateQuery,
    select: selectWorkspaces,
  });

  const { data: photos } = useQuery({ ...appStateQuery, select: selectPhotos });
  const admin = useQuery({ ...appStateQuery, select: selectAdminAccess }).data === true;
  // Note that who is signed in heads the account's row, their name and address on one line, as the panel's account menu names them.
  const { data: signedInAccount } = useQuery({ ...appStateQuery, select: selectAccount });

  const signedInAs =
    signedInAccount?.status !== ACCOUNT_STATUS.SIGNED_IN
      ? undefined
      : signedInAccount.name === undefined
        ? signedInAccount.email
        : `${signedInAccount.name}${SIGNED_IN_PART}${signedInAccount.email}`;

  const { chosen, choose } = useChosenWorkspace(workspaces);
  const ids = useMemo(() => workspaces.map((workspace) => workspace.id), [workspaces]);
  const totals = useInboxWaitingIn(ids);
  const shown = useInboxShown();
  const signedIn = account !== undefined;
  const accountName = account?.name;
  const accountPicture = account?.picture;

  // Note that a system menu draws only an image file it reads as it opens, so each picture it leads a row with is kept as a file first.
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

  // Note that the switcher is drawn from the same props while nothing it shows moved, so every tab root's switcher and its SwiftUI host draw nothing anew when the screen around it does, as an Inbox screen does on each delivery.
  return useMemo(() => {
    if (chosen === undefined) return undefined;
    const first = workspaces[0]?.id;

    // Note that nothing waits anywhere while the member keeps no Inbox, since no Inbox stands to open it in.
    const totalOf = new Map(ids.map((id, at) => [id, shown ? (totals[at] ?? 0) : 0]));
    const waiting = waitingInOthers(ids, chosen.id, (id) => totalOf.get(id) ?? 0);

    return {
      workspaces: workspaces.map((workspace, at) =>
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

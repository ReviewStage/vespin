import { ACCOUNT_STATUS, signedInAccountId } from "@repo/credentials/snapshot";
import { LIVE_READ } from "@repo/features/live-wire";
import { readerFirst } from "@repo/features/member-order";
import type { WorkspaceMember } from "@repo/features/workspace-wire";
import { ACT_KIND } from "@repo/host/acts";
import type { AppStateSnapshot } from "@repo/host/app-state";
import { selectAccount, selectWorkspaces } from "@repo/host/app-state-reads";
import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo } from "react";
import { useChosenWorkspace } from "./chosen-workspace.js";
import { appStateQuery } from "./host/app-state-query.js";
import { useHostActs } from "./host/host-provider.js";
import { useLiveFollow } from "./host/live-follow.js";

export type PictureOf = (userId: string | undefined) => string | undefined;

export type MemberOf = (
  userId: string,
) => { readonly name: string; readonly picture: string | undefined } | undefined;

function useChosenWorkspaceId(): string | undefined {
  const { data: workspaces = [] } = useQuery({ ...appStateQuery, select: selectWorkspaces });

  return useChosenWorkspace(workspaces).chosen?.id;
}

export function useMemberPicturesFollow(): void {
  const acts = useHostActs();
  useLiveFollow(useChosenWorkspaceId(), (id) =>
    acts[ACT_KIND.WORKSPACE_MEMBERS_FOLLOW]({ workspaceId: id }),
  );
}

function useMembers(workspaceId: string | undefined) {
  const { data: members } = useQuery({
    ...appStateQuery,
    select: useCallback(
      (state: AppStateSnapshot) =>
        workspaceId === undefined
          ? undefined
          : state[LIVE_READ.WORKSPACE_MEMBERS][workspaceId]?.rows?.members,
      [workspaceId],
    ),
  });

  return members;
}

export interface HeldMembers {
  readonly members: readonly WorkspaceMember[] | undefined;
  readonly failed: boolean;
  readonly retry: () => void;
}

export function useHeldMembers(workspaceId: string | undefined): HeldMembers {
  const acts = useHostActs();

  const { data } = useQuery({
    ...appStateQuery,
    select: useCallback(
      (state: AppStateSnapshot) => {
        const held =
          workspaceId === undefined ? undefined : state[LIVE_READ.WORKSPACE_MEMBERS][workspaceId];

        return { members: held?.rows?.members, failed: held?.failed === true };
      },
      [workspaceId],
    ),
  });

  const retry = useCallback(() => {
    if (workspaceId === undefined) return;
    acts[ACT_KIND.WORKSPACE_MEMBERS_RETRY]({ workspaceId }).catch((cause: unknown) =>
      console.error("Failed to refetch members.", cause),
    );
  }, [acts, workspaceId]);

  return useMemo(
    () => ({ members: data?.members, failed: data?.failed === true, retry }),
    [data, retry],
  );
}

const NO_MEMBER_INDEX: ReadonlyMap<string, WorkspaceMember> = new Map();

const memberIndexes = new WeakMap<
  readonly WorkspaceMember[],
  ReadonlyMap<string, WorkspaceMember>
>();

function memberIndexOf(members: readonly WorkspaceMember[]): ReadonlyMap<string, WorkspaceMember> {
  const held = memberIndexes.get(members);

  if (held !== undefined) return held;
  const index = new Map(members.map((member) => [member.userId, member]));
  memberIndexes.set(members, index);

  return index;
}

export function useMemberFaces(workspaceId?: string): MemberOf {
  const chosenId = useChosenWorkspaceId();
  const members = useMembers(workspaceId ?? chosenId);

  return useMemo(() => {
    const byId = members === undefined ? NO_MEMBER_INDEX : memberIndexOf(members);

    return (userId) => {
      const member = byId.get(userId);

      return member === undefined ? undefined : { name: member.name, picture: member.pictureUrl };
    };
  }, [members]);
}

export type ListedMember = {
  readonly userId: string;
  readonly name: string;
  readonly email: string;
  readonly you: boolean;
};

const NO_MEMBERS: readonly ListedMember[] = [];

export function useListedMembers(workspaceId: string | undefined): readonly ListedMember[] {
  const acts = useHostActs();
  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });
  const members = useMembers(workspaceId);
  useLiveFollow(workspaceId, (id) => acts[ACT_KIND.WORKSPACE_MEMBERS_FOLLOW]({ workspaceId: id }));

  const readerId = account === undefined ? undefined : signedInAccountId(account);

  return useMemo(
    () =>
      members === undefined
        ? NO_MEMBERS
        : readerFirst(members, readerId).map(({ userId, name, email }) => ({
            userId,
            name,
            email,
            you: userId === readerId,
          })),
    [members, readerId],
  );
}

export function useMemberPictureUrls(workspaceId?: string): ReadonlyMap<string, string> {
  const { data: account } = useQuery({ ...appStateQuery, select: selectAccount });
  const chosenId = useChosenWorkspaceId();
  const members = useMembers(workspaceId ?? chosenId);

  const readerId = account === undefined ? undefined : signedInAccountId(account);

  const readerPicture =
    account?.status === ACCOUNT_STATUS.SIGNED_IN ? account.pictureUrl : undefined;

  return useMemo(() => {
    const pictures = new Map<string, string>();

    for (const member of members ?? []) {
      if (member.pictureUrl !== undefined) pictures.set(member.userId, member.pictureUrl);
    }

    if (readerId !== undefined && readerPicture !== undefined) {
      pictures.set(readerId, readerPicture);
    }

    return pictures;
  }, [members, readerId, readerPicture]);
}

export function useMemberPictures(workspaceId?: string): PictureOf {
  const pictures = useMemberPictureUrls(workspaceId);

  return useCallback(
    (userId) => (userId === undefined ? undefined : pictures.get(userId)),
    [pictures],
  );
}

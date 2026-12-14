import { ACCOUNT_STATUS, signedInAccountId } from "@repo/credentials/snapshot";
import type { InboxCloser } from "@repo/features/inbox-list-model";
import type { InboxSlackAuthor } from "@repo/features/inbox-wire";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import type { MessagePreview } from "@repo/features/message-preview-wire";
import type { TaskSummary } from "@repo/features/task-wire";
import type { FormerMember, Workspace, WorkspaceMember } from "@repo/features/workspace-wire";
import { HELD_STANDING, heldValue } from "@repo/host/held-read";
import {
  ACTOR_KIND,
  type Actor,
  accountActor,
  creatorActor,
  personActor,
  SOMEONE_REASON,
  slackPersonActor,
} from "@repo/ui/actor-model";
import { useMutation } from "@tanstack/react-query";
import { createContext, type ReactNode, useCallback, useContext, useMemo } from "react";
import { useHeld, workspaceMembersQuery, workspaceMembersRetryMutation } from "./live-reads.js";
import { selectAccount, useAppStateSlice } from "./use-app-state.js";

export interface Directory {
  readonly members: readonly WorkspaceMember[] | undefined;
  readonly readerId: string | undefined;
  readonly former: readonly FormerMember[] | undefined;
  readonly workspaceId?: string | undefined;
  readonly memberCount?: number | undefined;
  readonly reading: boolean;
  readonly refused: boolean;
  readonly retry: () => void;
}

const NOBODY_LEFT: readonly FormerMember[] = [];

const DirectoryContext = createContext<Directory>({
  members: undefined,
  readerId: undefined,
  former: undefined,
  reading: false,
  refused: false,
  retry: () => undefined,
});

function useDirectoryOf(
  workspace: Pick<Workspace, "id" | "memberCount"> | undefined,
  readerId: string | undefined,
): Directory {
  const workspaceId = workspace?.id;
  const read = useHeld(workspaceMembersQuery(workspaceId));
  const { mutate } = useMutation(workspaceMembersRetryMutation());

  const retry = useCallback(() => {
    if (workspaceId !== undefined) mutate({ workspaceId });
  }, [mutate, workspaceId]);

  const rows = heldValue(read);
  const members = rows?.members;
  const former = rows === undefined ? undefined : (rows.former ?? NOBODY_LEFT);
  const reading = workspaceId !== undefined && read.standing === HELD_STANDING.NEVER;
  const refused = workspaceId !== undefined && read.standing === HELD_STANDING.NEVER_FAILED;
  const memberCount = workspace?.memberCount;

  return useMemo(
    () => ({
      members,
      readerId,
      former,
      workspaceId,
      memberCount,
      reading,
      refused,
      retry,
    }),
    [members, readerId, former, workspaceId, memberCount, reading, refused, retry],
  );
}

export function MemberDirectory({
  workspace,
  readerId,
  children,
}: {
  workspace: Pick<Workspace, "id" | "memberCount"> | undefined;
  readerId: string | undefined;
  children: ReactNode;
}): React.JSX.Element {
  const directory = useDirectoryOf(workspace, readerId);

  return <DirectoryContext value={directory}>{children}</DirectoryContext>;
}

export function useMemberDirectory(): Directory {
  return useContext(DirectoryContext);
}

export function useWorkspaceDirectory(
  workspace: Pick<Workspace, "id" | "memberCount"> | undefined,
): Directory {
  const around = useMemberDirectory();
  const account = useAppStateSlice(selectAccount);
  const held = workspace === undefined || around.workspaceId === workspace.id;

  const own = useDirectoryOf(
    held ? undefined : workspace,
    around.readerId ?? signedInAccountId(account),
  );

  return held ? around : own;
}

export function chatSlackAuthor(
  message: Pick<ManagerChatLiveMessage, "authorUserId" | "authorName" | "slackAuthorPicture">,
): InboxSlackAuthor | undefined {
  if (message.authorUserId !== null || message.slackAuthorPicture === undefined) return undefined;

  return { name: message.authorName, picture: message.slackAuthorPicture };
}

export function chatPersonSender(
  message: Pick<ManagerChatLiveMessage, "authorUserId" | "authorName" | "slackAuthorPicture">,
  directory: Pick<Directory, "members" | "former">,
  readerId: string | undefined,
): Actor {
  const slackAuthor = chatSlackAuthor(message);

  if (slackAuthor !== undefined) return slackPersonActor(slackAuthor);

  return message.authorUserId === null
    ? { kind: ACTOR_KIND.SOMEONE, reason: SOMEONE_REASON.UNNAMED, name: message.authorName }
    : personActor(
        { userId: message.authorUserId, name: message.authorName },
        directory.members,
        readerId,
        directory.former,
      );
}

export function previewPersonActor(
  preview: Pick<MessagePreview, "authorKind" | "authorUserId" | "authorName" | "authorPicture">,
  directory: Pick<Directory, "members" | "former">,
  readerId: string | undefined,
): Actor | undefined {
  if (preview.authorKind !== MANAGER_CHAT_AUTHOR.PERSON) return undefined;

  if (preview.authorUserId === undefined) {
    return slackPersonActor({ name: preview.authorName, picture: preview.authorPicture });
  }

  return personActor(
    { userId: preview.authorUserId, name: preview.authorName },
    directory.members,
    readerId,
    directory.former,
  );
}

export function usePerson(
  ref: { readonly userId: string; readonly name: string } | undefined,
  slackAuthor?: InboxSlackAuthor | undefined,
): Actor {
  const { members, readerId, former } = useMemberDirectory();

  return slackAuthor === undefined
    ? personActor(ref, members, readerId, former)
    : slackPersonActor(slackAuthor);
}

export function useCreator(
  task: Pick<TaskSummary, "createdBy" | "ownerId" | "fromMessage">,
  readerId?: string | undefined,
): Actor {
  const directory = useMemberDirectory();
  const account = useAppStateSlice(selectAccount);
  const you = account?.status === ACCOUNT_STATUS.SIGNED_IN ? accountActor(account) : undefined;

  return creatorActor(task, { ...directory, readerId: directory.readerId ?? readerId }, you);
}

export function namedCloser(
  closer: InboxCloser | undefined,
  directory: Pick<Directory, "members" | "former" | "readerId">,
): { readonly userId: string; readonly name: string } | undefined {
  if (closer === undefined) return undefined;
  const { userId } = closer;
  const known = (each: { readonly userId: string }) => each.userId === userId;

  const name =
    closer.name ?? directory.members?.find(known)?.name ?? directory.former?.find(known)?.name;

  if (name !== undefined) return { userId, name };

  return userId === directory.readerId ? { userId, name: "" } : undefined;
}

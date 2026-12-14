import { type Workspace, workspaceOfSlug } from "@repo/features/workspace-wire";
import type { ReactNode } from "react";
import { WorkspaceRef } from "../desktop/workspace-ref.js";
import { MemberDirectory, useMemberDirectory } from "../member-directory.js";
import { selectWorkspaces, useAppStateSlice } from "../use-app-state.js";
import { useMentionedReader } from "./mentioned-place.js";

export function useLinkWorkspace(written: string): Workspace | undefined {
  const workspaces = useAppStateSlice(selectWorkspaces);

  return workspaces === undefined ? undefined : workspaceOfSlug(workspaces, written);
}

export function WorkspaceDirectory({
  workspace,
  children,
}: {
  workspace: Pick<Workspace, "id" | "memberCount">;
  children: ReactNode;
}): ReactNode {
  const around = useMemberDirectory();
  const reader = useMentionedReader();

  if (around.workspaceId === workspace.id) return children;

  return (
    <MemberDirectory workspace={workspace} readerId={around.readerId ?? reader}>
      {children}
    </MemberDirectory>
  );
}

export function LinkDirectory({
  workspace,
  children,
}: {
  workspace: string | undefined;
  children: ReactNode;
}): ReactNode {
  const named = useLinkWorkspace(workspace ?? "");

  if (workspace === undefined || named === undefined) return children;

  return <WorkspaceDirectory workspace={named}>{children}</WorkspaceDirectory>;
}

type ElsewhereWorkspace = Pick<Workspace, "id" | "name" | "photoVersion" | "pictureUrl">;

export function useElsewhere(written: string | undefined): ElsewhereWorkspace | undefined {
  const around = useMemberDirectory().workspaceId;
  const named = useLinkWorkspace(written ?? "");

  if (written === undefined || around === undefined) return undefined;

  if (named === undefined) return { id: written, name: written };

  return named.id === around ? undefined : named;
}

export function ElsewhereMark({ workspace }: { workspace: ElsewhereWorkspace }): ReactNode {
  return <WorkspaceRef workspace={workspace} />;
}

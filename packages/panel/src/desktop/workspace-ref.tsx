import { workspaceSharedWords } from "@repo/features/workspace-tile";
import type { Workspace } from "@repo/features/workspace-wire";
import { HoverCard, HoverCardHead, OneLine, SKELETON_KIND, Skeleton, Tooltip } from "@repo/ui";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import type { ReactNode } from "react";
import { TILE_SIZE, WorkspaceTile } from "./workspace-tile.js";

const HEAD_NAME_SKELETON_WIDTH = "96px";

type NamedWorkspace = Pick<Workspace, "id" | "name" | "photoVersion" | "pictureUrl">;

export function WorkspaceCard({
  workspace,
  personal,
}: {
  workspace: NamedWorkspace & Pick<Workspace, "memberCount">;
  personal: boolean;
}): React.JSX.Element {
  return (
    <HoverCard data-workspace-card="">
      <HoverCardHead
        mark={<WorkspaceTile workspace={workspace} size={TILE_SIZE.HEAD} />}
        name={workspace.name}
        sub={workspaceSharedWords(workspace.memberCount, personal)}
      />
    </HoverCard>
  );
}

export function WorkspaceRef({
  workspace,
  name,
  card,
}: {
  workspace: NamedWorkspace;
  name?: ReactNode;
  card?: ReactNode;
}): React.JSX.Element {
  const nameClass = "workspace-ref-name self-baseline py-workspace-ref-lift";

  const ref = (
    <span
      className="workspace-ref inline-flex min-w-0 max-w-full items-center align-baseline gap-tight-gap"
      data-size="inline"
    >
      <ReplayPrivate>
        <WorkspaceTile workspace={workspace} size={TILE_SIZE.INLINE} />
      </ReplayPrivate>
      <ReplayPrivate>
        {name === undefined ? (
          <OneLine className={nameClass} words={workspace.name}>
            {workspace.name}
          </OneLine>
        ) : (
          <OneLine className={nameClass}>{name}</OneLine>
        )}
      </ReplayPrivate>
    </span>
  );

  if (card === undefined) return ref;

  return (
    <Tooltip label={workspace.name} card={card}>
      {ref}
    </Tooltip>
  );
}

export function WorkspaceHeadName({ workspace }: { workspace: NamedWorkspace }): React.JSX.Element {
  return (
    <ReplayPrivate>
      <OneLine
        className="workspace-head-name min-w-0 flex-1 text-foreground font-ui-semibold"
        words={workspace.name}
      >
        {workspace.name}
      </OneLine>
    </ReplayPrivate>
  );
}

export function WorkspaceHeadNameSkeleton(): React.JSX.Element {
  return <Skeleton kind={SKELETON_KIND.LINE} width={HEAD_NAME_SKELETON_WIDTH} />;
}

import { workspaceSharedWords } from "@repo/features/workspace-tile";
import type { Workspace } from "@repo/features/workspace-wire";
import { cn, HoverCard, HoverCardHead, OneLine, SKELETON_KIND, Skeleton, Tooltip } from "@repo/ui";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import type { ReactNode } from "react";
import { TILE_SIZE, WorkspaceTile } from "./workspace-tile.js";

const WORKSPACE_REF_SIZE = {
  INLINE: "inline",
  ROW: "row",
} as const;

type WorkspaceRefSize = (typeof WORKSPACE_REF_SIZE)[keyof typeof WORKSPACE_REF_SIZE];

const GAP_OF_SIZE = {
  [WORKSPACE_REF_SIZE.INLINE]: "gap-tight-gap",
  [WORKSPACE_REF_SIZE.ROW]: "gap-item-gap",
} as const;

const NAME_OF_SIZE = {
  [WORKSPACE_REF_SIZE.INLINE]: "self-baseline py-workspace-ref-lift",
  [WORKSPACE_REF_SIZE.ROW]: undefined,
} as const;

const TILE_OF_SIZE = {
  [WORKSPACE_REF_SIZE.INLINE]: TILE_SIZE.INLINE,
  [WORKSPACE_REF_SIZE.ROW]: TILE_SIZE.ROW,
} as const;

const HEAD_NAME_SKELETON_WIDTH = "96px";

type NamedWorkspace = Pick<Workspace, "id" | "name" | "photoVersion" | "pictureUrl">;

function RefBox({
  size,
  lined,
  children,
}: {
  size: WorkspaceRefSize;
  lined: boolean;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <span
      className={cn(
        "workspace-ref inline-flex min-w-0 max-w-full items-center",
        size === WORKSPACE_REF_SIZE.INLINE ? "align-baseline" : "align-middle",
        lined ? "gap-block-gap" : GAP_OF_SIZE[size],
      )}
      data-size={size}
    >
      {children}
    </span>
  );
}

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
  size = WORKSPACE_REF_SIZE.INLINE,
  name,
  line,
  card,
}: {
  workspace: NamedWorkspace;
  size?: WorkspaceRefSize;
  name?: ReactNode;
  line?: ReactNode;
  card?: ReactNode;
}): React.JSX.Element {
  const nameClass = cn("workspace-ref-name", NAME_OF_SIZE[size]);

  const named = (
    <ReplayPrivate>
      {name === undefined ? (
        <OneLine className={nameClass} words={workspace.name}>
          {workspace.name}
        </OneLine>
      ) : (
        <OneLine className={nameClass}>{name}</OneLine>
      )}
    </ReplayPrivate>
  );

  const ref = (
    <RefBox size={size} lined={line !== undefined}>
      <ReplayPrivate>
        <WorkspaceTile workspace={workspace} size={TILE_OF_SIZE[size]} />
      </ReplayPrivate>
      {line === undefined ? (
        named
      ) : (
        <span className="workspace-ref-copy flex min-w-0 flex-col gap-list-gap">
          {named}
          <span className="workspace-ref-line text-muted-foreground text-caption-inline">
            {line}
          </span>
        </span>
      )}
    </RefBox>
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

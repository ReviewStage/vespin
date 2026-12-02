import { workspaceSharedWords } from "@repo/features/workspace-tile";
import type { Workspace } from "@repo/features/workspace-wire";
import { cn, HoverCard, HoverCardHead, OneLine, SKELETON_KIND, Skeleton, Tooltip } from "@repo/ui";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import type { ReactNode } from "react";
import { TILE_SIZE, WorkspaceTile } from "./workspace-tile.js";

/**
 * workspace-ref.tsx -- a workspace named wherever the window names one: its tile, its photo or its letter, and its name beside it, at a line's or a row's size; and the sidebar head's name alone.
 *
 * A workspace is drawn one way wherever it is named, as a person is
 * (`actor-ref.tsx`): its tile (`workspace-tile.tsx`) and its name as one
 * object, so a reader knows the square at a glance in a crumb, a chip, a
 * dialog's row, a search result, and a task's banner alike. A row may hang a
 * quieter line under the name, who shares the workspace or why it cannot
 * take a task, which turns the name and the line into a column beside the
 * tile. Named in a sentence it may hang the workspace's card: its tile at a
 * card's size, its name, and who shares it. The name is text, never an
 * attribute, because the session recording masks text and nothing else.
 * The ref takes no press of its own: a place that opens something from it
 * wraps it in its own button, as the crumb does. The sidebar's head names
 * the workspace without its tile, since the window's column of tiles beside
 * it already rings that workspace's (`window-frame.tsx`), as Slack's head
 * beside its own column does.
 */

/** How large a workspace is named: in a line of words, or as a row's glyph. */
export const WORKSPACE_REF_SIZE = {
  INLINE: "inline",
  ROW: "row",
} as const;

type WorkspaceRefSize = (typeof WORKSPACE_REF_SIZE)[keyof typeof WORKSPACE_REF_SIZE];

/**
 * How far apart each size stands its tile and its name: a line's at its own
 * gap, and a row's a step wider; a name with a line under it stands a block's
 * gap from its tile.
 */
const GAP_OF_SIZE = {
  [WORKSPACE_REF_SIZE.INLINE]: "gap-tight-gap",
  [WORKSPACE_REF_SIZE.ROW]: "gap-item-gap",
} as const;

/**
 * The name at each size: in a line of words it sits on the line's baseline,
 * as an actor's does, standing at least the tile's height so the tile stays
 * centered on it; in a row it takes the row's own.
 */
const NAME_OF_SIZE = {
  [WORKSPACE_REF_SIZE.INLINE]: "self-baseline py-workspace-ref-lift",
  [WORKSPACE_REF_SIZE.ROW]: undefined,
} as const;

/** The tile each size of ref draws. */
const TILE_OF_SIZE = {
  [WORKSPACE_REF_SIZE.INLINE]: TILE_SIZE.INLINE,
  [WORKSPACE_REF_SIZE.ROW]: TILE_SIZE.ROW,
} as const;

/** How wide the head's name stands while no workspace is read: a short name's length, since the name's seat shrinks to what it holds. */
const HEAD_NAME_SKELETON_WIDTH = "96px";

type NamedWorkspace = Pick<Workspace, "id" | "name" | "photoVersion" | "pictureUrl">;

/**
 * The box a ref stands its tile and its name in at `size`, a block's gap
 * apart where a line hangs under the name.
 */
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

/** A workspace's card: its tile at a card's size, its name, and who shares it. */
export function WorkspaceCard({
  workspace,
  personal,
}: {
  workspace: NamedWorkspace & Pick<Workspace, "memberCount">;
  /** Whether it is the account's own first workspace. */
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

/**
 * A workspace named: its tile and its name, and under the name its `line`
 * where a row hangs one. `name` stands in for the plain name where a place
 * draws it otherwise, a search marking what matched. With `card` the ref
 * hangs it while the pointer rests on it.
 */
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
    <ReplayMask>
      {name === undefined ? (
        <OneLine className={nameClass} words={workspace.name}>
          {workspace.name}
        </OneLine>
      ) : (
        <OneLine className={nameClass}>{name}</OneLine>
      )}
    </ReplayMask>
  );

  const ref = (
    <RefBox size={size} lined={line !== undefined}>
      <ReplayMask>
        <WorkspaceTile workspace={workspace} size={TILE_OF_SIZE[size]} />
      </ReplayMask>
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

/**
 * The sidebar head's name: the workspace's name alone, in the primary ink and
 * the heavier weight at the row's own size, filling the head's row so its
 * chevron stands at the row's end.
 */
export function WorkspaceHeadName({ workspace }: { workspace: NamedWorkspace }): React.JSX.Element {
  return (
    <ReplayMask>
      <OneLine
        className="workspace-head-name min-w-0 flex-1 text-foreground font-ui-semibold"
        words={workspace.name}
      >
        {workspace.name}
      </OneLine>
    </ReplayMask>
  );
}

/**
 * The sidebar head's name while no workspace is read: a bone where the name
 * stands, so the head holds the workspace's place without naming one it has
 * not read.
 */
export function WorkspaceHeadNameSkeleton(): React.JSX.Element {
  return <Skeleton kind={SKELETON_KIND.LINE} width={HEAD_NAME_SKELETON_WIDTH} />;
}

import { workspaceSharedWords } from "@repo/features/workspace-tile";
import type { Workspace } from "@repo/features/workspace-wire";
import {
  CORNER_DOT_PLACE,
  CORNER_DOT_TONE,
  CornerDot,
  cn,
  HoverCard,
  HoverCardHead,
  OneLine,
  SKELETON_KIND,
  Skeleton,
  Tooltip,
} from "@repo/ui";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import type { ReactNode } from "react";
import { TILE_SIZE, WorkspaceTile, WorkspaceTileSkeleton } from "./workspace-tile.js";

/**
 * workspace-ref.tsx -- a workspace named wherever the window names one: its tile, its photo or its letter, and its name beside it, at a line's, a row's, or the sidebar head's size.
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
 * wraps it in its own button, as the crumb does.
 */

/** How large a workspace is named: in a line of words, as a row's glyph, or as the sidebar's head. */
export const WORKSPACE_REF_SIZE = {
  INLINE: "inline",
  ROW: "row",
  HEAD: "head",
} as const;

type WorkspaceRefSize = (typeof WORKSPACE_REF_SIZE)[keyof typeof WORKSPACE_REF_SIZE];

/**
 * How far apart each size stands its tile and its name: a line's at its own
 * gap, a row's a step wider, and the head's a glyph's gap, as a sidebar row
 * stands its glyph from its name; a name with a line under it stands a block's
 * gap from its tile.
 */
const GAP_OF_SIZE = {
  [WORKSPACE_REF_SIZE.INLINE]: "gap-tight-gap",
  [WORKSPACE_REF_SIZE.ROW]: "gap-item-gap",
  [WORKSPACE_REF_SIZE.HEAD]: "gap-icon-gap",
} as const;

/**
 * The name at each size: in a line of words it sits on the line's baseline,
 * as an actor's does, standing at least the tile's height so the tile stays
 * centered on it; at the sidebar's head it takes the primary ink and the
 * heavier weight in the row's own size.
 */
const NAME_OF_SIZE = {
  [WORKSPACE_REF_SIZE.INLINE]: "self-baseline py-workspace-ref-lift",
  [WORKSPACE_REF_SIZE.ROW]: undefined,
  [WORKSPACE_REF_SIZE.HEAD]: "text-foreground font-ui-semibold",
} as const;

/** The tile each size of ref draws. */
const TILE_OF_SIZE = {
  [WORKSPACE_REF_SIZE.INLINE]: TILE_SIZE.INLINE,
  [WORKSPACE_REF_SIZE.ROW]: TILE_SIZE.ROW,
  [WORKSPACE_REF_SIZE.HEAD]: TILE_SIZE.SIDEBAR,
} as const;

/** How wide the head's name stands while no workspace is read: a short name's length, since the name's seat shrinks to what it holds. */
const HEAD_NAME_SKELETON_WIDTH = "96px";

type NamedWorkspace = Pick<Workspace, "id" | "name" | "photoVersion" | "pictureUrl">;

/**
 * The box a ref stands its tile and its name in at `size`, a block's gap
 * apart where a line hangs under the name. Note that the head fills its row,
 * so its chevron stands at the row's end.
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
        size === WORKSPACE_REF_SIZE.HEAD && "flex-1",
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
 * hangs it while the pointer rests on it. `marked` cuts the attention dot into
 * the tile's corner, the sidebar head's while a thread waits on the reader
 * in another workspace, which the place drawing it says in words.
 */
export function WorkspaceRef({
  workspace,
  size = WORKSPACE_REF_SIZE.INLINE,
  name,
  line,
  card,
  marked = false,
}: {
  workspace: NamedWorkspace;
  size?: WorkspaceRefSize;
  name?: ReactNode;
  line?: ReactNode;
  card?: ReactNode;
  /** Whether the tile wears the attention dot; none where not given. */
  marked?: boolean;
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
        <CornerDot shown={marked} tone={CORNER_DOT_TONE.ATTENTION} place={CORNER_DOT_PLACE.CUTOUT}>
          <WorkspaceTile workspace={workspace} size={TILE_OF_SIZE[size]} />
        </CornerDot>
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
 * The sidebar head's ref while no workspace is read: the head's tile as a
 * block and a bone where its name stands, at the head's gap, so the head
 * holds the workspace's place without naming one it has not read.
 */
export function WorkspaceRefSkeleton(): React.JSX.Element {
  return (
    <RefBox size={WORKSPACE_REF_SIZE.HEAD} lined={false}>
      <WorkspaceTileSkeleton size={TILE_OF_SIZE[WORKSPACE_REF_SIZE.HEAD]} />
      <Skeleton kind={SKELETON_KIND.LINE} width={HEAD_NAME_SKELETON_WIDTH} />
    </RefBox>
  );
}

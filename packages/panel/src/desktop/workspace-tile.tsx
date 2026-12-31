import type { Workspace } from "@repo/features/workspace-wire";
import { heldValue } from "@repo/host/held-read";
import { useRead, workspacePhotoQuery } from "@repo/host/react";
import { AVATAR_OUTLINE, AVATAR_SIZE, Avatar, type AvatarSize } from "@repo/ui";

export const TILE_SIZE = {
  INLINE: "inline",
  ROW: "row",
  HEAD: "head",
  NESTED: "nested",
  BAR: "bar",
  PAGE: "page",
} as const;

export type TileSize = (typeof TILE_SIZE)[keyof typeof TILE_SIZE];

const AVATAR_OF = {
  [TILE_SIZE.INLINE]: AVATAR_SIZE.MARK,
  [TILE_SIZE.ROW]: AVATAR_SIZE.INLINE,
  [TILE_SIZE.HEAD]: AVATAR_SIZE.CARD,
  [TILE_SIZE.NESTED]: AVATAR_SIZE.STACK,
  [TILE_SIZE.BAR]: AVATAR_SIZE.ACCOUNT,
  [TILE_SIZE.PAGE]: AVATAR_SIZE.PAGE,
} as const satisfies Record<TileSize, AvatarSize>;

function useWorkspacePhoto(workspaceId: string, version: string | undefined): string | undefined {
  const rows = heldValue(
    useRead(workspacePhotoQuery(version === undefined ? undefined : workspaceId)),
  );

  return rows?.version === version ? rows?.url : undefined;
}

export function useWorkspaceTileUrl(
  workspace: Pick<Workspace, "id" | "photoVersion" | "pictureUrl">,
): string | undefined {
  const photo = useWorkspacePhoto(workspace.id, workspace.photoVersion);

  return workspace.photoVersion === undefined ? workspace.pictureUrl : photo;
}

export function WorkspaceTile({
  workspace,
  size = TILE_SIZE.ROW,
}: {
  workspace: Pick<Workspace, "id" | "name" | "photoVersion" | "pictureUrl">;
  size?: TileSize;
}): React.JSX.Element {
  const url = useWorkspaceTileUrl(workspace);

  return (
    <Avatar
      name={workspace.name}
      id={workspace.id}
      src={url}
      size={AVATAR_OF[size]}
      outline={AVATAR_OUTLINE.TILE}
      decorative
    />
  );
}

import { Image, RoundedRectangle, ZStack } from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityHidden,
  aspectRatio,
  foregroundStyle,
  frame,
  resizable,
} from "@expo/ui/swift-ui/modifiers";
import { accountPictureAt, pinnedPictureUrl } from "@repo/features/account-picture";
import { identityLetter } from "@repo/features/workspace-tile";
import { useState } from "react";
import { PixelRatio, useColorScheme } from "react-native";
import { font } from "./font.js";
import { TILE_ROUNDING } from "./mark-look.js";
import { AvatarPhoto } from "./marks.js";
import type { MenuPhotoFile } from "./row-menu-model.js";
import { Text } from "./text.js";
import { ON_IDENTITY } from "./tokens/identity-hues.js";
import { MARK_SIZE } from "./tokens/space.js";
import { tileHue } from "./workspace-tile-model.js";

const LETTER_SCALE = 0.5;

export const WORKSPACE_TILE_SEAT = {
  PAGE: "page",
  GLASS: "glass",
} as const;

export type WorkspaceTileSeat = (typeof WORKSPACE_TILE_SEAT)[keyof typeof WORKSPACE_TILE_SEAT];

export type SwitcherWorkspace = {
  readonly id: string;
  readonly name: string;
  readonly line?: string | undefined;
  readonly photo?: string | undefined;
  readonly picture?: string | undefined;
  readonly menuPhoto?: MenuPhotoFile | undefined;
  readonly menuPhotoComing?: boolean | undefined;
};

function tilePicture(workspace: SwitcherWorkspace, size: number): string | undefined {
  if (workspace.photo !== undefined) return workspace.photo;
  const pinned = pinnedPictureUrl(workspace.picture);

  return pinned === undefined ? undefined : accountPictureAt(pinned, size * PixelRatio.get());
}

export function WorkspaceTile({
  workspace,
  size = MARK_SIZE.AVATAR,
  seat = WORKSPACE_TILE_SEAT.PAGE,
}: {
  readonly workspace: SwitcherWorkspace;
  readonly size?: number | undefined;
  readonly seat?: WorkspaceTileSeat | undefined;
}) {
  const dark = useColorScheme() === "dark";
  const corner = size * TILE_ROUNDING;
  const photoCorner = seat === WORKSPACE_TILE_SEAT.GLASS ? size / 2 : corner;
  const [failed, setFailed] = useState<string | undefined>(undefined);

  if (workspace.menuPhoto !== undefined) {
    return (
      <Image
        uiImage={workspace.menuPhoto}
        modifiers={[
          resizable(),
          aspectRatio({ contentMode: "fill" }),
          frame({ width: size, height: size }),
          SwiftModifiers.clipShape("roundedRectangle", photoCorner),
          accessibilityHidden(),
        ]}
      />
    );
  }

  const picture = tilePicture(workspace, size);
  const pictured = picture !== undefined && picture !== failed;
  const coming = workspace.menuPhotoComing === true;

  return (
    <ZStack modifiers={[frame({ width: size, height: size }), accessibilityHidden()]}>
      {pictured && !coming ? null : (
        <RoundedRectangle
          cornerRadius={corner}
          modifiers={[foregroundStyle(tileHue(workspace.id, dark))]}
        />
      )}
      {pictured ? null : (
        <Text
          modifiers={[
            font({ size: size * LETTER_SCALE, weight: "semibold", design: "rounded" }),
            foregroundStyle(ON_IDENTITY),
          ]}
        >
          {identityLetter(workspace.name)}
        </Text>
      )}
      {pictured && !coming ? (
        <AvatarPhoto
          address={picture}
          size={size}
          corner={photoCorner}
          onFail={() => setFailed(picture)}
        />
      ) : null}
    </ZStack>
  );
}

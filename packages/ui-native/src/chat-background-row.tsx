import { Image, Menu, ProgressView, RoundedRectangle } from "@expo/ui/swift-ui";
import * as SwiftModifiers from "@expo/ui/swift-ui/modifiers";
import {
  accessibilityIdentifier,
  accessibilityLabel,
  accessibilityValue,
  aspectRatio,
  disabled,
  foregroundStyle,
  frame,
  listRowBackground,
  resizable,
  tint,
} from "@expo/ui/swift-ui/modifiers";
import { font } from "./font.js";
import { GLYPH, glyphImage } from "./glyph.js";
import { TILE_ROUNDING } from "./mark-look.js";
import { replayPrivate } from "./replay-private.js";
import { type MenuRowAct, PictureRowFace, PressedRow, RowActs } from "./settings-form.js";
import { useColors } from "./tokens/colors.js";

export const CHAT_BACKGROUND = {
  NONE: "none",
  UPLOADING: "uploading",
  PHOTO: "photo",
} as const;

export type ChatBackgroundShown =
  | { readonly kind: typeof CHAT_BACKGROUND.NONE; readonly onPick: () => void }
  | { readonly kind: typeof CHAT_BACKGROUND.UPLOADING }
  | {
      readonly kind: typeof CHAT_BACKGROUND.PHOTO;
      readonly file: string | undefined;
      readonly acts: readonly MenuRowAct[];
    };

const SHOWN_WORDS = {
  [CHAT_BACKGROUND.NONE]: "None",
  [CHAT_BACKGROUND.UPLOADING]: "Uploading photo",
  [CHAT_BACKGROUND.PHOTO]: "Photo",
} as const;

function Thumbnail({ file, side }: { readonly file: string | undefined; readonly side: number }) {
  const colors = useColors();
  const corner = side * TILE_ROUNDING;
  const room = frame({ width: side, height: side });

  if (file === undefined) {
    return (
      <RoundedRectangle cornerRadius={corner} modifiers={[foregroundStyle(colors.WELL), room]} />
    );
  }

  return (
    <Image
      uiImage={file}
      modifiers={[
        replayPrivate(),
        resizable(),
        aspectRatio({ contentMode: "fill" }),
        room,
        SwiftModifiers.clipShape("roundedRectangle", corner),
      ]}
    />
  );
}

export function ChatBackgroundRow({
  label,
  shown,
  disabled: off,
  testId,
}: {
  readonly label: string;
  readonly shown: ChatBackgroundShown;
  readonly disabled: boolean;
  readonly testId: string;
}) {
  const colors = useColors();
  const words = SHOWN_WORDS[shown.kind];

  if (shown.kind === CHAT_BACKGROUND.NONE) {
    return (
      <PressedRow
        label={label}
        value={[words]}
        onPress={shown.onPick}
        testId={testId}
        disabled={off}
      >
        <PictureRowFace label={label} detail={words} />
      </PressedRow>
    );
  }

  const uploading = shown.kind === CHAT_BACKGROUND.UPLOADING;

  return (
    <Menu
      label={
        <PictureRowFace
          label={label}
          picture={(side) =>
            uploading ? (
              <ProgressView
                modifiers={[tint(colors.TEXT_MUTED), frame({ width: side, height: side })]}
              />
            ) : (
              <Thumbnail file={shown.file} side={side} />
            )
          }
          mark={
            uploading ? undefined : (
              <Image
                {...glyphImage(GLYPH.MENU_OPENS)}
                color={colors.TEXT_MUTED}
                modifiers={[font({ textStyle: "footnote", weight: "semibold" })]}
              />
            )
          }
        />
      }
      modifiers={[
        listRowBackground(colors.RAISED),
        accessibilityLabel(label),
        accessibilityValue(words),
        accessibilityIdentifier(testId),
        disabled(off || uploading),
      ]}
    >
      <RowActs acts={uploading ? [] : shown.acts} />
    </Menu>
  );
}

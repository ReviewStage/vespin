import { Image } from "@expo/ui/swift-ui";
import { accessibilityHidden, frame, resizable } from "@expo/ui/swift-ui/modifiers";
import { GLYPH, glyphImage } from "./glyph.js";
import type { MenuPhotoFile } from "./row-menu-model.js";
import { useColors } from "./tokens/colors.js";

const STAND_IN_SCALE = 0.7;

export function AppIconMark({
  icon,
  size,
}: {
  readonly icon: MenuPhotoFile | undefined;
  readonly size: number;
}) {
  const colors = useColors();

  return icon === undefined ? (
    <Image
      {...glyphImage(GLYPH.APP_ICON_MISSING)}
      size={size * STAND_IN_SCALE}
      color={colors.TEXT_MUTED}
      modifiers={[frame({ width: size, height: size }), accessibilityHidden()]}
    />
  ) : (
    <Image
      uiImage={icon}
      modifiers={[resizable(), frame({ width: size, height: size }), accessibilityHidden()]}
    />
  );
}

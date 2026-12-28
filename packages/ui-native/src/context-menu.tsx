import { requireNativeView } from "expo";
import type { ComponentType, ReactElement, ReactNode } from "react";
import {
  type NativeSyntheticEvent,
  type StyleProp,
  useColorScheme,
  type ViewStyle,
} from "react-native";
import { filledGroups, type LongPressGroup, menuPressAt } from "./row-menu-model.js";
import type { PreviewTree } from "./row-preview-model.js";
import { longPressTree } from "./swift-row.js";
import { useColors } from "./tokens/colors.js";

interface PressedPlace {
  readonly path: readonly number[];
}

interface NativeContextMenuProps {
  readonly menu: string;
  readonly corner: number;
  readonly style?: StyleProp<ViewStyle> | undefined;
  readonly onPressPlace: (event: NativeSyntheticEvent<PressedPlace>) => void;
  readonly onPressPreview: () => void;
  readonly taps: boolean;
  readonly onTap: () => void;
  readonly onStartShouldSetResponder: (() => boolean) | undefined;
  readonly children: ReactNode;
}

const MODULE = "NativeInteractions";

const VIEW = "ContextMenuView";

const NO_MENU = "";

const OWNS_ITS_TAP = () => true;

const NativeContextMenu: ComponentType<NativeContextMenuProps> =
  requireNativeView<NativeContextMenuProps>(MODULE, VIEW);

export function ContextMenu({
  groups,
  title,
  preview,
  corner = 0,
  style,
  onPress,
  children,
}: {
  readonly groups: readonly LongPressGroup[];
  readonly title?: string | undefined;
  readonly preview?: { readonly tree: PreviewTree; readonly onPress: () => void } | undefined;
  readonly corner?: number | undefined;
  readonly style?: StyleProp<ViewStyle> | undefined;
  readonly onPress?: (() => void) | undefined;
  readonly children: ReactElement;
}) {
  const colors = useColors();
  const dark = useColorScheme() === "dark";

  const menu =
    filledGroups(groups).length === 0 && preview === undefined
      ? NO_MENU
      : longPressTree(groups, title, colors, dark, preview?.tree);

  return (
    <NativeContextMenu
      menu={menu}
      corner={corner}
      style={style}
      onPressPlace={(event) => menuPressAt(groups, event.nativeEvent.path)?.()}
      onPressPreview={() => preview?.onPress()}
      taps={onPress !== undefined}
      onTap={() => onPress?.()}
      onStartShouldSetResponder={onPress === undefined ? undefined : OWNS_ITS_TAP}
    >
      {children}
    </NativeContextMenu>
  );
}

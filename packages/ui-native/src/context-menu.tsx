import { requireNativeView } from "expo";
import { type ComponentType, type ReactElement, type ReactNode, useMemo } from "react";
import {
  type NativeSyntheticEvent,
  type StyleProp,
  useColorScheme,
  type ViewStyle,
} from "react-native";
import { keptDrawing, useKept } from "./kept.js";
import { longPressTree } from "./long-press-menu.js";
import { filledGroups, type LongPressGroup, menuPressAt } from "./row-menu-model.js";
import type { PreviewTree } from "./row-preview-model.js";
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
  readonly selectsWords: boolean;
  readonly showsBar: boolean;
  readonly barLabels: readonly string[];
  readonly row: string;
  readonly says: string;
  readonly onStartShouldSetResponder: (() => boolean) | undefined;
  readonly children: ReactNode;
}

const MODULE = "NativeInteractions";

const VIEW = "ContextMenuView";

const NO_MENU = "";

const OWNS_ITS_TAP = () => true;

const NativeContextMenu: ComponentType<NativeContextMenuProps> =
  requireNativeView<NativeContextMenuProps>(MODULE, VIEW);

const NO_LABELS: readonly string[] = [];

export interface MessageHold {
  readonly row: string;
  readonly selects: boolean;
  readonly bar: readonly string[] | undefined;
}

export function ContextMenu({
  groups,
  title,
  preview,
  corner = 0,
  style,
  onPress,
  message,
  says = "",
  children,
}: {
  readonly groups: readonly LongPressGroup[];
  readonly title?: string | undefined;
  readonly preview?: { readonly tree: PreviewTree; readonly onPress: () => void } | undefined;
  readonly corner?: number | undefined;
  readonly style?: StyleProp<ViewStyle> | undefined;
  readonly onPress?: (() => void) | undefined;
  readonly message?: MessageHold | undefined;
  readonly says?: string | undefined;
  readonly children: ReactElement;
}) {
  const colors = useColors();
  const dark = useColorScheme() === "dark";

  const drawing = useKept(groups, keptDrawing);
  const peek = preview?.tree;

  const menu = useMemo(
    () =>
      filledGroups(drawing).length === 0 && peek === undefined
        ? NO_MENU
        : longPressTree(drawing, title, colors, dark, peek),
    [drawing, title, colors, dark, peek],
  );

  return (
    <NativeContextMenu
      menu={menu}
      corner={corner}
      style={style}
      onPressPlace={(event) => menuPressAt(groups, event.nativeEvent.path)?.()}
      onPressPreview={() => preview?.onPress()}
      taps={onPress !== undefined}
      onTap={() => onPress?.()}
      selectsWords={message?.selects === true}
      showsBar={message?.bar !== undefined}
      barLabels={message?.bar ?? NO_LABELS}
      row={message?.row ?? ""}
      says={says}
      onStartShouldSetResponder={onPress === undefined ? undefined : OWNS_ITS_TAP}
    >
      {children}
    </NativeContextMenu>
  );
}

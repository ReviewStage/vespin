import { requireNativeView } from "expo";
import {
  type ComponentType,
  type ReactElement,
  type ReactNode,
  type Ref,
  useCallback,
  useMemo,
  useRef,
} from "react";
import { type NativeSyntheticEvent, Pressable, useColorScheme } from "react-native";
import { keptDrawing, useKept } from "./kept.js";
import { longPressTree } from "./long-press-menu.js";
import { messageBarActs } from "./message-bar-model.js";
import { HOLD_IS_NOT_A_TAP, PressAroundProvider, ROW_HOLD_MS } from "./press.js";
import { useRecycledRow } from "./recycled-row.js";
import { type LongPressGroup, menuPressAt } from "./row-menu-model.js";
import { useColors } from "./tokens/colors.js";

type PressedPlace = NativeSyntheticEvent<{ readonly path: readonly number[] }>;

interface NativeMessageBarDoors {
  readonly toggle: () => Promise<void>;
}

interface NativeMessageBarProps {
  readonly ref: Ref<NativeMessageBarDoors>;
  readonly quick: string;
  readonly more: string;
  readonly row: string;
  readonly onPressQuick: (event: PressedPlace) => void;
  readonly onPressMore: (event: PressedPlace) => void;
  readonly children: ReactNode;
}

const NativeMessageBar: ComponentType<NativeMessageBarProps> =
  requireNativeView<NativeMessageBarProps>("NativeInteractions", "MessageBarView");

export function MessageBar({
  groups,
  title,
  children,
}: {
  readonly groups: readonly LongPressGroup[];
  readonly title?: string | undefined;
  readonly children: ReactElement;
}) {
  const colors = useColors();
  const dark = useColorScheme() === "dark";
  const native = useRef<NativeMessageBarDoors>(null);
  const row = useRecycledRow() ?? "";
  const { quick, more } = messageBarActs(groups);
  const drawing = useKept(groups, keptDrawing);

  const trees = useMemo(() => {
    const drawn = messageBarActs(drawing);

    return {
      quick: longPressTree([drawn.quick], undefined, colors, dark),
      more: longPressTree(drawn.more, title, colors, dark),
    };
  }, [drawing, title, colors, dark]);

  const toggle = useCallback(() => void native.current?.toggle(), []);
  const empty = quick.length + more.length === 0;

  return (
    <NativeMessageBar
      ref={native}
      quick={trees.quick}
      more={trees.more}
      row={row}
      onPressQuick={(event) => menuPressAt([quick], event.nativeEvent.path)?.()}
      onPressMore={(event) => menuPressAt(more, event.nativeEvent.path)?.()}
    >
      <Pressable
        accessible={false}
        disabled={empty}
        delayLongPress={ROW_HOLD_MS}
        onLongPress={HOLD_IS_NOT_A_TAP}
        onPress={toggle}
      >
        <PressAroundProvider value={empty ? undefined : toggle}>{children}</PressAroundProvider>
      </Pressable>
    </NativeMessageBar>
  );
}

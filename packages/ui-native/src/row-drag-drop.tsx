import { Option } from "effect";
import { requireNativeView } from "expo";
import type { ComponentType, ReactNode } from "react";
import type { NativeSyntheticEvent, StyleProp, ViewStyle } from "react-native";
import { decodeRowDrop, type RowDrop, rowDropCarries } from "./interactions.js";
import { useRecycledRowState } from "./recycled-row.js";

export const ROW_DROP_TAKES = { ANYTHING: "anything", LINK: "link" } as const;

type RowDropTakes = (typeof ROW_DROP_TAKES)[keyof typeof ROW_DROP_TAKES];

interface NativeRowDragDropProps {
  readonly link: string | undefined;
  readonly takes: RowDropTakes | undefined;
  readonly onTargeted: (event: NativeSyntheticEvent<{ readonly targeted: boolean }>) => void;
  readonly onDropped: (event: NativeSyntheticEvent<RowDrop>) => void;
  readonly style?: StyleProp<ViewStyle> | undefined;
  readonly children: ReactNode;
}

const NativeRowDragDrop: ComponentType<NativeRowDragDropProps> =
  requireNativeView<NativeRowDragDropProps>("NativeInteractions", "RowDragDropView");

export function RowDragDrop({
  link,
  takes = ROW_DROP_TAKES.ANYTHING,
  onDrop,
  children,
}: {
  readonly link?: string | undefined;
  readonly takes?: RowDropTakes | undefined;
  readonly onDrop?: ((drop: RowDrop) => void) | undefined;
  readonly children: (targeted: boolean) => ReactNode;
}) {
  const [targeted, setTargeted] = useRecycledRowState(false);

  if (link === undefined && onDrop === undefined) return children(false);

  return (
    <NativeRowDragDrop
      link={link}
      takes={onDrop === undefined ? undefined : takes}
      onTargeted={({ nativeEvent }) => setTargeted(nativeEvent.targeted)}
      onDropped={({ nativeEvent }) =>
        Option.map(decodeRowDrop(nativeEvent), (drop) =>
          rowDropCarries(drop) ? onDrop?.(drop) : undefined,
        )
      }
    >
      {children(targeted)}
    </NativeRowDragDrop>
  );
}

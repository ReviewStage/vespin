import type { DiffSide } from "@repo/features/agent-wire";
import { requireNativeView } from "expo";
import type { ComponentType } from "react";
import type { ColorValue, NativeSyntheticEvent, StyleProp, ViewStyle } from "react-native";
import type { DiffColumns } from "./diff-view-model.js";

export interface NativeDiffLook {
  readonly fontSize: number;
  readonly wrap: boolean;
  readonly split: boolean;
  readonly splitWidth: number;
  readonly text: ColorValue;
  readonly muted: ColorValue;
  readonly ground: ColorValue;
  readonly added: ColorValue;
  readonly removed: ColorValue;
  readonly hunk: ColorValue;
  readonly syntax: readonly ColorValue[];
  readonly card: ColorValue;
  readonly cardEdge: ColorValue;
}

interface NativeDiffViewProps {
  readonly rows: DiffColumns;
  readonly path: string;
  readonly look: NativeDiffLook;
  readonly onThreadPress?:
    | ((event: NativeSyntheticEvent<{ readonly row: number }>) => void)
    | undefined;
  readonly onLineComment?:
    | ((event: NativeSyntheticEvent<{ readonly row: number; readonly side: DiffSide }>) => void)
    | undefined;
  readonly words: {
    readonly comment: string;
    readonly copy: string;
    readonly added: string;
    readonly removed: string;
  };
  readonly style?: StyleProp<ViewStyle>;
  readonly testID?: string | undefined;
}

const MODULE = "DiffView";

export const NativeDiffView: ComponentType<NativeDiffViewProps> =
  requireNativeView<NativeDiffViewProps>(MODULE);

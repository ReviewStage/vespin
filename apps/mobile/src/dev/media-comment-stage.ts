import { requireNativeView } from "expo";
import type { ComponentType, ReactNode } from "react";
import type { ColorValue, NativeSyntheticEvent, StyleProp, ViewStyle } from "react-native";

export const STAGE_MODE = { REST: "rest", SHEET: "sheet", PIN: "pin" } as const;

export type StageMode = (typeof STAGE_MODE)[keyof typeof STAGE_MODE];

export interface StageAsk {
  readonly mode: StageMode;
  readonly serial: number;
}

export interface StagePoint {
  readonly x: number;
  readonly y: number;
}

export interface StagePin extends StagePoint {
  readonly letter: string;
  readonly fill: ColorValue;
  readonly label: string;
}

export interface StagePicture {
  readonly kind: "picture" | "video";
  readonly uri: string;
  readonly title: string;
  readonly subtitle: string;
  readonly caption?: string;
  readonly markAsset?: string;
}

interface MediaCommentStageProps {
  readonly pictures: readonly StagePicture[];
  readonly footRoom: number;
  readonly composerRoom: number;
  readonly keyboardMode: StageMode;
  readonly ask: StageAsk;
  readonly pins: readonly StagePin[];
  readonly onClose: () => void;
  readonly onMode: (event: NativeSyntheticEvent<{ readonly mode: StageMode }>) => void;
  readonly onBars: (event: NativeSyntheticEvent<{ readonly hidden: boolean }>) => void;
  readonly onPin: (event: NativeSyntheticEvent<StagePoint>) => void;
  readonly style?: StyleProp<ViewStyle>;
  readonly children: ReactNode;
}

export const MediaCommentStage: ComponentType<MediaCommentStageProps> =
  requireNativeView<MediaCommentStageProps>("PictureViewer");

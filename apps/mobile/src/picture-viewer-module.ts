import type { ViewedPicture } from "@repo/ui-native";
import { type NativeModule, requireNativeModule } from "expo";

interface ShownPicture {
  readonly kind: ViewedPicture["kind"];
  readonly uri: string;
  readonly headers: Readonly<Record<string, string>> | null;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly title: string;
  readonly subtitle: string | null;
  readonly caption: string | null;
  readonly startSeconds: number | null;
  readonly markAsset: string | null;
  readonly markInkLight: string | null;
  readonly markInkDark: string | null;
  readonly markEmoji: string | null;
  readonly markEmojiFill: string | null;
  readonly markEmojiFillDark: string | null;
  readonly markEmojiEdge: string | null;
}

declare class PictureViewerModule extends NativeModule {
  show(pictures: readonly ShownPicture[], index: number): Promise<boolean>;
}

export const pictureViewerModule = requireNativeModule<PictureViewerModule>("PictureViewer");

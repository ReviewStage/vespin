import type { ViewedPicture } from "@repo/ui-native";
import { type NativeModule, requireNativeModule, requireNativeView } from "expo";
import type { ComponentType, ReactNode } from "react";
import type { StyleProp, ViewStyle } from "react-native";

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
  readonly mediaId: string | null;
  readonly mediaName: string | null;
  readonly startSeconds: number | null;
  readonly markAsset: string | null;
  readonly markInkLight: string | null;
  readonly markInkDark: string | null;
  readonly markEmoji: string | null;
}

export interface ShownMedia {
  readonly viewer: string;
  readonly mediaIds: readonly string[];
  readonly id: string | null;
  readonly name: string | null;
}

type PictureViewerEvents = {
  onShown: (shown: ShownMedia) => void;
  onComments: (event: { readonly viewer: string; readonly open: boolean }) => void;
  onClosed: (event: { readonly viewer: string }) => void;
};

declare class PictureViewerModule extends NativeModule<PictureViewerEvents> {
  show(pictures: readonly ShownPicture[], index: number): Promise<boolean>;
  close(viewer: string): Promise<void>;
}

export const pictureViewerModule = requireNativeModule<PictureViewerModule>("PictureViewer");

interface MediaCommentsViewProps {
  readonly viewer: string;
  readonly counts: Readonly<Record<string, number>>;
  readonly ground: string;
  readonly grabber: string;
  readonly layoutRoot: true;
  readonly style: StyleProp<ViewStyle>;
  readonly children: ReactNode;
}

export const MediaCommentsView: ComponentType<MediaCommentsViewProps> =
  requireNativeView<MediaCommentsViewProps>("PictureViewer");

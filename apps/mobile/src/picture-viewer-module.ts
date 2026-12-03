import { type NativeModule, requireNativeModule } from "expo";

interface ShownPicture {
  readonly uri: string;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
  readonly title: string;
  readonly subtitle: string | null;
  readonly caption: string | null;
}

declare class PictureViewerModule extends NativeModule {
  show(pictures: readonly ShownPicture[], index: number): Promise<boolean>;
}

export const pictureViewerModule = requireNativeModule<PictureViewerModule>("PictureViewer");

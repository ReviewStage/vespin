import { type NativeModule, requireNativeModule } from "expo";

declare class RichPasteboardModule extends NativeModule {
  copy(html: string, text: string): Promise<void>;
}

export const richPasteboardModule = requireNativeModule<RichPasteboardModule>("RichPasteboard");

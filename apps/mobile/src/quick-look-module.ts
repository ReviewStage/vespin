import { type NativeModule, requireNativeModule } from "expo";

declare class QuickLookModule extends NativeModule {
  preview(uri: string, title: string | null): Promise<boolean>;
}

export const quickLookModule = requireNativeModule<QuickLookModule>("QuickLook");

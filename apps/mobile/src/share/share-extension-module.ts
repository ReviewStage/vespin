import type { SharedRead, ShareStartedNotice } from "@repo/features/ios-share-extension";
import { type NativeModule, requireNativeModule } from "expo";

type SharedItems = Partial<SharedRead> & { readonly leftOut?: number };

type ShareExtensionEvents = {
  readonly onSearch: (event: { readonly text: string }) => void;
};

declare class ShareExtensionModule extends NativeModule<ShareExtensionEvents> {
  colorScheme(): "light" | "dark";
  readonly appVersion: string;
  sharedItems(): Promise<SharedItems>;
  snapshot(): Promise<string | null>;
  accessToken(): Promise<string | null>;
  picture(path: string): Promise<string | null>;
  keepDraft(json: string, pictures: readonly string[]): Promise<boolean>;
  notify(
    id: string,
    title: string,
    body: string,
    payload: ShareStartedNotice["payload"],
  ): Promise<boolean>;
  setBar(title: string, search: string, close: string): Promise<void>;
  drawn(): Promise<void>;
  finish(): Promise<void>;
}

export const shareExtensionModule = requireNativeModule<ShareExtensionModule>("ShareExtension");

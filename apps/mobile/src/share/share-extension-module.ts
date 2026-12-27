import type { SharedRead } from "@repo/features/ios-share-extension";
import type { ManagerSuggestionDonation } from "@repo/features/ios-share-wire";
import { type NativeModule, requireNativeModule } from "expo";

type SharedItems = Partial<SharedRead> & { readonly leftOut?: number };

declare class ShareExtensionModule extends NativeModule<{
  onBarRoom: () => void;
  onBack: () => void;
}> {
  barRoom(): number | null;
  colorScheme(): "light" | "dark";
  readonly appVersion: string;
  sharedItems(): Promise<SharedItems>;
  suggestedConversation(): Promise<string | null>;
  snapshot(): Promise<string | null>;
  accessToken(): Promise<string | null>;
  accountTokens(): Promise<string | null>;
  keepRenewed(tokens: string, token: string, expiresAt: number): Promise<boolean>;
  renewalBegan(): Promise<void>;
  renewalEnded(): Promise<void>;
  picture(path: string): Promise<string | null>;
  keepDraft(json: string, pictures: readonly string[]): Promise<boolean>;
  donateManager(donation: ManagerSuggestionDonation): Promise<void>;
  setBar(title: string, close: string, back: string | null, hidden: boolean): Promise<void>;
  copyWords(words: string): Promise<void>;
  drawn(): Promise<void>;
  finish(): Promise<void>;
  cancel(): Promise<void>;
}

export const shareExtensionModule = requireNativeModule<ShareExtensionModule>("ShareExtension");

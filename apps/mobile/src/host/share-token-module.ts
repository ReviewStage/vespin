import type { KeepIssuedToken } from "@repo/host/effect";
import { type NativeModule, requireNativeModule } from "expo";

type ShareTokenEvents = {
  readonly onTokensChanged: () => void;
};

declare class ShareTokenModule extends NativeModule<ShareTokenEvents> {
  keep(token: string | null, expiresAt: number | null): boolean;
  readTokens(): Promise<string | null>;
  keepTokens(text: string): Promise<boolean>;
  clearTokens(): Promise<boolean>;
}

export const shareTokenModule = requireNativeModule<ShareTokenModule>("ShareToken");

export const keepShareToken: KeepIssuedToken = (shared) =>
  shareTokenModule.keep(shared?.token ?? null, shared?.expiresAt ?? null);

import type { KeepIssuedToken } from "@repo/host/effect";
import { type NativeModule, requireNativeModule } from "expo";

declare class ShareTokenModule extends NativeModule {
  keep(token: string | null, expiresAt: number | null): boolean;
}

const shareTokenModule = requireNativeModule<ShareTokenModule>("ShareToken");

export const keepShareToken: KeepIssuedToken = (shared) =>
  shareTokenModule.keep(shared?.token ?? null, shared?.expiresAt ?? null);

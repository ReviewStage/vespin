import { type NativeModule, requireNativeModule } from "expo";

declare class FileProtectionModule extends NativeModule {
  protectUntilFirstUnlock(paths: readonly string[]): number;
}

export const protectUntilFirstUnlock = (paths: readonly string[]): number =>
  requireNativeModule<FileProtectionModule>("FileProtection").protectUntilFirstUnlock(paths);

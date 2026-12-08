import { type NativeModule, requireNativeModule } from "expo";

declare class FileProtectionModule extends NativeModule {
  protectUntilFirstUnlock(paths: readonly string[]): number;
  protectionOf(path: string): string;
  protectedDataAvailable(): Promise<boolean>;
}

const fileProtection = () => requireNativeModule<FileProtectionModule>("FileProtection");

export const protectUntilFirstUnlock = (paths: readonly string[]): number =>
  fileProtection().protectUntilFirstUnlock(paths);

export const protectionOf = (path: string): string => fileProtection().protectionOf(path);

export const protectedDataAvailable = (): Promise<boolean> =>
  fileProtection().protectedDataAvailable();

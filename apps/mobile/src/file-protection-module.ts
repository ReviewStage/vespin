import { type NativeModule, requireNativeModule } from "expo";

interface KeptFileState {
  readonly protection: string;
  readonly protectedDataAvailable: boolean;
}

declare class FileProtectionModule extends NativeModule {
  protectUntilFirstUnlock(paths: readonly string[]): number;
  keptFileState(path: string): Promise<KeptFileState>;
}

const fileProtection = () => requireNativeModule<FileProtectionModule>("FileProtection");

export const protectUntilFirstUnlock = (paths: readonly string[]): number =>
  fileProtection().protectUntilFirstUnlock(paths);

export const keptFileState = (path: string): Promise<KeptFileState> =>
  fileProtection().keptFileState(path);

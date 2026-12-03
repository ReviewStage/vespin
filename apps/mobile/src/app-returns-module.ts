import { type NativeModule, requireNativeModule } from "expo";

interface AppReturn {
  readonly returns: number;
  readonly awayMs: number;
  readonly sinceMs: number;
}

declare class AppReturnsModule extends NativeModule {
  lastReturn(): AppReturn | null;
}

export const appReturnsModule = requireNativeModule<AppReturnsModule>("AppReturns");

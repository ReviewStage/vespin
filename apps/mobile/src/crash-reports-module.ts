import { type NativeModule, requireNativeModule } from "expo";
import type { ViewFrame } from "./home-turn-model.js";

declare class CrashReportsModule extends NativeModule {
  sharesUsageData(): boolean;
  keepSharesUsageData(shares: boolean): void;
  installedBuildNumber(): string | null;
  installedFromTestFlight(): boolean;
  processStartedAt(): number | null;
  nextFrameShownAt(): Promise<number>;
  framesAround(viewTag: number): Promise<readonly ViewFrame[]>;
}

export const crashReportsModule = requireNativeModule<CrashReportsModule>("CrashReports");

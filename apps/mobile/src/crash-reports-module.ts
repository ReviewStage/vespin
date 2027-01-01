import { type NativeModule, requireNativeModule } from "expo";
import type { NativeLaunchTimes } from "./launch-phases.js";

declare class CrashReportsModule extends NativeModule {
  sharesUsageData(): boolean;
  keepSharesUsageData(shares: boolean): void;
  installedBuildNumber(): string | null;
  installedFromTestFlight(): boolean;
  processStartedAt(): number | null;
  physFootprintMegabytes(): number | null;
  launchTimes?(): NativeLaunchTimes;
  nextFrameShownAt(): Promise<number>;
}

export const crashReportsModule = requireNativeModule<CrashReportsModule>("CrashReports");

export function nativeLaunchTimes(): NativeLaunchTimes {
  return crashReportsModule.launchTimes?.() ?? {};
}

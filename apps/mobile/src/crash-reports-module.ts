import { type NativeModule, requireNativeModule } from "expo";
import type { NativeLaunchTimes } from "./launch-phases.js";
import type { NativePowerState, PowerStateEvents } from "./power-context.js";

declare class CrashReportsModule extends NativeModule<PowerStateEvents> {
  sharesUsageData(): boolean;
  keepSharesUsageData(shares: boolean): void;
  installedBuildNumber(): string | null;
  installedFromTestFlight(): boolean;
  processStartedAt(): number | null;
  physFootprintMegabytes(): number | null;
  launchTimes?(): NativeLaunchTimes;
  powerState?(): NativePowerState;
  nextFrameShownAt(): Promise<number>;
}

export const crashReportsModule = requireNativeModule<CrashReportsModule>("CrashReports");

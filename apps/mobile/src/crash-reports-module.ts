import { type NativeModule, requireNativeModule } from "expo";

declare class CrashReportsModule extends NativeModule {
  sharesUsageData(): boolean;
  keepSharesUsageData(shares: boolean): void;
  installedBuildNumber(): string | null;
  installedFromTestFlight(): boolean;
  processStartedAt(): number | null;
  physFootprintMegabytes(): number | null;
  nextFrameShownAt(): Promise<number>;
}

export const crashReportsModule = requireNativeModule<CrashReportsModule>("CrashReports");

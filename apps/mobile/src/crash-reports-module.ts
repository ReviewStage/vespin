import { type NativeModule, requireNativeModule } from "expo";

declare class CrashReportsModule extends NativeModule {
  sharesUsageData(): boolean;
  keepSharesUsageData(shares: boolean): void;
  processStartedAt(): number | null;
}

export const crashReportsModule = requireNativeModule<CrashReportsModule>("CrashReports");

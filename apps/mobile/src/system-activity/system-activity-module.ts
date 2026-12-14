import type { ManagerSuggestionDonation } from "@repo/features/ios-share-wire";
import type {
  ContinuedActivity,
  IosActivity,
  SpotlightItem,
} from "@repo/features/ios-system-activity";
import { type NativeModule, requireNativeModule } from "expo";

type SystemActivityEvents = {
  readonly onContinue: (event: ContinuedActivity) => void;
};

declare class SystemActivityModule extends NativeModule<SystemActivityEvents> {
  setCurrent(activity: IosActivity): Promise<void>;
  clearCurrent(webpageUrl: string): Promise<void>;
  replaceAll(items: readonly SpotlightItem[]): Promise<void>;
  index(items: readonly SpotlightItem[]): Promise<void>;
  remove(ids: readonly string[]): Promise<void>;
  removeAll(): Promise<void>;
  donateManager(donation: ManagerSuggestionDonation): Promise<boolean>;
  clearManagerSuggestions(): Promise<void>;
}

export const systemActivityModule = requireNativeModule<SystemActivityModule>("SystemActivity");

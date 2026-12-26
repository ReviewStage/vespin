import { Toast as BaseToast, type ToastManager, type ToastObject } from "@base-ui/react/toast";
import { Duration } from "effect";

export const TOAST_HOLD = Duration.seconds(5);

export const TOAST_TYPE = {
  WORKING: "loading",
} as const;

export type StandingToast<Data extends object> = ToastObject<Data>;

export type ToastStackManager<Data extends object> = ToastManager<Data>;

export function createToastManager<Data extends object>(): ToastStackManager<Data> {
  return BaseToast.createToastManager<Data>();
}

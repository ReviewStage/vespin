import { Toast as BaseToast, type ToastManager, type ToastObject } from "@base-ui/react/toast";
import { Duration } from "effect";
import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { TOAST_HOLD } from "./toast.js";

const TOAST_LIMIT = 3;

export const TOAST_TYPE = {
  WORKING: "loading",
} as const;

export type StandingToast<Data extends object> = ToastObject<Data>;

export type ToastStackManager<Data extends object> = ToastManager<Data>;

export function createToastManager<Data extends object>(): ToastStackManager<Data> {
  return BaseToast.createToastManager<Data>();
}

function Standing<Data extends object>({
  label,
  container,
  draw,
}: {
  label: string;
  container: HTMLElement | null | undefined;
  draw: (toast: StandingToast<Data>) => ReactNode;
}): ReactNode {
  const { toasts } = BaseToast.useToastManager<Data>();

  return createPortal(
    <BaseToast.Viewport
      className="ui-toast-stack pointer-events-none fixed z-toast"
      aria-label={label}
    >
      {toasts.map(draw)}
    </BaseToast.Viewport>,
    container ?? document.body,
  );
}

export function ToastStack<Data extends object>({
  manager,
  label,
  container,
  children,
}: {
  manager: ToastStackManager<Data>;
  label: string;
  container?: HTMLElement | null | undefined;
  children: (toast: StandingToast<Data>) => ReactNode;
}): React.JSX.Element {
  return (
    <BaseToast.Provider
      toastManager={manager}
      limit={TOAST_LIMIT}
      timeout={Duration.toMillis(TOAST_HOLD)}
    >
      <Standing label={label} container={container} draw={children} />
    </BaseToast.Provider>
  );
}

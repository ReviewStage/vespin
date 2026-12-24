import { Toast as BaseToast, type ToastManager, type ToastObject } from "@base-ui/react/toast";
import { Duration } from "effect";
import type { CSSProperties, ReactNode } from "react";
import { createPortal } from "react-dom";
import { BUTTON_CORNERS, BUTTON_SIZE, BUTTON_VARIANT, Button } from "../button/button.js";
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

function ClearAll({
  label,
  heights,
  onClear,
}: {
  label: string;
  heights: readonly number[];
  onClear: () => void;
}): React.JSX.Element {
  const total = heights.reduce((sum, height) => sum + height, 0);
  const gaps = heights.length - 1;

  const top: CSSProperties & Record<"--ui-toast-stack-top", string> = {
    "--ui-toast-stack-top": `calc(${total}px + ${gaps} * var(--ui-toast-peek))`,
  };

  return (
    <span
      className="ui-toast-clear flex rounded-full border border-card-edge bg-background shadow-toast"
      style={top}
      aria-live="off"
    >
      <Button
        size={BUTTON_SIZE.COMPACT}
        variant={BUTTON_VARIANT.QUIET}
        corners={BUTTON_CORNERS.ROUND}
        onClick={onClear}
      >
        {label}
      </Button>
    </span>
  );
}

function Standing<Data extends object>({
  label,
  clearLabel,
  container,
  draw,
}: {
  label: string;
  clearLabel: string | undefined;
  container: HTMLElement | null | undefined;
  draw: (toast: StandingToast<Data>) => ReactNode;
}): ReactNode {
  const { toasts, close } = BaseToast.useToastManager<Data>();
  const standing = toasts.filter((toast) => toast.transitionStatus !== "ending");
  const drawn = standing.slice(0, TOAST_LIMIT);

  const behind: CSSProperties & Record<"--ui-toast-behind", number> = {
    "--ui-toast-behind": Math.max(0, drawn.length - 1),
  };

  return createPortal(
    <BaseToast.Viewport
      className="ui-toast-stack pointer-events-none fixed z-toast"
      aria-label={label}
      style={behind}
    >
      {toasts.map(draw)}
      {clearLabel === undefined || standing.length < 2 ? null : (
        <ClearAll
          label={clearLabel}
          heights={drawn.map((toast) => toast.height ?? 0)}
          onClear={() => close()}
        />
      )}
    </BaseToast.Viewport>,
    container ?? document.body,
  );
}

export function ToastStack<Data extends object>({
  manager,
  label,
  clearLabel,
  container,
  children,
}: {
  manager: ToastStackManager<Data>;
  label: string;
  clearLabel?: string | undefined;
  container?: HTMLElement | null | undefined;
  children: (toast: StandingToast<Data>) => ReactNode;
}): React.JSX.Element {
  return (
    <BaseToast.Provider
      toastManager={manager}
      limit={TOAST_LIMIT}
      timeout={Duration.toMillis(TOAST_HOLD)}
    >
      <Standing label={label} clearLabel={clearLabel} container={container} draw={children} />
    </BaseToast.Provider>
  );
}

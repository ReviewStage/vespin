import { SURFACE_PLACEHOLDER } from "@repo/features/surface-open";
import type { ReactNode } from "react";
import { cn } from "../../cn.js";
import { ShadcnSpinner } from "../../shadcn/spinner.js";
import { usePlaceholderDrawn } from "../placeholder-scope/placeholder-scope.js";
import { useSettled } from "./settle-wait.js";

export const SPINNER_SIZE = {
  SMALL: "small",
  INLINE: "inline",
  REGION: "region",
} as const;

export type SpinnerSize = (typeof SPINNER_SIZE)[keyof typeof SPINNER_SIZE];

export const SPINNER_MEANS = {
  LOADING: "loading",
  PROGRESS: "progress",
} as const;

export type SpinnerMeans = (typeof SPINNER_MEANS)[keyof typeof SPINNER_MEANS];

const SIZE_CLASS = {
  [SPINNER_SIZE.SMALL]: "size-spinner-small!",
  [SPINNER_SIZE.INLINE]: "size-spinner!",
  [SPINNER_SIZE.REGION]: "size-spinner-region!",
} as const satisfies Record<SpinnerSize, string>;

export function SpinnerRing({ size }: { size?: SpinnerSize }): React.JSX.Element {
  return <ShadcnSpinner className={size === undefined ? "block size-full!" : SIZE_CLASS[size]} />;
}

export function Spinner({
  label,
  size = SPINNER_SIZE.INLINE,
  delay = true,
  means = SPINNER_MEANS.LOADING,
}: {
  label?: string | undefined;
  size?: SpinnerSize;
  delay?: boolean;
  means?: SpinnerMeans;
}): React.JSX.Element {
  const settled = useSettled(delay);
  const drawn = !delay || settled;
  usePlaceholderDrawn(SURFACE_PLACEHOLDER.SPINNER, drawn && means === SPINNER_MEANS.LOADING);

  return <ShadcnSpinner label={label} className={cn(SIZE_CLASS[size], !drawn && "opacity-0")} />;
}

export function SpinnerRegion({
  label,
  delay = true,
}: {
  label: string;
  delay?: boolean;
}): React.JSX.Element {
  return (
    <div className="ui-spinner-region flex min-h-0 flex-1 items-center justify-center self-stretch p-spinner-region-inset">
      <Spinner label={label} size={SPINNER_SIZE.REGION} delay={delay} />
    </div>
  );
}

export function BusyLabel({
  busy,
  label,
  delay = true,
  children,
}: {
  busy: boolean;
  label: string;
  delay?: boolean;
  children: ReactNode;
}): React.JSX.Element {
  const settled = useSettled(busy && delay);

  if (!busy) return <>{children}</>;
  const ringShown = !delay || settled;

  return (
    <span className="ui-busy-label inline-grid items-center justify-items-center gap-[inherit]">
      <span
        className={cn(
          "ui-busy-label-words col-start-1 row-start-1 inline-flex items-center gap-[inherit]",
          ringShown && "invisible",
        )}
      >
        {children}
      </span>
      {ringShown ? (
        <ShadcnSpinner className={`${SIZE_CLASS[SPINNER_SIZE.INLINE]} col-start-1 row-start-1`} />
      ) : null}
      <span className="ui-visually-hidden">{label}</span>
    </span>
  );
}

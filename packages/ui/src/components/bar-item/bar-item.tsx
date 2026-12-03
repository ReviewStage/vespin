import type { ReactNode } from "react";
import { cn } from "../../cn.js";
import { STATUS_TONE } from "../../status-tone.js";
import { cappedCount } from "../count-figure/count-figure.js";

const BAR_ITEM =
  "ui-bar-item flex min-h-ui-48 flex-1 basis-0 flex-col items-center justify-center gap-ui-2 border-0 bg-transparent [font-family:inherit] [font-style:inherit] [font-weight:inherit] text-caption text-muted-foreground rounded-ui-full aria-[current=page]:bg-fill-selected aria-[current=page]:text-accent-ink";

const BAR_ITEMS =
  "ui-bar-items flex min-w-0 flex-1 items-center rounded-ui-full bg-ground p-ui-4 shadow-floating-edge";

const BAR_ACTION =
  "ui-bar-action flex size-bar-action flex-none items-center justify-center rounded-ui-full border-0 bg-primary text-primary-foreground shadow-floating-edge disabled:opacity-disabled [&_svg]:size-ui-24";

const BAR_ITEM_COUNT =
  "absolute -top-ui-4 left-bar-count-reach h-caption-leading min-w-caption-leading rounded-ui-full px-ui-4 text-center text-caption font-emphasis tabular-nums shadow-bar-count-ring";

const BAR_COUNT_TONE = {
  [STATUS_TONE.ATTENTION]: "bg-attention-fill text-on-attention",
  [STATUS_TONE.NEUTRAL]: "bg-muted-foreground text-ground",
} as const;

export type BarCountTone = keyof typeof BAR_COUNT_TONE;

export interface BarCount {
  readonly value: number;
  readonly noun?: string | undefined;
  readonly tone?: BarCountTone | undefined;
}

export interface BarItemProps {
  icon: ReactNode;
  children: ReactNode;
  label?: string | undefined;
  current?: boolean | undefined;
  expanded?: boolean | undefined;
  count?: BarCount | undefined;
  inert?: boolean | undefined;
  onPointerDown?: (() => void) | undefined;
  onPress: () => void;
}

function countWords(count: BarCount): string {
  return count.noun === undefined ? `, ${count.value}` : `, ${count.value} ${count.noun}`;
}

export function BarItem({
  icon,
  children,
  label,
  current = false,
  expanded,
  count,
  inert = false,
  onPointerDown,
  onPress,
}: BarItemProps): React.JSX.Element {
  const counted = count !== undefined && count.value > 0;
  const said = counted ? countWords(count) : "";

  return (
    <button
      type="button"
      className={BAR_ITEM}
      aria-label={label === undefined ? undefined : `${label}${said}`}
      aria-current={current ? "page" : undefined}
      aria-expanded={expanded}
      inert={inert}
      onPointerDown={onPointerDown}
      onClick={onPress}
    >
      <span className="relative flex [&_svg]:size-ui-20" aria-hidden="true">
        {icon}
        {counted ? (
          <span className={cn(BAR_ITEM_COUNT, BAR_COUNT_TONE[count.tone ?? STATUS_TONE.ATTENTION])}>
            {cappedCount(count.value)}
          </span>
        ) : null}
      </span>
      <span>
        {children}
        {counted ? <span className="ui-visually-hidden">{said}</span> : null}
      </span>
    </button>
  );
}

export function BarItems({ children }: { children: ReactNode }): React.JSX.Element {
  return <div className={BAR_ITEMS}>{children}</div>;
}

export interface BarActionProps {
  icon: ReactNode;
  label: string;
  disabled?: boolean | undefined;
  onPress: () => void;
}

export function BarAction({
  icon,
  label,
  disabled = false,
  onPress,
}: BarActionProps): React.JSX.Element {
  return (
    <button
      type="button"
      className={BAR_ACTION}
      aria-label={label}
      disabled={disabled}
      onClick={onPress}
    >
      <span className="flex" aria-hidden="true">
        {icon}
      </span>
    </button>
  );
}

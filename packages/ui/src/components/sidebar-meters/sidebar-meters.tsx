import type { ReactNode, Ref } from "react";
import { cn } from "../../cn.js";
import { ClippedLine, ONE_LINE_ELEMENT, ONE_LINE_END } from "../one-line/clipped-line.js";
import {
  PROGRESS_SIZE,
  PROGRESS_WIDTH,
  Progress,
  type ProgressTone,
} from "../progress/progress.js";

export interface SidebarMeter {
  readonly key: string;
  readonly mark?: ReactNode;
  readonly percent: number;
  readonly tone: ProgressTone;
  readonly words: string;
  readonly unit: string;
}

export interface SidebarMeterLine {
  readonly key: string;
  readonly mark?: ReactNode;
  readonly meters: readonly SidebarMeter[];
}

interface BarRoom {
  readonly grid: string;
  readonly line: string;
  readonly bar: string;
  readonly words: string;
}

const ROOM_176 = {
  line: "@min-[176px]/sidebar-meters:contents",
  bar: "@min-[176px]/sidebar-meters:block",
  words: "@min-[176px]/sidebar-meters:group-not-last/meter:pe-ui-6",
} as const;

const ROOM_264 = {
  line: "@min-[264px]/sidebar-meters:contents",
  bar: "@min-[264px]/sidebar-meters:block",
  words: "@min-[264px]/sidebar-meters:group-not-last/meter:pe-ui-6",
} as const;

const NO_ROOM = { grid: "", line: "", bar: "", words: "" } as const satisfies BarRoom;

const ONE_METER = {
  ...ROOM_176,
  grid: "@min-[176px]/sidebar-meters:grid @min-[176px]/sidebar-meters:grid-cols-[auto_minmax(0,1fr)_auto]",
} as const satisfies BarRoom;

const MARKED_METERS = [
  ONE_METER,
  {
    ...ROOM_176,
    grid: "@min-[176px]/sidebar-meters:grid @min-[176px]/sidebar-meters:grid-cols-[repeat(2,auto_minmax(0,1fr)_auto)]",
  },
  {
    ...ROOM_264,
    grid: "@min-[264px]/sidebar-meters:grid @min-[264px]/sidebar-meters:grid-cols-[repeat(3,auto_minmax(0,1fr)_auto)]",
  },
] as const satisfies readonly BarRoom[];

const MARKED_LINES = [
  ONE_METER,
  {
    ...ROOM_176,
    grid: "@min-[176px]/sidebar-meters:grid @min-[176px]/sidebar-meters:grid-cols-[auto_repeat(2,minmax(0,1fr)_auto)]",
  },
  {
    ...ROOM_264,
    grid: "@min-[264px]/sidebar-meters:grid @min-[264px]/sidebar-meters:grid-cols-[auto_repeat(3,minmax(0,1fr)_auto)]",
  },
] as const satisfies readonly BarRoom[];

const UNIT_CHARS_BESIDE_BAR = 5;

function barRoom(lines: readonly SidebarMeterLine[]): BarRoom {
  const named = lines.some(({ meters }) =>
    meters.some(({ unit }) => unit.length > UNIT_CHARS_BESIDE_BAR),
  );

  if (named) return NO_ROOM;

  const most = Math.max(...lines.map(({ meters }) => meters.length));
  const rooms = lines.some(({ mark }) => mark !== undefined) ? MARKED_LINES : MARKED_METERS;

  return rooms[most - 1] ?? NO_ROOM;
}

function Mark({ children, start }: { children: ReactNode; start?: boolean }): React.JSX.Element {
  return (
    <span className={cn("flex flex-none [&>svg]:size-row-mark", start === true && "col-start-1")}>
      {children}
    </span>
  );
}

function Meter({ meter, room }: { meter: SidebarMeter; room: BarRoom }): React.JSX.Element {
  return (
    <span
      className={cn("group/meter flex max-w-full flex-none items-center gap-x-ui-4", room.line)}
    >
      {meter.mark === undefined ? null : <Mark>{meter.mark}</Mark>}
      <span className={cn("hidden", room.bar)} data-meter-bar="">
        <Progress
          value={meter.percent}
          tone={meter.tone}
          size={PROGRESS_SIZE.THIN}
          width={PROGRESS_WIDTH.FILL}
        />
      </span>
      <ClippedLine
        as={ONE_LINE_ELEMENT.SPAN}
        end={ONE_LINE_END.FADE}
        className={cn("min-w-0 tabular-nums", room.words)}
      >
        {meter.words} <span className="text-muted-foreground">{meter.unit}</span>
      </ClippedLine>
    </span>
  );
}

export function SidebarMeters({
  ref,
  label,
  lines,
  expanded,
  onClick,
}: {
  ref?: Ref<HTMLButtonElement> | undefined;
  label: string;
  lines: readonly SidebarMeterLine[];
  expanded?: boolean | undefined;
  onClick?: (() => void) | undefined;
}): React.JSX.Element {
  const room = barRoom(lines);

  return (
    <button
      ref={ref}
      type="button"
      className="ui-sidebar-meters m-0 mb-ui-4 w-full min-w-0 cursor-press rounded-control border-0 bg-transparent px-row-inset py-ui-6 text-left font-sans text-caption text-foreground hover:bg-muted"
      aria-label={label}
      aria-haspopup="dialog"
      aria-expanded={expanded}
      onClick={onClick}
    >
      <span className="@container/sidebar-meters block">
        <span className={cn("flex flex-col gap-x-ui-6 gap-y-ui-4 items-center", room.grid)}>
          {lines.map(({ key, mark, meters }) => (
            <span
              key={key}
              className={cn("flex w-full flex-wrap items-center gap-x-ui-8", room.line)}
              data-meter-line={key}
            >
              {mark === undefined ? null : <Mark start>{mark}</Mark>}
              {meters.map((meter) => (
                <Meter key={meter.key} meter={meter} room={room} />
              ))}
            </span>
          ))}
        </span>
      </span>
    </button>
  );
}

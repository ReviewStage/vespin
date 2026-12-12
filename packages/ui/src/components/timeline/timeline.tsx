import type { ReactNode } from "react";

const MARK_SLOT = "relative flex w-ui-8 flex-none justify-center self-stretch";

const MARK = "relative z-1 flex h-lh items-center";

const DOT = "size-ui-8 rounded-full border border-border-strong bg-background";

const CONNECTOR =
  "absolute top-[0.5lh] -bottom-[0.5lh] left-1/2 w-px -translate-x-1/2 bg-border group-last/timeline-entry:hidden";

export function Timeline({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <ol aria-label={label} className="m-0 flex list-none flex-col p-0 text-caption">
      {children}
    </ol>
  );
}

export function TimelineEntry({
  end,
  children,
}: {
  end?: ReactNode;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <li className="group/timeline-entry flex items-start gap-x-control-gap">
      <span className={MARK_SLOT} aria-hidden="true">
        <span className={CONNECTOR} />
        <span className={MARK}>
          <span className={DOT} />
        </span>
      </span>
      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-ui-4 gap-y-tight-gap pb-ui-12 text-muted-foreground group-last/timeline-entry:pb-0">
        {children}
      </span>
      {end === undefined ? null : (
        <span className="flex h-lh flex-none items-center text-muted-foreground tabular-nums">
          {end}
        </span>
      )}
    </li>
  );
}

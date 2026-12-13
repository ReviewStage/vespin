import { Popover as PopoverPrimitive } from "@base-ui/react/popover";
import { useLayoutEffect, useRef, useState } from "react";
import { cssCustomProperties } from "../../css.js";
import { ReplayPrivate } from "../../session-replay-marks.js";
import { PopoverContent } from "../../shadcn/popover.js";
import { OneLine } from "../one-line/one-line.js";
import { ROVING_ORIENTATION, rovingItem, useRovingKeys } from "../roving-keys/roving-keys.js";

export interface OutlineHeading {
  readonly key: string;
  readonly words: string;
  readonly level: number;
}

export interface OutlineLine {
  readonly heading: OutlineHeading;
  readonly depth: number;
}

const DOCK =
  "ui-document-outline pointer-events-none absolute inset-y-0 right-0 z-1 flex items-center";

const MINIMAP =
  "ui-document-outline-minimap group/minimap pointer-events-auto m-0 flex max-h-full cursor-press flex-col items-end gap-ui-6 overflow-hidden rounded-ui-6 border-0 bg-transparent px-ui-8 py-ui-12 outline-none focus-visible:ring-2 focus-visible:ring-ring";

const TICK =
  "ui-document-outline-tick block h-ui-2 flex-none rounded-ui-full bg-border-strong transition-[background-color] duration-(--ui-duration-hover) ease-plain group-hover/minimap:bg-muted-foreground group-data-popup-open/minimap:bg-muted-foreground data-[depth='0']:w-ui-16 data-[depth='1']:w-ui-12 data-[depth='2']:w-ui-8 data-current:bg-foreground group-hover/minimap:data-current:bg-foreground group-data-popup-open/minimap:data-current:bg-foreground";

const CARD =
  "ui-document-outline-card min-h-0 w-popover-narrow max-w-full overflow-y-auto overscroll-contain p-menu-inset";

const LIST = "m-0 flex min-w-0 list-none flex-col p-0";

const ROW =
  "ui-document-outline-row m-0 flex w-full min-w-0 cursor-press items-center rounded-ui-6 border-0 bg-transparent py-ui-4 pe-ui-8 ps-[calc(var(--ui-space-8)+var(--ui-space-12)*var(--ui-outline-depth))] text-left font-sans text-muted-foreground no-underline outline-none transition-[background-color,color] duration-(--ui-duration-hover) ease-plain hover:bg-fill-strong hover:text-foreground focus-visible:bg-fill-strong focus-visible:text-foreground aria-[current=location]:font-label aria-[current=location]:text-foreground";

const ROW_TYPE = {
  TOP: "text-label",
  NESTED: "text-caption",
} as const;

const DEEPEST_TICK = 2;

const HOVER = {
  OPEN: 60,
  CLOSE: 160,
} as const;

const CARD_GAP = 4;

interface OutlineEntry {
  readonly heading: OutlineHeading;
  readonly parts: OutlineEntry[];
}

function entriesOf(headings: readonly OutlineHeading[]): readonly OutlineEntry[] {
  const top: OutlineEntry[] = [];
  const open: OutlineEntry[] = [];

  for (const heading of headings) {
    const entry: OutlineEntry = { heading, parts: [] };

    while ((open.at(-1)?.heading.level ?? 0) >= heading.level) open.pop();
    (open.at(-1)?.parts ?? top).push(entry);
    open.push(entry);
  }

  return top;
}

function linesAt(entries: readonly OutlineEntry[], depth: number): readonly OutlineLine[] {
  return entries.flatMap((entry) => [
    { heading: entry.heading, depth },
    ...linesAt(entry.parts, depth + 1),
  ]);
}

export function outlineLinesOf(headings: readonly OutlineHeading[]): readonly OutlineLine[] {
  return linesAt(entriesOf(headings), 0);
}

function revealCurrent(card: HTMLElement): void {
  const row = card.querySelector<HTMLElement>('[aria-current="location"]');

  if (row === null) return;
  const top = row.offsetTop - card.offsetTop;
  const bottom = top + row.offsetHeight;

  if (top < card.scrollTop) card.scrollTop = top;
  else if (bottom > card.scrollTop + card.clientHeight) card.scrollTop = bottom - card.clientHeight;
}

function OutlineCard({
  lines,
  current,
  label,
  onJump,
}: {
  lines: readonly OutlineLine[];
  current: string | undefined;
  label: string;
  onJump: (key: string) => void;
}): React.JSX.Element {
  const card = useRef<HTMLDivElement>(null);
  const roving = useRovingKeys<HTMLOListElement>({ orientation: ROVING_ORIENTATION.VERTICAL });

  useLayoutEffect(() => {
    if (card.current !== null) revealCurrent(card.current);
  }, []);

  return (
    <div ref={card} className={CARD}>
      <nav aria-label={label}>
        <ReplayPrivate>
          <ol {...roving} className={LIST}>
            {lines.map(({ heading, depth }) => (
              <li key={heading.key} className="min-w-0">
                <button
                  type="button"
                  {...rovingItem()}
                  className={`${ROW} ${depth === 0 ? ROW_TYPE.TOP : ROW_TYPE.NESTED}`}
                  style={cssCustomProperties({ "--ui-outline-depth": String(depth) })}
                  aria-current={heading.key === current ? "location" : undefined}
                  onClick={() => onJump(heading.key)}
                >
                  <OneLine className="min-w-0 flex-1">{heading.words}</OneLine>
                </button>
              </li>
            ))}
          </ol>
        </ReplayPrivate>
      </nav>
    </div>
  );
}

export function DocumentOutline({
  headings,
  current,
  label,
  onJump,
}: {
  headings: readonly OutlineHeading[];
  current: string | undefined;
  label: string;
  onJump: (key: string) => void;
}): React.JSX.Element | null {
  const [open, setOpen] = useState(false);
  const minimap = useRef<HTMLButtonElement>(null);
  const lines = outlineLinesOf(headings);

  if (lines.length === 0) return null;

  return (
    <div className={DOCK}>
      <PopoverPrimitive.Root open={open} onOpenChange={(next) => setOpen(next)}>
        <PopoverPrimitive.Trigger
          ref={minimap}
          openOnHover
          delay={HOVER.OPEN}
          closeDelay={HOVER.CLOSE}
          className={MINIMAP}
          aria-label={label}
          onFocus={(event) => {
            if (event.currentTarget.matches(":focus-visible")) setOpen(true);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowLeft") {
              event.preventDefault();
              setOpen(true);
            }
          }}
        >
          {lines.map(({ heading, depth }) => (
            <span
              key={heading.key}
              aria-hidden="true"
              className={TICK}
              data-depth={Math.min(depth, DEEPEST_TICK)}
              data-current={heading.key === current ? "" : undefined}
            />
          ))}
        </PopoverPrimitive.Trigger>
        <PopoverContent
          side="left"
          align="center"
          sideOffset={CARD_GAP}
          aria-label={label}
          initialFocus={false}
          finalFocus={minimap}
        >
          <OutlineCard
            lines={lines}
            current={current}
            label={label}
            onJump={(key) => {
              setOpen(false);
              onJump(key);
            }}
          />
        </PopoverContent>
      </PopoverPrimitive.Root>
    </div>
  );
}

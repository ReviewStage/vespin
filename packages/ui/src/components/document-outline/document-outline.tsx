import { useState } from "react";
import { cssCustomProperties } from "../../css.js";
import { FoldChevronIcon, OutlineIcon } from "../../icons/lucide-glyphs.js";
import { ReplayPrivate } from "../../session-replay-marks.js";
import { BUTTON_SIZE, IconButton } from "../button/button.js";
import {
  GROUP_HEADING,
  GROUP_LOOK,
  type GroupFold,
  GroupHeader,
} from "../group-header/group-header.js";
import { OneLine } from "../one-line/one-line.js";
import { PopoverIconButton } from "../popover-icon-button/popover-icon-button.js";

export interface OutlineHeading {
  readonly key: string;
  readonly words: string;
  readonly level: number;
}

interface OutlineEntry {
  readonly heading: OutlineHeading;
  readonly parts: OutlineEntry[];
}

const LIST =
  "ui-document-outline-list m-0 flex min-w-0 list-none flex-col border-0 border-l border-solid border-border p-0";

const PARTS = "m-0 flex min-w-0 list-none flex-col p-0";

const LINE = "flex min-w-0 items-center gap-ui-2";

const ROW =
  "ui-document-outline-row relative m-0 flex min-w-0 flex-1 cursor-press items-center rounded-ui-6 border-0 bg-transparent py-ui-4 pe-ui-4 ps-[calc(var(--ui-space-12)*(var(--ui-outline-depth)+1))] text-left font-sans text-muted-foreground no-underline transition-[background-color,color] duration-(--ui-duration-hover) ease-plain hover:bg-secondary hover:text-foreground aria-[current=location]:font-label aria-[current=location]:text-foreground aria-[current=location]:before:absolute aria-[current=location]:before:inset-y-ui-4 aria-[current=location]:before:-left-px aria-[current=location]:before:w-ui-2 aria-[current=location]:before:rounded-ui-full aria-[current=location]:before:bg-foreground aria-[current=location]:before:content-['']";

const ROW_TYPE = {
  TOP: "text-label",
  NESTED: "text-caption",
} as const;

const WORDS = "min-w-0 flex-1";

const CHEVRON =
  "inline-flex transition-transform duration-(--ui-duration-quick) ease-plain data-[open=true]:rotate-90";

const POPOVER_BODY =
  "ui-document-outline-popover min-h-0 w-popover-narrow max-w-full overflow-y-auto overscroll-contain p-menu-inset";

const OUTLINE_WORDS = {
  open: (words: string) => `Show the parts of ${words}`,
  fold: (words: string) => `Hide the parts of ${words}`,
} as const;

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

interface OutlineFolds {
  readonly reading: string | undefined;
  readonly open: ReadonlyMap<string, boolean>;
}

const NO_FOLDS: OutlineFolds = { reading: undefined, open: new Map() };

function holds(entry: OutlineEntry, current: string | undefined): boolean {
  return entry.heading.key === current || entry.parts.some((part) => holds(part, current));
}

function readingOf(
  entries: readonly OutlineEntry[],
  current: string | undefined,
): string | undefined {
  const holding = entries.find((entry) => holds(entry, current));

  if (holding === undefined || holding.heading.key === current) return undefined;

  return readingOf(holding.parts, current) ?? holding.heading.key;
}

function OutlineRow({
  heading,
  depth,
  current,
  onJump,
}: {
  heading: OutlineHeading;
  depth: number;
  current: string | undefined;
  onJump: (key: string) => void;
}): React.JSX.Element {
  return (
    <button
      type="button"
      className={`${ROW} ${depth === 0 ? ROW_TYPE.TOP : ROW_TYPE.NESTED}`}
      style={cssCustomProperties({ "--ui-outline-depth": String(depth) })}
      aria-current={heading.key === current ? "location" : undefined}
      onClick={() => onJump(heading.key)}
    >
      <OneLine className={WORDS}>{heading.words}</OneLine>
    </button>
  );
}

function OutlineEntries({
  entries,
  depth,
  current,
  open,
  onFold,
  onJump,
}: {
  entries: readonly OutlineEntry[];
  depth: number;
  current: string | undefined;
  open: ReadonlyMap<string, boolean>;
  onFold: (key: string, open: boolean) => void;
  onJump: (key: string) => void;
}): React.JSX.Element {
  return (
    <ol className={depth === 0 ? LIST : PARTS}>
      {entries.map((entry) => {
        const { key, words } = entry.heading;
        const opened = open.get(key) ?? holds(entry, current);
        const folding = entry.parts.length > 0;

        return (
          <li key={key} className="min-w-0">
            <div className={LINE}>
              <OutlineRow heading={entry.heading} depth={depth} current={current} onJump={onJump} />
              {folding ? (
                <IconButton
                  size={BUTTON_SIZE.COMPACT}
                  icon={
                    <span className={CHEVRON} data-open={opened}>
                      <FoldChevronIcon />
                    </span>
                  }
                  label={opened ? OUTLINE_WORDS.fold(words) : OUTLINE_WORDS.open(words)}
                  aria-expanded={opened}
                  onClick={() => onFold(key, !opened)}
                />
              ) : null}
            </div>
            {folding && opened ? (
              <OutlineEntries
                entries={entry.parts}
                depth={depth + 1}
                current={current}
                open={open}
                onFold={onFold}
                onJump={onJump}
              />
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}

export function DocumentOutline({
  headings,
  current,
  label,
  fold,
  onJump,
}: {
  headings: readonly OutlineHeading[];
  current: string | undefined;
  label: string;
  fold?: GroupFold | undefined;
  onJump: (key: string) => void;
}): React.JSX.Element {
  const [folds, setFolds] = useState<OutlineFolds>(NO_FOLDS);
  const entries = entriesOf(headings);
  const reading = readingOf(entries, current);
  const chosen = folds.reading === reading ? folds.open : NO_FOLDS.open;

  if (folds.reading !== reading && folds.open.size > 0) setFolds(NO_FOLDS);

  const list = (
    <ReplayPrivate>
      <OutlineEntries
        entries={entries}
        depth={0}
        current={current}
        open={chosen}
        onFold={(key, open) => setFolds({ reading, open: new Map(chosen).set(key, open) })}
        onJump={onJump}
      />
    </ReplayPrivate>
  );

  return (
    <nav aria-label={label} className="ui-document-outline min-w-0">
      {fold === undefined ? (
        list
      ) : (
        <GroupHeader
          label={label}
          glyph={<OutlineIcon />}
          look={GROUP_LOOK.HEADING}
          heading={GROUP_HEADING.NONE}
          fold={fold}
        >
          {list}
        </GroupHeader>
      )}
    </nav>
  );
}

export function DocumentOutlineButton({
  headings,
  current,
  label,
  onJump,
}: {
  headings: readonly OutlineHeading[];
  current: string | undefined;
  label: string;
  onJump: (key: string) => void;
}): React.JSX.Element {
  const [open, setOpen] = useState(false);

  return (
    <PopoverIconButton
      icon={<OutlineIcon />}
      label={label}
      title={label}
      hint={label}
      open={open}
      onOpenChange={(next) => setOpen(next)}
    >
      <div className={POPOVER_BODY}>
        <DocumentOutline
          headings={headings}
          current={current}
          label={label}
          onJump={(key) => {
            setOpen(false);
            onJump(key);
          }}
        />
      </div>
    </PopoverIconButton>
  );
}

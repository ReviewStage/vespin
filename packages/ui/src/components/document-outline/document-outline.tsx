import { useState } from "react";
import { FoldChevronIcon, OutlineIcon } from "../../icons/lucide-glyphs.js";
import { BUTTON_SIZE, IconButton } from "../button/button.js";
import { OneLine } from "../one-line/one-line.js";
import { PopoverIconButton } from "../popover-icon-button/popover-icon-button.js";

export const OUTLINE_LEVEL = {
  SECTION: "section",
  SUB: "sub",
} as const;

export type OutlineLevel = (typeof OUTLINE_LEVEL)[keyof typeof OUTLINE_LEVEL];

export interface OutlineHeading {
  readonly key: string;
  readonly words: string;
  readonly level: OutlineLevel;
}

interface OutlineSection {
  readonly heading: OutlineHeading;
  readonly subs: readonly OutlineHeading[];
}

const LIST =
  "ui-document-outline-list m-0 flex min-w-0 list-none flex-col border-0 border-l border-solid border-border p-0";

const SUBS = "m-0 flex min-w-0 list-none flex-col p-0";

const LINE = "flex min-w-0 items-center gap-ui-2";

const ROW =
  "ui-document-outline-row relative m-0 flex min-w-0 flex-1 cursor-press items-center rounded-ui-6 border-0 bg-transparent py-ui-4 pe-ui-4 text-left font-sans text-muted-foreground no-underline transition-[background-color,color] duration-(--ui-duration-hover) ease-plain hover:bg-secondary hover:text-foreground aria-[current=location]:font-label aria-[current=location]:text-foreground aria-[current=location]:before:absolute aria-[current=location]:before:inset-y-ui-4 aria-[current=location]:before:-left-px aria-[current=location]:before:w-ui-2 aria-[current=location]:before:rounded-ui-full aria-[current=location]:before:bg-foreground aria-[current=location]:before:content-['']";

const ROW_LEVEL = {
  [OUTLINE_LEVEL.SECTION]: "ps-ui-12 text-label",
  [OUTLINE_LEVEL.SUB]: "ps-ui-24 text-caption",
} as const satisfies Record<OutlineLevel, string>;

const WORDS = "min-w-0 flex-1";

const CHEVRON =
  "inline-flex transition-transform duration-(--ui-duration-quick) ease-plain data-[open=true]:rotate-90";

const POPOVER_BODY =
  "ui-document-outline-popover min-h-0 w-popover-narrow max-w-full overflow-y-auto overscroll-contain p-menu-inset";

const OUTLINE_WORDS = {
  open: (words: string) => `Show the parts of ${words}`,
  fold: (words: string) => `Hide the parts of ${words}`,
} as const;

function sectionsOf(headings: readonly OutlineHeading[]): readonly OutlineSection[] {
  const sections: { heading: OutlineHeading; subs: OutlineHeading[] }[] = [];

  for (const heading of headings) {
    const open = sections.at(-1);

    if (heading.level === OUTLINE_LEVEL.SUB && open !== undefined) open.subs.push(heading);
    else sections.push({ heading, subs: [] });
  }

  return sections;
}

interface OutlineFolds {
  readonly reading: string | undefined;
  readonly open: ReadonlyMap<string, boolean>;
}

const NO_FOLDS: OutlineFolds = { reading: undefined, open: new Map() };

function holds(section: OutlineSection, current: string | undefined): boolean {
  return section.heading.key === current || section.subs.some((sub) => sub.key === current);
}

function readingOf(
  sections: readonly OutlineSection[],
  current: string | undefined,
): string | undefined {
  return sections.find((section) => holds(section, current))?.heading.key;
}

function OutlineRow({
  heading,
  current,
  onJump,
}: {
  heading: OutlineHeading;
  current: string | undefined;
  onJump: (key: string) => void;
}): React.JSX.Element {
  return (
    <button
      type="button"
      className={`${ROW} ${ROW_LEVEL[heading.level]}`}
      aria-current={heading.key === current ? "location" : undefined}
      onClick={() => onJump(heading.key)}
    >
      <OneLine className={WORDS}>{heading.words}</OneLine>
    </button>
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
}): React.JSX.Element {
  const [folds, setFolds] = useState<OutlineFolds>(NO_FOLDS);
  const sections = sectionsOf(headings);
  const reading = readingOf(sections, current);
  const chosen = folds.reading === reading ? folds.open : NO_FOLDS.open;

  if (folds.reading !== reading && folds.open.size > 0) setFolds(NO_FOLDS);

  return (
    <nav aria-label={label} className="ui-document-outline min-w-0">
      <ol className={LIST}>
        {sections.map((section) => {
          const { key, words } = section.heading;
          const open = chosen.get(key) ?? holds(section, current);
          const folding = section.subs.length > 0;

          return (
            <li key={key} className="min-w-0">
              <div className={LINE}>
                <OutlineRow heading={section.heading} current={current} onJump={onJump} />
                {folding ? (
                  <IconButton
                    size={BUTTON_SIZE.COMPACT}
                    icon={
                      <span className={CHEVRON} data-open={open}>
                        <FoldChevronIcon />
                      </span>
                    }
                    label={open ? OUTLINE_WORDS.fold(words) : OUTLINE_WORDS.open(words)}
                    aria-expanded={open}
                    onClick={() => setFolds({ reading, open: new Map(chosen).set(key, !open) })}
                  />
                ) : null}
              </div>
              {folding && open ? (
                <ol className={SUBS}>
                  {section.subs.map((sub) => (
                    <li key={sub.key} className="min-w-0">
                      <OutlineRow heading={sub} current={current} onJump={onJump} />
                    </li>
                  ))}
                </ol>
              ) : null}
            </li>
          );
        })}
      </ol>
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

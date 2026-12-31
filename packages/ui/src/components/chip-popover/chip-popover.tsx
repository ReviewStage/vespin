import { type ReactNode, useId, useRef, useState } from "react";
import { ReplayWords } from "../../session-replay-marks.js";
import { useDisclosure } from "../../use-disclosure.js";
import {
  AnchoredPopover,
  POPOVER_ALIGN,
  POPOVER_WIDTH,
  type PopoverWidth,
} from "../anchored-popover/anchored-popover.js";
import { CHIP_LOOK, CHIP_WIDTH, Chip, ChipName } from "../chip/chip.js";
import { Fact, Facts } from "../facts/facts.js";
import { PopoverPanel } from "../popover-panel/popover-panel.js";
import {
  type FootRow,
  type MenuLastLine,
  type MenuRow,
  type RowSearch,
  SEARCHABLE_MENU_LAYER,
  SearchableMenu,
} from "../searchable-menu/searchable-menu.js";

export const CHIP_POPOVER_LOOK = {
  TOOLBAR: "toolbar",
  FILTER: "filter",
} as const;

type ChipPopoverLook = (typeof CHIP_POPOVER_LOOK)[keyof typeof CHIP_POPOVER_LOOK];

const POPOVER_CHIP_LOOK = {
  [CHIP_POPOVER_LOOK.TOOLBAR]: CHIP_LOOK.TOOLBAR,
  [CHIP_POPOVER_LOOK.FILTER]: CHIP_LOOK.FILTER,
} as const;

export interface ChipPopoverFact {
  readonly label: string;
  readonly icon: ReactNode;
  readonly value: ReactNode;
}

export interface ChipPopoverMenu {
  readonly heading?: string | undefined;
  readonly rows: readonly MenuRow[];
  readonly search: RowSearch;
  readonly value?: string | undefined;
  readonly checked?: ReadonlySet<string> | undefined;
  readonly placeholder?: string | undefined;
  readonly onClosed?: (() => void) | undefined;
  readonly noMatch: string;
  readonly onPick?: ((id: string) => void) | undefined;
  readonly foot?: readonly FootRow[] | undefined;
  readonly width?: PopoverWidth | undefined;
  readonly lastLine?: MenuLastLine | undefined;
}

type ChipPopoverBody =
  | {
      title: string;
      facts: readonly ChipPopoverFact[];
      menu?: ChipPopoverMenu | undefined;
    }
  | {
      title?: undefined;
      facts?: undefined;
      menu: ChipPopoverMenu;
    };

function closingOnPick(
  submenu: NonNullable<MenuRow["submenu"]>,
  close: () => void,
): NonNullable<MenuRow["submenu"]> {
  if (submenu.stays === true) return submenu;

  return {
    ...submenu,
    onPick: (id) => {
      close();
      submenu.onPick(id);
    },
  };
}

const TITLE = "ui-chip-popover-title m-0 text-section font-section";

function PopoverFacts({ facts }: { facts: readonly ChipPopoverFact[] }): React.JSX.Element {
  return (
    <Facts>
      {facts.map((fact) => (
        <Fact key={fact.label} icon={fact.icon} label={fact.label}>
          {fact.value}
        </Fact>
      ))}
    </Facts>
  );
}

function bodyRows(menu: ChipPopoverMenu, close: () => void): readonly MenuRow[] {
  return menu.rows.map((row) => ({
    ...row,
    section: menu.heading ?? row.section,
    submenu: row.submenu === undefined ? undefined : closingOnPick(row.submenu, close),
  }));
}

function pickIn(menu: ChipPopoverMenu, close: () => void, id: string): void {
  if (menu.onPick === undefined) return;

  if (menu.checked === undefined) close();
  menu.onPick(id);
}

export function ChipPopoverMenuPanel({
  title,
  facts,
  menu,
  onBack,
  onClose,
}: {
  title: string;
  facts: readonly ChipPopoverFact[];
  menu: ChipPopoverMenu;
  onBack: () => void;
  onClose: () => void;
}): React.JSX.Element {
  return (
    <SearchableMenu
      layer={SEARCHABLE_MENU_LAYER.EMBEDDED}
      id={useId()}
      label={title}
      lead={facts.length === 0 ? undefined : <PopoverFacts facts={facts} />}
      rows={bodyRows(menu, onClose)}
      search={menu.search}
      value={menu.value}
      checked={menu.checked}
      placeholder={menu.placeholder}
      noMatch={menu.noMatch}
      foot={menu.foot}
      lastLine={menu.lastLine}
      replayUnmasked
      onPick={(id) => pickIn(menu, onClose, id)}
      onClose={onBack}
      onLeave={() => undefined}
    />
  );
}

export function ChipPopover({
  label,
  glyph,
  words,
  wordsReplayMasked,
  said,
  iconOnly = false,
  look = CHIP_POPOVER_LOOK.TOOLBAR,
  lit = false,
  ...body
}: {
  label: string;
  glyph: ReactNode;
  words: string;
  wordsReplayMasked?: boolean | undefined;
  said?: string | undefined;
  iconOnly?: boolean | undefined;
  look?: ChipPopoverLook | undefined;
  lit?: boolean | undefined;
} & ChipPopoverBody): React.JSX.Element {
  const { menu } = body;
  const [open, setOpenTo] = useState(false);

  const setOpen = (next: boolean) => {
    setOpenTo(next);

    if (open && !next) menu?.onClosed?.();
  };

  const drawn = useDisclosure(open);
  const named = look === CHIP_POPOVER_LOOK.FILTER ? words : `${label}: ${words}`;
  const head = body.title === undefined ? undefined : { title: body.title, facts: body.facts };
  const popoverId = useId();
  const box = useRef<HTMLSpanElement>(null);
  const chip = useRef<HTMLButtonElement>(null);

  const close = () => {
    setOpen(false);
    chip.current?.focus();
  };

  const left = (target: EventTarget | null) => {
    if (!(target instanceof Node && box.current?.contains(target))) setOpen(false);
  };

  return (
    <span
      className="ui-chip-popover relative inline-flex min-w-0 flex-initial items-center"
      ref={box}
    >
      <Chip
        ref={chip}
        look={POPOVER_CHIP_LOOK[look]}
        lit={lit}
        chevron={look === CHIP_POPOVER_LOOK.FILTER}
        width={CHIP_WIDTH.AUTO}
        iconOnly={iconOnly}
        aria-label={said === undefined ? named : `${named}, ${said}`}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        onClick={() => setOpen(!open)}
      >
        {glyph}
        <ChipName>
          <ReplayWords masked={wordsReplayMasked}>{words}</ReplayWords>
        </ChipName>
      </Chip>
      {menu === undefined ? (
        head === undefined ? null : (
          <AnchoredPopover open={open} align={POPOVER_ALIGN.START}>
            <PopoverPanel
              open={open}
              id={popoverId}
              title={head.title}
              replayUnmasked
              onDismiss={close}
              onLeave={left}
            >
              <PopoverFacts facts={head.facts} />
            </PopoverPanel>
          </AnchoredPopover>
        )
      ) : drawn.mounted ? (
        <SearchableMenu
          leaving={drawn.leaving}
          ref={drawn.ref}
          id={popoverId}
          label={head?.title ?? label}
          lead={
            head === undefined ? undefined : (
              <>
                <p className={TITLE} aria-hidden="true">
                  {head.title}
                </p>
                {head.facts.length === 0 ? null : <PopoverFacts facts={head.facts} />}
              </>
            )
          }
          rows={bodyRows(menu, close)}
          search={menu.search}
          value={menu.value}
          checked={menu.checked}
          placeholder={menu.placeholder}
          noMatch={menu.noMatch}
          foot={menu.foot}
          lastLine={menu.lastLine}
          align={POPOVER_ALIGN.START}
          width={menu.width ?? POPOVER_WIDTH.REGULAR}
          replayUnmasked
          onPick={(id) => pickIn(menu, close, id)}
          onClose={close}
          onLeave={left}
        />
      ) : null}
    </span>
  );
}

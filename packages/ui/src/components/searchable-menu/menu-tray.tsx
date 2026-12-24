import { countWords, TERM } from "@repo/features/words";
import { cn } from "../../cn.js";
import { ArrowDownIcon, ArrowUpIcon, CloseIcon, EnterKeyIcon } from "../../icons/lucide-glyphs.js";
import { REPLAY_PRIVATE } from "../../session-replay-marks.js";
import { Kbd } from "../../shadcn/kbd.js";
import { ANNOUNCE, useAnnounce } from "../announcer/announcer.js";
import { TEXT_ELEMENT, TEXT_VARIANT, Text } from "../text/text.js";

interface MenuTrayChip {
  readonly id: string;
  readonly label: string;
  readonly replayMasked?: boolean | undefined;
  readonly onRemove: () => void;
}

export interface MenuTray {
  readonly title: string;
  readonly chips: readonly MenuTrayChip[];
  readonly onClear: () => void;
}

export const TRAY = "ui-menu-tray rounded-tray bg-tray p-ui-6";

export const TRAY_CARD =
  "ui-menu-tray-card flex min-h-0 flex-auto flex-col rounded-tray-card border border-border bg-popover px-ui-10 pt-ui-16 pb-ui-10 shadow-tray-card";

const HEAD = "ui-menu-tray-head flex flex-none items-center justify-between gap-ui-12 px-ui-8";

const CLEAR =
  "ui-menu-tray-clear -me-ui-6 flex-none rounded-control-compact border-0 bg-transparent px-ui-6 py-ui-4 font-ui text-caption text-muted-foreground cursor-press transition-[background-color,color,opacity] duration-(--ui-duration-hover) ease-plain hover:not-disabled:bg-muted hover:not-disabled:text-foreground disabled:cursor-default disabled:opacity-disabled";

const CHIPS = "ui-menu-tray-chips flex flex-none flex-wrap gap-ui-6 px-ui-6 pt-ui-12";

const CHIP =
  "ui-menu-tray-chip inline-flex h-tray-chip min-w-0 max-w-full animate-tray-chip-in items-center gap-ui-2 rounded-ui-10 bg-muted ps-ui-12 pe-ui-4 text-tray-ink pointer-coarse:h-touch";

const REMOVE =
  "ui-menu-tray-chip-remove m-0 grid size-tray-chip-remove flex-none place-items-center grid-cols-1 rounded-ui-6 border-0 bg-transparent p-0 text-muted-foreground cursor-press transition-[background-color,color] duration-(--ui-duration-hover) ease-plain hover:bg-fill-selected hover:text-foreground pointer-coarse:size-ui-40 [&>svg]:size-menu-chevron";

const HINTS =
  "ui-menu-tray-hints flex flex-none items-center justify-between gap-ui-12 px-ui-8 pt-ui-10 pb-ui-4 text-caption text-tray-ink finger:hidden";

const HINT = "ui-menu-tray-hint inline-flex items-center gap-ui-4";

const KEY =
  "grid size-tray-key grid-cols-1 place-items-center rounded-ui-6 border border-border bg-popover last-of-type:me-ui-4 [&>svg]:size-ui-12";

function ClearAll({ tray }: { tray: MenuTray }): React.JSX.Element {
  return (
    <button
      type="button"
      className={CLEAR}
      disabled={tray.chips.length === 0}
      onClick={tray.onClear}
    >
      Clear all
    </button>
  );
}

export function TrayHead({ tray }: { tray: MenuTray }): React.JSX.Element {
  return (
    <div className={HEAD}>
      <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.SECTION} className="tracking-title">
        {tray.title}
      </Text>
      <ClearAll tray={tray} />
    </div>
  );
}

export function TrayChips({
  tray,
  clears = false,
}: {
  tray: MenuTray;
  clears?: boolean | undefined;
}): React.JSX.Element | null {
  const { chips } = tray;
  useAnnounce(ANNOUNCE.POLITE, chips.length === 0 ? "" : countWords(chips.length, TERM.FILTER));

  if (chips.length === 0) return null;

  return (
    <div className={CHIPS}>
      {chips.map((chip) => (
        <span key={chip.id} className={cn(CHIP, chip.replayMasked === true && REPLAY_PRIVATE)}>
          <Text
            as={TEXT_ELEMENT.SPAN}
            variant={TEXT_VARIANT.CAPTION}
            truncate
            className="text-inherit"
          >
            {chip.label}
          </Text>
          <button
            type="button"
            className={REMOVE}
            aria-label={`Remove ${chip.label}`}
            onClick={chip.onRemove}
          >
            <CloseIcon />
          </button>
        </span>
      ))}
      {clears ? <ClearAll tray={tray} /> : null}
    </div>
  );
}

export function TrayHints(): React.JSX.Element {
  return (
    <div className={HINTS} aria-hidden="true">
      <span className={HINT}>
        <Kbd className={KEY}>
          <ArrowDownIcon />
        </Kbd>
        <Kbd className={KEY}>
          <ArrowUpIcon />
        </Kbd>
        To navigate
      </span>
      <span className={HINT}>
        <Kbd className={KEY}>
          <EnterKeyIcon />
        </Kbd>
        To select
      </span>
    </div>
  );
}

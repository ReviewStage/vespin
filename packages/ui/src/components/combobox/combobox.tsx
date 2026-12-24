import { Predicate } from "effect";
import type { ComponentPropsWithRef, ReactNode, Ref, RefObject } from "react";
import { useId, useImperativeHandle, useLayoutEffect, useRef } from "react";
import { cn } from "../../cn.js";
import {
  CheckIcon,
  ChevronRightIcon,
  FoldChevronDownIcon,
  FoldChevronIcon,
} from "../../icons/lucide-glyphs.js";
import { offsetWithin } from "../../offset-within.js";
import { REPLAY_PRIVATE, ReplayWords } from "../../session-replay-marks.js";
import {
  COMBOBOX_EMPTY,
  COMBOBOX_HEADING,
  COMBOBOX_ITEM,
  COMBOBOX_ITEM_DETAIL,
  COMBOBOX_ITEM_DETAIL_UNDER,
  COMBOBOX_ITEM_END,
  COMBOBOX_ITEM_GLYPH,
  COMBOBOX_ITEM_HINT,
  COMBOBOX_ITEM_LABEL,
  COMBOBOX_ITEM_LABEL_STACKED,
  COMBOBOX_ITEM_LEAD,
  COMBOBOX_ITEM_TALL,
  COMBOBOX_LIST,
} from "../../shadcn/combobox.js";
import { ANNOUNCE, useAnnounce } from "../announcer/announcer.js";
import { BUTTON_LIGHT, BUTTON_SIZE } from "../button/button.js";
import { CHOICE_BOX_CORNER } from "../choice-list/choice-box.js";
import { MoreButton } from "../more-button/more-button.js";
import { OneLine } from "../one-line/one-line.js";
import { TEXT_ELEMENT, TEXT_VARIANT, Text } from "../text/text.js";
import { Tooltip } from "../tooltip/hint.js";
import {
  VIRTUAL_ROWS_ANCHOR,
  type VirtualRowPlace,
  VirtualRows,
  type VirtualRowsHandle,
} from "../virtual-rows/virtual-rows.js";
import { VisuallyHidden } from "../visually-hidden/visually-hidden.js";
import type { ComboboxField } from "./use-combobox-field.js";

export const COMBOBOX_LIST_HEIGHT = {
  CAPPED: "capped",
  FILL: "fill",
} as const;

export type ComboboxListHeight = (typeof COMBOBOX_LIST_HEIGHT)[keyof typeof COMBOBOX_LIST_HEIGHT];

const OPTION_ESTIMATE_PX = 32;

export const COMBOBOX_LEAD = {
  KEY: "key",
  FACES: "faces",
} as const;

export type ComboboxLead = (typeof COMBOBOX_LEAD)[keyof typeof COMBOBOX_LEAD];

const LEAD_WIDTH: Record<ComboboxLead, string> = {
  [COMBOBOX_LEAD.KEY]: "min-w-combobox-lead",
  [COMBOBOX_LEAD.FACES]: "min-w-combobox-faces",
};

export const COMBOBOX_LOOK = {
  MENU: "menu",
  TRAY: "tray",
} as const;

export type ComboboxLook = (typeof COMBOBOX_LOOK)[keyof typeof COMBOBOX_LOOK];

const TRAY_LIST = "max-h-tray-list min-h-0 p-0 pt-ui-6";

const TRAY_ROW =
  "gap-ui-12 rounded-ui-10 px-ui-6 text-tray-ink aria-selected:not-aria-disabled:bg-muted";

const TRAY_FOLD =
  "h-fold-row gap-ui-6 rounded-ui-10 rounded-t-ui-14 border-0 border-t-4 border-transparent bg-clip-padding ps-ui-6 pe-ui-8 aria-selected:not-aria-disabled:bg-muted";

const TRAY_BOX =
  "ui-combobox-option-box grid size-ui-20 flex-none grid-cols-1 place-content-center place-items-center rounded-ui-6 border transition-[background-color,border-color] duration-(--ui-duration-quick) ease-plain [&>svg]:size-menu-chevron [&>svg]:text-ink-foreground";

export interface ComboboxOption {
  readonly id: string;
  readonly label: ReactNode;
  readonly words?: string | undefined;
  readonly lead?: ReactNode;
  readonly leadWidth?: ComboboxLead | undefined;
  readonly icon?: ReactNode;
  readonly before?: ReactNode;
  readonly detail?: ReactNode;
  readonly detailUnder?: boolean | undefined;
  readonly replayMasked?: boolean | undefined;
  readonly detailWords?: string | undefined;
  readonly hint?: ReactNode;
  readonly opens?: boolean | undefined;
  readonly folded?: boolean | undefined;
  readonly tally?: number | undefined;
  readonly disabled?: boolean | undefined;
  readonly current?: boolean | undefined;
  readonly checked?: boolean | undefined;
  readonly card?: ReactNode;
  readonly more?: ComboboxOptionMore | undefined;
}

export interface ComboboxOptionMore {
  readonly thing: string;
  readonly expanded: boolean;
  readonly onPress: () => void;
}

export interface ComboboxGroup {
  readonly label?: string | undefined;
  readonly labelReplayMasked?: boolean | undefined;
  readonly options: readonly ComboboxOption[];
}

export type ComboboxOptionEngineProps = Omit<
  ComponentPropsWithRef<"div">,
  "className" | "style" | "children"
>;

function OptionCheckbox({ checked }: { checked: boolean }): React.JSX.Element {
  return (
    <span
      className={cn(
        CHOICE_BOX_CORNER,
        "ui-combobox-option-checkbox grid size-[14px] shrink-0 place-content-center border [&>svg]:size-3 [&>svg]:stroke-3 [&>svg]:text-current",
        checked
          ? "border-accent-fill bg-accent-fill text-on-accent"
          : "border-control-edge bg-field",
      )}
      aria-hidden="true"
    >
      {checked ? <CheckIcon /> : null}
    </span>
  );
}

function TrayCheckbox({ checked }: { checked: boolean }): React.JSX.Element {
  return (
    <span
      className={cn(TRAY_BOX, checked ? "border-ink bg-ink" : "border-fill-selected bg-muted")}
      data-checked={checked ? "true" : undefined}
      aria-hidden="true"
    >
      <CheckIcon />
    </span>
  );
}

export function ComboboxOptionItem({
  option,
  look = COMBOBOX_LOOK.MENU,
  place,
  ...engine
}: {
  option: ComboboxOption;
  look?: ComboboxLook | undefined;
  place?: VirtualRowPlace | undefined;
} & ComboboxOptionEngineProps): React.JSX.Element {
  const under = option.detailUnder === true && option.detail !== undefined;
  const more = option.more;
  const folds = option.folded !== undefined;
  const ended = option.opens === true || option.current === true || more !== undefined;
  const tray = look === COMBOBOX_LOOK.TRAY;

  return (
    // biome-ignore lint/a11y/useKeyWithClickEvents: the field or the engine reads the keys and names this option active.
    <div
      role="option"
      tabIndex={-1}
      aria-disabled={option.disabled === true ? "true" : undefined}
      aria-current={option.current === true ? "true" : undefined}
      aria-checked={option.checked}
      {...place}
      {...engine}
      onClick={option.disabled === true ? undefined : engine.onClick}
      data-row-menu={more === undefined ? undefined : ""}
      data-menu-open={more?.expanded === true ? "true" : undefined}
      className={cn(
        "ui-combobox-option",
        COMBOBOX_ITEM,
        tray && (folds ? TRAY_FOLD : TRAY_ROW),
        under && COMBOBOX_ITEM_TALL,
        option.replayMasked === true && REPLAY_PRIVATE,
      )}
      style={place?.style}
    >
      {option.checked === undefined ? null : tray ? (
        <TrayCheckbox checked={option.checked} />
      ) : (
        <OptionCheckbox checked={option.checked} />
      )}
      {folds ? (
        <span className={cn("ui-combobox-option-fold", COMBOBOX_ITEM_GLYPH, "text-tray-ink")}>
          {option.folded ? <FoldChevronIcon /> : <FoldChevronDownIcon />}
          <VisuallyHidden>{option.folded ? "Collapsed" : "Expanded"}</VisuallyHidden>
        </span>
      ) : null}
      {option.lead === undefined ? null : (
        <span
          className={cn(
            "ui-combobox-option-lead",
            COMBOBOX_ITEM_LEAD,
            LEAD_WIDTH[option.leadWidth ?? COMBOBOX_LEAD.KEY],
          )}
        >
          {option.lead}
        </span>
      )}
      {option.icon === undefined ? null : (
        <span className={cn("ui-combobox-option-glyph", COMBOBOX_ITEM_GLYPH)}>{option.icon}</span>
      )}
      {option.before === undefined || option.before === null ? null : (
        <span className="ui-combobox-option-before inline-flex flex-none items-center">
          {option.before}
        </span>
      )}
      <span
        className={cn(
          "ui-combobox-option-label",
          COMBOBOX_ITEM_LABEL,
          tray && !folds && "font-text",
          under && COMBOBOX_ITEM_LABEL_STACKED,
        )}
      >
        <OneLine words={Predicate.isString(option.label) ? undefined : option.words}>
          {option.label}
        </OneLine>
        {under ? <span className={COMBOBOX_ITEM_DETAIL_UNDER}>{option.detail}</span> : null}
      </span>
      {option.tally === undefined ? null : (
        <span className="ui-combobox-option-tally flex-none text-caption text-muted-foreground tabular-nums">
          {option.tally}
        </span>
      )}
      {option.detail === undefined || under ? null : (
        <span className={cn("ui-combobox-option-detail", COMBOBOX_ITEM_DETAIL, "ml-auto")}>
          <OneLine words={option.detailWords}>{option.detail}</OneLine>
        </span>
      )}
      {option.hint === undefined ? null : (
        <span
          className={cn(
            "ui-combobox-option-hint",
            COMBOBOX_ITEM_HINT,
            (option.detail === undefined || under) && "ml-auto",
          )}
        >
          {option.hint}
        </span>
      )}
      {more === undefined ? null : (
        <span
          className={cn(
            "ui-row-more ui-combobox-option-more",
            (option.detail === undefined || under) && option.hint === undefined && "ml-auto",
          )}
        >
          <MoreButton
            thing={more.thing}
            size={BUTTON_SIZE.COMPACT}
            lights={BUTTON_LIGHT.GLYPH}
            tabbable={false}
            aria-haspopup="menu"
            aria-expanded={more.expanded}
            onClick={(event) => {
              event.stopPropagation();
              more.onPress();
            }}
          />
        </span>
      )}
      {ended ? (
        <span
          className={cn(
            "ui-combobox-option-end",
            COMBOBOX_ITEM_END,
            (option.detail === undefined || under) &&
              option.hint === undefined &&
              more === undefined &&
              "ml-auto",
          )}
        >
          {option.opens === true ? (
            <ChevronRightIcon />
          ) : option.current === true ? (
            <CheckIcon />
          ) : null}
        </span>
      ) : null}
    </div>
  );
}

function OptionRow({
  id,
  place,
  look,
  option,
  active,
  onActive,
  onChoose,
}: {
  id: string;
  place: VirtualRowPlace;
  look: ComboboxLook;
  option: ComboboxOption;
  active: boolean;
  onActive: () => void;
  onChoose: () => void;
}): React.JSX.Element {
  const row = (
    <ComboboxOptionItem
      place={place}
      look={look}
      id={id}
      option={option}
      aria-selected={active}
      onMouseMove={active || option.disabled === true ? undefined : onActive}
      onClick={option.disabled === true ? undefined : onChoose}
    />
  );

  if (option.card === undefined) return row;

  return (
    <Tooltip
      label={option.words ?? (Predicate.isString(option.label) ? option.label : undefined)}
      card={option.card}
      cardBeside
    >
      {row}
    </Tooltip>
  );
}

export function comboboxOptionId(listId: string, index: number): string {
  return `${listId}-option-${index}`;
}

export function ComboboxListBox({
  height = COMBOBOX_LIST_HEIGHT.CAPPED,
  children,
  ...engine
}: {
  height?: ComboboxListHeight | undefined;
  children?: ReactNode;
} & ComboboxOptionEngineProps): React.JSX.Element {
  return (
    <div
      role="listbox"
      tabIndex={-1}
      {...engine}
      className={cn("ui-combobox-list", COMBOBOX_LIST)}
      style={undefined}
      data-slot="combobox-list"
      data-height={height}
    >
      {children}
    </div>
  );
}

export function ComboboxList({
  id,
  label,
  groups,
  active,
  onActiveChange,
  onChoose,
  headed = true,
  look = COMBOBOX_LOOK.MENU,
  empty,
  note,
  steer,
  ref,
}: {
  id?: string | undefined;
  label: string;
  groups: readonly ComboboxGroup[];
  active: number;
  onActiveChange: (active: number) => void;
  onChoose: (index: number, option: ComboboxOption) => void;
  headed?: boolean | undefined;
  look?: ComboboxLook | undefined;
  empty?: string | undefined;
  note?: ReactNode;
  steer?: ComboboxField | undefined;
  ref?: Ref<HTMLDivElement> | undefined;
}): React.JSX.Element {
  const minted = useId();
  const listId = id ?? minted;
  const list = useRef<HTMLDivElement>(null);
  useImperativeHandle<HTMLDivElement | null, HTMLDivElement | null>(ref, () => list.current, []);
  const runsBox = useRef<HTMLDivElement>(null);
  const runs = useRef<RefObject<VirtualRowsHandle | null>[]>([]);

  const runOf = (group: number): RefObject<VirtualRowsHandle | null> => {
    const held = runs.current[group];

    if (held !== undefined) return held;
    const made: RefObject<VirtualRowsHandle | null> = { current: null };
    runs.current[group] = made;

    return made;
  };

  const options = groups.flatMap((group) => group.options);
  useAnnounce(ANNOUNCE.POLITE, options.length === 0 ? (empty ?? "") : "");
  const at = active >= 0 && active < options.length ? active : -1;

  const choose = (index: number) => {
    const option = options[index];

    if (option !== undefined) onChoose(index, option);
  };

  const pointed = useRef(false);
  useLayoutEffect(() => {
    if (pointed.current) {
      pointed.current = false;

      return;
    }

    const box = list.current;
    const row = at < 0 ? null : document.getElementById(comboboxOptionId(listId, at));

    if (box === null || at < 0) return;

    if (row === null) {
      bringIn(at);

      return;
    }

    const rowTop = offsetWithin(row, box);
    const group = row.getAttribute("aria-posinset") === "1" ? row.closest('[role="group"]') : null;

    const headTop =
      group instanceof HTMLElement && box.contains(group) ? offsetWithin(group, box) : rowTop;

    if (headTop < box.scrollTop) box.scrollTop = headTop;

    const bottom = rowTop + row.offsetHeight - box.clientHeight;

    if (bottom > box.scrollTop) box.scrollTop = bottom;
  });

  let offset = 0;

  const placed = groups.map((group) => {
    const start = offset;
    offset += group.options.length;

    return { group, start };
  });

  const bringIn = (index: number) => {
    const run = placed.findLastIndex(({ start }) => start <= index);
    const entry = placed[run];
    const option = entry?.group.options[index - entry.start];

    if (option !== undefined) runOf(run).current?.bringIn(option.id);
  };

  return (
    <div
      ref={list}
      id={listId}
      className={cn("ui-combobox-list", COMBOBOX_LIST, look === COMBOBOX_LOOK.TRAY && TRAY_LIST)}
      data-slot="combobox-list"
      role="listbox"
      aria-label={label}
      aria-multiselectable={
        groups.some(({ options }) => options.some(({ checked }) => checked !== undefined))
          ? true
          : undefined
      }
      aria-activedescendant={steer?.field["aria-activedescendant"]}
      tabIndex={steer === undefined ? undefined : -1}
      onKeyDown={steer?.onKeyDown}
      onMouseDown={(event) => event.preventDefault()}
    >
      <div ref={runsBox}>
        {placed.map(({ group, start }, run) => {
          const rows = (
            <VirtualRows
              key={start}
              scroller={list}
              shiftedBy={runsBox}
              keys={group.options.map((option) => option.id)}
              estimate={OPTION_ESTIMATE_PX}
              anchor={VIRTUAL_ROWS_ANCHOR.START}
              options
              handle={runOf(run)}
            >
              {(index, place) => {
                const option = group.options[index];

                return option === undefined ? null : (
                  <OptionRow
                    id={comboboxOptionId(listId, start + index)}
                    place={place}
                    look={look}
                    option={option}
                    active={start + index === at}
                    onActive={() => {
                      pointed.current = true;
                      onActiveChange(start + index);
                    }}
                    onChoose={() => choose(start + index)}
                  />
                );
              }}
            </VirtualRows>
          );

          if (group.label === undefined) return rows;

          return (
            // biome-ignore lint/a11y/useSemanticElements: a listbox's section is a group of options, which a <fieldset> of form controls is not.
            <div key={start} role="group" aria-label={group.label}>
              {headed ? (
                <Text
                  as={TEXT_ELEMENT.DIV}
                  variant={TEXT_VARIANT.GROUP}
                  className={cn("ui-combobox-heading", COMBOBOX_HEADING)}
                  aria-hidden="true"
                >
                  <ReplayWords masked={group.labelReplayMasked}>{group.label}</ReplayWords>
                </Text>
              ) : null}
              {rows}
            </div>
          );
        })}
      </div>
      {options.length === 0 && empty !== undefined ? (
        <p className={cn("ui-combobox-empty", COMBOBOX_EMPTY)}>{empty}</p>
      ) : null}
      {note === undefined || note === null ? null : (
        <div className={cn("ui-combobox-note", COMBOBOX_EMPTY, "flex-col gap-ui-4")}>{note}</div>
      )}
    </div>
  );
}

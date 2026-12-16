import { searchHit } from "@repo/features/search-score";
import { noMatchWords, TERM } from "@repo/features/words";
import { Command } from "cmdk";
import { Predicate } from "effect";
import { memo, type ReactNode, type Ref, useLayoutEffect, useRef, useState } from "react";
import { cn } from "../../cn.js";
import { SearchIcon } from "../../icons/lucide-glyphs.js";
import { ReplayWords } from "../../session-replay-marks.js";
import { COMBOBOX_HEADING } from "../../shadcn/combobox.js";
import { DialogContent, Dialog as ShadcnDialog } from "../../shadcn/dialog.js";
import {
  COMBOBOX_LIST_HEIGHT,
  ComboboxListBox,
  type ComboboxOption,
  ComboboxOptionItem,
} from "../combobox/combobox.js";
import { closesCard } from "../dialog/close-chord.js";
import { useHeldFocus } from "../dialog/held-focus.js";
import { NoteLine } from "../note-line/note-line.js";
import { TEXT_ELEMENT, TEXT_VARIANT, Text } from "../text/text.js";
import { TEXT_BUTTON_LINES, TEXT_BUTTON_TONE, TextButton } from "../text-button/text-button.js";
import { Tooltip } from "../tooltip/hint.js";

export const COMMAND_FILTER = {
  WORDS: "words",
  NONE: "none",
} as const;

type CommandFilter = (typeof COMMAND_FILTER)[keyof typeof COMMAND_FILTER];

export const COMMAND_PRESENTATION = {
  DIALOG: "dialog",
  PAGE: "page",
} as const;

type CommandPresentation = (typeof COMMAND_PRESENTATION)[keyof typeof COMMAND_PRESENTATION];

interface CommandGroupAct {
  readonly label: string;
  readonly heard?: string | undefined;
  readonly onPress: () => void;
}

export interface CommandItem extends ComboboxOption {
  readonly words: string;
  readonly keywords?: readonly string[] | undefined;
  readonly onSelect: () => void;
  readonly replayMasked?: boolean | undefined;
  readonly replayPrivate?: boolean | undefined;
}

export interface CommandGroup {
  readonly id: string;
  readonly label?: string | undefined;
  readonly items: readonly CommandItem[];
  readonly note?: ReactNode;
  readonly act?: CommandGroupAct | undefined;
  readonly labelPrivate?: boolean | undefined;
}

const ROOM =
  "grid-cols-[minmax(0,1fr)] items-start pt-dialog-command-top room-narrow:p-ui-12 room-narrow:pt-[max(var(--ui-space-12),env(safe-area-inset-top,0px))]";

const CARD =
  "w-dialog-command max-h-dialog-command-room gap-0 overflow-clip p-0 focus:outline-none room-narrow:w-full room-narrow:max-h-dialog-command-sheet";

const ROOT = "flex min-h-0 flex-1 flex-col outline-none";

const SEARCH =
  "flex h-touch flex-none items-center gap-icon-gap border-b border-border px-ui-16 text-muted-foreground [&_svg]:size-menu-glyph [&_svg]:flex-none";

const FIELD =
  "h-full min-w-0 flex-1 border-0 bg-transparent p-0 font-sans text-body text-foreground outline-none placeholder:text-muted-foreground";

const BAND = "min-w-0 flex-none border-b border-border px-ui-12 py-ui-8";

const FOOT =
  "flex min-w-0 flex-none items-center gap-ui-16 border-t border-border px-ui-16 py-ui-8 text-caption text-muted-foreground [@media(hover:none)_and_(pointer:coarse)]:hidden";

const PAGE_ROOM =
  "grid-cols-[minmax(0,1fr)] grid-rows-[minmax(0,1fr)] place-items-stretch bg-ground p-0 pt-[env(safe-area-inset-top,0px)] animate-none";

const PAGE_CARD =
  "h-full w-full max-h-none gap-0 overflow-clip rounded-none border-0 bg-ground p-0 shadow-none animate-none focus:outline-none";

const PAGE_SEARCH =
  "mx-ui-12 mb-ui-8 box-border flex h-control flex-none items-center gap-icon-gap rounded-control border border-border bg-muted pr-ui-2 pl-search-lead text-muted-foreground [&_svg]:size-control-icon [&_svg]:flex-none";

const PAGE_BAND = "min-w-0 flex-none px-ui-12 pb-ui-8";

const PAGE_FOOT = "min-w-0 flex-none";

const HEADING_WITH_ACT = "flex items-center justify-between gap-ui-8 pr-row-inset";

const NOTE = "px-row-inset pt-ui-4 pb-ui-8 text-caption text-muted-foreground";

const HEADING = cn("block", COMBOBOX_HEADING);

function matching(groups: readonly CommandGroup[], typed: string): readonly CommandGroup[] {
  if (typed === "") return groups;

  return groups.map((group) => ({
    ...group,
    items: group.items
      .map((item) => ({
        item,
        score: searchHit({ label: item.words, keywords: item.keywords }, typed)?.score ?? 0,
      }))
      .filter((scored) => scored.score > 0)
      .sort((first, second) => second.score - first.score)
      .map((scored) => scored.item),
  }));
}

const CommandRow = memo(function CommandRow({
  item,
  unmasked,
}: {
  item: CommandItem;
  unmasked: boolean;
}): React.JSX.Element {
  const marked = (words: ReactNode) =>
    words === undefined ? undefined : (
      <ReplayWords unmasked={unmasked} masked={item.replayMasked} privately={item.replayPrivate}>
        {words}
      </ReplayWords>
    );

  const option =
    unmasked || item.replayMasked === true || item.replayPrivate === true
      ? {
          ...item,
          label: marked(item.label),
          detail: marked(item.detail),
          detailWords: Predicate.isString(item.detail) ? item.detail : undefined,
          hint: marked(item.hint),
        }
      : item;

  const row = (
    <Command.Item
      asChild
      value={item.id}
      {...(item.keywords === undefined ? {} : { keywords: [...item.keywords] })}
      disabled={item.disabled === true}
      onSelect={item.onSelect}
      onMouseDown={(event) => event.preventDefault()}
    >
      <ComboboxOptionItem option={option} />
    </Command.Item>
  );

  if (item.card === undefined) return row;

  return (
    <Tooltip label={item.words} card={item.card} cardBeside>
      {row}
    </Tooltip>
  );
});

function OwnKeys({ children }: { children: ReactNode }): React.JSX.Element {
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: it takes no key itself; it keeps a focused control's Return and Space from reaching the list's root, which would choose a row instead.
    <span
      className="contents"
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") event.stopPropagation();
      }}
    >
      {children}
    </span>
  );
}

function GroupHeading({
  label,
  act,
  replayUnmasked,
  labelPrivate,
}: {
  label: string;
  act: CommandGroupAct | undefined;
  replayUnmasked: boolean;
  labelPrivate: boolean;
}): React.JSX.Element {
  const words = (
    <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.GROUP} className={HEADING}>
      <ReplayWords unmasked={replayUnmasked} privately={labelPrivate}>
        {label}
      </ReplayWords>
    </Text>
  );

  if (act === undefined) return words;

  return (
    <span className={HEADING_WITH_ACT}>
      {words}
      <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.GROUP}>
        <OwnKeys>
          <ReplayWords unmasked={replayUnmasked}>
            <TextButton
              tone={TEXT_BUTTON_TONE.ACCENT}
              lines={TEXT_BUTTON_LINES.WHOLE}
              aria-label={act.heard}
              keepFocus
              onClick={act.onPress}
            >
              {act.label}
            </TextButton>
          </ReplayWords>
        </OwnKeys>
      </Text>
    </span>
  );
}

export function raiseKeyboard(): void {
  const standIn = document.createElement("input");
  standIn.className = "ui-visually-hidden";
  standIn.style.fontSize = "16px";
  standIn.setAttribute("aria-hidden", "true");
  standIn.tabIndex = -1;
  standIn.addEventListener("blur", () => standIn.remove(), { once: true });
  document.body.append(standIn);
  standIn.focus({ preventScroll: true });
}

export interface CommandDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  label: string;
  placeholder: string;
  groups: readonly CommandGroup[];
  filter?: CommandFilter | undefined;
  query?: string | undefined;
  onQueryChange?: ((query: string) => void) | undefined;
  selected?: string | undefined;
  onSelectedChange?: ((id: string) => void) | undefined;
  empty?: string | undefined;
  loading?: string | undefined;
  band?: ReactNode;
  foot?: ReactNode;
  presentation?: CommandPresentation | undefined;
  head?: ReactNode;
  inputRef?: Ref<HTMLInputElement> | undefined;
  onKeyDown?: ((event: React.KeyboardEvent<HTMLDivElement>) => void) | undefined;
  replayUnmasked?: boolean | undefined;
  keepMounted?: boolean | undefined;
}

export function CommandDialog({
  open,
  onOpenChange,
  label,
  placeholder,
  groups,
  filter = COMMAND_FILTER.WORDS,
  query,
  onQueryChange,
  selected,
  onSelectedChange,
  empty = noMatchWords(TERM.RESULT),
  loading,
  band,
  foot,
  presentation = COMMAND_PRESENTATION.DIALOG,
  head,
  inputRef,
  onKeyDown,
  keepMounted = false,
  replayUnmasked = false,
}: CommandDialogProps): React.JSX.Element {
  const page = presentation === COMMAND_PRESENTATION.PAGE;
  const field = useRef<HTMLInputElement | null>(null);
  const [drawn, setDrawn] = useState(false);
  useHeldFocus(field, open && drawn);
  const invoker = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (open) {
      invoker.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;

      return;
    }

    if (invoker.current?.isConnected) invoker.current.focus({ preventScroll: true });
    invoker.current = null;
  }, [open]);
  const [ownQuery, setOwnQuery] = useState("");
  const [wasOpen, setWasOpen] = useState(open);

  if (open !== wasOpen) {
    setWasOpen(open);

    if (open) setOwnQuery("");
  }

  const words = query ?? ownQuery;

  const changeQuery = (next: string) => {
    setOwnQuery(next);
    onQueryChange?.(next);
  };

  const shown = filter === COMMAND_FILTER.WORDS ? matching(groups, words.trim()) : groups;
  const standing = shown.filter((group) => group.items.length > 0 || group.note !== undefined);
  const rows = groups.reduce((count, group) => count + group.items.length, 0);

  return (
    <ShadcnDialog
      open={open}
      modal="trap-focus"
      onOpenChange={(next) => {
        if (next !== open) onOpenChange(next);
      }}
    >
      <DialogContent
        ref={(node: HTMLDivElement | null) => setDrawn(node !== null)}
        keepMounted={keepMounted}
        className={page ? PAGE_CARD : CARD}
        aria-label={label}
        initialFocus={field}
        finalFocus={false}
        onKeyDown={(event) => {
          event.stopPropagation();

          if (!closesCard(event)) return;
          event.preventDefault();
          onOpenChange(false);
        }}
        viewport={{
          className: page ? PAGE_ROOM : ROOM,
          onClick: (event) => event.stopPropagation(),
        }}
      >
        <Command
          label={label}
          className={ROOT}
          shouldFilter={false}
          {...(selected === undefined ? {} : { value: selected })}
          {...(onSelectedChange === undefined ? {} : { onValueChange: onSelectedChange })}
          loop
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return;
            onKeyDown?.(event);
          }}
        >
          {page && head !== undefined ? (
            <div className="flex-none">
              <OwnKeys>{head}</OwnKeys>
            </div>
          ) : null}
          <div className={page ? PAGE_SEARCH : SEARCH}>
            <SearchIcon />
            <Command.Input
              ref={(node) => {
                field.current = node;

                if (Predicate.isFunction(inputRef)) inputRef(node);
                else if (inputRef !== undefined && inputRef !== null) inputRef.current = node;
              }}
              className={FIELD}
              placeholder={placeholder}
              autoCorrect="off"
              autoCapitalize="off"
              enterKeyHint="search"
              spellCheck={false}
              value={words}
              onValueChange={changeQuery}
            />
          </div>
          {band === undefined ? null : <div className={page ? PAGE_BAND : BAND}>{band}</div>}
          <Command.List asChild label={label}>
            <ComboboxListBox height={COMBOBOX_LIST_HEIGHT.FILL}>
              {loading !== undefined && rows === 0 ? (
                <NoteLine status>
                  <ReplayWords unmasked={replayUnmasked}>{loading}</ReplayWords>
                </NoteLine>
              ) : standing.length === 0 ? (
                <NoteLine>
                  <ReplayWords unmasked={replayUnmasked}>{empty}</ReplayWords>
                </NoteLine>
              ) : null}
              {standing.map((group) => (
                <Command.Group
                  key={group.id}
                  heading={
                    group.label === undefined ? undefined : (
                      <GroupHeading
                        label={group.label}
                        act={group.act}
                        replayUnmasked={replayUnmasked}
                        labelPrivate={group.labelPrivate === true}
                      />
                    )
                  }
                >
                  {group.items.map((item) => (
                    <CommandRow key={item.id} item={item} unmasked={replayUnmasked} />
                  ))}
                  {group.note === undefined ? null : <div className={NOTE}>{group.note}</div>}
                </Command.Group>
              ))}
            </ComboboxListBox>
          </Command.List>
          {foot === undefined ? null : (
            <div className={page ? PAGE_FOOT : FOOT}>{page ? <OwnKeys>{foot}</OwnKeys> : foot}</div>
          )}
        </Command>
      </DialogContent>
    </ShadcnDialog>
  );
}

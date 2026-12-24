import type { ReactNode } from "react";
import { CloseIcon, MarkDoneIcon, PlusIcon } from "../../icons/lucide-glyphs.js";
import { ANNOUNCE, useAnnounce } from "../announcer/announcer.js";
import { BUTTON_SIZE, BUTTON_VARIANT, Button, IconButton } from "../button/button.js";
import {
  CARD_CORNER,
  CARD_HOVER,
  CARD_LOOK,
  CARD_PADDING,
  CARD_SHADOW,
  Card,
} from "../card/card.js";
import { CARD_PRESS_CORNER, CardPress } from "../card-press/card-press.js";
import { GROUP_HEADING, GroupHeader } from "../group-header/group-header.js";
import { PAGER_AXIS, PAGER_COUNT, Pager } from "../pager/pager.js";
import { TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";

export const SUGGESTION_CARD_COLUMNS = {
  FILL: "fill",
  THREE: "three",
} as const;

export type SuggestionCardColumns =
  (typeof SUGGESTION_CARD_COLUMNS)[keyof typeof SUGGESTION_CARD_COLUMNS];

const COLUMNS_CLASS = {
  [SUGGESTION_CARD_COLUMNS.FILL]: "grid-cols-suggestion-cards",
  [SUGGESTION_CARD_COLUMNS.THREE]: "grid-cols-suggestion-cards-three room-narrow:grid-cols-2",
} as const satisfies Record<SuggestionCardColumns, string>;

export function SuggestionCardGrid({
  columns = SUGGESTION_CARD_COLUMNS.FILL,
  children,
}: {
  columns?: SuggestionCardColumns | undefined;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <div className={`ui-suggestion-cards grid ${COLUMNS_CLASS[columns]} gap-block-gap`}>
      {children}
    </div>
  );
}

export function SuggestionCards({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <section className="ui-suggestions flex w-full flex-col" aria-label={title}>
      <GroupHeader heading={GROUP_HEADING.H2} label={title}>
        <SuggestionCardGrid>{children}</SuggestionCardGrid>
      </GroupHeader>
    </section>
  );
}

export interface SuggestionNeeds {
  readonly mark: ReactNode;
  readonly words: string;
}

export interface SuggestionAlternatives {
  readonly at: number;
  readonly total: number;
  readonly onStep: (at: number) => void;
}

export interface SuggestionAccept {
  readonly label: string;
  readonly busyLabel?: string | undefined;
  readonly busy?: boolean | undefined;
  readonly onAccept: () => void;
}

export interface SuggestionAccepted {
  readonly words: string;
  readonly onUndo: () => void;
}

const WORDS = {
  PREVIOUS: "Previous suggestion",
  NEXT: "Next suggestion",
  DISMISS: "Dismiss",
  UNDO: "Undo",
} as const;

function SuggestionPager({ at, total, onStep }: SuggestionAlternatives): React.JSX.Element {
  return (
    <Pager
      axis={PAGER_AXIS.HORIZONTAL}
      count={PAGER_COUNT.BETWEEN}
      place={{ at, total }}
      previous={{ label: WORDS.PREVIOUS, onStep: () => onStep(at === 1 ? total : at - 1) }}
      next={{ label: WORDS.NEXT, onStep: () => onStep(at === total ? 1 : at + 1) }}
    />
  );
}

function SuggestionNeed({
  needs,
  disabled,
  onPress,
}: {
  needs: SuggestionNeeds;
  disabled: boolean;
  onPress: () => void;
}): React.JSX.Element {
  if (!disabled) {
    return (
      <TrayButton raised>
        <Button variant={BUTTON_VARIANT.OUTLINE} icon={needs.mark} onClick={onPress}>
          {needs.words}
        </Button>
      </TrayButton>
    );
  }

  return (
    <span className="ui-suggestion-card-needs flex min-w-0 items-center gap-icon-gap px-ui-8">
      <span
        className="flex size-ui-16 flex-none items-center justify-center [&_svg]:size-ui-16"
        aria-hidden="true"
      >
        {needs.mark}
      </span>
      <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED} as={TEXT_ELEMENT.SPAN}>
        {needs.words}
      </Text>
    </span>
  );
}

function TrayButton({
  raised,
  children,
}: {
  raised: boolean;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <span
      className={`flex flex-none rounded-control shadow-card-soft ${raised ? "bg-tray-card" : ""}`}
    >
      {children}
    </span>
  );
}

function SuggestionActs({
  name,
  disabled,
  accept,
  accepted,
}: {
  name: string;
  disabled: boolean;
  accept: SuggestionAccept | undefined;
  accepted: SuggestionAccepted | undefined;
}): React.JSX.Element | null {
  const act =
    accepted === undefined
      ? accept && {
          label: accept.label,
          busy: accept.busy === true,
          busyLabel: accept.busyLabel ?? accept.label,
          onPress: accept.onAccept,
        }
      : {
          label: WORDS.UNDO,
          busy: false,
          busyLabel: WORDS.UNDO,
          onPress: accepted.onUndo,
        };

  if (act === undefined) return null;

  return (
    <span className="ml-auto flex min-w-0 items-center gap-item-gap">
      {accepted === undefined ? null : (
        <span className="flex min-w-0 animate-swap-in items-center gap-item-gap pr-ui-4 text-tag font-tag text-complete [&_svg]:size-ui-16">
          <MarkDoneIcon />
          {accepted.words}
        </span>
      )}
      <TrayButton key="act" raised={accepted !== undefined}>
        <Button
          variant={accepted === undefined ? BUTTON_VARIANT.INK : BUTTON_VARIANT.OUTLINE}
          disabled={disabled && accepted === undefined}
          busy={act.busy}
          busyLabel={act.busyLabel}
          aria-description={name}
          onClick={act.onPress}
        >
          {act.label}
        </Button>
      </TrayButton>
    </span>
  );
}

export function SuggestionCard({
  glyph,
  name,
  detail,
  needs,
  disabled = false,
  alternatives,
  accept,
  accepted,
  onDismiss,
  onPress,
}: {
  glyph: ReactNode;
  name: string;
  detail: string;
  needs?: SuggestionNeeds | undefined;
  disabled?: boolean | undefined;
  alternatives?: SuggestionAlternatives | undefined;
  accept?: SuggestionAccept | undefined;
  accepted?: SuggestionAccepted | undefined;
  onDismiss?: (() => void) | undefined;
  onPress: () => void;
}): React.JSX.Element {
  useAnnounce(ANNOUNCE.POLITE, accepted === undefined ? "" : `${name}: ${accepted.words}`);
  const pages = alternatives !== undefined && alternatives.total > 1 ? alternatives : undefined;
  const acts = accept !== undefined || accepted !== undefined;
  const dismiss = accepted === undefined ? onDismiss : undefined;
  const still = disabled || accepted !== undefined || accept?.busy === true;
  const bare = needs === undefined && !acts && onDismiss === undefined;

  return (
    <div
      className="ui-suggestion-card flex min-w-0 flex-col rounded-tray bg-tray p-card-thin"
      data-disabled={disabled ? "true" : undefined}
    >
      <Card
        look={CARD_LOOK.TRAY}
        corner={CARD_CORNER.TRAY}
        padding={CARD_PADDING.NONE}
        shadow={CARD_SHADOW.SOFT}
        hover={still ? CARD_HOVER.NONE : CARD_HOVER.WASH}
        className="flex min-w-0 flex-1 flex-col px-ui-16 pt-ui-6 pb-ui-16"
      >
        <CardPress corner={CARD_PRESS_CORNER.TRAY} disabled={still} onPress={() => onPress()}>
          <span className={`flex flex-col ${disabled ? "opacity-disabled" : ""}`}>
            <span className="flex min-h-ui-40 items-center gap-icon-gap py-ui-4">
              <span
                className="ui-suggestion-card-glyph flex flex-none items-center justify-center text-accent-ink [&_svg]:size-ui-16"
                aria-hidden="true"
              >
                {glyph}
              </span>
              <Text variant={TEXT_VARIANT.LABEL} as={TEXT_ELEMENT.SPAN} className="min-w-0 flex-1">
                {name}
              </Text>
              {bare ? (
                <span
                  className="flex flex-none text-muted-foreground [&_svg]:size-ui-16"
                  aria-hidden="true"
                >
                  <PlusIcon />
                </span>
              ) : null}
              {dismiss === undefined ? null : <span className="size-6 flex-none" />}
            </span>
            <Text
              key={name}
              variant={TEXT_VARIANT.BODY}
              as={TEXT_ELEMENT.SPAN}
              className="animate-swap-in text-tray-words"
            >
              {detail}
            </Text>
          </span>
        </CardPress>
        {dismiss === undefined ? null : (
          <span className="absolute top-ui-6 right-ui-12 z-1 flex h-ui-40 items-center">
            <IconButton
              icon={<CloseIcon />}
              label={`${WORDS.DISMISS} ${name}`}
              size={BUTTON_SIZE.COMPACT}
              disabled={accept?.busy === true}
              onClick={dismiss}
            />
          </span>
        )}
      </Card>
      {pages !== undefined || needs !== undefined || acts ? (
        <div className="ui-suggestion-card-bar flex min-h-tray-foot flex-wrap items-center gap-ui-8 px-ui-8 pt-ui-8 pb-ui-2">
          {pages === undefined ? null : <SuggestionPager {...pages} />}
          {needs === undefined ? null : (
            <span className="ml-auto flex min-w-0">
              <SuggestionNeed needs={needs} disabled={disabled} onPress={onPress} />
            </span>
          )}
          <SuggestionActs name={name} disabled={disabled} accept={accept} accepted={accepted} />
        </div>
      ) : null}
    </div>
  );
}

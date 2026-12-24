import type { ReactNode } from "react";
import { CloseIcon, ForwardIcon, MarkDoneIcon, PlusIcon } from "../../icons/lucide-glyphs.js";
import { ANNOUNCE, useAnnounce } from "../announcer/announcer.js";
import { BUTTON_SIZE, BUTTON_VARIANT, Button, IconButton } from "../button/button.js";
import { CARD_CORNER, CARD_HOVER, CARD_PADDING, Card } from "../card/card.js";
import { CardPress } from "../card-press/card-press.js";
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
  readonly busy?: boolean | undefined;
  readonly onUndo: () => void;
}

const WORDS = {
  PREVIOUS: "Previous suggestion",
  NEXT: "Next suggestion",
  DISMISS: "Dismiss",
  UNDO: "Undo",
  UNDOING: "Undoing",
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

function SuggestionActs({
  name,
  disabled,
  accept,
  accepted,
  onDismiss,
}: {
  name: string;
  disabled: boolean;
  accept: SuggestionAccept | undefined;
  accepted: SuggestionAccepted | undefined;
  onDismiss: (() => void) | undefined;
}): React.JSX.Element {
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
          busy: accepted.busy === true,
          busyLabel: WORDS.UNDOING,
          onPress: accepted.onUndo,
        };

  return (
    <span className="ml-auto flex flex-none items-center gap-item-gap">
      {accepted !== undefined ? (
        <span className="flex items-center gap-tight-gap text-muted-foreground [&_svg]:size-ui-16">
          <MarkDoneIcon />
          <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED} as={TEXT_ELEMENT.SPAN}>
            {accepted.words}
          </Text>
        </span>
      ) : onDismiss === undefined ? null : (
        <IconButton
          icon={<CloseIcon />}
          label={`${WORDS.DISMISS} ${name}`}
          size={BUTTON_SIZE.COMPACT}
          disabled={accept?.busy === true}
          onClick={onDismiss}
        />
      )}
      {act === undefined ? null : (
        <Button
          variant={BUTTON_VARIANT.OUTLINE}
          size={BUTTON_SIZE.COMPACT}
          disabled={disabled && accepted === undefined}
          busy={act.busy}
          busyLabel={act.busyLabel}
          aria-description={name}
          onClick={act.onPress}
        >
          {act.label}
        </Button>
      )}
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
  const acts = accept !== undefined || accepted !== undefined || onDismiss !== undefined;
  const barred = pages !== undefined || acts;
  const still = disabled || accepted !== undefined || accept?.busy === true;

  return (
    <Card
      corner={CARD_CORNER.CONTROL}
      padding={CARD_PADDING.COMPACT}
      hover={still ? CARD_HOVER.NONE : CARD_HOVER.WASH}
      className={`ui-suggestion-card relative flex min-w-0 flex-col ${barred ? "gap-block-gap" : "data-[disabled=true]:opacity-disabled"}`}
      data-disabled={disabled ? "true" : undefined}
    >
      <CardPress disabled={still} onPress={() => onPress()}>
        <span
          className={`flex h-full flex-col gap-item-gap ${barred && disabled ? "opacity-disabled" : ""}`}
        >
          <span className="mb-item-gap flex items-start justify-between" aria-hidden="true">
            <span className="ui-suggestion-card-glyph flex size-ui-32 items-center justify-center rounded-control border border-border bg-muted text-muted-foreground [&_svg]:size-ui-16">
              {glyph}
            </span>
            {needs === undefined && !acts ? (
              <span className="flex size-ui-16 flex-none items-center justify-center text-muted-foreground [&_svg]:size-ui-16">
                <PlusIcon />
              </span>
            ) : null}
          </span>
          <Text variant={TEXT_VARIANT.LABEL} as={TEXT_ELEMENT.SPAN}>
            {name}
          </Text>
          <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED} as={TEXT_ELEMENT.SPAN}>
            {detail}
          </Text>
          {needs === undefined ? null : (
            <span className="ui-suggestion-card-needs mt-auto flex items-center gap-item-gap border-t border-border pt-control-gap">
              <span
                className="flex size-ui-16 flex-none items-center justify-center [&_svg]:size-ui-16"
                aria-hidden="true"
              >
                {needs.mark}
              </span>
              <span className="min-w-0 flex-1">
                <Text variant={TEXT_VARIANT.CAPTION} as={TEXT_ELEMENT.SPAN}>
                  {needs.words}
                </Text>
              </span>
              {disabled ? null : (
                <span
                  className="flex size-ui-16 flex-none items-center justify-center text-muted-foreground [&_svg]:size-ui-16"
                  aria-hidden="true"
                >
                  <ForwardIcon />
                </span>
              )}
            </span>
          )}
        </span>
      </CardPress>
      {barred ? (
        <div className="ui-suggestion-card-bar relative z-1 mt-auto flex items-center gap-item-gap">
          {pages === undefined ? null : <SuggestionPager {...pages} />}
          {acts ? (
            <SuggestionActs
              name={name}
              disabled={disabled}
              accept={accept}
              accepted={accepted}
              onDismiss={onDismiss}
            />
          ) : null}
        </div>
      ) : null}
    </Card>
  );
}

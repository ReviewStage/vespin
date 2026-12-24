import type { ReactNode } from "react";
import { ForwardIcon, PlusIcon } from "../../icons/lucide-glyphs.js";
import { CARD_HOVER, CARD_LOOK, CARD_PADDING, Card } from "../card/card.js";
import { CARD_PRESS_CORNER, CardPress } from "../card-press/card-press.js";
import { GROUP_HEADING, GroupHeader } from "../group-header/group-header.js";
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

export function SuggestionCard({
  glyph,
  name,
  detail,
  needs,
  disabled = false,
  onPress,
}: {
  glyph: ReactNode;
  name: string;
  detail: string;
  needs?: SuggestionNeeds | undefined;
  disabled?: boolean | undefined;
  onPress: () => void;
}): React.JSX.Element {
  return (
    <Card
      look={CARD_LOOK.TRAY}
      padding={CARD_PADDING.COMPACT}
      hover={disabled ? CARD_HOVER.NONE : CARD_HOVER.LIFT}
      className="ui-suggestion-card data-[disabled=true]:opacity-disabled"
      data-disabled={disabled ? "true" : undefined}
    >
      <CardPress corner={CARD_PRESS_CORNER.TRAY} disabled={disabled} onPress={() => onPress()}>
        <span className="flex h-full flex-col gap-item-gap">
          <span className="mb-item-gap flex items-start justify-between" aria-hidden="true">
            <span className="ui-suggestion-card-glyph flex size-ui-32 items-center justify-center rounded-control border border-border bg-muted text-muted-foreground [&_svg]:size-ui-16">
              {glyph}
            </span>
            {needs === undefined ? (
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
    </Card>
  );
}

import type { ReactNode } from "react";
import { ICON_SIZE } from "../../icons/icon-size.js";
import { StepDoneIcon, StepOpenIcon } from "../../icons/step-glyphs.js";
import { useChanged } from "../../use-changed.js";
import { CARD_ELEMENT, CARD_PADDING, Card } from "../card/card.js";
import { arrivalProps, GLYPH_ARRIVAL, GLYPH_INK, GlyphSlot } from "../glyph-slot/glyph-slot.js";
import { List, ListRow } from "../list-row/list-row.js";
import { RollingNumber } from "../rolling-number/rolling-number.js";
import { TEXT_ELEMENT, TEXT_TONE, TEXT_VARIANT, Text } from "../text/text.js";
import { VisuallyHidden } from "../visually-hidden/visually-hidden.js";
import { StruckWords } from "./struck-words.js";

function StepBar({
  label,
  done,
  total,
}: {
  label: string;
  done: number;
  total: number;
}): React.JSX.Element {
  const moved = useChanged(done);

  return (
    <div
      className="ui-step-bar relative mx-ui-6 mt-ui-16 mb-ui-12 h-ui-8 overflow-hidden rounded-full bg-secondary"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={done}
      aria-valuetext={`${done} of ${total} done`}
    >
      <span
        className="ui-step-bar-fill absolute inset-0 overflow-hidden rounded-full bg-primary"
        style={{ transform: `scaleX(${done / total})` }}
      >
        <span
          key={done}
          className="ui-step-bar-shine absolute inset-0"
          {...arrivalProps(moved ? GLYPH_ARRIVAL.CHECK : undefined)}
        />
      </span>
    </div>
  );
}

export function StepChecklist({
  title,
  done,
  total,
  children,
}: {
  title: string;
  done: number;
  total: number;
  children: ReactNode;
}): React.JSX.Element {
  return (
    <Card
      as={CARD_ELEMENT.SECTION}
      padding={CARD_PADDING.NONE}
      className="ui-step-checklist px-ui-16 pt-ui-20 pb-ui-12"
      aria-label={title}
    >
      <div className="flex items-baseline justify-between gap-ui-12 px-ui-6">
        <Text variant={TEXT_VARIANT.SECTION} className="min-w-0 font-ui-medium">
          {title}
        </Text>
        <Text
          as={TEXT_ELEMENT.SPAN}
          variant={TEXT_VARIANT.LABEL}
          tone={TEXT_TONE.SOFT}
          className="inline-flex flex-none font-ui-regular tabular-nums"
          aria-hidden="true"
        >
          <RollingNumber value={done} />/{total}
        </Text>
      </div>
      <StepBar label={title} done={done} total={total} />
      <List label={title}>{children}</List>
    </Card>
  );
}

export function StepRow({
  title,
  icon,
  done = false,
  arrived = false,
  description,
  descriptionWraps = false,
  onPress,
}: {
  title: string;
  icon: ReactNode;
  done?: boolean | undefined;
  arrived?: boolean | undefined;
  description?: ReactNode;
  descriptionWraps?: boolean | undefined;
  onPress?: (() => void) | undefined;
}): React.JSX.Element {
  return (
    <ListRow
      leading={
        <GlyphSlot
          size={ICON_SIZE.LARGE}
          ink={done ? GLYPH_INK.TEXT : GLYPH_INK.SOFT}
          arrival={done && arrived ? GLYPH_ARRIVAL.CHECK : undefined}
        >
          {done ? <StepDoneIcon /> : <StepOpenIcon />}
        </GlyphSlot>
      }
      title={
        <>
          {done ? <VisuallyHidden>Done: </VisuallyHidden> : null}
          <StruckWords struck={done} arrived={arrived}>
            {title}
          </StruckWords>
        </>
      }
      description={description}
      descriptionWraps={descriptionWraps}
      meta={
        <span className={`ui-step-row-icon flex${done ? " opacity-45" : ""}`} aria-hidden="true">
          <GlyphSlot ink={GLYPH_INK.TEXT}>{icon}</GlyphSlot>
        </span>
      }
      onPress={onPress}
    />
  );
}

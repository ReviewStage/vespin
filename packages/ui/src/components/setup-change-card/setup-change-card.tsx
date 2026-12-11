import type { CodeRow } from "@repo/features/code-fence";
import type { ReactNode } from "react";
import { GLYPH } from "../../icons/icons.js";
import { BUTTON_SIZE, BUTTON_VARIANT, Button } from "../button/button.js";
import { CHIP_LOOK, CHIP_SIZE, ChipName, StaticChip } from "../chip/chip.js";
import { CODE_CARD_TITLE, CodeCard } from "../code-card/code-card.js";
import { RepositoryName } from "../repository/repository.js";
import { TEXT_ELEMENT, TEXT_TONE, Text } from "../text/text.js";
import { TEXT_VARIANT } from "../text/text-role.js";

export const SETUP_CHANGE_CARD_WORDS = {
  SETTINGS: "Open in Settings › Cloud environment",
} as const;

const SETUP_CHANGE_STATE = {
  SAVED: "saved",
  REFUSED: "refused",
} as const;

const TITLE_CLASS = "ui-setup-change-card-title flex min-w-0 items-center gap-icon-gap";

const REFUSAL_CLASS = "ui-setup-change-card-refusal flex min-w-0 items-center gap-icon-gap";

export function SetupChangeChip({
  glyph,
  children,
}: {
  glyph: ReactNode;
  children: string;
}): React.JSX.Element {
  return (
    <StaticChip look={CHIP_LOOK.PILL} size={CHIP_SIZE.COMPACT}>
      {glyph}
      <ChipName>{children}</ChipName>
    </StaticChip>
  );
}

export function SetupRepositoryChip({
  repository,
  pictures,
}: {
  repository: string;
  pictures: boolean;
}): React.JSX.Element {
  return (
    <StaticChip look={CHIP_LOOK.PILL} size={CHIP_SIZE.COMPACT}>
      <RepositoryName repository={repository} pictures={pictures} />
    </StaticChip>
  );
}

export function SetupChangeCard({
  glyph,
  title,
  chip,
  code,
  rows,
  copied,
  refusal,
  onSettings,
  copy,
}: {
  glyph: ReactNode;
  title: string;
  chip?: ReactNode;
  code: string;
  rows: readonly CodeRow[];
  copied: string | undefined;
  refusal?: string | undefined;
  onSettings: () => void;
  copy: (text: string) => Promise<void>;
}): React.JSX.Element {
  return (
    <CodeCard
      glyph={glyph}
      titleIs={CODE_CARD_TITLE.WORDS}
      title={
        <span className={TITLE_CLASS}>
          {title}
          {chip}
        </span>
      }
      label={title}
      code={code}
      rows={rows}
      copied={copied}
      copyable={copied !== undefined}
      data={{
        "data-setup-change":
          refusal === undefined ? SETUP_CHANGE_STATE.SAVED : SETUP_CHANGE_STATE.REFUSED,
      }}
      foot={
        <>
          {refusal === undefined ? (
            <span />
          ) : (
            <Text
              as={TEXT_ELEMENT.SPAN}
              variant={TEXT_VARIANT.CAPTION}
              tone={TEXT_TONE.DANGER}
              className={REFUSAL_CLASS}
            >
              <GLYPH.FAILED aria-hidden="true" />
              {refusal}
            </Text>
          )}
          <Button
            variant={BUTTON_VARIANT.QUIET}
            size={BUTTON_SIZE.COMPACT}
            icon={<GLYPH.SETTINGS />}
            onClick={onSettings}
          >
            {SETUP_CHANGE_CARD_WORDS.SETTINGS}
          </Button>
        </>
      }
      copy={copy}
    />
  );
}

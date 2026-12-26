import type { ReactNode } from "react";
import { GLYPH } from "../../icons/icons.js";
import { ReplayPrivate } from "../../session-replay-marks.js";
import { AVATAR_SIZE } from "../avatar/avatar.js";
import { BUTTON_SIZE, BUTTON_VARIANT, Button } from "../button/button.js";
import { CHIP_LOOK, CHIP_SIZE, ChipName, StaticChip } from "../chip/chip.js";
import {
  CodeBlockActions,
  CodeBlockContainer,
  CodeBlockCopyButton,
  CodeBlockFooter,
  CodeBlockGlyph,
  CodeBlockHeader,
  CodeBlockTitle,
} from "../code-block/code-block.js";
import { OneLine } from "../one-line/one-line.js";
import {
  RepositoryCard,
  RepositoryPicture,
  type RepositoryPictures,
} from "../repository/repository.js";
import { TEXT_ELEMENT, TEXT_TONE, Text } from "../text/text.js";
import { TEXT_VARIANT } from "../text/text-role.js";
import { Tooltip } from "../tooltip/hint.js";

export const SETUP_CHANGE_CARD_WORDS = {
  SETTINGS: "Open in Settings › Cloud environment",
} as const;

const SETUP_CHANGE_STATE = {
  SAVED: "saved",
  REFUSED: "refused",
} as const;

const TITLE_CLASS =
  "ui-setup-change-card-title flex min-w-0 items-center gap-icon-gap font-label text-foreground";

const REFUSAL_CLASS = "ui-setup-change-card-refusal flex min-w-0 items-center gap-icon-gap";

export interface SetupChangeRefusal {
  readonly line: string;
  readonly reason: string;
}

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
      <ChipName>
        <ReplayPrivate>{children}</ReplayPrivate>
      </ChipName>
    </StaticChip>
  );
}

export function SetupRepositoryChip({
  repository,
  pictures,
}: {
  repository: string;
  pictures: RepositoryPictures;
}): React.JSX.Element {
  return (
    <Tooltip
      label={repository}
      card={<RepositoryCard repository={repository} pictures={pictures} />}
    >
      <StaticChip look={CHIP_LOOK.PILL} size={CHIP_SIZE.COMPACT}>
        <RepositoryPicture repository={repository} pictures={pictures} size={AVATAR_SIZE.GLYPH} />
        <ChipName>
          <ReplayPrivate>{repository}</ReplayPrivate>
        </ChipName>
      </StaticChip>
    </Tooltip>
  );
}

function RefusalLine({ refusal }: { refusal: SetupChangeRefusal }): React.JSX.Element {
  return (
    <Tooltip label={refusal.reason === refusal.line ? undefined : refusal.reason}>
      <Text
        as={TEXT_ELEMENT.SPAN}
        variant={TEXT_VARIANT.CAPTION}
        tone={TEXT_TONE.DANGER}
        className={REFUSAL_CLASS}
      >
        <GLYPH.FAILED aria-hidden="true" />
        <OneLine>{refusal.line}</OneLine>
      </Text>
    </Tooltip>
  );
}

export function SetupChangeCard({
  glyph,
  title,
  chip,
  body,
  copied,
  refusal,
  onSettings,
  copy,
}: {
  glyph: ReactNode;
  title: string;
  chip?: ReactNode;
  body: ReactNode;
  copied: string | undefined;
  refusal?: SetupChangeRefusal | undefined;
  onSettings: () => void;
  copy: (text: string) => Promise<void>;
}): React.JSX.Element {
  return (
    <CodeBlockContainer
      label={title}
      data={{
        "data-setup-change":
          refusal === undefined ? SETUP_CHANGE_STATE.SAVED : SETUP_CHANGE_STATE.REFUSED,
      }}
    >
      <CodeBlockHeader>
        <CodeBlockTitle>
          <CodeBlockGlyph>{glyph}</CodeBlockGlyph>
          <span className={TITLE_CLASS}>
            {title}
            {chip}
          </span>
        </CodeBlockTitle>
        <CodeBlockActions>
          {copied === undefined ? null : <CodeBlockCopyButton text={copied} copy={copy} />}
        </CodeBlockActions>
      </CodeBlockHeader>
      {body}
      <CodeBlockFooter>
        {refusal === undefined ? <span /> : <RefusalLine refusal={refusal} />}
        <Button
          variant={BUTTON_VARIANT.QUIET}
          size={BUTTON_SIZE.COMPACT}
          icon={<GLYPH.SETTINGS />}
          onClick={onSettings}
        >
          {SETUP_CHANGE_CARD_WORDS.SETTINGS}
        </Button>
      </CodeBlockFooter>
    </CodeBlockContainer>
  );
}

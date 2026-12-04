import { skillWord } from "@repo/features/skill-word";
import {
  COMMAND_WORDS,
  type CommandReach,
  runsCommand,
  SLASH_COMMAND,
  type SlashCommand,
} from "@repo/features/slash-command";
import {
  type ComboboxOption,
  HoverCard,
  HoverCardHead,
  HoverCardNote,
  INLINE_REF_LOOK,
  INLINE_REF_NAME,
  InlineRef,
} from "@repo/ui";
import { GLYPH } from "@repo/ui/icons";
import type { ReactNode } from "react";

const COMMAND_GLYPH = {
  [SLASH_COMMAND.MODEL]: () => <GLYPH.MODEL />,
  [SLASH_COMMAND.COMPACT]: () => <GLYPH.COMPACT />,
  [SLASH_COMMAND.CLEAR]: () => <GLYPH.NEW_SESSION />,
  [SLASH_COMMAND.NEW]: () => <GLYPH.NEW_SESSION />,
  [SLASH_COMMAND.GOAL]: () => <GLYPH.GOAL />,
} as const satisfies Record<SlashCommand, () => ReactNode>;

const SENT_COMMANDS = [SLASH_COMMAND.COMPACT, SLASH_COMMAND.GOAL] as const;

const COMMAND_KIND = "Command";

export function chippedCommands(reach: CommandReach): ReadonlySet<string> {
  return new Set(
    Object.values(SLASH_COMMAND).filter(
      (name) => name !== SLASH_COMMAND.MODEL && runsCommand(name, reach),
    ),
  );
}

export const SENT_COMMAND_NAMES: ReadonlySet<string> = new Set(SENT_COMMANDS);

export function commandOption(name: SlashCommand): ComboboxOption {
  return {
    id: name,
    label: skillWord(name),
    icon: COMMAND_GLYPH[name](),
    detail: COMMAND_WORDS[name].detail,
  };
}

function CommandCard({ name }: { name: SlashCommand }): React.JSX.Element {
  return (
    <HoverCard data-command-card="">
      <HoverCardHead glyph={COMMAND_GLYPH[name]()} name={skillWord(name)} sub={COMMAND_KIND} />
      <HoverCardNote>{COMMAND_WORDS[name].detail}</HoverCardNote>
    </HoverCard>
  );
}

export function CommandRef({ name }: { name: SlashCommand }): React.JSX.Element {
  return (
    <InlineRef
      look={INLINE_REF_LOOK.PILL}
      glyph={COMMAND_GLYPH[name]()}
      kind={COMMAND_KIND}
      label={skillWord(name)}
      name={INLINE_REF_NAME.WHOLE}
      onPress={undefined}
      card={<CommandCard name={name} />}
      data-command-ref=""
    />
  );
}

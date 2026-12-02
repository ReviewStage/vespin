import { skillWord } from "@repo/features/skill-word";
import { SLASH_COMMAND, type SlashCommand } from "@repo/features/slash-command";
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

interface CommandEntry {
  readonly glyph: () => ReactNode;
  readonly detail: string;
  readonly alias?: SlashCommand;
}

const LISTED_COMMANDS = [
  SLASH_COMMAND.MODEL,
  SLASH_COMMAND.COMPACT,
  SLASH_COMMAND.CLEAR,
  SLASH_COMMAND.GOAL,
] as const satisfies readonly SlashCommand[];

const COMMANDS = {
  [SLASH_COMMAND.MODEL]: { glyph: () => <GLYPH.MODEL />, detail: "Change the model" },
  [SLASH_COMMAND.COMPACT]: {
    glyph: () => <GLYPH.COMPACT />,
    detail: "Summarize to free up context",
  },
  [SLASH_COMMAND.CLEAR]: {
    glyph: () => <GLYPH.NEW_SESSION />,
    detail: "Start a fresh session",
    alias: SLASH_COMMAND.NEW,
  },
  [SLASH_COMMAND.NEW]: { glyph: () => <GLYPH.NEW_SESSION />, detail: "Start a fresh session" },
  [SLASH_COMMAND.GOAL]: {
    glyph: () => <GLYPH.GOAL />,
    detail: "Keep working until a condition holds",
  },
} as const satisfies Record<SlashCommand, CommandEntry>;

const SENT_COMMANDS = [SLASH_COMMAND.COMPACT, SLASH_COMMAND.GOAL] as const;

const COMMAND_KIND = "Command";

export interface CommandReach {
  readonly model: boolean;
  readonly session: boolean;
  readonly goal: boolean;
}

export function runsCommand(name: SlashCommand, reach: CommandReach): boolean {
  if (name === SLASH_COMMAND.MODEL) return reach.model;

  return name === SLASH_COMMAND.GOAL ? reach.goal : reach.session;
}

export function chippedCommands(reach: CommandReach): ReadonlySet<string> {
  return new Set(
    Object.values(SLASH_COMMAND).filter(
      (name) => name !== SLASH_COMMAND.MODEL && runsCommand(name, reach),
    ),
  );
}

export const SENT_COMMAND_NAMES: ReadonlySet<string> = new Set(SENT_COMMANDS);

export function matchingCommands(query: string, reach: CommandReach): readonly SlashCommand[] {
  const typed = query.toLowerCase();

  return LISTED_COMMANDS.filter((name) => {
    const entry: CommandEntry = COMMANDS[name];
    const found = name.startsWith(typed) || (entry.alias?.startsWith(typed) ?? false);

    return found && runsCommand(name, reach);
  });
}

export function commandOption(name: SlashCommand): ComboboxOption {
  const entry = COMMANDS[name];

  return {
    id: name,
    label: skillWord(name),
    icon: entry.glyph(),
    detail: entry.detail,
  };
}

function CommandCard({ name }: { name: SlashCommand }): React.JSX.Element {
  const entry = COMMANDS[name];

  return (
    <HoverCard data-command-card="">
      <HoverCardHead glyph={entry.glyph()} name={skillWord(name)} sub={COMMAND_KIND} />
      <HoverCardNote>{entry.detail}</HoverCardNote>
    </HoverCard>
  );
}

export function CommandRef({ name }: { name: SlashCommand }): React.JSX.Element {
  return (
    <InlineRef
      look={INLINE_REF_LOOK.PILL}
      glyph={COMMANDS[name].glyph()}
      kind={COMMAND_KIND}
      label={skillWord(name)}
      name={INLINE_REF_NAME.WHOLE}
      onPress={undefined}
      card={<CommandCard name={name} />}
      data-command-ref=""
    />
  );
}

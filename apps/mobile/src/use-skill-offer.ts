import { signedInAccountId } from "@repo/credentials/snapshot";
import {
  mentionAt,
  SKILLS_UNANSWERED,
  type SkillOffer,
  type SkillOption,
  type SkillsRead,
  skillOffer,
  skillsReadOf,
} from "@repo/features/skill-mention";
import { skillWord } from "@repo/features/skill-word";
import {
  type CommandReach,
  commandLine,
  matchingCommands,
  SLASH_COMMAND,
  type SlashCommand,
  skillsBesideCommands,
  typedCommand,
} from "@repo/features/slash-command";
import type { TasksSkillsParams } from "@repo/features/tasks-view";
import { ACT_KIND } from "@repo/host/acts";
import { BUZZ, buzz } from "@repo/ui-native";
import { useQuery } from "@tanstack/react-query";
import { useMemo } from "react";
import { appStateQuery } from "./host/app-state-query.js";
import { useHostActs } from "./host/host-provider.js";
import { useSettledFocus } from "./use-settled-focus.js";

const QUERY_ROOT = "repository-skills";

const SKILLS_FRESH_MS = 60_000;

interface SlashOffer extends SkillOffer {
  readonly commands: readonly SlashCommand[];
  readonly query: string;
}

interface SkillsOffered extends SlashOffer {
  readonly pick: (name: string) => void;
}

export interface SkillsState {
  readonly offered: SkillsOffered | undefined;
  readonly bare: SlashOffer | undefined;
  readonly typed: string | undefined;
  readonly known: readonly SkillOption[] | undefined;
  readonly reading: boolean;
}

export interface SkillCommands {
  readonly reach: CommandReach;
  readonly onRun: (name: SlashCommand) => void;
}

const NO_COMMANDS: readonly SlashCommand[] = [];

const NOT_READ = Symbol("not-read");

function skillsBeside(
  offer: SkillOffer,
  commands: SkillCommands | undefined,
  leads: boolean,
): SkillOffer {
  if (commands === undefined || !leads) return offer;

  const skills = skillsBesideCommands(offer.skills, commands.reach);

  return { ...offer, skills };
}

function slashOffer(
  read: SkillsRead | undefined | typeof NOT_READ,
  commands: SkillCommands | undefined,
  query: string,
  found: readonly SlashCommand[],
  leading: boolean,
): SlashOffer {
  const skills =
    read === NOT_READ
      ? { skills: [], empty: undefined }
      : skillsBeside(skillOffer(read, query), commands, leading);

  return { ...skills, empty: found.length > 0 ? undefined : skills.empty, commands: found, query };
}

export function ranTypedCommand(typed: string, commands: SkillCommands): boolean {
  const command = typedCommand(typed, commands.reach);

  if (command === undefined) return false;
  buzz(BUZZ.SELECTION);
  commands.onRun(command);

  return true;
}

export function useSkillOffer(
  words: string,
  onWords: (words: string) => void,
  place: TasksSkillsParams | undefined,
  focused: boolean,
  commands?: SkillCommands | undefined,
  mentioning = false,
): SkillsState {
  const acts = useHostActs();

  const { data: accountId } = useQuery({
    ...appStateQuery,
    select: (state) => signedInAccountId(state.account),
  });

  const mention = useMemo(() => mentionAt(words, words.length), [words]);
  const readsSkills = place !== undefined;
  const leads = mention !== undefined && words.slice(0, mention.start).trim() === "";

  const found =
    commands === undefined || !leads || mention === undefined
      ? NO_COMMANDS
      : matchingCommands(mention.query, commands.reach);

  const asks = mention !== undefined && (readsSkills || found.length > 0);
  const settled = useSettledFocus(focused);
  const bareCommands = commands === undefined ? NO_COMMANDS : matchingCommands("", commands.reach);
  const ahead = settled && (readsSkills || bareCommands.length > 0);

  const { data: read } = useQuery({
    queryKey: [QUERY_ROOT, accountId, place],
    enabled: readsSkills && (asks || ahead || mentioning),
    staleTime: SKILLS_FRESH_MS,
    queryFn: (): Promise<SkillsRead> =>
      acts[ACT_KIND.TASKS_SKILLS](place ?? { taskId: "" }).then(skillsReadOf, (cause: unknown) => {
        console.error("The skills were not read.", cause);

        return { unread: SKILLS_UNANSWERED };
      }),
  });

  const skillsRead = readsSkills ? read : NOT_READ;

  const bare = useMemo(
    () =>
      ahead
        ? slashOffer(
            skillsRead,
            commands,
            "",
            commands === undefined ? NO_COMMANDS : matchingCommands("", commands.reach),
            true,
          )
        : undefined,
    [ahead, skillsRead, commands],
  );

  const known = useMemo(
    () =>
      read !== undefined && "skills" in read
        ? skillsBesideCommands(read.skills, commands?.reach)
        : undefined,
    [read, commands],
  );

  const reading = readsSkills && read === undefined && (asks || ahead || mentioning);

  if (!asks) return { offered: undefined, bare, typed: undefined, known, reading };

  const run = (name: SlashCommand) => {
    buzz(BUZZ.SELECTION);

    if (name === SLASH_COMMAND.COMPACT || name === SLASH_COMMAND.GOAL) {
      return onWords(commandLine(name, words));
    }

    onWords("");
    commands?.onRun(name);
  };

  return {
    offered: {
      ...slashOffer(skillsRead, commands, mention.query, found, leads),
      pick: (name) => {
        const command = found.find((each) => each === name);

        if (command !== undefined) return run(command);
        onWords(`${words.slice(0, mention.start)}${skillWord(name)} `);
        buzz(BUZZ.SELECTION);
      },
    },
    bare,
    typed: mention.query,
    known,
    reading,
  };
}

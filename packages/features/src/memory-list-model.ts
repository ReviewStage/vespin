import {
  agentPlace,
  LINK_DESTINATION,
  type LinkDestination,
  linkOf,
  messagePlace,
} from "./link-grammar.js";
import {
  MEMORY_SAVED_WORDS,
  MEMORY_UNRECALLED_WORDS,
  memoriesByPin,
  recallsText,
} from "./memory-settings-words.js";
import type { MemorySummary } from "./memory-wire.js";
import { FORMER_PEOPLE_KEY, PEOPLE_FILTER_WORDS } from "./people-filter-model.js";
import { matchesTokens } from "./search-tokens.js";
import { agoText } from "./time-format.js";
import { PATH_OPENS } from "./words.js";
import type { FormerMember, WorkspaceMember } from "./workspace-wire.js";

const YOU_WORD = "You";

const DELETED_ACCOUNT = "Deleted account";

export interface MemoryPeople {
  readonly readerId: string | undefined;
  readonly members: readonly WorkspaceMember[] | undefined;
  readonly former: readonly FormerMember[] | undefined;
}

export interface MemoryKeeper {
  readonly key: string;
  readonly name: string;
  readonly label: string;
}

export function memoryKeeper(
  { keptBy }: Pick<MemorySummary, "keptBy">,
  { readerId, members, former }: MemoryPeople,
): MemoryKeeper {
  if (keptBy === null) {
    return { key: FORMER_PEOPLE_KEY, name: DELETED_ACCOUNT, label: PEOPLE_FILTER_WORDS.FORMER };
  }

  const { userId } = keptBy;

  if (userId === readerId) return { key: userId, name: YOU_WORD, label: PEOPLE_FILTER_WORDS.ME };
  const member = members?.find((each) => each.userId === userId);

  if (members !== undefined && member === undefined) {
    const name = former?.find((each) => each.userId === userId)?.name ?? keptBy.name;

    return { key: FORMER_PEOPLE_KEY, name, label: PEOPLE_FILTER_WORDS.FORMER };
  }

  const name = member?.name ?? keptBy.name;

  return { key: userId, name, label: name };
}

export function memorySavedLine(memory: MemorySummary, keeper: MemoryKeeper, now: number): string {
  const { SAVED, BY, FROM, VIA } = MEMORY_SAVED_WORDS;
  const { source, managerSource } = memory;
  const saved = `${SAVED} ${agoText(memory.updatedAt, now)} ${BY} ${keeper.name}`;

  if (source !== null) return `${saved} ${FROM} ${source.taskName}`;

  return managerSource === undefined ? saved : `${saved} ${VIA} ${managerSource.name}`;
}

export function memoryUseLine(
  { recalls30d, lastRecalledAt }: Pick<MemorySummary, "recalls30d" | "lastRecalledAt">,
  now: number,
): string {
  if (lastRecalledAt === null) return MEMORY_UNRECALLED_WORDS.NEVER;
  const recalls = recalls30d === 0 ? MEMORY_UNRECALLED_WORDS.NONE : recallsText(recalls30d);

  return `${recalls} · ${MEMORY_UNRECALLED_WORDS.LAST} ${agoText(lastRecalledAt, now)}`;
}

export interface MemorySourceDoor {
  readonly label: string;
  readonly address: string;
}

export function memorySourceDoor(
  { source, managerSource }: Pick<MemorySummary, "source" | "managerSource">,
  workspaceStep: string,
): MemorySourceDoor | undefined {
  const door = (label: string, place: LinkDestination) => ({
    label,
    address: linkOf(place, workspaceStep),
  });

  if (source !== null) {
    const { agentId, taskId, messageId } = source;

    return door(
      PATH_OPENS.TASK,
      messageId === null
        ? { kind: LINK_DESTINATION.TASK, taskId }
        : messagePlace(agentId, taskId, messageId),
    );
  }

  if (managerSource === undefined) return undefined;
  const { agentId, messageId } = managerSource;

  return door(
    PATH_OPENS.AGENT,
    messageId === null ? agentPlace(agentId) : messagePlace(agentId, undefined, messageId),
  );
}

export function memoriesListed(
  memories: readonly MemorySummary[],
  people: MemoryPeople,
  found: readonly string[],
  kept: ReadonlySet<string>,
) {
  return memoriesByPin(
    memories.filter((memory) => {
      const keeper = memoryKeeper(memory, people);

      return (
        matchesTokens([memory.text, memory.keptBy?.name ?? "", keeper.name], found) &&
        (kept.size === 0 || kept.has(keeper.key))
      );
    }),
  );
}

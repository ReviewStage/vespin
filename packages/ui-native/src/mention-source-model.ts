// mention-source-model.ts -- what an `@` in any composer offers from the one workspace-wide source the app reads for every box (its people, agents, tasks, threads, automations and machines), with the box's own place laid over it (its task's pages, pull requests and repository's paths), and what a press on a row writes.

import { MENTION_SIGIL } from "@repo/features/link-grammar";
import {
  isKindChoice,
  type MentionCandidate,
  type MentionOffered,
  type MentionOfferFrom,
  type MentionOfferRow,
  type MentionPaths,
  type MentionSources,
  machineCandidates,
  type OfferedMachine,
  offeredAgents,
} from "@repo/features/mention-offer";
import { mentionPill, type Pill } from "@repo/features/pill-words";

/** An agent the workspace offers, the task it works on, whose own `@` suggests it, and whether it is archived, which an `@` offers only once a word is typed. */
export interface SharedAgentMention extends MentionCandidate {
  readonly taskId: string | undefined;
  readonly archived: boolean;
}

/** A thread the workspace offers, and the task that holds it, whose own `@` suggests it first. */
export interface SharedThreadMention extends MentionCandidate {
  readonly holderTaskId: string;
}

/**
 * The workspace's rows an `@` offers, read once for every composer in it
 * rather than by each box: its agents not archived, tasks, people (the
 * reader first), threads (newest changed first), automations and machines,
 * the reader whose machines come first, and the kinds still being read.
 */
export interface WorkspaceMentions {
  readonly workspaceId: string;
  /** The workspace as a link spells it, which every row's link names. */
  readonly step: string;
  readonly agents: readonly SharedAgentMention[];
  readonly tasks: readonly MentionCandidate[];
  readonly people: readonly MentionCandidate[];
  readonly threads: readonly SharedThreadMention[];
  readonly automations: readonly MentionCandidate[];
  readonly machines: readonly OfferedMachine[];
  readonly readerId: string | undefined;
  readonly pending: ReadonlySet<MentionOfferFrom>;
}

/**
 * The place one box stands in, as it reads its own rows only while its
 * field holds the keyboard or an `@` is typed: its task, its own agent,
 * which its `@` never offers, whether it edits its task's description (so
 * the task stands as its description rather than among the tasks), its
 * task's followers, whose machines come after the reader's, its task's
 * pages and pull requests, its repository's paths, its kinds still
 * being read, whether a word is typed after the `@`, and the workspace's
 * agents the service found for that word, archived ones among them.
 */
export interface MentionPlaceRows {
  readonly taskId: string | undefined;
  readonly agentId: string | undefined;
  readonly typed: boolean;
  readonly found: readonly SharedAgentMention[];
  readonly describing: boolean;
  readonly followerIds: ReadonlySet<string>;
  readonly pages: readonly MentionCandidate[];
  readonly pullRequests: readonly MentionCandidate[];
  readonly files: MentionPaths;
  readonly pending: ReadonlySet<MentionOfferFrom>;
}

/** What a press on an offered row does: writes the `@` word anew, as a kind's row narrows the list, or puts the mention's pill in its place. */
export const MENTION_PICK = {
  REWRITE: "rewrite",
  PILL: "pill",
} as const;

export type MentionPick =
  | { readonly kind: typeof MENTION_PICK.REWRITE; readonly words: string }
  | { readonly kind: typeof MENTION_PICK.PILL; readonly pill: Pill };

/** A row's id as the list draws it: a kind's row by its query, which names it uniquely in its group. */
export function offeredRowId(row: MentionOfferRow): string {
  return isKindChoice(row) ? row.query : row.id;
}

/**
 * What an `@` in the box at `place` offers from the workspace's one source:
 * the place's own agents, threads, pull requests and pages suggested first,
 * every agent but the box's own, the place's own first and an archived one
 * only once a word is typed, those the service found for it ahead of the
 * rest, as the panel lists them (`offeredAgents`),
 * every task but the one whose description
 * it edits, the task's own threads before the rest, and the machines of
 * the reader, then of the task's followers, then the rest. The
 * description's sections and the dates, which the words typed shape, are
 * the box's to add.
 */
export function placeMentionSources(
  shared: WorkspaceMentions,
  place: MentionPlaceRows,
): Omit<MentionSources, "description" | "dates"> {
  const { taskId, agentId } = place;

  const ownAgents =
    taskId === undefined ? [] : shared.agents.filter((agent) => agent.taskId === taskId);

  const own = shared.threads.filter((thread) => thread.holderTaskId === taskId);
  const rest = shared.threads.filter((thread) => thread.holderTaskId !== taskId);
  const describing = place.describing ? taskId : undefined;

  return {
    suggested: [
      ...offeredAgents(ownAgents, [], agentId, false),
      ...(taskId === undefined ? [] : own),
      ...place.pullRequests,
      ...place.pages,
    ],
    agents: offeredAgents(ownAgents, [...place.found, ...shared.agents], agentId, place.typed),
    tasks: shared.tasks.filter((task) => task.id !== describing),
    people: shared.people,
    pages: place.pages,
    files: place.files,
    threads: [...own, ...rest],
    automations: shared.automations,
    pullRequests: place.pullRequests,
    machines: machineCandidates(
      shared.machines,
      { readerId: shared.readerId, followerIds: place.followerIds },
      { workspace: shared.step, repository: null },
    ),
    pending: new Set([...shared.pending, ...place.pending]),
  };
}

/**
 * What a press on the row `id` under the heading `group` of what an `@`
 * offered does: a kind's row writes `@` and its query, a folder's row
 * walks into it, and any other row puts its mention's pill in the `@`
 * word's place, written as the panel's chip writes it; none for a row the
 * offer no longer holds.
 */
export function mentionPickOf(
  offered: MentionOffered,
  group: string,
  id: string,
): MentionPick | undefined {
  const row = offered.groups
    .find((each) => each.title === group)
    ?.rows.find((each) => offeredRowId(each) === id);

  if (row === undefined) return undefined;

  if (isKindChoice(row))
    return { kind: MENTION_PICK.REWRITE, words: `${MENTION_SIGIL}${row.query}` };

  if (row.walk !== undefined)
    return { kind: MENTION_PICK.REWRITE, words: `${MENTION_SIGIL}${row.walk}` };

  return { kind: MENTION_PICK.PILL, pill: mentionPill(row.written ?? row.name, row.target) };
}

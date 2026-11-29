// experimental-page.ts -- Settings › Experimental as every client draws it: its two groups, each sorted by name, the page's words, the question a workspace experiment's flip asks, the line saying who last flipped one, and the title of feedback sent about one.

import { FEEDBACK_WORDS } from "@repo/features/feedback";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { dateOfText } from "@repo/features/time-format";
import type { Workspace, WorkspaceExperimentChoice } from "@repo/features/workspace-wire";
import {
  type AccountExperiment,
  EXPERIMENT,
  EXPERIMENTS,
  type Experiment,
  type ExperimentEntry,
  isWorkspaceExperiment,
  type WorkspaceExperiment,
} from "./experiments.js";

/** The words of the page, its groups, and its rows, the desktop's, the web's, and the iOS app's alike. */
export const EXPERIMENTAL_WORDS = {
  NO_EXPERIMENTS: "No experiments.",
  ACCOUNT_TITLE: "Just for you",
  /** The workspace group's heading, before the workspace's name. */
  WORKSPACE_TITLE: "For everyone in ",
  WORKSPACE_CAPTION: "Only admins can change these.",
  LOCKED: "Only an admin can change this",
  SEND_FEEDBACK: "Send feedback",
  NOTHING_DELETED: "Nothing is deleted; turning it back on brings it all back.",
  KEPT_WHEN_OFF: "Turning it off later deletes nothing.",
} as const;

/** What turning each workspace experiment on or off changes for everyone in `workspace`, as its question says it. */
const FLIP_WORDS = {
  [EXPERIMENT.MANAGERS]: {
    on: (workspace: string) =>
      `Lets everyone in ${workspace} start Managers, long-lived agents that delegate work across the workspace to agents they start and follow.`,
    off: (workspace: string) =>
      `Hides Managers for everyone in ${workspace} and stops anyone from starting a new one.`,
  },
  [EXPERIMENT.REPLY_BUTTONS]: {
    on: (workspace: string) =>
      `Lets agents in ${workspace} put suggestions in their replies, each of a new agent or a message to a running one, which someone opens filled in, edits, and sends.`,
    off: (workspace: string) =>
      `Stops agents in ${workspace} from making suggestions, draws the ones already in replies as plain links, and stops any from being sent.`,
  },
  [EXPERIMENT.DESCRIPTIONS]: {
    on: (workspace: string) =>
      `Shows each task's description, its comments and version history to everyone in ${workspace}, and has agents keep descriptions current as they work.`,
    off: (workspace: string) =>
      `Hides task descriptions, their comments and version history for everyone in ${workspace}, and stops agents from reading or writing them.`,
  },
  [EXPERIMENT.MEMORY]: {
    on: (workspace: string) =>
      `Lets agents in ${workspace} keep settled facts about how your team works and recall them in later work, reviewed in Settings › Memory.`,
    off: (workspace: string) =>
      `Stops agents in ${workspace} from keeping or recalling memories, and hides Settings › Memory for everyone.`,
  },
} as const satisfies Record<
  WorkspaceExperiment,
  { readonly on: (workspace: string) => string; readonly off: (workspace: string) => string }
>;

/** One workspace experiment's entry, its key narrowed to one. */
export type WorkspaceExperimentEntry = ExperimentEntry & { readonly key: WorkspaceExperiment };

/** One of the account's own experiments' entry, its key narrowed to one. */
export type AccountExperimentEntry = ExperimentEntry & { readonly key: AccountExperiment };

/** The page's two groups: the experiments a workspace's admins choose for everyone in it, and the account's own. */
export interface ExperimentGroups {
  readonly workspace: readonly WorkspaceExperimentEntry[];
  readonly account: readonly AccountExperimentEntry[];
}

/** What a workspace experiment's flip asks before it is sent, since it reaches every member. */
export interface ExperimentFlipAsk {
  readonly title: string;
  readonly body: string;
  /** The act's own words, beside Cancel. */
  readonly verb: string;
  /** What the act says while it is sent. */
  readonly running: string;
}

/** Two entries by name, alphabetically: the order each group lists them in. */
function byName(one: ExperimentEntry, other: ExperimentEntry): number {
  return one.name.localeCompare(other.name, "en");
}

/** Whether an entry is a workspace experiment's, which narrows its key to one. */
function isWorkspaceEntry(entry: ExperimentEntry): entry is WorkspaceExperimentEntry {
  return isWorkspaceExperiment(entry.key);
}

/** Whether an entry is one of the account's own experiments', which narrows its key to one. */
function isAccountEntry(entry: ExperimentEntry): entry is AccountExperimentEntry {
  return !isWorkspaceExperiment(entry.key);
}

/** Whom a flip reaches, by how many members the workspace holds where the list says. */
function reachWords(workspace: Pick<Workspace, "name" | "memberCount">): string {
  const { name, memberCount } = workspace;

  return memberCount === undefined || memberCount < 2
    ? `This changes ${PRODUCT_NAME} for everyone in ${name} and their agents.`
    : `This changes ${PRODUCT_NAME} for all ${memberCount} members of ${name} and their agents.`;
}

/**
 * The experiments standing, in any order (`LISTED_EXPERIMENTS`), split into
 * the page's two groups, each alphabetical by name, so the page never
 * depends on the order the registry keeps.
 */
export function experimentGroups(entries: readonly ExperimentEntry[]): ExperimentGroups {
  return {
    workspace: entries.filter(isWorkspaceEntry).toSorted(byName),
    account: entries.filter(isAccountEntry).toSorted(byName),
  };
}

/** The question a flip of `entry` to `on` asks for everyone in `workspace`: what changes for them, and that nothing is deleted. */
export function experimentFlipAsk(
  entry: WorkspaceExperimentEntry,
  on: boolean,
  workspace: Pick<Workspace, "name" | "memberCount">,
): ExperimentFlipAsk {
  const changes = FLIP_WORDS[entry.key][on ? "on" : "off"](workspace.name);
  const kept = on ? EXPERIMENTAL_WORDS.KEPT_WHEN_OFF : EXPERIMENTAL_WORDS.NOTHING_DELETED;

  return {
    title: `Turn ${on ? "on" : "off"} ${entry.name} for everyone in ${workspace.name}?`,
    body: `${reachWords(workspace)} ${changes} ${kept}`,
    verb: on ? "Turn on for everyone" : "Turn off for everyone",
    running: on ? "Turning on…" : "Turning off…",
  };
}

/** How a workspace experiment's last flip opens its line: "Turned on" or "Turned off". */
export function experimentTurnedWords(choice: Pick<WorkspaceExperimentChoice, "on">): string {
  return choice.on ? "Turned on" : "Turned off";
}

/** Who last turned a workspace experiment on or off, and the day, read at `now`, as one line: "Turned on by Ada Lovelace on Nov 3"; the day alone where that account is gone. */
export function experimentChangedLine(choice: WorkspaceExperimentChoice, now: number): string {
  const turned = experimentTurnedWords(choice);
  const day = dateOfText(choice.changedAt, now);

  return choice.changedBy === null
    ? `${turned} ${day}`
    : `${turned} by ${choice.changedBy.name} on ${day}`;
}

/** Send feedback's title: its own, or which experiment a note is about where that experiment's row opened it. */
export function feedbackTitle(about: Experiment | undefined): string {
  const experiment = EXPERIMENTS.find((entry) => entry.key === about);

  return experiment === undefined ? FEEDBACK_WORDS.TITLE : `Feedback on ${experiment.name}`;
}

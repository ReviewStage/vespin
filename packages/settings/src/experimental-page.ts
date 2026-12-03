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

export const EXPERIMENTAL_WORDS = {
  NO_EXPERIMENTS: "No experiments.",
  ACCOUNT_TITLE: "Just for you",
  WORKSPACE_TITLE: "For everyone in ",
  WORKSPACE_CAPTION: "Only admins can change these.",
  LOCKED: "Only an admin can change this",
  SEND_FEEDBACK: "Send feedback",
  NOTHING_DELETED: "Nothing is deleted; turning it back on brings it all back.",
  KEPT_WHEN_OFF: "Turning it off later deletes nothing.",
} as const;

const FLIP_WORDS = {
  [EXPERIMENT.REPLY_BUTTONS]: {
    on: (workspace: string) =>
      `Lets agents in ${workspace} put suggestions in their replies, each of a new agent or a message to a running one, which someone opens filled in, edits, and sends.`,
    off: (workspace: string) =>
      `Stops agents in ${workspace} from making suggestions, draws the ones already in replies as plain links, and stops any from being sent.`,
  },
  [EXPERIMENT.HARNESS_SWITCH]: {
    on: (workspace: string) =>
      `Lets members in ${workspace} move an agent to another provider's model mid-chat; it continues in a new session that carries the chat so far.`,
    off: (workspace: string) =>
      `Stops agents in ${workspace} from moving to another provider's model; an agent already moved stays on the one it moved to.`,
  },
  [EXPERIMENT.GEMINI]: {
    on: (workspace: string) =>
      `Lets members in ${workspace} start agents on Gemini's models, each on their own Gemini API key.`,
    off: (workspace: string) =>
      `Stops members in ${workspace} from starting agents on Gemini's models; a Gemini agent already there finishes the turn it is on, then takes no message until it is on again.`,
  },
  [EXPERIMENT.INSTANT_SURFACES]: {
    on: (workspace: string) =>
      `Lets every list and page in ${workspace} draw at once from what the device kept, take only what changed, and show a member's changes before the server answers.`,
    off: (workspace: string) =>
      `Returns every list and page in ${workspace} to waiting on the server before it draws.`,
  },
  [EXPERIMENT.UNIFIED_SURFACES]: {
    on: (workspace: string) =>
      `Makes the screens and actions in ${workspace} that were built twice behave one way everywhere.`,
    off: (workspace: string) =>
      `Returns the screens and actions in ${workspace} that were built twice to their earlier behavior on each surface.`,
  },
} as const satisfies Record<
  WorkspaceExperiment,
  { readonly on: (workspace: string) => string; readonly off: (workspace: string) => string }
>;

export type WorkspaceExperimentEntry = ExperimentEntry & { readonly key: WorkspaceExperiment };

export type AccountExperimentEntry = ExperimentEntry & { readonly key: AccountExperiment };

export interface ExperimentGroups {
  readonly workspace: readonly WorkspaceExperimentEntry[];
  readonly account: readonly AccountExperimentEntry[];
}

export interface ExperimentFlipAsk {
  readonly title: string;
  readonly body: string;
  readonly verb: string;
  readonly running: string;
}

function byName(one: ExperimentEntry, other: ExperimentEntry): number {
  return one.name.localeCompare(other.name, "en");
}

function isWorkspaceEntry(entry: ExperimentEntry): entry is WorkspaceExperimentEntry {
  return isWorkspaceExperiment(entry.key);
}

function isAccountEntry(entry: ExperimentEntry): entry is AccountExperimentEntry {
  return !isWorkspaceExperiment(entry.key);
}

function reachWords(workspace: Pick<Workspace, "name" | "memberCount">): string {
  const { name, memberCount } = workspace;

  return memberCount === undefined || memberCount < 2
    ? `This changes ${PRODUCT_NAME} for everyone in ${name} and their agents.`
    : `This changes ${PRODUCT_NAME} for all ${memberCount} members of ${name} and their agents.`;
}

export function experimentGroups(entries: readonly ExperimentEntry[]): ExperimentGroups {
  return {
    workspace: entries.filter(isWorkspaceEntry).toSorted(byName),
    account: entries.filter(isAccountEntry).toSorted(byName),
  };
}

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

export function experimentTurnedWords(choice: Pick<WorkspaceExperimentChoice, "on">): string {
  return choice.on ? "Turned on" : "Turned off";
}

export function experimentChangedLine(choice: WorkspaceExperimentChoice, now: number): string {
  const turned = experimentTurnedWords(choice);
  const day = dateOfText(choice.changedAt, now);

  return choice.changedBy === null
    ? `${turned} ${day}`
    : `${turned} by ${choice.changedBy.name} on ${day}`;
}

export function feedbackTitle(about: Experiment | undefined): string {
  const experiment = EXPERIMENTS.find((entry) => entry.key === about);

  return experiment === undefined ? FEEDBACK_WORDS.TITLE : `Feedback on ${experiment.name}`;
}

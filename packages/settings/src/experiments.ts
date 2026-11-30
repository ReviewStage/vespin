// experiments.ts -- the features a developer can turn on before they are finished, and how a choice of them is read.

import type { UnparsedWireValue } from "@repo/wire";
import { Option, Schema } from "effect";

/**
 * Every experiment's key: what its gate names, what the account or the
 * workspace stores its choice under, and what it is counted as. A key is
 * deleted when its feature graduates, which is what makes every gate left
 * behind fail to compile.
 */
export const EXPERIMENT = {
  /** Skills: the skills a member installs into the app for their agents, managed in Settings › Skills, and the `/` list of skills in a box written to an agent. */
  SKILLS: "skills",
  /** Descriptions: a task's description its coding agents keep current as they work, its comments and version history, and the tools and instructions they write it and answer its comments with. */
  DESCRIPTIONS: "descriptions",
  /** Computer use: agents see and use the apps a member allows on their own Mac, in the background, through the `computer` tool. */
  COMPUTER_USE: "computer-use",
  /** Rewind restores files: a rewind or an edit of a message may put the agent's files back as they stood before it, from the checkout its runner records before each turn. */
  REWIND_FILES: "rewind-files",
  /** Turn changes: the files a turn changed, drawn under its words, and the Turn changes tab a file there opens, the diff of the checkouts the runner records before each turn. */
  TURN_CHANGES: "turn-changes",
  /** Merge queue: every pull request GitHub's merge queues hold across the repositories the workspace's tasks work in, on a page of its own. */
  MERGE_QUEUE: "merge-queue",
  /** Reply buttons: a button an agent puts in its reply, beside the line it is about, that starts a new agent on a brief it wrote, or sends one to a running agent, once a member presses it. */
  REPLY_BUTTONS: "reply-buttons",
  /** Goals: `/goal` in a box written to an agent, which runs its harness's own goal (Claude Code's `/goal`, Codex's thread goal), the goal's row over the box, and its moves in the transcript. */
  GOALS: "goals",
  /** Move agents: an agent's Move to ›, its place chip's menu of places, and Move to cloud, each continuing the agent in the cloud or on another of the member's devices. */
  MOVE_AGENTS: "move-agents",
  /** Cursor: Cursor as a third harness, its models in the picker and its API key in Settings › Agents, while it is being built. */
  CURSOR: "cursor",
  /** Managers: long-lived agents on no task that delegate work across the workspace, starting and following the agents that do it. */
  MANAGERS: "managers",
  /** Inbox feed: the Inbox as one feed of cards, every thread the reader is in, a Manager's chat threads among them, each read and answered in place. */
  INBOX_FEED: "inbox-feed",
} as const;

export type Experiment = (typeof EXPERIMENT)[keyof typeof EXPERIMENT];

/**
 * The workspace experiments that graduated while a released build still
 * draws their switch, which that build's admin may still press. Note that
 * such a write changes nothing and is answered with the workspace as it
 * stands rather than refused, so the older switch settles back instead of
 * failing. A key leaves once every client is released past its graduation.
 */
export const GRADUATED_WORKSPACE_EXPERIMENT = {
  /** Memory, graduated on Nov 30, 2026; desktop v0.46.0 and the iOS app before it draw its switch. */
  MEMORY: "memory",
} as const;

/** Whether a key names a workspace experiment that graduated while a released build still draws its switch. */
export const isGraduatedWorkspaceExperiment = Schema.is(
  Schema.Literals(Object.values(GRADUATED_WORKSPACE_EXPERIMENT)),
);

/**
 * Whose choice an experiment is, which every entry of `EXPERIMENTS` names.
 *
 * - `WORKSPACE`: the workspace's owners and admins choose it for every member
 *   and agent in it. An experiment is the workspace's when turning it on
 *   makes or changes something the members share or the admins keep: a
 *   shared store (Memory), a shared document (Task descriptions), or the
 *   workspace's own settings (Run actions). One member's choice could not
 *   stand apart from another's there, since the thing it makes is theirs too.
 * - `ACCOUNT`: each member chooses it for themselves. An experiment is the
 *   account's when it changes only what that member sees, or what the
 *   agents that member starts do, and what it leaves behind still reads
 *   well to a teammate who has it off. A gate on an agent's own behavior
 *   reads the choice of the account that started the agent (`agent.userId`,
 *   as Skills does); a gate on what a window draws, or on a request a member
 *   sends, reads the choice of the member asking.
 *
 * Choose the account where both could serve: it lets one member try a
 * feature without turning it on for everyone.
 */
export const EXPERIMENT_SCOPE = {
  WORKSPACE: "workspace",
  ACCOUNT: "account",
} as const;

export type ExperimentScope = (typeof EXPERIMENT_SCOPE)[keyof typeof EXPERIMENT_SCOPE];

/** One experiment as the Experimental page lists it. */
export interface ExperimentEntry {
  readonly key: Experiment;
  /** Whose choice it is, by the rule `EXPERIMENT_SCOPE` states. */
  readonly scope: ExperimentScope;
  /**
   * Whether Settings › Experimental and the settings search show it. Required
   * on every entry, so adding one forces the choice. An unlisted experiment
   * is still gated, scoped, and counted like any other, and still reads as on
   * where a choice holds it on (a fixture's `experimentsOn`); only its row
   * is hidden, so a feature in the making can be tried by its builders before
   * a member could turn it on.
   */
  readonly listed: boolean;
  /** The feature's own name, as the row and its gated surfaces call it. */
  readonly name: string;
  /** One line on what turning it on brings. */
  readonly detail: string;
  /** Who decides when it graduates or goes. */
  readonly owner: string;
  /** The day it was added, so a release's review sees how long each one has stood. */
  readonly since: string;
}

/**
 * The experiments standing now, newest first: the order the Experimental page
 * lists them. An entry exists only while its feature is experimental, so
 * there is no status to drift and every experiment is off until turned on.
 *
 * Adding an experiment: in the feature's first PR, add its key to
 * `EXPERIMENT` and an entry here with `listed: false`, so every later PR can
 * gate on the key while no member can see a row for a feature that cannot be
 * tried yet. Gate everything the feature draws or does on that key. In the PR
 * that makes the feature ready to try as an experiment, set `listed: true`.
 * Until then a builder turns it on in a test, fixture, or Preview's staged
 * settings with `experimentsOn` (`@repo/settings/testing`); no row of
 * Settings sets it, and every other read treats it as any experiment.
 */
export const EXPERIMENTS = [
  {
    key: EXPERIMENT.INBOX_FEED,
    scope: EXPERIMENT_SCOPE.ACCOUNT,
    listed: true,
    name: "Inbox feed",
    detail:
      "See every thread you're in as one feed of cards, newest first, and read, answer, or reply in place.",
    owner: "Dean",
    since: "2026-11-28",
  },
  {
    key: EXPERIMENT.MANAGERS,
    scope: EXPERIMENT_SCOPE.WORKSPACE,
    listed: true,
    name: "Managers",
    detail:
      "A long-lived agent that delegates work across your workspace to agents it starts and follows.",
    owner: "Charles",
    since: "2026-11-18",
  },
  {
    key: EXPERIMENT.CURSOR,
    scope: EXPERIMENT_SCOPE.ACCOUNT,
    // Note that Cursor is unlisted until a Cursor run that goes silent ends its turn, since a new member's first agent hung on one (Nov 18).
    listed: false,
    name: "Cursor",
    detail: "Run agents on Cursor's models, with your own Cursor API key.",
    owner: "Dean",
    since: "2026-11-16",
  },
  {
    key: EXPERIMENT.MOVE_AGENTS,
    scope: EXPERIMENT_SCOPE.ACCOUNT,
    listed: true,
    name: "Move agents",
    detail: "Move an agent between the cloud and your machines, picking up where it left off.",
    owner: "Charles",
    since: "2026-11-13",
  },
  {
    key: EXPERIMENT.GOALS,
    scope: EXPERIMENT_SCOPE.ACCOUNT,
    listed: true,
    name: "Goals",
    detail:
      "Type /goal and a condition, and the agent keeps working until it holds, with the goal shown over its box.",
    owner: "Dean",
    since: "2026-11-12",
  },
  {
    key: EXPERIMENT.MERGE_QUEUE,
    scope: EXPERIMENT_SCOPE.ACCOUNT,
    listed: true,
    name: "Merge queue",
    detail:
      "See every pull request waiting in GitHub's merge queues across your workspace's repositories, how its checks stand, and when it should merge.",
    owner: "Charles",
    since: "2026-11-12",
  },
  {
    key: EXPERIMENT.TURN_CHANGES,
    scope: EXPERIMENT_SCOPE.ACCOUNT,
    listed: true,
    name: "Turn changes",
    detail: "Show the files each turn changed under it, and open them in a tab.",
    owner: "Dean",
    since: "2026-11-12",
  },
  {
    key: EXPERIMENT.REPLY_BUTTONS,
    scope: EXPERIMENT_SCOPE.WORKSPACE,
    listed: true,
    name: "Suggestions",
    detail: "Agents suggest a new agent or a message to send, which you can edit before sending.",
    owner: "Dean",
    since: "2026-11-10",
  },
  {
    key: EXPERIMENT.REWIND_FILES,
    scope: EXPERIMENT_SCOPE.ACCOUNT,
    listed: true,
    name: "Rewind restores files",
    detail:
      "Rewinding or editing a message can also put the agent's files back to how they stood before it.",
    owner: "Dean",
    since: "2026-11-10",
  },
  {
    key: EXPERIMENT.COMPUTER_USE,
    scope: EXPERIMENT_SCOPE.ACCOUNT,
    listed: true,
    name: "Computer use",
    detail:
      "Let agents see and use the apps you allow on your Mac, in the background, while you keep working.",
    owner: "Dean",
    since: "2026-11-09",
  },
  {
    key: EXPERIMENT.DESCRIPTIONS,
    scope: EXPERIMENT_SCOPE.WORKSPACE,
    listed: true,
    name: "Task descriptions",
    detail: "Tasks get a description their agents keep up to date, with comments and history.",
    owner: "Dean",
    since: "2026-11-05",
  },
  {
    key: EXPERIMENT.SKILLS,
    scope: EXPERIMENT_SCOPE.ACCOUNT,
    listed: true,
    name: "Skills",
    detail: "Install skills for your agents, and use one by typing / in a message.",
    owner: "Charles",
    since: "2026-10-30",
  },
] as const satisfies readonly ExperimentEntry[];

/** The experiments Settings draws and searches: every entry of `EXPERIMENTS` not marked unlisted. */
export const LISTED_EXPERIMENTS: readonly ExperimentEntry[] = EXPERIMENTS.filter(
  (entry) => entry.listed,
);

type RegisteredExperiment = (typeof EXPERIMENTS)[number];

/** The experiments a workspace turns on for everyone in it, as their entries name them (`EXPERIMENT_SCOPE.WORKSPACE`). */
export type WorkspaceExperiment = Extract<
  RegisteredExperiment,
  { readonly scope: typeof EXPERIMENT_SCOPE.WORKSPACE }
>["key"];

export type AccountExperiment = Exclude<Experiment, WorkspaceExperiment>;

/** An entry's key where it is a workspace's choice; none where it is an account's. */
function workspaceKeyOf(entry: RegisteredExperiment): readonly WorkspaceExperiment[] {
  return entry.scope === EXPERIMENT_SCOPE.WORKSPACE ? [entry.key] : [];
}

/** Every workspace experiment, in the order `EXPERIMENTS` lists them. */
export const WORKSPACE_EXPERIMENT_LIST: readonly WorkspaceExperiment[] =
  EXPERIMENTS.flatMap(workspaceKeyOf);

const isWorkspaceExperimentKey = Schema.is(Schema.Literals(WORKSPACE_EXPERIMENT_LIST));

/** Whether an experiment is a workspace's choice rather than an account's. */
export function isWorkspaceExperiment(experiment: Experiment): experiment is WorkspaceExperiment {
  return isWorkspaceExperimentKey(experiment);
}

export function experimentScope(experiment: Experiment): ExperimentScope {
  return isWorkspaceExperiment(experiment) ? EXPERIMENT_SCOPE.WORKSPACE : EXPERIMENT_SCOPE.ACCOUNT;
}

/**
 * What an account has chosen: each experiment it turned on or back off.
 * An experiment it never touched is absent, which reads as off.
 */
export type ExperimentChoices = Readonly<Partial<Record<Experiment, boolean>>>;

/** No experiment chosen: every one off. */
export const NO_EXPERIMENTS: ExperimentChoices = {};

/** Whether a value names an experiment this build lists. */
export const isExperiment = Schema.is(Schema.Literals(Object.values(EXPERIMENT)));
const isChoice = Schema.is(Schema.Boolean);
const choicesRecord = Schema.Record(Schema.String, Schema.Unknown);

/**
 * A choice of experiments as it arrives from the account's store or across
 * the wire, keeping every known experiment's on or off and ignoring the
 * rest. It refuses nothing but a value that is not a record at all: a key it
 * does not know is a newer build's experiment or a graduated one's, and
 * refusing the whole answer over it would cost an older Mac every choice it
 * does know.
 */
export function experimentChoicesFrom(value: UnparsedWireValue): ExperimentChoices | undefined {
  const decoded = Schema.decodeUnknownOption(choicesRecord)(value);

  if (Option.isNone(decoded)) return undefined;
  const choices: Partial<Record<Experiment, boolean>> = {};

  for (const [key, choice] of Object.entries(decoded.value)) {
    if (isExperiment(key) && isChoice(choice)) choices[key] = choice;
  }

  return choices;
}

/** What an account has chosen of its own experiments, with every workspace experiment its store still keeps for an older build left out. */
export type AccountExperimentChoices = { readonly [Key in AccountExperiment]?: boolean };

/** What a workspace's owners and admins have chosen for everyone in it; an experiment never chosen is absent, which reads as off. */
export type WorkspaceExperimentChoices = { readonly [Key in WorkspaceExperiment]?: boolean };

/** No workspace experiment chosen: every one off. */
export const NO_WORKSPACE_EXPERIMENTS: WorkspaceExperimentChoices = {};

/**
 * An account's choices of its own experiments alone. Note that its store
 * keeps its old choice of a workspace experiment for an older build, which
 * must never be read as the workspace's.
 */
export function accountExperimentChoices(choices: ExperimentChoices): AccountExperimentChoices {
  return Object.fromEntries(
    Object.entries(choices).filter(([key]) => isExperiment(key) && !isWorkspaceExperiment(key)),
  );
}

/**
 * A workspace's choices as its entry on the list carries them, keeping each
 * workspace experiment's on or off and ignoring a key this build does not
 * list as one, a newer build's or a graduated one's.
 */
export function workspaceExperimentChoicesFrom(
  entries: readonly { readonly experiment: string; readonly on: boolean }[] | undefined,
): WorkspaceExperimentChoices {
  const choices: Partial<Record<WorkspaceExperiment, boolean>> = {};

  for (const { experiment, on } of entries ?? []) {
    if (isWorkspaceExperimentKey(experiment)) choices[experiment] = on;
  }

  return choices;
}

/**
 * The experiments on where a member works in one workspace: the account's
 * choice of its own experiments, and the workspace's of the workspace's.
 */
export function experimentsIn(
  account: ExperimentChoices,
  workspace: WorkspaceExperimentChoices,
): ExperimentChoices {
  return { ...accountExperimentChoices(account), ...workspace };
}

/**
 * Whether a choice has an experiment on. Note that the experiment is one the
 * choice can hold, so an account's choices refuse a workspace experiment at
 * compile time rather than reading it as off.
 */
export function experimentOn<Key extends Experiment>(
  choices: { readonly [Each in Key]?: boolean },
  experiment: NoInfer<Key>,
): boolean {
  return choices[experiment] === true;
}

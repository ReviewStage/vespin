import type { UnparsedWireValue } from "@repo/wire";
import { Option, Schema } from "effect";

export const EXPERIMENT = {
  COMPUTER_USE: "computer-use",
  REWIND_FILES: "rewind-files",
  TURN_CHANGES: "turn-changes",
  REPLY_BUTTONS: "reply-buttons",
  CURSOR: "cursor",
  INBOX_FEED: "inbox-feed",
  HARNESS_SWITCH: "harness-switch",
  GEMINI: "gemini",
  INSTANT_SURFACES: "instant-surfaces",
  UNIFIED_SURFACES: "unified-surfaces",
} as const;

export type Experiment = (typeof EXPERIMENT)[keyof typeof EXPERIMENT];

export const GRADUATED_WORKSPACE_EXPERIMENT = {
  DESCRIPTIONS: "descriptions",
} as const;

export type GraduatedWorkspaceExperiment =
  (typeof GRADUATED_WORKSPACE_EXPERIMENT)[keyof typeof GRADUATED_WORKSPACE_EXPERIMENT];

const GRADUATED_ACCOUNT_EXPERIMENT = {
  SKILLS: "skills",
} as const;

type GraduatedAccountExperiment =
  (typeof GRADUATED_ACCOUNT_EXPERIMENT)[keyof typeof GRADUATED_ACCOUNT_EXPERIMENT];

export const GRADUATED_ACCOUNT_EXPERIMENTS_ON: Readonly<Record<GraduatedAccountExperiment, true>> =
  {
    [GRADUATED_ACCOUNT_EXPERIMENT.SKILLS]: true,
  };

export const DESCRIPTIONS_GRADUATED_AT = Date.parse("2026-11-30T00:00:00Z");

export const EXPERIMENT_SCOPE = {
  WORKSPACE: "workspace",
  ACCOUNT: "account",
} as const;

export type ExperimentScope = (typeof EXPERIMENT_SCOPE)[keyof typeof EXPERIMENT_SCOPE];

export interface ExperimentEntry {
  readonly key: Experiment;
  readonly scope: ExperimentScope;
  readonly listed: boolean;
  readonly name: string;
  readonly detail: string;
  readonly owner: string;
  readonly since: string;
}

export const EXPERIMENTS = [
  {
    key: EXPERIMENT.UNIFIED_SURFACES,
    scope: EXPERIMENT_SCOPE.WORKSPACE,
    listed: true,
    name: "Unified surfaces",
    detail: "Screens and actions that were built twice behave one way everywhere.",
    owner: "Charles",
    since: "2026-12-03",
  },
  {
    key: EXPERIMENT.INSTANT_SURFACES,
    scope: EXPERIMENT_SCOPE.WORKSPACE,
    listed: true,
    name: "Instant surfaces",
    detail:
      "Every list and page draws at once from what the device kept, takes only what changed, and shows your changes before the server answers.",
    owner: "Charles",
    since: "2026-12-02",
  },
  {
    key: EXPERIMENT.GEMINI,
    scope: EXPERIMENT_SCOPE.WORKSPACE,
    listed: true,
    name: "Gemini",
    detail: "Run agents on Google's Gemini models, with your own Gemini API key.",
    owner: "Charles",
    since: "2026-12-01",
  },
  {
    key: EXPERIMENT.HARNESS_SWITCH,
    scope: EXPERIMENT_SCOPE.WORKSPACE,
    listed: true,
    name: "Switch providers mid-chat",
    detail:
      "Move an agent to another provider's model; it continues in a new session that carries the chat so far.",
    owner: "Charles",
    since: "2026-12-01",
  },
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
    key: EXPERIMENT.CURSOR,
    scope: EXPERIMENT_SCOPE.ACCOUNT,
    listed: false,
    name: "Cursor",
    detail: "Run agents on Cursor's models, with your own Cursor API key.",
    owner: "Dean",
    since: "2026-11-16",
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
] as const satisfies readonly ExperimentEntry[];

export const LISTED_EXPERIMENTS: readonly ExperimentEntry[] = EXPERIMENTS.filter(
  (entry) => entry.listed,
);

type RegisteredExperiment = (typeof EXPERIMENTS)[number];

export type WorkspaceExperiment = Extract<
  RegisteredExperiment,
  { readonly scope: typeof EXPERIMENT_SCOPE.WORKSPACE }
>["key"];

export type AccountExperiment = Exclude<Experiment, WorkspaceExperiment>;

function workspaceKeyOf(entry: RegisteredExperiment): readonly WorkspaceExperiment[] {
  return entry.scope === EXPERIMENT_SCOPE.WORKSPACE ? [entry.key] : [];
}

export const WORKSPACE_EXPERIMENT_LIST: readonly WorkspaceExperiment[] =
  EXPERIMENTS.flatMap(workspaceKeyOf);

const isWorkspaceExperimentKey = Schema.is(Schema.Literals(WORKSPACE_EXPERIMENT_LIST));

export function isWorkspaceExperiment(experiment: Experiment): experiment is WorkspaceExperiment {
  return isWorkspaceExperimentKey(experiment);
}

export function experimentScope(experiment: Experiment): ExperimentScope {
  return isWorkspaceExperiment(experiment) ? EXPERIMENT_SCOPE.WORKSPACE : EXPERIMENT_SCOPE.ACCOUNT;
}

export type ExperimentChoices = Readonly<Partial<Record<Experiment, boolean>>>;

export const NO_EXPERIMENTS: ExperimentChoices = {};

export const isExperiment = Schema.is(Schema.Literals(Object.values(EXPERIMENT)));
const isChoice = Schema.is(Schema.Boolean);
const choicesRecord = Schema.Record(Schema.String, Schema.Unknown);

export function experimentChoicesFrom(value: UnparsedWireValue): ExperimentChoices | undefined {
  const decoded = Schema.decodeUnknownOption(choicesRecord)(value);

  if (Option.isNone(decoded)) return undefined;
  const choices: Partial<Record<Experiment, boolean>> = {};

  for (const [key, choice] of Object.entries(decoded.value)) {
    if (isExperiment(key) && isChoice(choice)) choices[key] = choice;
  }

  return choices;
}

export type AccountExperimentChoices = { readonly [Key in AccountExperiment]?: boolean };

export type WorkspaceExperimentChoices = { readonly [Key in WorkspaceExperiment]?: boolean };

export const NO_WORKSPACE_EXPERIMENTS: WorkspaceExperimentChoices = {};

export function accountExperimentChoices(choices: ExperimentChoices): AccountExperimentChoices {
  return Object.fromEntries(
    Object.entries(choices).filter(([key]) => isExperiment(key) && !isWorkspaceExperiment(key)),
  );
}

export function workspaceExperimentChoicesFrom(
  entries: readonly { readonly experiment: string; readonly on: boolean }[] | undefined,
): WorkspaceExperimentChoices {
  const choices: Partial<Record<WorkspaceExperiment, boolean>> = {};

  for (const { experiment, on } of entries ?? []) {
    if (isWorkspaceExperimentKey(experiment)) choices[experiment] = on;
  }

  return choices;
}

export function experimentsIn(
  account: ExperimentChoices,
  workspace: WorkspaceExperimentChoices,
): ExperimentChoices {
  return { ...accountExperimentChoices(account), ...workspace };
}

export function experimentOn<Key extends Experiment>(
  choices: { readonly [Each in Key]?: boolean },
  experiment: NoInfer<Key>,
): boolean {
  return choices[experiment] === true;
}

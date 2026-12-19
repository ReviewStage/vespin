import { SYNC_FAMILY, SYNC_SWITCHES, type SyncSwitch } from "@repo/features/sync-families";
import type { UnparsedWireValue } from "@repo/wire";
import { Option, Schema } from "effect";

export const EXPERIMENT = {
  REWIND_FILES: "rewind-files",
  TURN_CHANGES: "turn-changes",
  QUIET_TASK_NUDGES: "quiet-task-nudges",
  INBOX_VIEWS: "inbox-views",
  INBOX_PRIORITY_VIEW: "inbox-priority-view",
  INBOX_FOCUS_VIEW: "inbox-focus-view",
  SANDBOX_INSTABOX: "sandbox-instabox",
  INBOX_MAIL_VIEW: "inbox-mail-view",
  TIPS: "tips",
  CHIEF_OF_STAFF_ROUNDS: "chief-of-staff-rounds",
} as const;

export type Experiment = (typeof EXPERIMENT)[keyof typeof EXPERIMENT] | SyncSwitch;

export const GRADUATED_WORKSPACE_EXPERIMENT = {
  DESCRIPTIONS: "descriptions",
  HARNESS_SWITCH: "harness-switch",
  GEMINI: "gemini",
  CUSTOM_MCP_SERVERS: "custom-mcp-servers",
} as const;

export const RETIRED_WORKSPACE_EXPERIMENT = {
  REPLY_BUTTONS: "reply-buttons",
} as const;

export type RetiredWorkspaceExperiment =
  (typeof RETIRED_WORKSPACE_EXPERIMENT)[keyof typeof RETIRED_WORKSPACE_EXPERIMENT];

export type GraduatedWorkspaceExperiment =
  (typeof GRADUATED_WORKSPACE_EXPERIMENT)[keyof typeof GRADUATED_WORKSPACE_EXPERIMENT];

const GRADUATED_ACCOUNT_EXPERIMENT = {
  SKILLS: "skills",
  INBOX_FEED: "inbox-feed",
  CURSOR: "cursor",
} as const;

type GraduatedAccountExperiment =
  (typeof GRADUATED_ACCOUNT_EXPERIMENT)[keyof typeof GRADUATED_ACCOUNT_EXPERIMENT];

export const GRADUATED_ACCOUNT_EXPERIMENTS_ON: Readonly<Record<GraduatedAccountExperiment, true>> =
  {
    [GRADUATED_ACCOUNT_EXPERIMENT.SKILLS]: true,
    [GRADUATED_ACCOUNT_EXPERIMENT.INBOX_FEED]: true,
    [GRADUATED_ACCOUNT_EXPERIMENT.CURSOR]: true,
  };

export const DESCRIPTIONS_GRADUATED_AT = Date.parse("2026-11-30T00:00:00Z");

export const HARNESS_SWITCH_GRADUATED_AT = Date.parse("2026-12-04T00:00:00Z");

export const GEMINI_GRADUATED_AT = Date.parse("2026-12-05T00:00:00Z");

export const CUSTOM_MCP_SERVERS_GRADUATED_AT = Date.parse("2026-12-04T00:00:00Z");

export const EXPERIMENT_SCOPE = {
  WORKSPACE: "workspace",
  ACCOUNT: "account",
} as const;

export type ExperimentScope = (typeof EXPERIMENT_SCOPE)[keyof typeof EXPERIMENT_SCOPE];

export interface ExperimentEntry {
  readonly key: Experiment;
  readonly flags?: readonly Experiment[];
  readonly scope: ExperimentScope;
  readonly listed: boolean;
  readonly name: string;
  readonly detail: string;
  readonly owner: string;
  readonly since: string;
}

export const EXPERIMENTS = [
  {
    key: SYNC_FAMILY.TASKS.switch,
    flags: SYNC_SWITCHES,
    scope: EXPERIMENT_SCOPE.ACCOUNT,
    listed: false,
    name: "Instant sync",
    detail:
      "Keep tasks, messages, and transcripts on this device so they open instantly. Applies the next time the app starts.",
    owner: "Charles",
    since: "2026-12-08",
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
    key: EXPERIMENT.QUIET_TASK_NUDGES,
    scope: EXPERIMENT_SCOPE.WORKSPACE,
    listed: true,
    name: "Nudge quiet tasks",
    detail:
      "When an In progress task goes quiet for 30 minutes with nothing waiting on anyone, its Manager or agent is asked to move it on.",
    owner: "Dean",
    since: "2026-12-10",
  },
  {
    key: EXPERIMENT.SANDBOX_INSTABOX,
    scope: EXPERIMENT_SCOPE.WORKSPACE,
    listed: false,
    name: "Instabox sandboxes",
    detail: "Start new cloud agents on Instabox sandboxes instead of the deployment's default.",
    owner: "Charles",
    since: "2026-12-13",
  },
  {
    key: EXPERIMENT.INBOX_VIEWS,
    scope: EXPERIMENT_SCOPE.ACCOUNT,
    listed: true,
    name: "Inbox views",
    detail:
      "Add the prototype Mail and Priority views beside Focus and Feed in the Inbox's view menu.",
    owner: "Dean",
    since: "2026-12-11",
  },
  {
    key: EXPERIMENT.INBOX_PRIORITY_VIEW,
    scope: EXPERIMENT_SCOPE.ACCOUNT,
    listed: false,
    name: "Priority Inbox",
    detail:
      "Open the Inbox on Chief of Staff's ranking: Now, Next, and Later, each ask with its reason.",
    owner: "Dean",
    since: "2026-12-11",
  },
  {
    key: EXPERIMENT.INBOX_FOCUS_VIEW,
    scope: EXPERIMENT_SCOPE.ACCOUNT,
    listed: false,
    name: "Inbox Focus view",
    detail: "Open the Inbox on Focus, one card at a time.",
    owner: "Dean",
    since: "2026-12-11",
  },
  {
    key: EXPERIMENT.INBOX_MAIL_VIEW,
    scope: EXPERIMENT_SCOPE.ACCOUNT,
    listed: false,
    name: "Inbox Mail view",
    detail: "Open the Inbox on Mail: a list of threads beside the one you picked.",
    owner: "Charles",
    since: "2026-12-13",
  },
  {
    key: EXPERIMENT.TIPS,
    scope: EXPERIMENT_SCOPE.ACCOUNT,
    listed: true,
    name: "Tips",
    detail: "Show tips about features you haven't tried yet at the bottom of the sidebar.",
    owner: "Dean",
    since: "2026-12-16",
  },
  {
    key: EXPERIMENT.CHIEF_OF_STAFF_ROUNDS,
    scope: EXPERIMENT_SCOPE.ACCOUNT,
    listed: false,
    name: "Chief of Staff rounds",
    detail:
      "Your Chief of Staff looks over your work on its own through the day, from an 8 AM morning round, and speaks only when something is worth your time.",
    owner: "Dean",
    since: "2026-12-18",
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

export const EXPERIMENT_LIST: readonly Experiment[] = [
  ...Object.values(EXPERIMENT),
  ...SYNC_SWITCHES,
];

export const isExperiment = Schema.is(Schema.Literals(EXPERIMENT_LIST));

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

export function experimentFlags(experiment: Experiment): readonly Experiment[] {
  const entry: ExperimentEntry | undefined = EXPERIMENTS.find((each) => each.key === experiment);

  return entry?.flags ?? [experiment];
}

export function experimentSwitchOn(choices: ExperimentChoices, experiment: Experiment): boolean {
  return experimentFlags(experiment).every((flag) => choices[flag] === true);
}

export function experimentOn<Key extends Experiment>(
  choices: { readonly [Each in Key]?: boolean },
  experiment: NoInfer<Key>,
): boolean {
  return choices[experiment] === true;
}

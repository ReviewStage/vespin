import { SYNC_SWITCHES, type SyncSwitch } from "@repo/features/sync-families";
import type { UnparsedWireValue } from "@repo/wire";
import { Option, Schema } from "effect";

export const EXPERIMENT = {
  QUIET_TASK_NUDGES: "quiet-task-nudges",
  INBOX_VIEWS: "inbox-views",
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
  SANDBOX_INSTABOX: "sandbox-instabox",
} as const;

export type RetiredWorkspaceExperiment =
  (typeof RETIRED_WORKSPACE_EXPERIMENT)[keyof typeof RETIRED_WORKSPACE_EXPERIMENT];

export type GraduatedWorkspaceExperiment =
  (typeof GRADUATED_WORKSPACE_EXPERIMENT)[keyof typeof GRADUATED_WORKSPACE_EXPERIMENT];

const GRADUATED_ACCOUNT_EXPERIMENT = {
  SUGGESTED_REPLIES: "suggested-replies",
} as const;

type GraduatedAccountExperiment =
  (typeof GRADUATED_ACCOUNT_EXPERIMENT)[keyof typeof GRADUATED_ACCOUNT_EXPERIMENT];

export const GRADUATED_ACCOUNT_EXPERIMENTS_ON: Readonly<Record<GraduatedAccountExperiment, true>> =
  {
    [GRADUATED_ACCOUNT_EXPERIMENT.SUGGESTED_REPLIES]: true,
  };

export const DESCRIPTIONS_GRADUATED_AT = Date.parse("2026-11-30T00:00:00Z");

export const HARNESS_SWITCH_GRADUATED_AT = Date.parse("2026-12-04T00:00:00Z");

export const GEMINI_GRADUATED_AT = Date.parse("2026-12-05T00:00:00Z");

export const CUSTOM_MCP_SERVERS_GRADUATED_AT = Date.parse("2026-12-04T00:00:00Z");

export const WORKSPACE_EXPERIMENT_LIST = [EXPERIMENT.QUIET_TASK_NUDGES] as const;

export type WorkspaceExperiment = (typeof WORKSPACE_EXPERIMENT_LIST)[number];

export const isWorkspaceExperiment = Schema.is(Schema.Literals(WORKSPACE_EXPERIMENT_LIST));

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

const isSyncSwitch = Schema.is(Schema.Literals(SYNC_SWITCHES));

export function flagOn(choices: ExperimentChoices, flag: Experiment): boolean {
  return isSyncSwitch(flag) ? choices[flag] !== false : choices[flag] === true;
}

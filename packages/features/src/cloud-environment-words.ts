import { RUNNER_ENV } from "@repo/agent-runner/protocol";
import { Schema } from "effect";
import { PRODUCT_NAME } from "./product-name.js";
import { type Noun, noMatchWords, noneYetWords } from "./words.js";
import {
  type WorkspaceVariable,
  workspaceVariableNameSchema,
} from "./workspace-environment-wire.js";
import type { CloudSetupScriptRun } from "./workspace-sandbox-setup-wire.js";

export const CLOUD_ENVIRONMENT_HEAD = {
  PAGE: "Cloud environment",
  SANDBOX: "Sandbox",
  VARIABLES: "Environment variables",
  INSTALL: "Install script",
  SETUP: "Setup scripts",
  REPOSITORIES: "Repositories",
  REPOSITORY_SETUP: "Setup script",
  ACTIONS: "Actions",
} as const;

export const SANDBOX_SIZE_WORDS = {
  SIZE: "Size",
  LOCKED: "Only an owner or admin can change this",
  READ_FAILED: "Couldn't load the sandbox size.",
} as const;

const VARIABLE: Noun = { one: "variable", many: "variables" };

export const VARIABLE_WORDS = {
  NONE: noneYetWords(VARIABLE),
  SEARCH: "Search variables",
  NO_MATCH: noMatchWords(VARIABLE),
  READ_FAILED: "Couldn't load the variables.",
  ADDED: "Added",
  UPDATED: "Updated",
  BY: "by",
  DELETE: "Delete variable",
  ADD: "Add variable",
  NAME: "Name",
  VALUE: "Value",
  KIND: "Type",
  SAVE: "Save",
  COPY_NAME: "Copy name",
  COPY_VALUE: "Copy value",
  MAKE_SECRET: "Make secret",
  NAME_SPELLING: "Use letters, digits, and _, not starting with a digit.",
  SAVING: "Saving…",
} as const;

export const SECRET_VARIABLE_WORDS = {
  LABEL: "Secret",
  DETAIL: "Its value is hidden once it's saved. Agents still get it.",
  SEAL_BODY:
    "Its value will be hidden from everyone in the workspace, for good. Agents still get it.",
} as const;

export const CONFIG_VARIABLE_WORDS = {
  LABEL: "Config",
  DETAIL: "Its value stays visible to everyone in the workspace.",
} as const;

export const VARIABLE_KIND = { SECRET: "secret", CONFIG: "config" } as const;

export type VariableKind = (typeof VARIABLE_KIND)[keyof typeof VARIABLE_KIND];

export const VARIABLE_KIND_LABEL = {
  [VARIABLE_KIND.SECRET]: SECRET_VARIABLE_WORDS.LABEL,
  [VARIABLE_KIND.CONFIG]: CONFIG_VARIABLE_WORDS.LABEL,
} as const satisfies Record<VariableKind, string>;

export function variableKind(variable: WorkspaceVariable): VariableKind {
  return variable.secret === false ? VARIABLE_KIND.CONFIG : VARIABLE_KIND.SECRET;
}

export const CLOUD_SCRIPT_WORDS = {
  INSTALL_CAPTION: "Install tools in every new cloud sandbox, runs with sudo.",
  INSTALL_NONE: "No install script yet",
  SETUP_NONE: "No setup scripts yet",
  REPOSITORY_SETUP_NONE: "No setup script yet",
  READ_FAILED: "Couldn't load the scripts.",
  NOT_RUN_SINCE: "Hasn't run since it was saved.",
} as const;

const SET_BY_VESPIN: ReadonlyMap<string, string> = new Map([
  [
    RUNNER_ENV.API_KEY,
    `${PRODUCT_NAME} sets ${RUNNER_ENV.API_KEY} for agents on an Anthropic API key, replacing this value.`,
  ],
  [
    RUNNER_ENV.OPENAI_API_KEY,
    `${PRODUCT_NAME} sets ${RUNNER_ENV.OPENAI_API_KEY} for agents on an OpenAI API key, replacing this value.`,
  ],
  [
    RUNNER_ENV.CLAUDE_TOKEN,
    `${PRODUCT_NAME} sets ${RUNNER_ENV.CLAUDE_TOKEN} for Claude agents on a plan, replacing this value.`,
  ],
  [
    RUNNER_ENV.BEARER,
    `${PRODUCT_NAME} sets ${RUNNER_ENV.BEARER} for every agent, so agents never see this value.`,
  ],
]);

export function setByVespinNote(name: string): string | undefined {
  return SET_BY_VESPIN.get(name);
}

export function variableCreatedAt(variable: WorkspaceVariable): number {
  return variable.createdAt ?? variable.updatedAt;
}

function variableChanged(variable: WorkspaceVariable): boolean {
  return variable.updatedBy !== undefined || variable.updatedAt > variableCreatedAt(variable);
}

export function variableChanger(variable: WorkspaceVariable): WorkspaceVariable["createdBy"] {
  return variableChanged(variable) ? variable.updatedBy : variable.createdBy;
}

export function variableChangeWord(variable: WorkspaceVariable): string {
  return variableChanged(variable) ? VARIABLE_WORDS.UPDATED : VARIABLE_WORDS.ADDED;
}

export function variableDeleteTitle(name: string): string {
  return `Delete ${name}?`;
}

export function variableSealTitle(name: string): string {
  return `Make ${name} secret?`;
}

const isVariableName = Schema.is(workspaceVariableNameSchema);

export function variableAddProblem(
  name: string,
  saved: readonly WorkspaceVariable[],
): string | undefined {
  if (!isVariableName(name)) return VARIABLE_WORDS.NAME_SPELLING;

  if (saved.some((variable) => variable.name === name)) return `${name} is saved already.`;

  return undefined;
}

export function scriptLastRunWords(run: CloudSetupScriptRun, savedAt: number, ran: string): string {
  if (run.ranAt < savedAt) return CLOUD_SCRIPT_WORDS.NOT_RUN_SINCE;

  return `Last ran ${ran} in ${run.agent.name}, exited ${run.exitCode}`;
}

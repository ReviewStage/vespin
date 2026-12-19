import { RUNNER_ENV } from "@repo/agent-runner/protocol";
import { Schema } from "effect";
import { PRODUCT_NAME } from "./product-name.js";
import { type Noun, noneYetWords } from "./words.js";
import {
  type WorkspaceVariable,
  workspaceVariableNameSchema,
} from "./workspace-environment-wire.js";
import type { CloudSetupScriptRun } from "./workspace-sandbox-setup-wire.js";

export const CLOUD_ENVIRONMENT_HEAD = {
  SANDBOX: "Sandbox",
  VARIABLES: "Environment variables",
  INSTALL: "Install script",
  SETUP: "Setup scripts",
  REPOSITORIES: "Repositories",
  REPOSITORY_SETUP: "Setup script",
  RUN_ACTIONS: "Run actions",
} as const;

export const SANDBOX_SIZE_WORDS = {
  CAPTION: "Running cloud agents switch to a new size the next time they start.",
  SIZE: "Size",
  LOCKED: "Only an owner or admin can change this",
  READ_FAILED: "Couldn't load the sandbox size.",
} as const;

const VARIABLE: Noun = { one: "variable", many: "variables" };

export const VARIABLE_WORDS = {
  NONE: noneYetWords(VARIABLE),
  READ_FAILED: "Couldn't load the variables.",
  ADDED: "Added",
  UPDATED: "Updated",
  BY: "by",
  DELETE: "Delete variable",
  ADD: "Add variable",
  NEXT: "Next",
  VALUE: "Value",
  NAME_SPELLING: "Use letters, digits, and _, not starting with a digit.",
  SAVING: "Saving…",
} as const;

export const SECRET_VARIABLE_WORDS = {
  LABEL: "Secret",
  DETAIL: "Its value is hidden once it's saved. Agents still get it.",
} as const;

export const CLOUD_SCRIPT_WORDS = {
  INSTALL_CAPTION: "Install tools in every new cloud sandbox, runs with sudo.",
  INSTALL_NONE: "No install script yet",
  SETUP_CAPTION: "Run in each new cloud sandbox after its repository is checked out.",
  SETUP_NONE: "No setup scripts yet",
  REPOSITORY_SETUP_CAPTION: "Runs in each new cloud sandbox after this repository is checked out.",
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

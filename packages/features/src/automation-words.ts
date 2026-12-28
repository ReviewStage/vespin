import {
  AUTOMATION_NEXT,
  automationNext,
  automationOwner,
  automationRanLine,
  automationRunLine,
  automationTriggerText,
  NO_RUNS_WORDS,
} from "./automation-list-model.js";
import {
  AUTOMATION_CALL_FAILURE,
  type AutomationCallFailure,
  type AutomationView,
} from "./automation-view.js";
import {
  AUTOMATION_PAUSED_REASON,
  AUTOMATION_SCOPE,
  type AutomationPausedReason,
  type AutomationScope,
  type AutomationSummary,
} from "./automation-wire.js";
import { PRODUCT_NAME } from "./product-name.js";
import { momentText, scheduledText } from "./time-format.js";
import { loadingWords, noneYetWords, TERM } from "./words.js";

export const READING_AUTOMATIONS = loadingWords("your automations");

export const AUTOMATION_SAVE_REFUSAL_WORDS = {
  [AUTOMATION_CALL_FAILURE.UNANSWERED]: "The automation could not be saved. Try again.",
  [AUTOMATION_CALL_FAILURE.NOT_FOUND]: "This automation, or its workspace, is gone.",
  [AUTOMATION_CALL_FAILURE.NO_REPOSITORY]: "Choose the repository whose events start it.",
  [AUTOMATION_CALL_FAILURE.REPOSITORY_NOT_REACHABLE]: `${PRODUCT_NAME} cannot reach that repository from this workspace on GitHub.`,
  [AUTOMATION_CALL_FAILURE.INVALID]:
    "The automation could not be saved as written. Check its schedule, its prompt, and that you can run its model.",
  [AUTOMATION_CALL_FAILURE.NOT_PERMITTED]:
    "Only its creator, or the workspace's owners and admins, can change it.",
  [AUTOMATION_CALL_FAILURE.TRIGGER_UNAVAILABLE]: `${PRODUCT_NAME} cannot receive this trigger's events here. Choose another trigger.`,
  [AUTOMATION_CALL_FAILURE.TRIGGER_NOT_CONNECTED]:
    "This workspace has not connected the integration its trigger uses. Connect it in Workspace settings, or choose another trigger.",
} as const satisfies Record<AutomationCallFailure, string>;

export const AUTOMATION_RUN_REFUSAL_WORDS = {
  ...AUTOMATION_SAVE_REFUSAL_WORDS,
  [AUTOMATION_CALL_FAILURE.UNANSWERED]: "Couldn't run the automation.",
  [AUTOMATION_CALL_FAILURE.NOT_PERMITTED]:
    "Only its creator, or the workspace's owners and admins, can run it.",
} as const satisfies Record<AutomationCallFailure, string>;

export const AUTOMATION_DELETE_REFUSAL_WORDS = {
  [AUTOMATION_CALL_FAILURE.UNANSWERED]: "Couldn't delete the automation.",
  [AUTOMATION_CALL_FAILURE.NOT_FOUND]: "This automation, or its workspace, is gone.",
  [AUTOMATION_CALL_FAILURE.NO_REPOSITORY]: "Couldn't delete the automation.",
  [AUTOMATION_CALL_FAILURE.REPOSITORY_NOT_REACHABLE]: "Couldn't delete the automation.",
  [AUTOMATION_CALL_FAILURE.INVALID]: "Couldn't delete the automation.",
  [AUTOMATION_CALL_FAILURE.NOT_PERMITTED]:
    "Only its creator, or the workspace's owners and admins, can delete it.",
  [AUTOMATION_CALL_FAILURE.TRIGGER_UNAVAILABLE]: "Couldn't delete the automation.",
  [AUTOMATION_CALL_FAILURE.TRIGGER_NOT_CONNECTED]: "Couldn't delete the automation.",
} as const satisfies Record<AutomationCallFailure, string>;

export const AUTOMATION_DELETE_WORDS = {
  BODY: "Its schedule stops and its run history goes. Agents its runs started stay.",
  VERB: "Delete automation",
  RUNNING: "Deleting",
} as const;

export function automationDeleteTitle(name: string | undefined): string {
  return `Delete ${name ?? "this automation"}?`;
}

export const AUTOMATION_SUGGESTION_WORDS = {
  SUGGESTED: "Suggested",
  CONNECT_SENTRY: "Connect Sentry",
  ASK_SENTRY: "Ask an owner or admin to connect Sentry",
} as const;

export const AUTOMATION_TAKE_OVER_WORDS = {
  ACT: "Take over",
  REFUSED: "Couldn't take over this automation.",
} as const;

export function automationToggleRefusal(
  answer: AutomationView | { readonly failure: AutomationCallFailure },
  enabled: boolean,
): string | undefined {
  if (!("failure" in answer)) return undefined;

  if (answer.failure === AUTOMATION_CALL_FAILURE.NOT_PERMITTED) {
    return AUTOMATION_SAVE_REFUSAL_WORDS[AUTOMATION_CALL_FAILURE.NOT_PERMITTED];
  }

  return enabled ? "Could not turn it on. Try again." : "Could not turn it off. Try again.";
}

const NEXT_LABEL = "Next: ";

function dueText(at: number, now: number): string {
  return `${NEXT_LABEL}${scheduledText(at, now)}`;
}

const AUTOMATION_PAUSED_WORDS = {
  [AUTOMATION_PAUSED_REASON.IDLE]: "Paused while away",
  [AUTOMATION_PAUSED_REASON.FAILURES]: "Paused after failed runs",
} as const satisfies Record<AutomationPausedReason, string>;

const OFF_WORD = "Off";

function offWords(automation: AutomationSummary): string {
  const reason = automation.pausedFor;

  return reason === undefined || reason === null ? OFF_WORD : AUTOMATION_PAUSED_WORDS[reason];
}

export function automationNextText(automation: AutomationSummary, now: number): string | undefined {
  const next = automationNext(automation);

  switch (next.kind) {
    case AUTOMATION_NEXT.OFF:
      return offWords(automation);
    case AUTOMATION_NEXT.RAN:
      return "Ran once";
    case AUTOMATION_NEXT.EVENT:
      return undefined;
    case AUTOMATION_NEXT.UNSCHEDULED:
      return "Not scheduled";
    case AUTOMATION_NEXT.AT:
      return dueText(next.at, now);
  }
}

export function automationOwnerName(
  owner: AutomationScope,
  workspaceName: string | undefined,
  mine: boolean,
): string {
  if (owner === AUTOMATION_SCOPE.WORKSPACE) return workspaceName ?? "Workspace";

  return mine ? "Only you" : "Personal";
}

export function automationOwnerFor(
  owner: AutomationScope,
  workspaceName: string | undefined,
  mine: boolean,
): string {
  if (owner === AUTOMATION_SCOPE.WORKSPACE) return `for ${workspaceName ?? "the workspace"}`;

  return mine ? "just for you" : "just for its creator";
}

export function automationOwnerLine(
  automation: AutomationSummary,
  workspaceName: string | undefined,
): string {
  const words = automationOwnerFor(
    automationOwner(automation),
    workspaceName,
    automation.mine === true,
  );

  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`;
}

function automationNarrowLine(automation: AutomationSummary, trigger: string, now: number): string {
  const next = automationNext(automation);

  if (next.kind !== AUTOMATION_NEXT.AT) return trigger;
  const sameYear = new Date(next.at).getFullYear() === new Date(now).getFullYear();
  const when = sameYear ? dueText(next.at, now) : `${NEXT_LABEL}${momentText(next.at)}`;

  return `${when} (${trigger})`;
}

export const AUTOMATION_PHONE_WORDS = {
  TITLE: "Automations",
  FAILED: "Couldn't load the automations.",
  EMPTY: noneYetWords(TERM.AUTOMATION),
  SEARCH: "Search automations",
  NO_MATCH: "No automations match.",
  GONE: AUTOMATION_SAVE_REFUSAL_WORDS[AUTOMATION_CALL_FAILURE.NOT_FOUND],
  RUN_NOW: "Run now",
  TURN_ON: "Turn on",
  TURN_OFF: "Turn off",
  ON: "On",
  TRIGGER: "Trigger",
  PROMPT: "Prompt",
  RUNS: "Recent runs",
  NO_RUNS: NO_RUNS_WORDS,
  RUNS_FAILED: "Couldn't load the runs.",
  READING_RUNS: loadingWords("the runs"),
  OLDER_RUNS_FAILED: "Couldn't load older runs.",
  NEVER_RAN: "Hasn't run yet",
  NO_REPOSITORY: "Works in no repository",
  MORE: "More",
  EDIT: "Edit",
  COPY_LINK: "Copy link",
  DELETE: "Delete",
  NEXT_RUNS: "Next runs",
  COPY_URL: "Copy URL",
  WHERE_IT_RUNS: "Where it runs",
  REPOSITORY: "Repository",
  NO_REPOSITORY_VALUE: "None",
  RUNS_LAND_IN: "Runs land in",
  NEW_AGENT: "New agent each run",
  SAME_AGENT: "Same agent",
  FIRST_RUN_AGENT: "Started by its first run",
  MODEL: "Model",
  DEFAULT_MODEL: "Your default",
  ARCHIVE_SUCCESSFUL: "Mark finished runs Done",
  YES: "On",
  NO: "Off",
  SHARING: "Sharing",
  OWNER: "Owner",
  CREATED_BY: "Created by",
  FORMER_MEMBER: "Former member",
  ALL_RUNS: "All runs",
} as const;

export function automationPhoneLine(automation: AutomationSummary, now: number): string {
  const trigger = automationTriggerText(automation.trigger, automation.repositories ?? [], now);
  const ran = automationNext(automation).kind === AUTOMATION_NEXT.RAN ? automation.lastRun : null;

  if (ran !== null) return automationRanLine(ran);

  return automation.enabled
    ? automationNarrowLine(automation, trigger, now)
    : `${offWords(automation)} · ${trigger}`;
}

export const AUTOMATION_FINISHED = "Finished";

export function automationLastRunWords(automation: AutomationSummary): string {
  const run = automation.lastRun;

  return run === null ? AUTOMATION_PHONE_WORDS.NEVER_RAN : `Last run: ${automationRunLine(run)}`;
}

export function automationWhereWords(automation: AutomationSummary): string {
  if (automation.taskName !== null) return `On ${automation.taskName}`;
  const repositories = automation.repositories ?? [];

  return repositories.length === 0
    ? AUTOMATION_PHONE_WORDS.NO_REPOSITORY
    : `In ${repositories.join(", ")}`;
}

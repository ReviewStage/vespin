import { AGENT_TOOL } from "./agent-tools.js";
import { AUTOMATION_PRESET, type AutomationPresetName } from "./automation-preset-name.js";
import { SCHEDULE_PRESET } from "./automation-schedule.js";
import {
  AUTOMATION_TARGET,
  AUTOMATION_TRIGGER,
  type AutomationTargetKind,
  GITHUB_TRIGGER_EVENT,
  type GitHubTriggerEvent,
  type IntegrationTrigger,
} from "./automation-wire.js";
import { INBOX_BOUNDS, INBOX_TOOL } from "./inbox-wire.js";
import { SENTRY_TRIGGER_EVENT, TRIGGER_PROVIDER } from "./trigger-catalog.js";

export {
  AUTOMATION_PRESET,
  type AutomationPresetName,
  BUILT_IN_AUTOMATION,
  type BuiltInAutomation,
  type StoredAutomationPreset,
} from "./automation-preset-name.js";

type AutomationPresetTrigger =
  | { readonly kind: typeof AUTOMATION_TRIGGER.SCHEDULE; readonly cron: string }
  | {
      readonly kind: typeof AUTOMATION_TRIGGER.GITHUB;
      readonly event: GitHubTriggerEvent;
      readonly defaultBranch: boolean;
    }
  | IntegrationTrigger;

export interface AutomationPreset {
  readonly name: string;
  readonly description: string;
  readonly trigger: AutomationPresetTrigger;
  readonly prompt: string;
  readonly target: AutomationTargetKind;
  readonly archiveSuccessful: boolean;
  readonly inRepository: boolean;
  readonly forWorkspace: boolean;
}

const DIGEST_DAYS = 7;

const MEMORY_DIGEST_PROMPT = `Post the memories this workspace kept or corrected in the last ${DIGEST_DAYS} days as one Inbox thread, so its members see what the agents learned, delete the ones they mark, and merge copies.

1. Call \`${AGENT_TOOL.LIST_MEMORIES}\` with \`since\` set to ${DIGEST_DAYS} days before now, as a time with its offset, and read every page through \`nextOffset\`. A memory whose \`keptAt\` is before that time was corrected this week; every other one is new.
2. If it answers no memories, or the memory tools are refused or unavailable, stop here and post nothing.
3. Post one thread with \`${INBOX_TOOL.POST}\`, titled "Memory digest" with the week it covers, such as "Memory digest, Nov 2 to 9". Group the memories by the task each came from, under a heading that mentions that task, and put the memories with no task last, under "No task". Quote each memory word for word as a block quote, with its id in code after it, and mark the ones corrected this week as corrected.
4. Find copies: for each memory of the week, call \`${AGENT_TOOL.SEARCH_MEMORY}\` with its subject's words to gather memories of any age that state the same fact, putting no memory in two groups: a memory two searches find stays in the first group that found it. Add a "Merge these?" section listing each group of copies, each quoted with its id, under one proposed wording that keeps everything true the group says.
5. End the thread with a decide ask, \`multiple: true\`, asking which memories to delete and which groups to merge, with one option per memory, its label the memory's opening words and its detail its id, and one per group, its label "Merge" and the proposed wording's opening words. Recommend none. A decide holds 2 to ${INBOX_BOUNDS.MAX_OPTIONS} options, so where the week kept one memory, offer it beside "Keep it", and where the memories and groups together pass ${INBOX_BOUNDS.MAX_OPTIONS}, number them in the thread and ask for an answer in their own words naming the numbers to delete and the groups to merge instead.
6. Once a member answers, for each group they chose to merge, call \`${AGENT_TOOL.SAVE_MEMORY}\` with the proposed wording and \`replaces\` set to one memory of the group, and only where it answers accepted, call \`${AGENT_TOOL.FORGET_MEMORY}\` with each other memory of the group but the one it answered. Then call \`${AGENT_TOOL.FORGET_MEMORY}\` with the id of each memory they chose to delete that is in no group they chose to merge. Then reply on the thread under the same key, quoting each memory you deleted and each wording you merged, and saying which, if any, were refused and why, and which memories they chose to delete were kept because their group's merge was refused. Where they chose none, reply that nothing changed.

Change no memory but the ones a member chose to delete or merge, and post nothing else.`;

const RED_MAIN_TRIAGE_PROMPT = `A check failed on this repository's default branch. Find out why and tell the workspace once.

1. Read the failed check's logs at the commit this run names. If the check has since passed on a newer commit of the branch, stop here and post nothing.
2. Call \`${INBOX_TOOL.LIST}\` with your own agentId as \`of\` for your own threads. If one already reports this check failing for the same cause, post nothing new: where a newer commit or a new finding changes what it says, post it under that thread's key, and otherwise post nothing at all.
3. Find the cause: the commit that broke the check and the lines involved. Say plainly when it looks flaky, such as a timeout or a test that passes on a rerun of the same commit, and why you think so.
4. Where the fix is small and clear, open a pull request with it. Otherwise open none and change nothing.
5. Post one thread with \`${INBOX_TOOL.POST}\`, titled with the check's name and the branch, such as "Unit tests failing on main", saying the cause, the commit that broke it, whether it looks flaky, and the pull request if you opened one.

Post nothing else.`;

const SENTRY_ALERT_INVESTIGATION_PROMPT = `A Sentry alert fired on the issue this run names. Find out what broke and fix it where the fix is clear.

1. Read the issue: its error, its stack trace, and its latest events, with the Sentry tools you have. Where you have none, work from what this run says of the issue.
2. Find the code the stack trace runs through in this repository, and the cause. If the issue is already fixed on the default branch, say so in step 4 and change nothing.
3. Where the fix is clear, open a pull request with it, naming the Sentry issue and its cause in its description.
4. Post one thread with \`${INBOX_TOOL.POST}\`, titled with the issue's error, saying what you found: the cause as far as you got, the lines involved, and the pull request if you opened one, or what would fix it if you did not.

Post nothing else.`;

function memoryDigestPreset(): AutomationPreset {
  return {
    name: "Memory digest",
    description:
      "Every Monday, posts the memories agents kept or corrected that week to your Inbox, deletes the ones you mark, and merges the copies you approve.",
    trigger: { kind: AUTOMATION_TRIGGER.SCHEDULE, cron: SCHEDULE_PRESET.WEEKLY },
    prompt: MEMORY_DIGEST_PROMPT,
    target: AUTOMATION_TARGET.NEW_AGENT,
    archiveSuccessful: true,
    inRepository: false,
    forWorkspace: false,
  };
}

function redMainTriagePreset(): AutomationPreset {
  return {
    name: "Triage a red main",
    description:
      "When a check fails on the default branch, finds the cause and posts it to your Inbox, with a fix where it's small and clear.",
    trigger: {
      kind: AUTOMATION_TRIGGER.GITHUB,
      event: GITHUB_TRIGGER_EVENT.CHECK_FAILED,
      defaultBranch: true,
    },
    prompt: RED_MAIN_TRIAGE_PROMPT,
    target: AUTOMATION_TARGET.SAME_AGENT,
    archiveSuccessful: false,
    inRepository: true,
    forWorkspace: true,
  };
}

function sentryAlertInvestigationPreset(): AutomationPreset {
  return {
    name: "Investigate Sentry alerts",
    description:
      "When a Sentry alert fires, reads the issue and its stack trace, then opens a fix or posts what it found.",
    trigger: {
      kind: AUTOMATION_TRIGGER.INTEGRATION,
      provider: TRIGGER_PROVIDER.SENTRY,
      event: SENTRY_TRIGGER_EVENT.ALERT_TRIGGERED,
    },
    prompt: SENTRY_ALERT_INVESTIGATION_PROMPT,
    target: AUTOMATION_TARGET.NEW_AGENT,
    archiveSuccessful: true,
    inRepository: true,
    forWorkspace: true,
  };
}

export function automationPreset(name: AutomationPresetName): AutomationPreset {
  switch (name) {
    case AUTOMATION_PRESET.MEMORY_DIGEST:
      return memoryDigestPreset();
    case AUTOMATION_PRESET.RED_MAIN_TRIAGE:
      return redMainTriagePreset();
    case AUTOMATION_PRESET.SENTRY_ALERT_INVESTIGATION:
      return sentryAlertInvestigationPreset();
  }
}

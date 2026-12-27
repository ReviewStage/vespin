import {
  AUTOMATION_CALL_FAILURE,
  automationChangeParamsSchema,
  automationCreateParamsSchema,
  automationDeletedViewSchema,
  automationFollowSchema,
  automationIdParamsSchema,
  automationRunParamsSchema,
  automationRunsDailyParamsSchema,
  automationRunsDailyViewSchema,
  automationRunsOlderParamsSchema,
  automationRunsOlderViewSchema,
  automationRunViewSchema,
  automationViewSchema,
  automationWorkspaceRunsOlderParamsSchema,
  automationWorkspaceRunsOlderViewSchema,
} from "@repo/features/automation-view";
import { LIVE_READ } from "@repo/features/live-wire";
import { ACT } from "@repo/sync";
import { contractOf, declaredActs, hostAct } from "./declared-act.js";
import { followsContractOf, HOLD, liveFollow, liveFollows } from "./live-follow.js";

const UNANSWERED = { failure: AUTOMATION_CALL_FAILURE.UNANSWERED } as const;

export const AUTOMATION_ACTS = declaredActs({
  AUTOMATIONS_CREATE: hostAct({
    input: automationCreateParamsSchema,
    output: automationViewSchema,
    refusal: "Could not make the automation on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
    unanswered: UNANSWERED,
  }),
  AUTOMATIONS_CHANGE: hostAct({
    input: automationChangeParamsSchema,
    output: automationViewSchema,
    refusal: "Could not change the automation on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
    unanswered: UNANSWERED,
  }),
  AUTOMATIONS_DELETE: hostAct({
    input: automationIdParamsSchema,
    output: automationDeletedViewSchema,
    refusal: "Could not delete the automation on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
    unanswered: UNANSWERED,
  }),
  AUTOMATIONS_RUN: hostAct({
    input: automationRunParamsSchema,
    output: automationRunViewSchema,
    refusal: "Could not run the automation on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
    unanswered: UNANSWERED,
  }),
  AUTOMATIONS_NEW_WEBHOOK_SECRET: hostAct({
    input: automationIdParamsSchema,
    output: automationViewSchema,
    refusal: "Could not make a new webhook secret on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
    unanswered: UNANSWERED,
  }),
  AUTOMATIONS_RUNS_OLDER: hostAct({
    input: automationRunsOlderParamsSchema,
    output: automationRunsOlderViewSchema,
    refusal: "Could not read the automation's earlier runs on this system.",
    panelOnly: true,
    door: ACT.READ,
    unanswered: UNANSWERED,
  }),
  AUTOMATIONS_RUNS_DAILY: hostAct({
    input: automationRunsDailyParamsSchema,
    output: automationRunsDailyViewSchema,
    refusal: "Could not read the automation's daily runs on this system.",
    panelOnly: true,
    door: ACT.READ,
    unanswered: UNANSWERED,
  }),
  AUTOMATIONS_WORKSPACE_RUNS_OLDER: hostAct({
    input: automationWorkspaceRunsOlderParamsSchema,
    output: automationWorkspaceRunsOlderViewSchema,
    refusal: "Could not read the workspace's earlier runs on this system.",
    panelOnly: true,
    door: ACT.READ,
    unanswered: UNANSWERED,
  }),
});

export const AUTOMATION_FOLLOWS = liveFollows({
  AUTOMATIONS_FOLLOW: liveFollow({
    slice: LIVE_READ.AUTOMATIONS,
    alsoTold: [LIVE_READ.AUTOMATION_RUNS, LIVE_READ.AUTOMATION_WORKSPACE_RUNS],
    hold: HOLD.WINDOW,
    key: automationFollowSchema,
    refusal: "Could not follow the automations on this system.",
    panelOnly: true,
    retry: {
      name: "AUTOMATIONS_RETRY",
      refusal: "Could not read the automations again on this system.",
    },
  }),
});

export const automationActsContract = {
  ...contractOf(AUTOMATION_ACTS),
  ...followsContractOf(AUTOMATION_FOLLOWS),
};

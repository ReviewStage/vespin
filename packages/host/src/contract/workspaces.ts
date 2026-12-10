import {
  billingActivityAnswerSchema,
  billingActivityRequestSchema,
  billingBreakdownAnswerSchema,
  billingDailyUsageAnswerSchema,
  billingMemberUsageAnswerSchema,
  billingMonthRequestSchema,
  billingRangeRequestSchema,
  billingStatusAnswerSchema,
  billingTokensAnswerSchema,
} from "@repo/features/billing-wire";
import {
  githubRepositoriesAnswerSchema,
  workspaceTokenRepositorySchema,
} from "@repo/features/github-repositories-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import { workspaceSentryAnswerSchema } from "@repo/features/sentry-install-wire";
import { workspaceSlackBotAnswerSchema } from "@repo/features/slack-bot-wire";
import {
  tasksWorkspaceAppRepositorySetParamsSchema,
  tasksWorkspaceCreateParamsSchema,
  tasksWorkspaceDeleteParamsSchema,
  tasksWorkspaceExperimentSetParamsSchema,
  tasksWorkspaceInvitationCancelParamsSchema,
  tasksWorkspaceInviteParamsSchema,
  tasksWorkspaceLeaveParamsSchema,
  tasksWorkspaceMemberRemoveParamsSchema,
  tasksWorkspaceMemberRoleParamsSchema,
  tasksWorkspaceParamsSchema,
  tasksWorkspacePhotoSetParamsSchema,
  tasksWorkspacePullRequestFooterSetParamsSchema,
  tasksWorkspaceRenameParamsSchema,
  tasksWorkspaceSentryDisconnectParamsSchema,
  tasksWorkspaceSlackBotChannelParamsSchema,
  tasksWorkspaceSlackBotNotificationsParamsSchema,
  tasksWorkspaceSlackBotRepositoryParamsSchema,
  tasksWorkspaceSlugSetParamsSchema,
  tasksWorkspaceTokenRepositoriesParamsSchema,
  tasksWorkspaceTokenRepositorySetParamsSchema,
  tasksWorkspaceTransferParamsSchema,
  workspacePeopleFollowSchema,
} from "@repo/features/tasks-view";
import {
  workspaceEnvironmentAnswerSchema,
  workspaceVariableDeleteRequestSchema,
  workspaceVariablePutRequestSchema,
  workspaceVariablesSaveRequestSchema,
} from "@repo/features/workspace-environment-wire";
import { workspaceInvitationSchema } from "@repo/features/workspace-invitation-wire";
import {
  workspaceInstallScriptPutRequestSchema,
  workspaceRepositorySetupPutRequestSchema,
  workspaceRunActionsPutRequestSchema,
  workspaceSandboxSetupAnswerSchema,
} from "@repo/features/workspace-sandbox-setup-wire";
import {
  workspaceSandboxSizeAnswerSchema,
  workspaceSandboxSizePutRequestSchema,
} from "@repo/features/workspace-sandbox-size-wire";
import {
  workspaceMachinesAnswerSchema,
  workspaceMachinesRequestSchema,
  workspaceMemberSchema,
  workspaceSchema,
} from "@repo/features/workspace-wire";
import { WORKSPACE_EXPERIMENT_LIST } from "@repo/settings";
import { ACT } from "@repo/sync";
import { Schema as EffectSchema } from "effect";
import { contractOf, declaredActs, hostAct } from "./declared-act.js";
import { followsContractOf, HOLD, liveFollow, liveFollows } from "./live-follow.js";

const members = EffectSchema.Array(workspaceMemberSchema);

export const WORKSPACE_ACTS = declaredActs({
  WORKSPACE_CREATE: hostAct({
    input: tasksWorkspaceCreateParamsSchema,
    output: workspaceSchema,
    refusal: "Could not make that workspace on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
  }),
  WORKSPACE_RENAME: hostAct({
    input: tasksWorkspaceRenameParamsSchema,
    output: workspaceSchema,
    refusal: "Could not rename that workspace on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
  }),
  WORKSPACE_EXPERIMENT_SET: hostAct({
    input: EffectSchema.Struct({
      ...tasksWorkspaceExperimentSetParamsSchema.fields,
      experiment: EffectSchema.Literals(WORKSPACE_EXPERIMENT_LIST),
    }),
    output: workspaceSchema,
    refusal: "Could not change that experiment on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
  }),
  WORKSPACE_PULL_REQUEST_FOOTER_SET: hostAct({
    input: tasksWorkspacePullRequestFooterSetParamsSchema,
    output: workspaceSchema,
    refusal: "Could not change the pull request footer on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
  }),
  WORKSPACE_INVITE: hostAct({
    input: tasksWorkspaceInviteParamsSchema,
    output: workspaceInvitationSchema,
    refusal: "Could not invite that address on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
  }),
  WORKSPACE_INVITATION_CANCEL: hostAct({
    input: tasksWorkspaceInvitationCancelParamsSchema,
    output: EffectSchema.Array(workspaceInvitationSchema),
    refusal: "Could not cancel that invitation on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
  }),
  WORKSPACE_GITHUB_CONNECT: hostAct({
    input: tasksWorkspaceParamsSchema,
    output: EffectSchema.String,
    portOutput: EffectSchema.Void,
    refusal: "Could not connect GitHub to that workspace on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
    byHand: true,
  }),
  WORKSPACE_SENTRY_INSTALL: hostAct({
    input: tasksWorkspaceParamsSchema,
    output: EffectSchema.String,
    portOutput: EffectSchema.Void,
    refusal: "Could not install Sentry for that workspace on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
    byHand: true,
  }),
  WORKSPACE_GITHUB_DISCONNECT: hostAct({
    input: tasksWorkspaceParamsSchema,
    output: EffectSchema.Void,
    refusal: "Could not disconnect GitHub from that workspace on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
  }),
  WORKSPACE_SENTRY_DISCONNECT: hostAct({
    input: tasksWorkspaceSentryDisconnectParamsSchema,
    output: workspaceSentryAnswerSchema,
    refusal: "Could not disconnect Sentry from that workspace on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
  }),
  WORKSPACE_SLACK_BOT_INSTALL: hostAct({
    input: tasksWorkspaceParamsSchema,
    output: EffectSchema.String,
    portOutput: EffectSchema.Void,
    refusal: "Could not open Slack to connect that workspace on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
    byHand: true,
  }),
  WORKSPACE_SLACK_BOT_DISCONNECT: hostAct({
    input: tasksWorkspaceParamsSchema,
    output: workspaceSlackBotAnswerSchema,
    refusal: "Could not disconnect the Slack bot from that workspace on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
  }),
  WORKSPACE_SLACK_BOT_NOTIFICATIONS: hostAct({
    input: tasksWorkspaceSlackBotNotificationsParamsSchema,
    output: workspaceSlackBotAnswerSchema,
    refusal: "Could not change your Slack notifications on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
  }),
  WORKSPACE_SLACK_BOT_REPOSITORY: hostAct({
    input: tasksWorkspaceSlackBotRepositoryParamsSchema,
    output: workspaceSlackBotAnswerSchema,
    refusal: "Could not change the Slack bot's default repository on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
  }),
  WORKSPACE_SLACK_BOT_CHANNEL: hostAct({
    input: tasksWorkspaceSlackBotChannelParamsSchema,
    output: workspaceSlackBotAnswerSchema,
    refusal:
      "Could not change that channel. Check that the bot is still in Slack and that GitHub still reaches its repository.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
  }),
  WORKSPACE_MEMBER_REMOVE: hostAct({
    input: tasksWorkspaceMemberRemoveParamsSchema,
    output: members,
    refusal: "Could not remove that member on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
  }),
  WORKSPACE_MEMBER_ROLE: hostAct({
    input: tasksWorkspaceMemberRoleParamsSchema,
    output: members,
    refusal: "Could not change that member's role on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
  }),
  WORKSPACE_TRANSFER: hostAct({
    input: tasksWorkspaceTransferParamsSchema,
    output: members,
    refusal: "Could not transfer that workspace on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
  }),
  WORKSPACE_LEAVE: hostAct({
    input: tasksWorkspaceLeaveParamsSchema,
    output: EffectSchema.Void,
    refusal: "Could not leave that workspace on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
  }),
  WORKSPACE_DELETE: hostAct({
    input: tasksWorkspaceDeleteParamsSchema,
    output: EffectSchema.Void,
    refusal: "Could not delete that workspace on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
  }),
  WORKSPACE_PHOTO_SET: hostAct({
    input: tasksWorkspacePhotoSetParamsSchema,
    output: workspaceSchema,
    refusal: "Could not change that workspace's photo on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
  }),
  WORKSPACE_SLUG_SET: hostAct({
    input: tasksWorkspaceSlugSetParamsSchema,
    output: workspaceSchema,
    refusal: "Could not change that workspace's link on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
  }),
  WORKSPACE_TOKEN_REPOSITORY_SET: hostAct({
    input: tasksWorkspaceTokenRepositorySetParamsSchema,
    output: EffectSchema.Array(workspaceTokenRepositorySchema),
    refusal: "Could not change that workspace's repositories on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
  }),
  WORKSPACE_APP_REPOSITORY_SET: hostAct({
    input: tasksWorkspaceAppRepositorySetParamsSchema,
    output: githubRepositoriesAnswerSchema,
    refusal: "Could not change that workspace's repositories on this system.",
    panelOnly: true,
    door: ACT.ROW_WRITE,
  }),
  WORKSPACE_ENVIRONMENT_LIST: hostAct({
    input: tasksWorkspaceParamsSchema,
    output: workspaceEnvironmentAnswerSchema,
    refusal: "Could not read that workspace's environment on this system.",
    panelOnly: true,
    door: ACT.READ,
  }),
  WORKSPACE_ENVIRONMENT_PUT: hostAct({
    input: workspaceVariablePutRequestSchema,
    output: workspaceEnvironmentAnswerSchema,
    refusal: "Could not save that variable on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
  }),
  WORKSPACE_ENVIRONMENT_SAVE: hostAct({
    input: workspaceVariablesSaveRequestSchema,
    output: workspaceEnvironmentAnswerSchema,
    refusal: "Could not save those variables on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
  }),
  WORKSPACE_ENVIRONMENT_DELETE: hostAct({
    input: workspaceVariableDeleteRequestSchema,
    output: workspaceEnvironmentAnswerSchema,
    refusal: "Could not delete that variable on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
  }),
  WORKSPACE_SANDBOX_SETUP_READ: hostAct({
    input: tasksWorkspaceParamsSchema,
    output: workspaceSandboxSetupAnswerSchema,
    refusal: "Could not read that workspace's cloud setup on this system.",
    panelOnly: true,
    door: ACT.READ,
  }),
  WORKSPACE_INSTALL_SCRIPT_PUT: hostAct({
    input: workspaceInstallScriptPutRequestSchema,
    output: workspaceSandboxSetupAnswerSchema,
    refusal: "Could not save that install script on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
  }),
  WORKSPACE_REPOSITORY_SETUP_PUT: hostAct({
    input: workspaceRepositorySetupPutRequestSchema,
    output: workspaceSandboxSetupAnswerSchema,
    refusal: "Could not save that setup script on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
  }),
  WORKSPACE_RUN_ACTIONS_PUT: hostAct({
    input: workspaceRunActionsPutRequestSchema,
    output: workspaceSandboxSetupAnswerSchema,
    refusal: "Could not save those run actions on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
  }),
  WORKSPACE_SANDBOX_SIZE_READ: hostAct({
    input: tasksWorkspaceParamsSchema,
    output: workspaceSandboxSizeAnswerSchema,
    refusal: "Could not read that workspace's sandbox size on this system.",
    panelOnly: true,
    door: ACT.READ,
  }),
  WORKSPACE_SANDBOX_SIZE_PUT: hostAct({
    input: workspaceSandboxSizePutRequestSchema,
    output: workspaceSandboxSizeAnswerSchema,
    refusal: "Could not save that sandbox size on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
  }),
  WORKSPACE_BILLING_STATUS: hostAct({
    input: tasksWorkspaceParamsSchema,
    output: billingStatusAnswerSchema,
    refusal: "Could not read that workspace's billing on this system.",
    panelOnly: true,
    door: ACT.READ,
  }),
  WORKSPACE_BILLING_MEMBERS: hostAct({
    input: tasksWorkspaceParamsSchema,
    output: billingMemberUsageAnswerSchema,
    refusal: "Could not read that workspace's usage by member on this system.",
    panelOnly: true,
    door: ACT.READ,
  }),
  WORKSPACE_BILLING_DAILY: hostAct({
    input: billingMonthRequestSchema,
    output: billingDailyUsageAnswerSchema,
    refusal: "Could not read that workspace's usage by day on this system.",
    panelOnly: true,
    door: ACT.READ,
  }),
  WORKSPACE_BILLING_BREAKDOWN: hostAct({
    input: billingMonthRequestSchema,
    output: billingBreakdownAnswerSchema,
    refusal: "Could not read that workspace's usage by repository on this system.",
    panelOnly: true,
    door: ACT.READ,
  }),
  WORKSPACE_BILLING_TOKENS: hostAct({
    input: billingRangeRequestSchema,
    output: billingTokensAnswerSchema,
    refusal: "Could not read that workspace's tokens on this system.",
    panelOnly: true,
    door: ACT.READ,
  }),
  WORKSPACE_BILLING_ACTIVITY: hostAct({
    input: billingActivityRequestSchema,
    output: billingActivityAnswerSchema,
    refusal: "Could not read that workspace's work this month on this system.",
    panelOnly: true,
    door: ACT.READ,
  }),
  WORKSPACE_BILLING_SETUP: hostAct({
    input: tasksWorkspaceParamsSchema,
    output: EffectSchema.String,
    portOutput: EffectSchema.Void,
    refusal: "Could not set up billing for that workspace on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
    byHand: true,
  }),
  WORKSPACE_BILLING_PORTAL: hostAct({
    input: tasksWorkspaceParamsSchema,
    output: EffectSchema.String,
    portOutput: EffectSchema.Void,
    refusal: "Could not open that workspace's billing on this system.",
    panelOnly: true,
    door: ACT.REMOTE_WORK,
    byHand: true,
  }),
  WORKSPACE_MACHINES_READ: hostAct({
    input: workspaceMachinesRequestSchema,
    output: workspaceMachinesAnswerSchema,
    refusal: "Could not read that workspace's machines on this system.",
    panelOnly: true,
    door: ACT.READ,
  }),
});

const personMachinesFollowSchema = EffectSchema.Struct({
  workspaceId: EffectSchema.NonEmptyString,
  userId: EffectSchema.NonEmptyString,
});

export const WORKSPACE_FOLLOWS = liveFollows({
  WORKSPACE_MEMBERS_FOLLOW: liveFollow({
    slice: LIVE_READ.WORKSPACE_MEMBERS,
    hold: HOLD.WINDOW,
    key: workspacePeopleFollowSchema,
    refusal: "Could not follow that workspace's members on this system.",
    panelOnly: true,
    retry: {
      name: "WORKSPACE_MEMBERS_RETRY",
      refusal: "Could not read that workspace's members again on this system.",
    },
  }),
  WORKSPACE_INTEGRATIONS_FOLLOW: liveFollow({
    slice: LIVE_READ.WORKSPACE_INTEGRATIONS,
    hold: HOLD.WINDOW,
    key: tasksWorkspaceParamsSchema,
    refusal: "Could not follow that workspace's integrations on this system.",
    panelOnly: true,
    retry: {
      name: "WORKSPACE_INTEGRATIONS_RETRY",
      refusal: "Could not read that workspace's integrations again on this system.",
    },
  }),
  WORKSPACE_ENVIRONMENT_FOLLOW: liveFollow({
    slice: LIVE_READ.WORKSPACE_ENVIRONMENT,
    hold: HOLD.WINDOW,
    key: tasksWorkspaceParamsSchema,
    refusal: "Could not follow that workspace's environment on this system.",
    panelOnly: true,
    retry: {
      name: "WORKSPACE_ENVIRONMENT_RETRY",
      refusal: "Could not read that workspace's environment again on this system.",
    },
  }),
  WORKSPACE_SLACK_CHANNELS_FOLLOW: liveFollow({
    slice: LIVE_READ.SLACK_CHANNELS,
    hold: HOLD.WINDOW,
    key: tasksWorkspaceParamsSchema,
    refusal: "Could not read that workspace's Slack channels on this system.",
    panelOnly: true,
    retry: {
      name: "WORKSPACE_SLACK_CHANNELS_RETRY",
      refusal: "Could not read that workspace's Slack channels again on this system.",
    },
  }),
  WORKSPACE_INVITATIONS_FOLLOW: liveFollow({
    slice: LIVE_READ.WORKSPACE_INVITATIONS,
    hold: HOLD.WINDOW,
    key: workspacePeopleFollowSchema,
    refusal: "Could not follow that workspace's invitations on this system.",
    panelOnly: true,
    retry: {
      name: "WORKSPACE_INVITATIONS_RETRY",
      refusal: "Could not read that workspace's invitations again on this system.",
    },
  }),
  WORKSPACE_SANDBOX_SETUP_FOLLOW: liveFollow({
    slice: LIVE_READ.WORKSPACE_SANDBOX_SETUP,
    hold: HOLD.WINDOW,
    key: tasksWorkspaceParamsSchema,
    refusal: "Could not follow that workspace's cloud setup on this system.",
    panelOnly: true,
    retry: {
      name: "WORKSPACE_SANDBOX_SETUP_RETRY",
      refusal: "Could not read that workspace's cloud setup again on this system.",
    },
  }),
  WORKSPACE_SANDBOX_SIZE_FOLLOW: liveFollow({
    slice: LIVE_READ.WORKSPACE_SANDBOX_SIZE,
    hold: HOLD.WINDOW,
    key: tasksWorkspaceParamsSchema,
    refusal: "Could not follow that workspace's sandbox size on this system.",
    panelOnly: true,
    retry: {
      name: "WORKSPACE_SANDBOX_SIZE_RETRY",
      refusal: "Could not read that workspace's sandbox size again on this system.",
    },
  }),
  WORKSPACE_PERSON_MACHINES_FOLLOW: liveFollow({
    slice: LIVE_READ.PERSON_MACHINES,
    hold: HOLD.WINDOW,
    key: personMachinesFollowSchema,
    refusal: "Could not follow that member's machines on this system.",
    panelOnly: true,
    retry: {
      name: "WORKSPACE_PERSON_MACHINES_RETRY",
      refusal: "Could not read that member's machines again on this system.",
    },
  }),
  WORKSPACE_BILLING_FOLLOW: liveFollow({
    slice: LIVE_READ.WORKSPACE_BILLING,
    hold: HOLD.WINDOW,
    key: tasksWorkspaceParamsSchema,
    refusal: "Could not follow that workspace's billing on this system.",
    panelOnly: true,
    retry: {
      name: "WORKSPACE_BILLING_RETRY",
      refusal: "Could not read that workspace's billing again on this system.",
    },
  }),
  WORKSPACE_BILLING_USAGE_FOLLOW: liveFollow({
    slice: LIVE_READ.WORKSPACE_BILLING_USAGE,
    hold: HOLD.WINDOW,
    key: tasksWorkspaceParamsSchema,
    refusal: "Could not follow that workspace's usage on this system.",
    panelOnly: true,
    retry: {
      name: "WORKSPACE_BILLING_USAGE_RETRY",
      refusal: "Could not read that workspace's usage again on this system.",
    },
  }),
  WORKSPACE_TOKEN_REPOSITORIES_FOLLOW: liveFollow({
    slice: LIVE_READ.TOKEN_REPOSITORIES,
    hold: HOLD.WINDOW,
    key: tasksWorkspaceTokenRepositoriesParamsSchema,
    refusal: "Could not follow that workspace's repositories on this system.",
    panelOnly: true,
    retry: {
      name: "WORKSPACE_TOKEN_REPOSITORIES_RETRY",
      refusal: "Could not read that workspace's repositories again on this system.",
    },
  }),
});

export const workspaceActsContract = {
  ...contractOf(WORKSPACE_ACTS),
  ...followsContractOf(WORKSPACE_FOLLOWS),
};

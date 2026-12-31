import { getTableColumns } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import { READ_STATE_TARGET } from "../read-state-vocabulary.js";
import { accountSound, accountSoundChoice } from "../schemas/account-sound.js";
import { accountViewChoice } from "../schemas/account-view-choice.js";
import { agentDelegationTable, agentTable } from "../schemas/agent.js";
import { agentApproval } from "../schemas/agent-approval.js";
import { agentBootTable } from "../schemas/agent-boot.js";
import { agentBrowserTab } from "../schemas/agent-browser-tab.js";
import { agentFollower } from "../schemas/agent-follower.js";
import { agentMessageReaction } from "../schemas/agent-message-reaction.js";
import { agentMilestone } from "../schemas/agent-milestone.js";
import { agentPin } from "../schemas/agent-pin.js";
import { agentPullRequest } from "../schemas/agent-pull-request.js";
import { agentQueue } from "../schemas/agent-queue.js";
import { agentRead } from "../schemas/agent-read.js";
import { agentRunnerRecord } from "../schemas/agent-runner-record.js";
import { agentSandboxTable } from "../schemas/agent-sandbox.js";
import { attachment, descriptionComment, descriptionCommentThread } from "../schemas/attachment.js";
import { invitation, member, organization, user } from "../schemas/auth.js";
import { automation, automationRun } from "../schemas/automation.js";
import { commentThreadRead } from "../schemas/comment-thread-read.js";
import { descriptionCommentReaction } from "../schemas/description-comment-reaction.js";
import { descriptionRevision } from "../schemas/description-revision.js";
import { device } from "../schemas/device.js";
import { deviceAgentLine, deviceAgentRequest, sandboxRequest } from "../schemas/device-agent.js";
import { githubApprovalRequest } from "../schemas/github-approval-request.js";
import { githubInstallation } from "../schemas/github-installation.js";
import { githubPersonalToken } from "../schemas/github-personal-token.js";
import { githubPullRequestMove } from "../schemas/github-pull-request-move.js";
import { githubRepositoryRead } from "../schemas/github-repository-read.js";
import { hostPairing } from "../schemas/host-pairing.js";
import { inboxItem } from "../schemas/inbox.js";
import { inboxItemRead } from "../schemas/inbox-item-read.js";
import { inboxMessage } from "../schemas/inbox-message.js";
import { inboxRank, inboxRanking } from "../schemas/inbox-ranking.js";
import { installedSkill } from "../schemas/installed-skill.js";
import { integrationConnection } from "../schemas/integration.js";
import { integrationInstallation } from "../schemas/integration-installation.js";
import { laterItem } from "../schemas/later-item.js";
import { machineCommand } from "../schemas/machine-command.js";
import { machineCommandAsk } from "../schemas/machine-command-ask.js";
import { managerChatPin } from "../schemas/manager-chat-pin.js";
import { managerChatReaction } from "../schemas/manager-chat-reaction.js";
import { managerEveryone } from "../schemas/manager-everyone.js";
import { managerMember } from "../schemas/manager-member.js";
import { memory, memoryRecall } from "../schemas/memory.js";
import { messageQuote } from "../schemas/message-quote.js";
import { originLink } from "../schemas/origin.js";
import { personalWorkspace } from "../schemas/personal-workspace.js";
import { accountPreference, workspaceMemberPreference } from "../schemas/preferences.js";
import { pullRequestChapters } from "../schemas/pull-request-chapters.js";
import { readState } from "../schemas/read-state.js";
import { repositoryPin } from "../schemas/repository-pin.js";
import { runnerLine } from "../schemas/runner-line.js";
import {
  slackAgentThread,
  slackChannelRepository,
  slackInstallation,
} from "../schemas/slack-installation.js";
import { conversations, messages, turns } from "../schemas/storage.js";
import { task } from "../schemas/task.js";
import { taskBlock } from "../schemas/task-block.js";
import { taskFollower } from "../schemas/task-follower.js";
import { taskPageVersion } from "../schemas/task-page.js";
import { taskPin } from "../schemas/task-pin.js";
import { taskRead } from "../schemas/task-read.js";
import { agentSectionEntry, taskSection, taskSectionEntry } from "../schemas/task-section.js";
import { threadRead } from "../schemas/thread-read.js";
import { voiceCallTable } from "../schemas/voice-call.js";
import { workspaceEnvironmentVariable } from "../schemas/workspace-environment-variable.js";
import { workspaceExperiment } from "../schemas/workspace-experiment.js";
import { workspaceFormerSlug } from "../schemas/workspace-former-slug.js";
import { workspacePreference } from "../schemas/workspace-preference.js";
import {
  workspaceInstallScript,
  workspaceRepositoryRunAction,
  workspaceRepositorySetup,
} from "../schemas/workspace-sandbox-script.js";
import { workspaceSandboxSize } from "../schemas/workspace-sandbox-size.js";
import { TOPIC } from "./notification.js";
import { defineSyncTable, LOG, type SyncTable, TOPIC_ON } from "./sync-table.js";

const TASK_UNWATCHED_COLUMNS = [
  task.description,
  task.agentEdits,
  task.descriptionEdits,
  task.doneBy,
];

const TASK_UNLISTED_COLUMNS: readonly PgColumn[] = [
  ...TASK_UNWATCHED_COLUMNS,
  task.id,
  task.organizationId,
  task.updatedAt,
];

const TASK_LISTED_COLUMNS = Object.values(getTableColumns(task)).filter(
  (column) => !TASK_UNLISTED_COLUMNS.includes(column),
);

export const taskSync = defineSyncTable(task, {
  topics: [
    { kind: TOPIC.TASK, column: task.id },
    {
      kind: TOPIC.WORKSPACE,
      column: task.organizationId,
      on: TOPIC_ON.CHANGE,
      changes: TASK_LISTED_COLUMNS,
    },
    { kind: TOPIC.TASK_PARENT, column: task.parentTaskId },
    {
      kind: TOPIC.REACH,
      column: task.id,
      on: TOPIC_ON.DELETE,
      changes: [
        task.githubAccess,
        task.repository,
        task.userId,
        task.organizationId,
        task.managerAgentId,
      ],
    },
  ],
  ignore: TASK_UNWATCHED_COLUMNS,
  log: LOG.EVERY,
});

export const taskBlockSync = defineSyncTable(taskBlock, {
  topics: [
    { kind: TOPIC.TASK, column: taskBlock.blockerTaskId },
    { kind: TOPIC.TASK, column: taskBlock.blockedTaskId },
    {
      through: task,
      key: task.id,
      by: taskBlock.blockerTaskId,
      topics: [{ kind: TOPIC.WORKSPACE, column: task.organizationId }],
    },
    {
      through: task,
      key: task.id,
      by: taskBlock.blockedTaskId,
      topics: [{ kind: TOPIC.WORKSPACE, column: task.organizationId }],
    },
  ],
  log: LOG.EVERY,
});

export const taskFollowerSync = defineSyncTable(taskFollower, {
  topics: [
    { kind: TOPIC.TASK, column: taskFollower.taskId },
    {
      through: task,
      key: task.id,
      by: taskFollower.taskId,
      topics: [{ kind: TOPIC.WORKSPACE, column: task.organizationId }],
    },
  ],
  log: LOG.EVERY,
});

export const agentFollowerSync = defineSyncTable(agentFollower, {
  topics: [{ kind: TOPIC.AGENT, column: agentFollower.agentId }],
  log: LOG.EVERY,
});

export const managerMemberSync = defineSyncTable(managerMember, {
  topics: [
    { kind: TOPIC.ACCOUNT, column: managerMember.userId },
    { kind: TOPIC.ACCOUNT_INBOX, column: managerMember.userId },
    {
      through: agentTable,
      key: agentTable.id,
      by: managerMember.agentId,
      topics: [{ kind: TOPIC.WORKSPACE_AUTOMATIONS, column: agentTable.organizationId }],
    },
  ],
  log: LOG.EVERY,
});

export const managerEveryoneSync = defineSyncTable(managerEveryone, {
  topics: [
    { kind: TOPIC.AGENT, column: managerEveryone.agentId },
    {
      through: agentTable,
      key: agentTable.id,
      by: managerEveryone.agentId,
      topics: [
        { kind: TOPIC.WORKSPACE, column: agentTable.organizationId },
        { kind: TOPIC.WORKSPACE_AUTOMATIONS, column: agentTable.organizationId },
      ],
    },
    {
      through: task,
      key: task.managerAgentId,
      by: managerEveryone.agentId,
      topics: [{ kind: TOPIC.TASK, column: task.id }],
    },
  ],
  log: LOG.EVERY,
});

export const agentSync = defineSyncTable(agentTable, {
  topics: [
    { kind: TOPIC.AGENT, column: agentTable.id },
    { kind: TOPIC.TASK, column: agentTable.taskId },
    { kind: TOPIC.WORKSPACE, column: agentTable.organizationId },
    {
      kind: TOPIC.WORKSPACE_MANAGER_CHATS,
      column: agentTable.organizationId,
      on: TOPIC_ON.DELETE,
      changes: [agentTable.title, agentTable.personalName, agentTable.face],
    },
    {
      kind: TOPIC.REACH,
      column: agentTable.id,
      on: TOPIC_ON.DELETE,
      changes: [
        agentTable.githubAccess,
        agentTable.repository,
        agentTable.userId,
        agentTable.organizationId,
        agentTable.taskId,
        agentTable.managerRole,
        agentTable.servesUserId,
      ],
    },
  ],
  ignore: [
    agentTable.lastStep,
    agentTable.publishedRead,
    agentTable.instructions,
    agentTable.managerTemplate,
    agentTable.sandboxProvider,
    agentTable.allowedServers,
    agentTable.runnerLaunchedAt,
    agentTable.cwd,
  ],
  log: LOG.EVERY,
});

export const agentMilestoneSync = defineSyncTable(agentMilestone, {
  topics: [
    { kind: TOPIC.AGENT, column: agentMilestone.agentId },
    {
      through: agentTable,
      key: agentTable.id,
      by: agentMilestone.agentId,
      topics: [
        { kind: TOPIC.TASK, column: agentTable.taskId },
        { kind: TOPIC.WORKSPACE, column: agentTable.organizationId },
      ],
    },
  ],
  log: LOG.EVERY,
});

export const agentPullRequestSync = defineSyncTable(agentPullRequest, {
  topics: [
    { kind: TOPIC.AGENT, column: agentPullRequest.agentId },
    {
      through: agentTable,
      key: agentTable.id,
      by: agentPullRequest.agentId,
      topics: [
        { kind: TOPIC.TASK, column: agentTable.taskId },
        { kind: TOPIC.WORKSPACE, column: agentTable.organizationId },
      ],
    },
  ],
  log: LOG.EVERY,
});

export const agentApprovalSync = defineSyncTable(agentApproval, {
  topics: [
    { kind: TOPIC.AGENT, column: agentApproval.agentId },
    {
      through: agentTable,
      key: agentTable.id,
      by: agentApproval.agentId,
      topics: [
        { kind: TOPIC.TASK, column: agentTable.taskId },
        { kind: TOPIC.WORKSPACE, column: agentTable.organizationId },
      ],
    },
  ],
  log: LOG.EVERY,
});

export const originLinkSync = defineSyncTable(originLink, {
  topics: [
    { kind: TOPIC.AGENT, column: originLink.agentId },
    {
      through: agentTable,
      key: agentTable.id,
      by: originLink.agentId,
      topics: [
        { kind: TOPIC.TASK, column: agentTable.taskId },
        { kind: TOPIC.WORKSPACE, column: agentTable.organizationId },
      ],
    },
  ],
  log: LOG.EVERY,
});

export const agentSandboxSync = defineSyncTable(agentSandboxTable, {
  ignore: [agentSandboxTable.releaseAttemptedAt],
  topics: [
    { kind: TOPIC.AGENT, column: agentSandboxTable.agentId },
    {
      through: agentTable,
      key: agentTable.id,
      by: agentSandboxTable.agentId,
      topics: [
        { kind: TOPIC.TASK, column: agentTable.taskId },
        { kind: TOPIC.WORKSPACE, column: agentTable.organizationId },
      ],
    },
  ],
  log: LOG.EVERY,
});

export const agentBootSync = defineSyncTable(agentBootTable, {
  topics: [
    { kind: TOPIC.AGENT, column: agentBootTable.agentId },
    {
      through: agentTable,
      key: agentTable.id,
      by: agentBootTable.agentId,
      topics: [
        { kind: TOPIC.TASK, column: agentTable.taskId },
        { kind: TOPIC.WORKSPACE, column: agentTable.organizationId },
      ],
    },
  ],
  log: LOG.EVERY,
});

export const voiceCallSync = defineSyncTable(voiceCallTable, {
  topics: [{ kind: TOPIC.AGENT, column: voiceCallTable.agentId }],
  ignore: [
    voiceCallTable.leaseEpoch,
    voiceCallTable.leaseUntil,
    voiceCallTable.toldSeq,
    voiceCallTable.pausedAt,
  ],
});

export const agentMessageReactionSync = defineSyncTable(agentMessageReaction, {
  topics: [
    { kind: TOPIC.AGENT, column: agentMessageReaction.senderAgentId },
    { kind: TOPIC.AGENT, column: agentMessageReaction.reactorAgentId },
  ],
});

export const messageQuoteSync = defineSyncTable(messageQuote, {
  topics: [{ kind: TOPIC.AGENT, column: messageQuote.holderAgentId }],
  log: LOG.EVERY,
});

export const managerChatReactionSync = defineSyncTable(managerChatReaction, {
  topics: [
    { kind: TOPIC.AGENT, column: managerChatReaction.agentId },
    {
      through: agentTable,
      key: agentTable.id,
      by: managerChatReaction.agentId,
      topics: [
        {
          kind: TOPIC.WORKSPACE_MANAGER_CHATS,
          column: agentTable.organizationId,
          on: TOPIC_ON.CHANGE,
        },
      ],
    },
  ],
  log: LOG.ROWS,
  logKey: [
    managerChatReaction.agentId,
    managerChatReaction.messageId,
    managerChatReaction.inboxMessageId,
  ],
});

export const managerChatPinSync = defineSyncTable(managerChatPin, {
  topics: [
    { kind: TOPIC.AGENT, column: managerChatPin.agentId },
    {
      through: agentTable,
      key: agentTable.id,
      by: managerChatPin.agentId,
      topics: [
        {
          kind: TOPIC.WORKSPACE_MANAGER_CHATS,
          column: agentTable.organizationId,
          on: TOPIC_ON.CHANGE,
          changes: [managerChatPin.pinnedByUserId],
        },
      ],
    },
  ],
  log: LOG.ROWS,
  logKey: [managerChatPin.agentId, managerChatPin.messageId, managerChatPin.inboxMessageId],
});

const MEMBER_SHARED_COLUMNS = Object.values(getTableColumns(member)).filter(
  (column) => column !== member.preferences,
);

const sharedMemberChange = { on: TOPIC_ON.CHANGE, changes: MEMBER_SHARED_COLUMNS } as const;

export const memberSync = defineSyncTable(member, {
  topics: [
    { kind: TOPIC.WORKSPACE, column: member.organizationId, ...sharedMemberChange },
    { kind: TOPIC.WORKSPACE_PEOPLE, column: member.organizationId, ...sharedMemberChange },
    { kind: TOPIC.WORKSPACE_AUTOMATIONS, column: member.organizationId, ...sharedMemberChange },
    { kind: TOPIC.ACCOUNT, column: member.userId },
    { kind: TOPIC.ACCOUNT_INBOX, column: member.userId, ...sharedMemberChange },
  ],
  log: LOG.EVERY,
});

const USER_UNWATCHED_COLUMNS = [user.updatedAt, user.lastLoginMethod, user.timeZone];

const USER_UNSHARED_COLUMNS: readonly PgColumn[] = [...USER_UNWATCHED_COLUMNS, user.preferences];

const USER_SHARED_COLUMNS = Object.values(getTableColumns(user)).filter(
  (column) => !USER_UNSHARED_COLUMNS.includes(column),
);

const sharedUserChange = { on: TOPIC_ON.CHANGE, changes: USER_SHARED_COLUMNS } as const;

export const userSync = defineSyncTable(user, {
  topics: [
    { kind: TOPIC.ACCOUNT, column: user.id },
    {
      through: member,
      key: member.userId,
      by: user.id,
      topics: [
        { kind: TOPIC.WORKSPACE, column: member.organizationId, ...sharedUserChange },
        { kind: TOPIC.WORKSPACE_PEOPLE, column: member.organizationId, ...sharedUserChange },
      ],
    },
  ],
  ignore: USER_UNWATCHED_COLUMNS,
  log: LOG.EVERY,
});

export const deviceSync = defineSyncTable(device, {
  topics: [
    { kind: TOPIC.ACCOUNT, column: device.userId },
    {
      through: member,
      key: member.userId,
      by: device.userId,
      topics: [{ kind: TOPIC.WORKSPACE, column: member.organizationId }],
    },
  ],
  ignore: [
    device.arch,
    device.agentsFolder,
    device.tempFolder,
    device.attachmentsFolder,
    device.claudeExecutable,
    device.codexExecutable,
    device.cursorSdk,
    device.agyExecutable,
    device.capabilities,
    device.setupFailure,
    device.vmsUnavailable,
    device.updateFailure,
    device.secretHash,
    device.lastSeenAt,
    device.allowedAppLooks,
  ],
  log: LOG.EVERY,
});

export const hostPairingSync = defineSyncTable(hostPairing, {
  topics: [{ kind: TOPIC.ACCOUNT, column: hostPairing.userId }],
  ignore: [
    hostPairing.pollSecretHash,
    hostPairing.userCode,
    hostPairing.name,
    hostPairing.platform,
    hostPairing.arch,
    hostPairing.version,
    hostPairing.ip,
    hostPairing.status,
    hostPairing.createdAt,
    hostPairing.polledAt,
  ],
  log: LOG.EVERY,
  logKey: [hostPairing.id, hostPairing.deviceId],
});

export const invitationSync = defineSyncTable(invitation, {
  topics: [{ kind: TOPIC.WORKSPACE, column: invitation.organizationId }],
});

export const organizationSync = defineSyncTable(organization, {
  topics: [{ kind: TOPIC.WORKSPACE, column: organization.id }],
});

export const personalWorkspaceSync = defineSyncTable(personalWorkspace, {
  topics: [
    { kind: TOPIC.WORKSPACE, column: personalWorkspace.organizationId },
    { kind: TOPIC.ACCOUNT, column: personalWorkspace.userId },
  ],
});

export const workspaceFormerSlugSync = defineSyncTable(workspaceFormerSlug, {
  topics: [{ kind: TOPIC.WORKSPACE, column: workspaceFormerSlug.organizationId }],
});

export const workspaceExperimentSync = defineSyncTable(workspaceExperiment, {
  topics: [{ kind: TOPIC.WORKSPACE, column: workspaceExperiment.organizationId }],
  log: LOG.EVERY,
});

export const githubApprovalRequestSync = defineSyncTable(githubApprovalRequest, {
  topics: [{ kind: TOPIC.WORKSPACE, column: githubApprovalRequest.organizationId }],
});

export const githubInstallationSync = defineSyncTable(githubInstallation, {
  topics: [{ kind: TOPIC.WORKSPACE, column: githubInstallation.organizationId }],
  ignore: [githubInstallation.appChecksCarriedAt],
});

export const githubPersonalTokenSync = defineSyncTable(githubPersonalToken, {
  topics: [
    { kind: TOPIC.ACCOUNT, column: githubPersonalToken.userId },
    { kind: TOPIC.ACCOUNT_INBOX, column: githubPersonalToken.userId },
  ],
  log: LOG.EVERY,
});

export const githubRepositoryReadSync = defineSyncTable(githubRepositoryRead, {
  topics: [
    { kind: TOPIC.ACCOUNT, column: githubRepositoryRead.userId },
    { kind: TOPIC.ACCOUNT_INBOX, column: githubRepositoryRead.userId },
  ],
  ignore: [githubRepositoryRead.checkedAt],
  log: LOG.EVERY,
});

export const taskSectionSync = defineSyncTable(taskSection, {
  topics: [{ kind: TOPIC.ACCOUNT, column: taskSection.userId }],
  log: LOG.EVERY,
});

export const taskSectionEntrySync = defineSyncTable(taskSectionEntry, {
  topics: [{ kind: TOPIC.ACCOUNT, column: taskSectionEntry.userId }],
  log: LOG.EVERY,
});

export const agentSectionEntrySync = defineSyncTable(agentSectionEntry, {
  topics: [{ kind: TOPIC.ACCOUNT, column: agentSectionEntry.userId }],
  log: LOG.EVERY,
});

export const repositoryPinSync = defineSyncTable(repositoryPin, {
  topics: [{ kind: TOPIC.ACCOUNT, column: repositoryPin.userId }],
  log: LOG.EVERY,
});

export const taskPinSync = defineSyncTable(taskPin, {
  topics: [{ kind: TOPIC.ACCOUNT, column: taskPin.userId }],
  log: LOG.EVERY,
});

export const agentPinSync = defineSyncTable(agentPin, {
  topics: [{ kind: TOPIC.ACCOUNT, column: agentPin.userId }],
  log: LOG.EVERY,
});

export const taskReadSync = defineSyncTable(taskRead, {
  topics: [{ kind: TOPIC.ACCOUNT, column: taskRead.userId }],
  log: LOG.EVERY,
});

export const commentThreadReadSync = defineSyncTable(commentThreadRead, {
  topics: [{ kind: TOPIC.ACCOUNT, column: commentThreadRead.userId }],
  log: LOG.EVERY,
});

export const agentReadSync = defineSyncTable(agentRead, {
  topics: [{ kind: TOPIC.ACCOUNT, column: agentRead.userId }],
  log: LOG.EVERY,
});

export const threadReadSync = defineSyncTable(threadRead, {
  topics: [
    { kind: TOPIC.ACCOUNT, column: threadRead.userId },
    { kind: TOPIC.ACCOUNT_INBOX, column: threadRead.userId },
  ],
  log: LOG.EVERY,
});

export const laterItemSync = defineSyncTable(laterItem, {
  topics: [
    { kind: TOPIC.ACCOUNT, column: laterItem.userId },
    { kind: TOPIC.ACCOUNT_INBOX, column: laterItem.userId },
  ],
  log: LOG.EVERY,
  logKey: [laterItem.id, laterItem.messageId],
});

const inboxRankingSync = defineSyncTable(inboxRanking, {
  topics: [
    { kind: TOPIC.ACCOUNT, column: inboxRanking.userId },
    { kind: TOPIC.ACCOUNT_INBOX, column: inboxRanking.userId },
  ],
  log: LOG.EVERY,
});

const inboxRankSync = defineSyncTable(inboxRank, {
  topics: [
    { kind: TOPIC.ACCOUNT, column: inboxRank.userId },
    { kind: TOPIC.ACCOUNT_INBOX, column: inboxRank.userId },
  ],
  log: LOG.EVERY,
  logKey: [inboxRank.rankingId, inboxRank.itemId],
});

export const machineCommandSync = defineSyncTable(machineCommand, {
  topics: [{ kind: TOPIC.ACCOUNT, column: machineCommand.userId }],
  ignore: [machineCommand.recording, machineCommand.agentId],
  log: LOG.EVERY,
});

export const machineCommandAskSync = defineSyncTable(machineCommandAsk, {
  topics: [{ kind: TOPIC.ACCOUNT, column: machineCommandAsk.userId }],
  log: LOG.EVERY,
});

export const accountPreferenceSync = defineSyncTable(accountPreference, {
  topics: [{ kind: TOPIC.ACCOUNT, column: accountPreference.userId }],
  ignore: [accountPreference.updatedAt],
});

export const workspaceMemberPreferenceSync = defineSyncTable(workspaceMemberPreference, {
  topics: [{ kind: TOPIC.ACCOUNT, column: workspaceMemberPreference.userId }],
  ignore: [workspaceMemberPreference.updatedAt],
});

export const accountSoundSync = defineSyncTable(accountSound, {
  topics: [{ kind: TOPIC.ACCOUNT, column: accountSound.userId }],
  ignore: [accountSound.bytes, accountSound.byteCount],
});

export const accountSoundChoiceSync = defineSyncTable(accountSoundChoice, {
  topics: [{ kind: TOPIC.ACCOUNT, column: accountSoundChoice.userId }],
});

export const accountViewChoiceSync = defineSyncTable(accountViewChoice, {
  topics: [{ kind: TOPIC.ACCOUNT, column: accountViewChoice.userId }],
  ignore: [accountViewChoice.updatedAt],
  log: LOG.EVERY,
});

export const integrationConnectionSync = defineSyncTable(integrationConnection, {
  topics: [{ kind: TOPIC.ACCOUNT_INTEGRATIONS, column: integrationConnection.userId }],
  ignore: [
    integrationConnection.state,
    integrationConnection.connectSubject,
    integrationConnection.tools,
    integrationConnection.toolsListedAt,
    integrationConnection.updatedAt,
  ],
});

const runnerLineSync = defineSyncTable(runnerLine, {
  topics: [{ kind: TOPIC.AGENT, column: runnerLine.agentId }],
  ignore: [runnerLine.acceptedAt],
});

const agentRunnerRecordSync = defineSyncTable(agentRunnerRecord, {
  topics: [{ kind: TOPIC.AGENT, column: agentRunnerRecord.agentId }],
  ignore: [
    agentRunnerRecord.sandboxName,
    agentRunnerRecord.fingerprint,
    agentRunnerRecord.commandId,
  ],
});

export const agentQueueSync = defineSyncTable(agentQueue, {
  topics: [{ kind: TOPIC.AGENT, column: agentQueue.agentId }],
});

export const deviceAgentLineSync = defineSyncTable(deviceAgentLine, {
  topics: [
    { kind: TOPIC.ACCOUNT, column: deviceAgentLine.userId },
    { kind: TOPIC.DEVICE, column: deviceAgentLine.deviceId },
    { kind: TOPIC.AGENT, column: deviceAgentLine.agentId },
  ],
  ignore: [deviceAgentLine.payload],
});

const deviceAgentRequestSync = defineSyncTable(deviceAgentRequest, {
  topics: [
    { kind: TOPIC.ACCOUNT, column: deviceAgentRequest.userId },
    { kind: TOPIC.DEVICE, column: deviceAgentRequest.deviceId },
  ],
  ignore: [deviceAgentRequest.bytes],
});

const sandboxRequestSync = defineSyncTable(sandboxRequest, {
  topics: [
    { kind: TOPIC.ACCOUNT, column: sandboxRequest.userId },
    { kind: TOPIC.DEVICE, column: sandboxRequest.deviceId },
  ],
  ignore: [sandboxRequest.sealedArgs],
});

export const descriptionCommentThreadSync = defineSyncTable(descriptionCommentThread, {
  topics: [
    { kind: TOPIC.TASK, column: descriptionCommentThread.taskId },
    { kind: TOPIC.ATTACHMENT, column: descriptionCommentThread.attachmentId },
    { kind: TOPIC.PAGE, column: descriptionCommentThread.pageId },
  ],
  log: LOG.EVERY,
});

export const descriptionCommentSync = defineSyncTable(descriptionComment, {
  topics: [
    { kind: TOPIC.TASK, column: descriptionComment.taskId },
    {
      through: descriptionCommentThread,
      key: descriptionCommentThread.id,
      by: descriptionComment.threadId,
      topics: [
        { kind: TOPIC.ATTACHMENT, column: descriptionCommentThread.attachmentId },
        { kind: TOPIC.PAGE, column: descriptionCommentThread.pageId },
      ],
    },
  ],
  log: LOG.EVERY,
});

export const descriptionCommentReactionSync = defineSyncTable(descriptionCommentReaction, {
  topics: [
    {
      through: descriptionCommentThread,
      key: descriptionCommentThread.id,
      by: descriptionCommentReaction.threadId,
      topics: [
        { kind: TOPIC.TASK, column: descriptionCommentThread.taskId },
        { kind: TOPIC.ATTACHMENT, column: descriptionCommentThread.attachmentId },
        { kind: TOPIC.PAGE, column: descriptionCommentThread.pageId },
      ],
    },
  ],
  log: LOG.EVERY,
});

export const inboxItemSync = defineSyncTable(inboxItem, {
  topics: [
    { kind: TOPIC.TASK, column: inboxItem.taskId },
    { kind: TOPIC.AGENT, column: inboxItem.agentId },
    { kind: TOPIC.WORKSPACE, column: inboxItem.organizationId },
    {
      through: member,
      key: member.organizationId,
      by: inboxItem.organizationId,
      topics: [
        { kind: TOPIC.ACCOUNT, column: member.userId },
        { kind: TOPIC.ACCOUNT_INBOX, column: member.userId },
      ],
    },
  ],
  ignore: [inboxItem.closeNotice],
  log: LOG.EVERY,
});

export const inboxMessageSync = defineSyncTable(inboxMessage, {
  topics: [
    {
      through: inboxItem,
      key: inboxItem.id,
      by: inboxMessage.itemId,
      topics: [
        { kind: TOPIC.TASK, column: inboxItem.taskId },
        { kind: TOPIC.AGENT, column: inboxItem.agentId },
      ],
    },
    { kind: TOPIC.AGENT, column: inboxMessage.agentId },
    {
      through: agentTable,
      key: agentTable.id,
      by: inboxMessage.agentId,
      topics: [
        {
          kind: TOPIC.WORKSPACE_MANAGER_CHATS,
          column: agentTable.organizationId,
          on: TOPIC_ON.CHANGE,
          changes: [
            inboxMessage.itemId,
            inboxMessage.userId,
            inboxMessage.growing,
            inboxMessage.chatId,
            inboxMessage.seq,
            inboxMessage.threadRoot,
            inboxMessage.broadcast,
            inboxMessage.attachments,
            inboxMessage.ask,
            inboxMessage.answers,
            inboxMessage.editedAt,
            inboxMessage.threadSummary,
            inboxMessage.slackUnsent,
          ],
        },
      ],
    },
  ],
  log: LOG.ROWS,
  logUpdatesOf: [
    inboxMessage.itemId,
    inboxMessage.userId,
    inboxMessage.chatId,
    inboxMessage.seq,
    inboxMessage.threadRoot,
    inboxMessage.ask,
    inboxMessage.answers,
    inboxMessage.editedAt,
    inboxMessage.growing,
    inboxMessage.threadSummary,
    inboxMessage.suggestion,
    inboxMessage.slackUnsent,
  ],
  logKey: [inboxMessage.id, inboxMessage.threadRoot, inboxMessage.chatId],
});

export const inboxItemReadSync = defineSyncTable(inboxItemRead, {
  topics: [
    { kind: TOPIC.ACCOUNT, column: inboxItemRead.userId },
    { kind: TOPIC.ACCOUNT_INBOX, column: inboxItemRead.userId },
    {
      through: inboxItem,
      key: inboxItem.id,
      by: inboxItemRead.itemId,
      topics: [
        { kind: TOPIC.TASK, column: inboxItem.taskId },
        { kind: TOPIC.AGENT, column: inboxItem.agentId },
      ],
    },
  ],
  log: LOG.EVERY,
  logKey: [inboxItemRead.id, inboxItemRead.itemId],
});

const readStateSync = defineSyncTable(readState, {
  topics: [
    { kind: TOPIC.ACCOUNT, column: readState.userId },
    { kind: TOPIC.ACCOUNT_INBOX, column: readState.userId },
    {
      through: inboxItem,
      key: inboxItem.id,
      by: readState.targetId,
      when: { column: readState.targetKind, equals: READ_STATE_TARGET.INBOX_ITEM },
      topics: [
        { kind: TOPIC.TASK, column: inboxItem.taskId },
        { kind: TOPIC.AGENT, column: inboxItem.agentId },
      ],
    },
  ],
  log: LOG.EVERY,
});

export const attachmentSync = defineSyncTable(attachment, {
  topics: [
    { kind: TOPIC.TASK, column: attachment.taskId },
    {
      through: inboxItem,
      key: inboxItem.id,
      by: attachment.inboxItemId,
      topics: [{ kind: TOPIC.AGENT, column: inboxItem.agentId }],
    },
  ],
  ignore: [attachment.blobKey, attachment.phoneBlobKey],
  log: LOG.EVERY,
});

export const automationSync = defineSyncTable(automation, {
  topics: [
    { kind: TOPIC.WORKSPACE, column: automation.organizationId },
    { kind: TOPIC.WORKSPACE_AUTOMATIONS, column: automation.organizationId },
    { kind: TOPIC.ACCOUNT, column: automation.userId },
    { kind: TOPIC.ACCOUNT_INBOX, column: automation.userId },
  ],
  log: LOG.ROWS,
});

export const automationRunSync = defineSyncTable(automationRun, {
  topics: [
    { kind: TOPIC.ACCOUNT, column: automationRun.userId },
    { kind: TOPIC.ACCOUNT_INBOX, column: automationRun.userId },
    {
      through: automation,
      key: automation.id,
      by: automationRun.automationId,
      topics: [
        { kind: TOPIC.WORKSPACE, column: automation.organizationId },
        { kind: TOPIC.WORKSPACE_AUTOMATIONS, column: automation.organizationId },
      ],
    },
  ],
  log: LOG.ROWS,
});

export const descriptionRevisionSync = defineSyncTable(descriptionRevision, {
  topics: [{ kind: TOPIC.TASK, column: descriptionRevision.taskId }],
  ignore: [descriptionRevision.description],
  log: LOG.EVERY,
});

export const taskPageVersionSync = defineSyncTable(taskPageVersion, {
  topics: [
    { kind: TOPIC.TASK, column: taskPageVersion.taskId },
    { kind: TOPIC.AGENT, column: taskPageVersion.agentId },
  ],
  log: LOG.EVERY,
});

export const agentBrowserTabSync = defineSyncTable(agentBrowserTab, {
  topics: [
    { kind: TOPIC.TASK, column: agentBrowserTab.taskId },
    {
      through: agentTable,
      key: agentTable.conversationId,
      by: agentBrowserTab.conversationId,
      topics: [{ kind: TOPIC.AGENT, column: agentTable.id }],
    },
  ],
  log: LOG.EVERY,
});

export const pullRequestChaptersSync = defineSyncTable(pullRequestChapters, {
  topics: [{ kind: TOPIC.WORKSPACE_CHAPTERS, column: pullRequestChapters.organizationId }],
  ignore: [pullRequestChapters.requestedBy],
});

export const githubPullRequestMoveSync = defineSyncTable(githubPullRequestMove, {
  topics: [{ kind: TOPIC.GITHUB_REPOSITORY, column: githubPullRequestMove.repositoryId }],
});

export const memorySync = defineSyncTable(memory, {
  topics: [{ kind: TOPIC.MEMORY, column: memory.organizationId }],
  ignore: [memory.search],
});

export const memoryRecallSync = defineSyncTable(memoryRecall, {
  topics: [{ kind: TOPIC.MEMORY, column: memoryRecall.organizationId }],
});

export const integrationInstallationSync = defineSyncTable(integrationInstallation, {
  topics: [{ kind: TOPIC.WORKSPACE_INTEGRATIONS, column: integrationInstallation.organizationId }],
});

export const slackInstallationSync = defineSyncTable(slackInstallation, {
  topics: [{ kind: TOPIC.WORKSPACE_INTEGRATIONS, column: slackInstallation.organizationId }],
});

export const slackAgentThreadSync = defineSyncTable(slackAgentThread, {
  topics: [
    {
      kind: TOPIC.AGENT,
      column: slackAgentThread.agentId,
      on: TOPIC_ON.CHANGE,
      changes: [slackAgentThread.chatRoot],
    },
    {
      through: agentTable,
      key: agentTable.id,
      by: slackAgentThread.agentId,
      topics: [
        {
          kind: TOPIC.WORKSPACE_MANAGER_CHATS,
          column: agentTable.organizationId,
          on: TOPIC_ON.CHANGE,
          changes: [slackAgentThread.chatRoot],
        },
      ],
    },
  ],
  ignore: [slackAgentThread.activeAt, slackAgentThread.postedTurnId],
  log: LOG.ROWS,
  logUpdatesOf: [slackAgentThread.agentId, slackAgentThread.chatRoot],
  logKey: [slackAgentThread.agentId, slackAgentThread.chatRoot],
});

const slackChannelRepositorySync = defineSyncTable(slackChannelRepository, {
  topics: [{ kind: TOPIC.WORKSPACE_INTEGRATIONS, column: slackChannelRepository.organizationId }],
});

export const installedSkillSync = defineSyncTable(installedSkill, {
  topics: [
    { kind: TOPIC.WORKSPACE_SKILLS, column: installedSkill.organizationId },
    { kind: TOPIC.ACCOUNT_SKILLS, column: installedSkill.ownerUserId },
  ],
});

export const workspaceEnvironmentVariableSync = defineSyncTable(workspaceEnvironmentVariable, {
  topics: [
    { kind: TOPIC.WORKSPACE_ENVIRONMENT, column: workspaceEnvironmentVariable.organizationId },
  ],
});

export const messagesSync = defineSyncTable(messages, {
  topics: [{ kind: TOPIC.CONVERSATION, column: messages.conversationId }],
  log: LOG.ROWS,
  logUpdatesOf: [messages.turnId, messages.withdrawnAt],
});

export const conversationsSync = defineSyncTable(conversations, {
  topics: [
    { kind: TOPIC.CONVERSATION, column: conversations.id },
    { kind: TOPIC.CONVERSATION, column: conversations.parentConversationId },
    {
      through: agentTable,
      key: agentTable.conversationId,
      by: conversations.id,
      topics: [
        {
          kind: TOPIC.AGENT,
          column: agentTable.id,
          on: TOPIC_ON.CHANGE,
          changes: [conversations.nativeHanded],
        },
        {
          kind: TOPIC.TASK,
          column: agentTable.taskId,
          on: TOPIC_ON.CHANGE,
          changes: [conversations.nativeHanded],
        },
        {
          kind: TOPIC.WORKSPACE,
          column: agentTable.organizationId,
          on: TOPIC_ON.CHANGE,
          changes: [conversations.nativeHanded],
        },
      ],
    },
  ],
  ignore: [
    conversations.nextMessageSeq,
    conversations.nativeSequence,
    conversations.nativeProjection,
    conversations.lastActivityAt,
    conversations.dispatchClaim,
    conversations.dispatchClaimedAt,
    conversations.dispatchLine,
    conversations.nativeSession,
    conversations.journalRevision,
  ],
  log: LOG.ROWS,
  logUpdatesOf: [conversations.runtimeSessionId, conversations.nativeHanded],
});

export const turnsSync = defineSyncTable(turns, {
  topics: [
    { kind: TOPIC.CONVERSATION, column: turns.conversationId },
    {
      through: agentTable,
      key: agentTable.conversationId,
      by: turns.conversationId,
      topics: [
        { kind: TOPIC.AGENT, column: agentTable.id },
        { kind: TOPIC.TASK, column: agentTable.taskId },
        { kind: TOPIC.WORKSPACE, column: agentTable.organizationId },
      ],
    },
  ],
  ignore: [turns.descriptionNotesTaken],
  log: LOG.EVERY,
});

export const agentDelegationSync = defineSyncTable(agentDelegationTable, {
  topics: [
    {
      through: conversations,
      key: conversations.id,
      by: agentDelegationTable.childConversationId,
      topics: [{ kind: TOPIC.CONVERSATION, column: conversations.parentConversationId }],
    },
  ],
});

const workspacePreferenceSync = defineSyncTable(workspacePreference, {
  topics: [{ kind: TOPIC.WORKSPACE, column: workspacePreference.organizationId }],
  log: LOG.EVERY,
});

export const workspaceSandboxSizeSync = defineSyncTable(workspaceSandboxSize, {
  topics: [{ kind: TOPIC.WORKSPACE, column: workspaceSandboxSize.organizationId }],
  log: LOG.EVERY,
});

export const workspaceInstallScriptSync = defineSyncTable(workspaceInstallScript, {
  topics: [{ kind: TOPIC.WORKSPACE, column: workspaceInstallScript.organizationId }],
});

export const workspaceRepositorySetupSync = defineSyncTable(workspaceRepositorySetup, {
  topics: [{ kind: TOPIC.WORKSPACE, column: workspaceRepositorySetup.organizationId }],
});

export const workspaceRepositoryRunActionSync = defineSyncTable(workspaceRepositoryRunAction, {
  topics: [{ kind: TOPIC.WORKSPACE, column: workspaceRepositoryRunAction.organizationId }],
});

export const SYNC_TABLES: readonly SyncTable[] = [
  taskSync,
  taskBlockSync,
  taskFollowerSync,
  agentSync,
  agentMilestoneSync,
  agentPullRequestSync,
  agentApprovalSync,
  originLinkSync,
  memberSync,
  userSync,
  deviceSync,
  hostPairingSync,
  invitationSync,
  organizationSync,
  personalWorkspaceSync,
  workspaceFormerSlugSync,
  workspaceExperimentSync,
  workspacePreferenceSync,
  workspaceSandboxSizeSync,
  workspaceInstallScriptSync,
  workspaceRepositorySetupSync,
  workspaceRepositoryRunActionSync,
  githubApprovalRequestSync,
  githubInstallationSync,
  githubPersonalTokenSync,
  githubRepositoryReadSync,
  taskSectionSync,
  taskSectionEntrySync,
  agentSectionEntrySync,
  repositoryPinSync,
  taskPinSync,
  agentPinSync,
  taskReadSync,
  commentThreadReadSync,
  agentReadSync,
  threadReadSync,
  laterItemSync,
  inboxRankingSync,
  inboxRankSync,
  machineCommandSync,
  machineCommandAskSync,
  accountPreferenceSync,
  workspaceMemberPreferenceSync,
  accountSoundSync,
  accountSoundChoiceSync,
  accountViewChoiceSync,
  integrationConnectionSync,
  runnerLineSync,
  agentRunnerRecordSync,
  agentQueueSync,
  agentSandboxSync,
  agentBootSync,
  voiceCallSync,
  agentMessageReactionSync,
  managerChatReactionSync,
  managerChatPinSync,
  agentFollowerSync,
  messageQuoteSync,
  managerMemberSync,
  managerEveryoneSync,
  deviceAgentLineSync,
  deviceAgentRequestSync,
  sandboxRequestSync,
  descriptionCommentThreadSync,
  descriptionCommentSync,
  descriptionCommentReactionSync,
  inboxItemSync,
  inboxMessageSync,
  inboxItemReadSync,
  readStateSync,
  attachmentSync,
  automationSync,
  automationRunSync,
  descriptionRevisionSync,
  taskPageVersionSync,
  agentBrowserTabSync,
  pullRequestChaptersSync,
  githubPullRequestMoveSync,
  memorySync,
  memoryRecallSync,
  installedSkillSync,
  workspaceEnvironmentVariableSync,
  integrationInstallationSync,
  slackInstallationSync,
  slackChannelRepositorySync,
  slackAgentThreadSync,
  messagesSync,
  conversationsSync,
  turnsSync,
  agentDelegationSync,
];

import type { ContractedRouter } from "@orpc/server";
import type { WorkspaceSeams } from "@repo/database/models/workspace-seams";
import { ensurePersonalWorkspace } from "@repo/database/models/workspace-store";
import type { HostedContract } from "@repo/features/contract";
import { pluginWriteOrUnavailable } from "../accounts/workspace-create.js";
import { chiefsOfStaffEnsured } from "../agents/chief-of-staff.js";
import { afterResponse } from "../http/after-response.js";
import type { UserIdResolver } from "../http/http-effect.js";
import {
  accountMiddleware,
  type HostedProcedureContext,
  heldReadMiddleware,
  hosted,
} from "../orpc/base.js";
import { answerBoundRead, sameUser } from "./live-bound-read.js";
import { accountInboxRead } from "./reads/account-inbox.js";
import { accountPreferencesRead } from "./reads/account-preferences.js";
import { agentFollowersRead } from "./reads/agent-followers.js";
import { agentOriginRead } from "./reads/agent-origin.js";
import { agentSuggestionRead } from "./reads/agent-suggestion.js";
import { agentTranscriptRead } from "./reads/agent-transcript.js";
import {
  automationRunsRead,
  automationsRead,
  automationWorkspaceRunsRead,
} from "./reads/automations.js";
import { agentBrowserTabsRead, taskBrowserTabsRead } from "./reads/browser-tabs.js";
import { composerDraftsRead } from "./reads/composer-drafts.js";
import { hostsRead } from "./reads/hosts.js";
import { inboxItemsRead } from "./reads/inbox-items.js";
import { inboxOlderRead } from "./reads/inbox-older.js";
import { inboxSearchRead } from "./reads/inbox-search.js";
import { inboxThreadRead } from "./reads/inbox-thread.js";
import { installedSkillsRead } from "./reads/installed-skills.js";
import { integrationStatusesRead } from "./reads/integration-statuses.js";
import { laterRead } from "./reads/later.js";
import { machineAsksRead } from "./reads/machine-asks.js";
import { machineCommandsRead } from "./reads/machine-commands.js";
import { machinesRead } from "./reads/machines.js";
import { managerChatRead, managerChatThreadRead } from "./reads/manager-chat.js";
import {
  managerChatPinRowsRead,
  managerChatPinsRead,
  managerThreadRowsRead,
  managerThreadsRead,
} from "./reads/manager-threads.js";
import { mediaCommentsRead } from "./reads/media-comments.js";
import { messageSearchRead } from "./reads/message-search.js";
import { messagesRead } from "./reads/messages.js";
import { pageCommentsRead } from "./reads/page-comments.js";
import { agentPagesRead, taskPagesRead } from "./reads/pages.js";
import { personPageRead } from "./reads/person-page.js";
import {
  pullRequestChaptersRead,
  repositoryPullRequestChaptersRead,
} from "./reads/pull-request-chapters.js";
import { repositoryPullRequestMovedRead } from "./reads/pull-request-moved.js";
import { taskInboxRead } from "./reads/scope-inbox.js";
import { sidebarRead } from "./reads/sidebar.js";
import { taskCommentsRead } from "./reads/task-comments.js";
import { taskHistoryRead } from "./reads/task-history.js";
import { taskPageRead } from "./reads/task-page.js";
import { taskRecordRead } from "./reads/task-record.js";
import { taskRelationsRead, taskRowsRead } from "./reads/task-rows.js";
import { taskSearchRead } from "./reads/task-search.js";
import { tasksRead } from "./reads/tasks.js";
import { viewChoicesRead } from "./reads/view-choices.js";
import { workspaceEnvironmentRead } from "./reads/workspace-environment.js";
import { workspaceIntegrationsRead } from "./reads/workspace-integrations.js";
import { workspaceInvitationsRead } from "./reads/workspace-invitations.js";
import { workspaceMembersRead } from "./reads/workspace-members.js";
import { workspaceMemoriesRead } from "./reads/workspace-memories.js";
import { workspaceSandboxMovedRead } from "./reads/workspace-sandbox-moved.js";
import { workspacesRead } from "./reads/workspaces.js";

export interface LiveProcedureSeams {
  resolveUserId: UserIdResolver;
  workspaces: WorkspaceSeams;
}

export function liveProcedures(
  seams: LiveProcedureSeams,
): ContractedRouter<HostedContract["live"], HostedProcedureContext> {
  const signedIn = hosted.live.use(heldReadMiddleware).use(accountMiddleware(seams.resolveUserId));
  const answerWorkspaces = answerBoundRead(workspacesRead);

  return {
    inbox: signedIn.inbox.effect(answerBoundRead(accountInboxRead)),
    inboxItems: signedIn.inboxItems.effect(answerBoundRead(inboxItemsRead)),
    inboxOlder: signedIn.inboxOlder.effect(answerBoundRead(inboxOlderRead)),
    inboxSearch: signedIn.inboxSearch.effect(answerBoundRead(inboxSearchRead)),
    messageSearch: signedIn.messageSearch.effect(answerBoundRead(messageSearchRead)),
    inboxThread: signedIn.inboxThread.effect(answerBoundRead(inboxThreadRead)),
    tasks: signedIn.tasks.effect(answerBoundRead(tasksRead)),
    taskRows: signedIn.taskRows.effect(answerBoundRead(taskRowsRead)),
    taskSearch: signedIn.taskSearch.effect(answerBoundRead(taskSearchRead)),
    taskPage: signedIn.taskPage.effect(answerBoundRead(taskPageRead)),
    taskRelations: signedIn.taskRelations.effect(answerBoundRead(taskRelationsRead)),
    personPage: signedIn.personPage.effect(answerBoundRead(personPageRead)),
    automations: signedIn.automations.effect(answerBoundRead(automationsRead)),
    automationWorkspaceRuns: signedIn.automationWorkspaceRuns.effect(
      answerBoundRead(automationWorkspaceRunsRead),
    ),
    automationRuns: signedIn.automationRuns.effect(answerBoundRead(automationRunsRead)),
    taskRecord: signedIn.taskRecord.effect(answerBoundRead(taskRecordRead)),
    taskPages: signedIn.taskPages.effect(answerBoundRead(taskPagesRead)),
    agentPages: signedIn.agentPages.effect(answerBoundRead(agentPagesRead)),
    agentOrigin: signedIn.agentOrigin.effect(answerBoundRead(agentOriginRead)),
    agentSuggestion: signedIn.agentSuggestion.effect(answerBoundRead(agentSuggestionRead)),
    taskHistory: signedIn.taskHistory.effect(answerBoundRead(taskHistoryRead)),
    taskComments: signedIn.taskComments.effect(answerBoundRead(taskCommentsRead)),
    mediaComments: signedIn.mediaComments.effect(answerBoundRead(mediaCommentsRead)),
    pageComments: signedIn.pageComments.effect(answerBoundRead(pageCommentsRead)),
    managerChat: signedIn.managerChat.effect(answerBoundRead(managerChatRead)),
    managerChatThread: signedIn.managerChatThread.effect(answerBoundRead(managerChatThreadRead)),
    managerChatPins: signedIn.managerChatPins.effect(answerBoundRead(managerChatPinsRead)),
    managerThreads: signedIn.managerThreads.effect(answerBoundRead(managerThreadsRead)),
    messages: signedIn.messages.effect(answerBoundRead(messagesRead)),
    managerThreadRows: signedIn.managerThreadRows.effect(answerBoundRead(managerThreadRowsRead)),
    managerChatPinRows: signedIn.managerChatPinRows.effect(answerBoundRead(managerChatPinRowsRead)),
    agentFollowers: signedIn.agentFollowers.effect(answerBoundRead(agentFollowersRead)),
    taskBrowserTabs: signedIn.taskBrowserTabs.effect(answerBoundRead(taskBrowserTabsRead)),
    agentBrowserTabs: signedIn.agentBrowserTabs.effect(answerBoundRead(agentBrowserTabsRead)),
    macCommands: signedIn.macCommands.effect(answerBoundRead(machineCommandsRead)),
    agentTranscript: signedIn.agentTranscript.effect(answerBoundRead(agentTranscriptRead)),
    taskInbox: signedIn.taskInbox.effect(answerBoundRead(taskInboxRead)),
    sidebar: signedIn.sidebar.effect(answerBoundRead(sidebarRead)),

    workspaces: signedIn.workspaces.effect(function* (asked) {
      yield* sameUser(asked.input, asked.context.userId);
      yield* pluginWriteOrUnavailable(
        ensurePersonalWorkspace(asked.context.userId, seams.workspaces),
      );
      yield* afterResponse(
        "Chiefs of Staff as the workspaces are read",
        chiefsOfStaffEnsured(asked.context.userId),
      );

      return yield* answerWorkspaces(asked);
    }),

    workspaceMembers: signedIn.workspaceMembers.effect(answerBoundRead(workspaceMembersRead)),

    workspaceInvitations: signedIn.workspaceInvitations.effect(
      answerBoundRead(workspaceInvitationsRead),
    ),

    hosts: signedIn.hosts.effect(answerBoundRead(hostsRead)),
    machines: signedIn.machines.effect(answerBoundRead(machinesRead)),
    machineAsks: signedIn.machineAsks.effect(answerBoundRead(machineAsksRead)),
    viewChoices: signedIn.viewChoices.effect(answerBoundRead(viewChoicesRead)),
    later: signedIn.later.effect(answerBoundRead(laterRead)),
    composerDrafts: signedIn.composerDrafts.effect(answerBoundRead(composerDraftsRead)),
    workspaceMemories: signedIn.workspaceMemories.effect(answerBoundRead(workspaceMemoriesRead)),
    installedSkills: signedIn.installedSkills.effect(answerBoundRead(installedSkillsRead)),

    workspaceIntegrations: signedIn.workspaceIntegrations.effect(
      answerBoundRead(workspaceIntegrationsRead),
    ),

    workspaceSandboxMoved: signedIn.workspaceSandboxMoved.effect(
      answerBoundRead(workspaceSandboxMovedRead),
    ),

    workspaceEnvironment: signedIn.workspaceEnvironment.effect(
      answerBoundRead(workspaceEnvironmentRead),
    ),

    pullRequestChapters: signedIn.pullRequestChapters.effect(
      answerBoundRead(pullRequestChaptersRead),
    ),
    repositoryPullRequestChapters: signedIn.repositoryPullRequestChapters.effect(
      answerBoundRead(repositoryPullRequestChaptersRead),
    ),
    repositoryPullRequestMoved: signedIn.repositoryPullRequestMoved.effect(
      answerBoundRead(repositoryPullRequestMovedRead),
    ),
    integrationStatuses: signedIn.integrationStatuses.effect(
      answerBoundRead(integrationStatusesRead),
    ),

    accountPreferences: signedIn.accountPreferences.effect(answerBoundRead(accountPreferencesRead)),
  };
}

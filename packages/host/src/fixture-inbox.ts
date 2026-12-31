import {
  ACCOUNT_PROVIDER,
  ACCOUNT_STATUS,
  type AccountSnapshot,
  signedInAccountId,
} from "@repo/credentials/snapshot";
import { LIVED_IN_ME, LIVED_IN_MEMBERS, LIVED_IN_PEOPLE, refOf } from "@repo/demo/people";
import {
  LIVED_IN_ORG,
  LIVED_IN_PERSONAL_WORKSPACE,
  LIVED_IN_SLUG,
  LIVED_IN_WORKSPACE,
} from "@repo/demo/workspace";
import {
  accountPreferencesOfLiveRows,
  accountSoundsOfLiveRows,
} from "@repo/features/account-preferences-live";
import {
  AGENT_PERMISSION_MODE,
  type AgentPendingApproval,
  type AgentPermissionMode,
  APPROVAL_STATUS_OF_ANSWER,
} from "@repo/features/agent-approval-wire";
import {
  AGENT_ENVIRONMENT_FAILURE,
  type AgentEnvironmentAnswerView,
} from "@repo/features/agent-environment-view";
import {
  AGENT_FOLLOWER_FAILURE,
  type AgentFollowersAnswerView,
} from "@repo/features/agent-followers-view";
import type { AgentFollowerWire } from "@repo/features/agent-followers-wire";
import {
  type AgentQueue,
  QUEUE_PAUSE,
  type QueuedMessage,
  queueReordered,
} from "@repo/features/agent-queue-wire";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import {
  AGENT_CALL_FAILURE,
  type AgentTranscriptOlderAnswer,
  type AgentTranscriptOlderParams,
  type ChatCreatingCallAnswerView,
  INBOX_SCOPE_KIND,
  type MachineChangeParams,
  MEMORY_SAVE_FAILURE,
} from "@repo/features/agent-view";
import {
  AGENT_ATTACHMENT_TYPE,
  AGENT_KIND,
  AGENT_RUNTIME,
  AGENT_STATUS,
  type AgentCredentialSource,
  type AgentPage,
  type AgentQueueChange,
  type AgentStatus,
  type AgentSummary,
  CHECK_SUMMARY,
  FROM_MESSAGE_HOW,
  MANAGER_ROLE,
  PULL_REQUEST_STATE,
  QUEUE_CHANGE,
} from "@repo/features/agent-wire";
import { nextScheduledRun } from "@repo/features/automation-schedule";
import { AUTOMATION_CALL_FAILURE } from "@repo/features/automation-view";
import {
  AUTOMATION_ACTION,
  AUTOMATION_FIRING,
  AUTOMATION_RUN_REASON,
  AUTOMATION_RUN_STATUS,
  AUTOMATION_SCOPE,
  AUTOMATION_TARGET,
  AUTOMATION_TRIGGER,
  type AutomationRunSummary,
  type AutomationSummary,
  GITHUB_TRIGGER_EVENT,
} from "@repo/features/automation-wire";
import { markedPictures, wordsWithPictures } from "@repo/features/chat-picture-places";
import { COMPOSER_DRAFT_PLACE } from "@repo/features/composer-draft-wire";
import { CONVERSATION_MEDIA_TYPE } from "@repo/features/conversation-picture-wire";
import {
  DESCRIPTION_COMMENT_ACTION,
  DESCRIPTION_COMMENT_ACTOR,
  DESCRIPTION_COMMENT_ENTRY,
  DESCRIPTION_COMMENT_SCOPE,
  DESCRIPTION_COMMENT_STATUS,
  type DescriptionCommentThread,
} from "@repo/features/description-comment-wire";
import { DEVICE_ARCH, DEVICE_PLATFORM } from "@repo/features/device-agent-wire";
import { GITHUB_IMAGE_TYPE } from "@repo/features/github-image";
import {
  type GitHubRepositoriesAnswer,
  type GitHubRepositoryIssueAnswer,
  type GitHubRepositoryPullRequestAnswer,
  ISSUE_STATE,
  type WorkspaceTokenRepository,
} from "@repo/features/github-repositories-wire";
import type { HostLine } from "@repo/features/host-live";
import { HOST_PAIRING_CALL_FAILURE } from "@repo/features/host-pairing-view";
import type { HostPairingAnswer } from "@repo/features/host-wire";
import { inboxAttachmentAddress } from "@repo/features/inbox-attachment-link";
import { inboxRowOf } from "@repo/features/inbox-digest";
import { inboxLineKind } from "@repo/features/inbox-list-model";
import type { InboxSearchPlace } from "@repo/features/inbox-service-search";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_FIELD,
  INBOX_MESSAGE_AUTHOR,
  INBOX_OPTION_MEDIA,
  INBOX_REPLY,
  INBOX_STATUS,
  INBOX_TAKE_BACK,
  INBOX_WIRE_VERSION,
  type InboxItem,
  type InboxMessage,
  inboxReadAskSchema,
} from "@repo/features/inbox-wire";
import {
  acknowledgedNow,
  closedNow,
  handedOffNow,
  INBOX_SENDING,
  inboxSendingDrawn,
  takenBackNow,
} from "@repo/features/inbox-writes";
import {
  type InstalledSkillCandidate,
  type InstalledSkillDraft,
  type InstalledSkillPreview,
  type InstalledSkillSummary,
  SKILL_DRAFT_KIND,
  SKILL_PASTE_KIND,
  UNSUPPORTED_PREVIEW,
} from "@repo/features/installed-skill-route-wire";
import { INSTALLED_SKILL_CALL_FAILURE } from "@repo/features/installed-skill-view";
import { INSTALLED_SKILL_SCOPE, INSTALLED_SKILL_SOURCE } from "@repo/features/installed-skill-wire";
import type { IntegrationStatusesAnswer } from "@repo/features/integration-live";
import {
  INTEGRATION_PROVIDER,
  INTEGRATION_PROVIDER_LIST,
  INTEGRATION_STATUS,
} from "@repo/features/integration-wire";
import type { LaterLiveRow } from "@repo/features/later-live";
import type { LaterChangeParams, LaterPutParams } from "@repo/features/later-view";
import { LATER_SUBJECT, type LaterSubject } from "@repo/features/later-wire";
import { laterRowOn } from "@repo/features/later-words";
import { LINK_DESTINATION, linkOf, mentionMarkdownLink } from "@repo/features/link-grammar";
import type { LinkPreviewView } from "@repo/features/link-preview-view";
import { LINK_PREVIEW_REFUSAL } from "@repo/features/link-preview-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import type { MachineAskLine } from "@repo/features/machine-ask-live";
import {
  type AllowedAppLook,
  MACHINE_COMMAND_MODE,
  type MachineUsage,
} from "@repo/features/machine-command-wire";
import type { MachineLine } from "@repo/features/machine-live";
import {
  chatEditPressed,
  isChatPinned,
  MANAGER_CHAT_AUTHOR,
  MANAGER_CHAT_INTENT,
  MANAGER_CHAT_REACTION,
  type ManagerChatEditPress,
  type ManagerChatLiveMessage,
  type ManagerChatPinPress,
  type ManagerChatReactionPress,
  withEditPress,
  withPinPress,
  withReactionPress,
} from "@repo/features/manager-chat-live";
import {
  MANAGER_FACE_CHARACTER,
  MANAGER_FACE_COLOR,
  type ManagerFace,
  sameManagerFace,
} from "@repo/features/manager-face";
import {
  MANAGER_MEMBER_FAILURE,
  type ManagerMembersAnswerView,
  type ManagerMemberWire,
  type ManagerServersAnswerView,
} from "@repo/features/manager-members-view";
import { MANAGER_TEMPLATE_DRAFT } from "@repo/features/manager-templates";
import {
  type ManagerThreadMessage,
  type ManagerThreadsPageView,
  type ManagerThreadView,
  threadsWithMessages,
} from "@repo/features/manager-threads-live";
import type { McpClient } from "@repo/features/mcp-client-wire";
import { MEMORY_SAVED, type MemorySummary } from "@repo/features/memory-wire";
import {
  forwardedMessageLine,
  type LinkedMessageKey,
  MESSAGE_PREVIEW_SOURCE,
  messageLinksIn,
} from "@repo/features/message-preview-wire";
import {
  MESSAGE_SEARCH_FIELD,
  MESSAGE_SEARCH_KIND,
  MESSAGE_SEARCH_LIMITS,
  type MessageSearchActAnswer,
  type MessageSearchContext,
  type MessageSearchHit,
  type MessageSearchParams,
} from "@repo/features/message-search-live";
import {
  MESSAGE_SEARCH_FROM,
  MESSAGE_SEARCH_IN,
  MESSAGE_SEARCH_SORT,
  type MessageSearchWireFilters,
  messageSearchFiltersSchema,
} from "@repo/features/message-search-query";
import { modelLabel, providerOf } from "@repo/features/model-label";
import {
  AGENT_FALLBACK_CHOICE,
  type CatalogModel,
  type ContextWindows,
  MODEL_PROVIDER,
  MODEL_SPEED,
  MODEL_SPEED_SUFFIX,
  type ModelChoice,
  type ModelsAnswer,
  NO_EFFORT,
} from "@repo/features/models-wire";
import { PAGE_OWNER, PAGE_SHOWER, type PageLine } from "@repo/features/page-wire";
import {
  PICTURE_OWNER,
  PICTURE_SOURCE_FAILURE,
  type PictureSourceParams,
  type PictureSourceView,
} from "@repo/features/picture-source-wire";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { GEMINI_PLAN_LOGIN } from "@repo/features/provider-key-wire";
import { PULL_REQUEST_WRITE_OUTCOME } from "@repo/features/pull-request-write-wire";
import { PUSH_NOTIFY } from "@repo/features/push-device-wire";
import { RECORDING_MARK_KIND, type RecordingMark } from "@repo/features/recording-wire";
import { matchesTokens, searchTokens } from "@repo/features/search-tokens";
import {
  SENT_BLOCK,
  SENT_TURN_HARNESS,
  SENT_TURN_SOURCE,
  type SentBlock,
  type SentTurnAnswer,
} from "@repo/features/sent-turn-wire";
import { SENT_PLACE, type SentRow } from "@repo/features/sent-wire";
import {
  SLACK_MANAGER_APP_ROW_STATE,
  slackHandleClashingChannel,
} from "@repo/features/slack-manager-app-wire";
import {
  TASK_SECTION_GLYPH,
  TASK_SECTION_ICON_COLOR,
  TASK_SECTION_ICON_KIND,
} from "@repo/features/task-section-wire";
import {
  DESCRIPTION_ACTOR,
  type DescriptionRevisionsAnswer,
  TASK_PRIORITY,
  TASK_SKILL_SOURCE,
  TASK_STATUS,
  TASK_TREE_ENTRY,
  type Task,
  type TaskSummary,
} from "@repo/features/task-wire";
import {
  COMMENT_SUBJECT,
  DESCRIPTION_COMMENT_CALL_FAILURE,
  type ListedTasksView,
  TASK_CALL_FAILURE,
  TASKS_READ,
  type TaskListParts,
  type TasksView,
} from "@repo/features/tasks-view";
import { mediaCommentReplyText } from "@repo/features/transcript-lines";
import { MP4_TYPE } from "@repo/features/video-signature";
import type { ViewChoiceLiveRow } from "@repo/features/view-choice-live";
import type { ViewChoiceWrite } from "@repo/features/view-choice-wire";
import type { WorkspaceEnvironmentAnswer } from "@repo/features/workspace-environment-wire";
import {
  INVITATION_ROLE,
  type WorkspaceInvitation,
} from "@repo/features/workspace-invitation-wire";
import {
  WORKSPACE_ROLE,
  type Workspace,
  type WorkspaceMachine,
  type WorkspaceMembersAnswer,
} from "@repo/features/workspace-wire";
import { MESSAGE_ROLE, TURN_STATUS } from "@repo/wire";
import type { ManagerBackground } from "@repo/wire/agents";
import { Array as Arr, Option, Schema, Struct } from "effect";
import { ACT_KIND } from "./acts.js";
import {
  type AppHeldById,
  type AppHostRead,
  type AppInboxFound,
  type AppInboxItems,
  type AppInboxTask,
  type AppInboxTaskHolding,
  type AppManagerChat,
  type AppStateSnapshot,
  type AppTranscript,
  OWN_TRANSCRIPT,
  RUN_PROFILE,
  WORKSPACE_OWN_MEMORIES,
} from "./app-state.js";
import type { PortActCall, PortActKind, PortActPayload, PortActResult } from "./contract/index.js";
import { reactionPressed } from "./description-comment-writes.js";
import {
  FIXTURE_DIALOG_PICTURE_ID,
  fixtureAgentOlderMessages,
  fixtureAgentPicture,
  fixtureAgentTranscript,
  fixtureDigestTranscript,
  fixtureLongTranscript,
  fixtureManagerTranscript,
  fixtureStreamedManager,
  MESSAGING_AGENT,
} from "./fixture-agent-transcript.js";
import {
  type StagedThreads,
  withChatMessages,
  withReaderThreadsMapped,
  withStagedChats,
  withStagedReaderThreads,
  withStagedThreads,
} from "./fixture-chats.js";
import { customMcpActAnswer } from "./fixture-custom-mcp.js";
import {
  FIXTURE_DESCRIPTION_AGENT_ID,
  fixtureDescriptionAgent,
  fixtureDescriptionTranscript,
} from "./fixture-description-agent.js";
import {
  type DeviceMarksStaged,
  deviceMessagesAppState,
  devicePinPressed,
  deviceReactionPressed,
} from "./fixture-device-messages.js";
import {
  FIXTURE_ENDED_AGENT_IDS,
  fixtureAlertsTranscript,
  fixtureEndedAgent,
  fixtureEndedTranscript,
} from "./fixture-ended-agents.js";
import {
  FIXTURE_FALLBACKS_AGENT_ID,
  fixtureFallbacksAgent,
  fixtureFallbacksTranscript,
} from "./fixture-fallbacks-agent.js";
import {
  FIXTURE_CHROME_ICON_PNG,
  FIXTURE_NOTES_ICON_PNG,
  FIXTURE_PICTURE_PNG,
  FIXTURE_PLAN_PDF,
  FIXTURE_SCREENSHOT_PNG,
  FIXTURE_VIDEO_MP4,
  FIXTURE_VIDEO_WEBM,
  FIXTURE_XCODE_ICON_PNG,
} from "./fixture-inbox-media.js";
import {
  fixtureApartManagerThread,
  fixtureHeldManagerChat,
  fixtureLongManagerChat,
  fixtureLongManagerTranscript,
} from "./fixture-long-manager.js";
import { fixtureTopChiefOfStaff, fixtureTopReleaseManager } from "./fixture-manager-top.js";
import {
  FIXTURE_NOTICES_AGENT_ID,
  fixtureNoticesAgent,
  fixtureNoticesTranscript,
  ran,
} from "./fixture-notices-agent.js";
import {
  FIXTURE_ORCHESTRATOR_AGENT_ID,
  fixtureOrchestratorAgent,
  fixtureOrchestratorTranscript,
} from "./fixture-orchestrator-agent.js";
import { fixtureChanges, fixtureGeneratedChapters } from "./fixture-pull-requests.js";
import {
  fixtureReleaseTranscript,
  RELEASE_FLAKE_CHECK,
  RELEASE_SWEEP,
} from "./fixture-release-agents.js";
import {
  fixtureSetupChat,
  fixtureSetupIntegrations,
  fixtureSetupItems,
  fixtureSetupTranscript,
} from "./fixture-setup-cards.js";
import {
  FIXTURE_IDS,
  FIXTURE_MANAGER_PAGE,
  FIXTURE_PAGE,
  FIXTURE_TASK_NAME,
  type FixtureComposerDraft,
} from "./fixture-stage.js";
import {
  FIXTURE_STEERED_AGENT_ID,
  fixtureSteeredAgent,
  fixtureSteeredTranscript,
} from "./fixture-steered-agent.js";
import {
  FIXTURE_THINKING_AGENT_ID,
  fixtureThinkingAgent,
  fixtureThinkingPart,
  fixtureThinkingTranscript,
} from "./fixture-thinking-agent.js";
import {
  FIXTURE_TODOS_AGENT_ID,
  fixtureTodosAgent,
  fixtureTodosTranscript,
} from "./fixture-todos-agent.js";
import {
  FIXTURE_LIMITED_MANAGER_ID,
  FIXTURE_USAGE_LIMIT_AGENT_ID,
  fixtureLimitedManager,
  fixtureLimitedManagerChat,
  fixtureLimitedManagerTranscript,
  fixtureUsageLimitAgent,
  fixtureUsageLimitTranscript,
} from "./fixture-usage-limit-agent.js";
import {
  FIXTURE_DONE_WORKER_CALL,
  FIXTURE_WORKER_AGENT_ID,
  fixtureDoneWorkerTranscript,
  fixtureWorkerAgent,
  fixtureWorkerTranscript,
} from "./fixture-worker-agent.js";
import type { PooledMessageQuotes } from "./message-quotes-read.js";
import { messageQuotesKeyOf, POOL_INDEX, POOL_KIND } from "./pool-rows.js";
import { threadMarked, threadReminded } from "./thread-marks.js";

export { FIXTURE_RECORDING_ID, fixtureManagerPlan } from "./fixture-agent-transcript.js";

export {
  type PostedComments,
  type PullRequestMoves,
  postedCommentOf,
  pullRequestMovedBy,
  pullRequestPartsAppState,
  type ThreadResolves,
  threadResolveOf,
} from "./fixture-pull-requests.js";

export {
  fixtureCapSet,
  fixtureConnectionsCopied,
  fixtureProviderAccounts,
  fixtureResetPlan,
  fixtureResetSpent,
  fixtureUsageHeard,
} from "./fixture-usage-limit-agent.js";

export { removedOver, renamedOver, reorderedOver, savedOver } from "./settings-writes.js";

const LANDED = Date.now();
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const LINKED = {
  X_POST: "https://x.com/relayhq/status/1867001234567890123",
  VIDEO: "https://www.youtube.com/watch?v=Rk7Inv1teQ0",
  ISSUE: "https://linear.app/stage/issue/REL-42/invite-a-teammate-by-email",
  PAGE: "https://www.notion.so/stage/Launch-plan-5b1e7c2a9d3f4e8a8c6b0f1e2d3c4b5a",
  UNCONNECTED_ISSUE: "https://linear.app/stage/issue/OPS-7/rotate-the-invite-signing-key",
  INSIGHT: "https://us.posthog.com/project/1/insights/aBc123De",
  DOC: "https://docs.google.com/document/d/1AbCdEfGhIjKlMnOp/edit",
  X_ACCOUNT: "https://x.com/relayhq",
} as const;

const STAGED_PROFILES: ReadonlySet<string> = new Set<string>([
  RUN_PROFILE.INBOX,
  RUN_PROFILE.INBOX_LARGE,
  RUN_PROFILE.INBOX_MANAGER_LONG,
  RUN_PROFILE.INBOX_MANAGER_HELD,
  RUN_PROFILE.INBOX_MANAGER_APART,
  RUN_PROFILE.INBOX_MANAGER_TOP,
  RUN_PROFILE.INBOX_MANAGER_ASKED,
  RUN_PROFILE.INBOX_MANAGER_LIMIT,
  RUN_PROFILE.INBOX_MANAGER_WORKING,
  RUN_PROFILE.INBOX_ASKS,
  RUN_PROFILE.INBOX_DEVICE_MESSAGES,
  RUN_PROFILE.PERSON,
  RUN_PROFILE.TASKS_OPEN,
  RUN_PROFILE.LIVED_IN,
]);

const DEAN = refOf("DEAN");

const CHARLES = refOf("CHARLES");

const DEAN_LOGIN = LIVED_IN_PEOPLE.DEAN.githubLogin;

const ACCOUNT: AccountSnapshot = {
  status: ACCOUNT_STATUS.SIGNED_IN,
  id: DEAN.userId,
  email: LIVED_IN_PEOPLE.CHARLES.email,
  name: CHARLES.name,
  pictureUrl: "https://avatars.githubusercontent.com/charleslpan?v=4",
  provider: ACCOUNT_PROVIDER.GITHUB,
};

const EXPIRED_THREAD = fixtureId(310);

const DIALOG_THREAD = fixtureId(320);
const DIALOG_PICTURE_NAME = "The invite dialog.png";

const TASK = {
  INVITES: FIXTURE_IDS.TASK,
  DIGEST: "3c9d5f7b-1e4a-4b62-8d8a-4f5a6b7c8d93",
  ROUNDING: "4dae6081-2f5b-4c73-9e9b-5a6b7c8d9ea4",
} as const;

const LISTED = {
  COPY: "81e2a425-6d9f-4ab7-92df-9eafb0c1d2e8",
  ALERTS: "92f3b536-7eaf-4bc8-a3ea-afb0c1d2e3f9",
  LAUNCH: "a304c647-8fb0-4cd9-b4fb-b0c1d2e3f40a",
  SECTION: "b415d758-90c1-4dea-85ac-c1d2e3f4051b",
  SECTION_GLYPH: "4bc0607b-116b-47ec-9673-db097d8ed0c9",
  SECTION_EMOJI: "8e8769a9-694d-44b3-abaf-2b0a13bb8804",
  BILLING: "c526e869-a1d2-4efb-96bd-d2e3f405162c",
  EXPORT: "d637f97a-b2e3-4f0c-87ce-e3f405162737",
  DIGEST_V1: "e748a08b-c3f4-4a1d-98df-f405162738f4",
  LANDING: "f859b19c-d405-4b2e-a9e0-0516273849a5",
} as const;

const AGENT = {
  INVITES: "5ebf7192-3a6c-4d84-8fac-6b7c8d9eafb5",
  DIGEST: "6fc08203-4b7d-4e95-90bd-7c8d9eafb0c6",
  ROUNDING: "70d19314-5c8e-4fa6-81ce-8d9eafb0c1d7",
  MANAGER: FIXTURE_IDS.MANAGER,
  DOCS_MANAGER: "93f4b637-7e5a-4b19-a3c4-0f1e2d3c4b5a",
  TRIAGE_MANAGER: MESSAGING_AGENT.id,
  ALERTS_MANAGER: "b5b6d859-9a7c-4d3b-85e6-2b3c4d5e6f70",
  ALERTS: "c6c7e96a-ab8d-4e4c-96f7-3c4d5e6f7081",
  CHIEF_OF_STAFF: FIXTURE_IDS.CHIEF_OF_STAFF,
  FLAKE_CHECK: "e8e9ab8c-cdaf-4a6e-b819-5e6f708192a3",
  RELAY_CHIEF_OF_STAFF: "f9fabc9d-debf-4b7f-8c2a-6f708192a3b4",
} as const;

const MANAGER_ASKED = {
  INVITES: "e0f5a612",
  DIGEST: "3f6a1c84",
  DOCS: "4a7b2d95",
  FLAKE: "5b8c3ea6",
  SWEEP: "6c9d4fb7",
} as const;

function fromManagerChat(chatId: string): NonNullable<TaskSummary["fromMessage"]> {
  return {
    agentId: AGENT.MANAGER,
    chatId,
    how: FROM_MESSAGE_HOW.NAMED,
    requesterUserId: DEAN.userId,
  };
}

const MODEL = AGENT_FALLBACK_CHOICE[MODEL_PROVIDER.ANTHROPIC].model;

const CODEX_MODEL = "openai/gpt-6.1-sol";

const FIXTURE_WORKSPACE_SLUG = LIVED_IN_SLUG;

function fixtureId(n: number): string {
  return `81e2a425-6d9f-4ab7-92df-${n.toString(16).padStart(12, "0")}`;
}

function agentSaid(n: number, ago: number, text: string, ask?: InboxMessage["ask"]): InboxMessage {
  return {
    id: fixtureId(n),
    author: INBOX_MESSAGE_AUTHOR.AGENT,
    text,
    ...(ask === undefined ? undefined : { ask }),
    createdAt: LANDED - ago,
  };
}

function adaSaid(
  n: number,
  ago: number,
  text: string,
  answers?: InboxMessage["answers"],
): InboxMessage {
  return {
    id: fixtureId(n),
    author: INBOX_MESSAGE_AUTHOR.MEMBER,
    member: DEAN,
    text,
    ...(answers === undefined ? undefined : { answers }),
    createdAt: LANDED - ago,
  };
}

function item(
  n: number,
  agentId: string,
  key: string,
  title: string,
  thread: readonly InboxMessage[],
  standing: Partial<InboxItem> = {},
): InboxItem {
  const first = thread[0]?.createdAt ?? LANDED;
  const last = thread.at(-1)?.createdAt ?? first;
  const latestPost = thread.findLast((message) => message.author === INBOX_MESSAGE_AUTHOR.AGENT);

  return {
    id: fixtureId(n),
    agentId,
    key,
    revision: thread.length,
    version: INBOX_WIRE_VERSION,
    title,
    needsReply: latestPost?.ask !== undefined,
    status: INBOX_STATUS.OPEN,
    startedBy: DEAN,
    waitsOn: DEAN,
    thread,
    postedAt: first,
    updatedAt: last,
    ...standing,
  };
}

const OPEN = { status: INBOX_ASK_STATUS.OPEN } as const;

const DESCRIPTION_PDF = "e738b0a4-c3f5-4a1d-b8d5-6f7182930b45";

const RECORDED = {
  ITEM: fixtureId(10),
  PICTURE: "92f3b536-7eaf-4bc8-a3e0-1a2b3c4d5e6f",
  SCREENSHOT: "c5169e82-a1d3-4efb-96b3-4d5e6f708193",
  VIDEO: "a3f4c647-8fb0-4cd9-b4f1-2b3c4d5e6f70",
  VIDEO_BEFORE: "c4e5d758-90c1-4dea-85b3-3c4d5e6f7091",
  VIDEO_AFTER: "d5f6e869-a1d2-4efb-96c4-4d5e6f7081a2",
  PLAN: "b4058d71-90c2-4dea-85a2-3c4d5e6f7182",
} as const;

const DIGEST_PICTURE = "d7e8f9a0-1b2c-4d3e-8f4a-5b6c7d8e9f0a";

const TURN_END = {
  ITEM: fixtureId(6),
  CARD: "b4a5d758-90c1-4dea-85a2-3c4d5e6f7081",
  DOCK: "d6c7f97a-b2e3-4f0c-a7c4-5e6f708192a3",
  RECORDING: "e7d80a8b-c3f4-401d-b8d5-6f708192a3b4",
  TODAY: "f8e91b9c-d405-412e-89e6-708192a3b4c5",
} as const;

const INVITE_FLOW_MARKS: readonly RecordingMark[] = [
  { kind: RECORDING_MARK_KIND.CHAPTER, timeMs: 0, text: "Send invite" },
  { kind: RECORDING_MARK_KIND.STEP, timeMs: 0, text: "Open workspace members" },
  {
    kind: RECORDING_MARK_KIND.STEP,
    timeMs: 400,
    text: "Enter Charles's email and send",
    note: "Pending badge appears",
  },
  { kind: RECORDING_MARK_KIND.CHAPTER, timeMs: 900, text: "Accept invite" },
  { kind: RECORDING_MARK_KIND.STEP, timeMs: 900, text: "Open invite link from email" },
  {
    kind: RECORDING_MARK_KIND.STEP,
    timeMs: 1_400,
    text: "Confirm workspace joined",
    note: "Redirects to Inbox",
  },
];

const INVITE_COMPARE_BEFORE_MARKS: readonly RecordingMark[] = [
  { kind: RECORDING_MARK_KIND.CHAPTER, timeMs: 0, text: "Open invite" },
  { kind: RECORDING_MARK_KIND.STEP, timeMs: 0, text: "Open invite link from email" },
  {
    kind: RECORDING_MARK_KIND.STEP,
    timeMs: 600,
    text: "Click Accept invite",
    note: "This invite has expired",
  },
  { kind: RECORDING_MARK_KIND.CHAPTER, timeMs: 1_200, text: "Result" },
  {
    kind: RECORDING_MARK_KIND.STEP,
    timeMs: 1_200,
    text: "Check workspace membership",
    note: "Stuck on error screen",
  },
];

const INVITE_COMPARE_AFTER_MARKS: readonly RecordingMark[] = [
  { kind: RECORDING_MARK_KIND.CHAPTER, timeMs: 0, text: "Open invite" },
  { kind: RECORDING_MARK_KIND.STEP, timeMs: 0, text: "Open invite link from email" },
  {
    kind: RECORDING_MARK_KIND.STEP,
    timeMs: 600,
    text: "Click Accept invite",
    note: "Hunter Park joined Acme",
  },
  { kind: RECORDING_MARK_KIND.CHAPTER, timeMs: 1_200, text: "Result" },
  {
    kind: RECORDING_MARK_KIND.STEP,
    timeMs: 1_200,
    text: "Check workspace membership",
    note: "Redirects to Inbox",
  },
];

const FOLLOW_UP_MARKS: readonly RecordingMark[] = [
  { kind: RECORDING_MARK_KIND.CHAPTER, timeMs: 0, text: "Needs you" },
  { kind: RECORDING_MARK_KIND.STEP, timeMs: 0, text: "Tick first follow-up" },
  {
    kind: RECORDING_MARK_KIND.STEP,
    timeMs: 700,
    text: "Tick second follow-up",
    note: "Dock transitions to Done",
  },
  { kind: RECORDING_MARK_KIND.CHAPTER, timeMs: 1_300, text: "Done" },
  { kind: RECORDING_MARK_KIND.STEP, timeMs: 1_300, text: "Confirm archive button shows" },
];

function turnEndMedia(
  attachmentId: string,
  caption: string,
  recording = false,
  marks?: readonly RecordingMark[],
) {
  const mediaType = recording ? CONVERSATION_MEDIA_TYPE.WEBM : AGENT_ATTACHMENT_TYPE.PNG;

  return {
    type: INBOX_OPTION_MEDIA.FILE,
    attachmentId,
    mediaType,
    caption,
    ...(marks === undefined ? undefined : { marks }),
  } as const;
}

const MANAGER_DOCK_PAGE = "1a2b3c4d-5e6f-4a7b-8c9d-0e1f2a3b4c5d";

const TURN_END_OPTIONS = [
  {
    label: "A done card",
    detail: "Archive, plus the follow-ups the agent mentioned.",
    media: [
      turnEndMedia(TURN_END.CARD, "On a desktop"),
      {
        type: INBOX_OPTION_MEDIA.PAGE,
        pageId: FIXTURE_PAGE.id,
        version: FIXTURE_PAGE.version,
        title: FIXTURE_PAGE.title,
        place: { taskId: TASK.INVITES },
      },
    ],
  },
  {
    label: "Two states of the dock",
    detail: "Needs you, then Done.",
    media: [
      turnEndMedia(TURN_END.DOCK, "The dock at rest"),
      turnEndMedia(TURN_END.RECORDING, "Ticking two follow-ups", true, FOLLOW_UP_MARKS),
      {
        type: INBOX_OPTION_MEDIA.LINK,
        url: "https://preview.example.com/dock",
        label: "The dock on the preview",
      },
      {
        type: INBOX_OPTION_MEDIA.AGENT_PAGE,
        pageId: MANAGER_DOCK_PAGE,
        version: 1,
        title: "Dock states, side by side",
        place: { agentId: AGENT.MANAGER },
      },
    ],
  },
  { label: "Leave it as it is", media: [turnEndMedia(TURN_END.TODAY, "The card today")] },
] as const;

function turnEndFile(
  attachmentId: string,
  playable: string | undefined,
): PortActResult<typeof ACT_KIND.AGENTS_INBOX_ATTACHMENT> {
  if (attachmentId === TURN_END.RECORDING) {
    return playable === MP4_TYPE
      ? { contentType: MP4_TYPE, base64: FIXTURE_VIDEO_MP4 }
      : { contentType: CONVERSATION_MEDIA_TYPE.WEBM, base64: FIXTURE_VIDEO_WEBM };
  }

  const stills: readonly string[] = [TURN_END.CARD, TURN_END.DOCK, TURN_END.TODAY];

  return stills.includes(attachmentId)
    ? { contentType: AGENT_ATTACHMENT_TYPE.PNG, base64: FIXTURE_PICTURE_PNG }
    : { failure: AGENT_CALL_FAILURE.NOT_FOUND };
}

const REFUSED_ITEM = fixtureId(2);

const RECORDED_PICTURE_ADDRESS = inboxAttachmentAddress(
  { kind: LINK_DESTINATION.INBOX_ITEM, taskId: TASK.INVITES, itemId: RECORDED.ITEM },
  RECORDED.PICTURE,
  FIXTURE_WORKSPACE_SLUG,
);

const RECORDED_SCREENSHOT_ADDRESS = inboxAttachmentAddress(
  { kind: LINK_DESTINATION.INBOX_ITEM, taskId: TASK.INVITES, itemId: RECORDED.ITEM },
  RECORDED.SCREENSHOT,
  FIXTURE_WORKSPACE_SLUG,
);

const INVITE_STEP_PICTURES = [
  "Open the members page",
  "Press Invite",
  "Type an address",
  "Pick a role",
  "Send the invite",
  "Accept it",
].map((step, index) => {
  const address = index % 2 === 0 ? RECORDED_PICTURE_ADDRESS : RECORDED_SCREENSHOT_ADDRESS;

  return `![${step}](${address} "Step ${index + 1} of the invite flow")`;
});

const SWEEP_ASKS = [
  "Stop unattended Terminals after 5m or 1h?",
  "Keep the legacy invite table for a release?",
  "Which logo sizes should the edge cache keep?",
  "Merge #14322 before the release cut?",
] as const;

const SWEEP_ITEMS: readonly InboxItem[] = SWEEP_ASKS.map((title, index) =>
  item(
    900 + index,
    AGENT.INVITES,
    `sweep-${index}`,
    title,
    [agentSaid(9_000 + index, 30 * MINUTE - index * MINUTE, title)],
    { fromMessage: fromManagerChat(MANAGER_ASKED.SWEEP) },
  ),
);

const INVITES_ITEMS: readonly InboxItem[] = [
  ...SWEEP_ITEMS,
  item(
    1,
    AGENT.INVITES,
    "withdraw-invite",
    "Who can withdraw an invite?",
    [
      agentSaid(
        101,
        12 * MINUTE,
        "An invite is a pending `memberships` row, so withdrawing one deletes it. The description leaves open who may.",
        {
          type: INBOX_ASK.DECIDE,
          options: [
            {
              label: "The member who sent it",
              detail: "Admins can't touch someone else's invite.",
            },
            {
              label: "Any admin",
              detail: `Senders wait on an admin to take one back, as ${linkOf({ kind: LINK_DESTINATION.TASK, taskId: "42" }, FIXTURE_WORKSPACE_SLUG)} has it.`,
            },
            { label: "Both", detail: "The sender, or any admin of the workspace." },
          ],
          recommended: "Both",
          ...OPEN,
        },
      ),
    ],
    { unread: true, fromMessage: fromManagerChat(MANAGER_ASKED.INVITES) },
  ),
  item(2, AGENT.INVITES, "preview-migration", "Run the memberships migration on preview?", [
    agentSaid(
      102,
      40 * MINUTE,
      "The migration adds `state` to `memberships`, defaulting every row to `active`. It's safe to rerun, and preview holds no real members.",
      {
        type: INBOX_ASK.DECIDE,
        options: [{ label: "Approve" }, { label: "Decline" }],
        recommended: "Approve",
        ...OPEN,
      },
    ),
  ]),
  item(6, AGENT.INVITES, "turn-end", "How should a finished turn end?", [
    {
      ...agentSaid(
        116,
        90 * MINUTE,
        "Three directions for what a turn shows once the agent is done. Each card holds its shots; press one to look closer.",
        {
          type: INBOX_ASK.DECIDE,
          options: TURN_END_OPTIONS,
          multiple: true,
          recommended: "A done card",
          ...OPEN,
        },
      ),
      files: TURN_END_OPTIONS.flatMap((option) =>
        ("media" in option ? option.media : []).flatMap((media) =>
          media.type === INBOX_OPTION_MEDIA.FILE
            ? [
                {
                  attachmentId: media.attachmentId,
                  name: media.caption,
                  mediaType: media.mediaType,
                },
              ]
            : [],
        ),
      ),
    },
  ]),
  item(3, AGENT.INVITES, "invite-limits", "Invite limits", [
    agentSaid(
      103,
      2 * HOUR,
      "A few values the invite flow needs before I wire the rate limit and the emails.",
      {
        type: INBOX_ASK.ANSWER,
        fields: [
          { type: INBOX_FIELD.NUMBER, label: "Invites a member may send a day", required: true },
          {
            type: INBOX_FIELD.SELECT,
            label: "Who sees pending invites",
            options: ["Admins", "Every member"],
            recommended: "Every member",
          },
          { type: INBOX_FIELD.BOOLEAN, label: "Email the sender when an invite is accepted" },
          { type: INBOX_FIELD.TEXT, label: "Reply-to address" },
        ],
        ...OPEN,
      },
    ),
  ]),
  item(
    4,
    AGENT.INVITES,
    "accept-race",
    "acceptInvite can add a member twice",
    [
      agentSaid(
        104,
        3 * HOUR,
        [
          "The member is added before the invite is marked accepted, so a link opened twice at once adds them twice:",
          "",
          "```ts",
          "export async function acceptInvite(token: string) {",
          "  const invite = await db.invites.find(token);",
          '  if (!invite || invite.acceptedAt) throw new InviteError("no-longer-valid");',
          "  await db.members.add(invite.workspaceId, invite.email);",
          "  await db.invites.accept(invite.id);",
          "}",
          "```",
          "",
          "I'm moving both writes into one transaction that claims the invite first.",
        ].join("\n"),
      ),
    ],
    { unread: true },
  ),
  item(
    5,
    AGENT.INVITES,
    "expired-copy",
    "What the expired invite page says",
    [
      agentSaid(
        105,
        2 * DAY,
        "The expired-invite page needs words. Should it name who sent the invite?",
        { type: INBOX_ASK.DECIDE, options: [{ label: "Name them" }, { label: "Don't" }], ...OPEN },
      ),
      adaSaid(106, 2 * DAY - 20 * MINUTE, "", {
        ask: fixtureId(105),
        reply: INBOX_REPLY.CHOSE,
        choices: ["Name them"],
      }),
      agentSaid(
        107,
        2 * DAY - 30 * MINUTE,
        'Done: "Maya\'s invite to Acme has expired." Should it offer to ask Maya for a new one?',
      ),
      adaSaid(
        108,
        DAY + 6 * HOUR,
        "Yes, but only while Maya is still a member. Otherwise just say it expired.",
      ),
      agentSaid(
        109,
        DAY + 5 * HOUR,
        'Makes sense. A removed sender reads as "This invite has expired" with no button.',
      ),
      adaSaid(110, DAY + 2 * HOUR, "And a withdrawn invite?"),
      agentSaid(
        111,
        DAY + HOUR,
        'Withdrawn reads the same as used: "This invite is no longer valid." Nothing names who withdrew it.',
      ),
      adaSaid(112, 5 * HOUR, "Good. Ship it like that."),
      agentSaid(
        119,
        4 * HOUR + 10 * MINUTE,
        "Shipped. A withdrawn link and a used one now open the same page.",
      ),
      agentSaid(
        113,
        4 * HOUR,
        "Last one: the button's label. I have **Ask Maya for a new invite**, which runs long on a phone.",
        { type: INBOX_ASK.ANSWER, ...OPEN },
      ),
    ],
    { unread: true, readThrough: LANDED - 5 * HOUR },
  ),
  item(
    10,
    AGENT.INVITES,
    "invite-recording",
    "Recorded the invite flow",
    [
      {
        ...agentSaid(
          114,
          25 * MINUTE,
          [
            "[@Teammate invitations](https://vespin.dev/stage/task/0f6a2c4e-8b1d-4e3f-9a57-1c2b3d4e5f60): I walked the invite flow in the preview, through to the accepted page:",
            "",
            `![The invite page](${RECORDED_PICTURE_ADDRESS})`,
            "",
            `![The invite settings](${RECORDED_SCREENSHOT_ADDRESS})`,
            "",
            "The recording is under this. The expired page is still the placeholder.",
            "",
            "[@Charles Pan](https://vespin.dev/stage/person/user-charles) reviewed the flow.",
            "",
            "[@Nobody Known](https://vespin.dev/stage/person/user-nobody) was asked too.",
            "",
            "[@Dean Stratakos](https://vespin.dev/stage/person/user-ada) signed off on it.",
            "",
            "It goes out with the digest, on the day [@Which day the digest goes out](https://vespin.dev/stage/inbox/81e2a425-6d9f-4ab7-92df-00000000000d) settled.",
            "",
            `Charles left a question on the funnel page: ${linkOf(
              {
                kind: LINK_DESTINATION.COMMENT,
                taskId: TASK.INVITES,
                pageId: FIXTURE_PAGE.id,
                threadId: EXPIRED_THREAD,
              },
              FIXTURE_WORKSPACE_SLUG,
            )}`,
            "",
            `For the launch: [@Relay on X](${LINKED.X_POST}), [@the invites walkthrough](${LINKED.VIDEO}), [@REL-42](${LINKED.ISSUE}) and [@Launch plan](${LINKED.PAGE}). Also [@OPS-7](${LINKED.UNCONNECTED_ISSUE}), [@Invite funnel](${LINKED.INSIGHT}), [@Invite copy](${LINKED.DOC}) and [@Relay's profile](${LINKED.X_ACCOUNT}).`,
          ].join("\n"),
        ),
        files: [
          {
            attachmentId: RECORDED.PICTURE,
            name: "invite-page.png",
            mediaType: AGENT_ATTACHMENT_TYPE.PNG,
            width: 320,
            height: 180,
          },
          {
            attachmentId: RECORDED.SCREENSHOT,
            name: "invite-settings.png",
            mediaType: AGENT_ATTACHMENT_TYPE.PNG,
            width: 390,
            height: 560,
          },
        ],
      },
      agentSaid(
        130,
        24 * MINUTE + 30 * 1_000,
        ["Each step of the flow, in order:", "", ...INVITE_STEP_PICTURES].join("\n"),
      ),
      {
        ...agentSaid(115, 24 * MINUTE, "And the whole flow, sent to accepted:"),
        files: [
          {
            attachmentId: RECORDED.VIDEO,
            name: "invite-flow.webm",
            mediaType: CONVERSATION_MEDIA_TYPE.WEBM,
            marks: INVITE_FLOW_MARKS,
          },
        ],
      },
      {
        ...agentSaid(
          116,
          23 * MINUTE + 30 * 1_000,
          "Before vs after on the invite acceptance fix:",
        ),
        files: [
          {
            attachmentId: RECORDED.VIDEO_AFTER,
            name: "invite-fix-comparison.webm",
            mediaType: CONVERSATION_MEDIA_TYPE.WEBM,
            marks: INVITE_COMPARE_AFTER_MARKS,
            comparison: {
              beforeId: RECORDED.VIDEO_BEFORE,
              beforeLabel: "main",
              afterLabel: "this PR",
              beforeMarks: INVITE_COMPARE_BEFORE_MARKS,
            },
          },
        ],
      },
      {
        ...agentSaid(117, 23 * MINUTE, "The test plan I followed:"),
        files: [
          {
            attachmentId: RECORDED.PLAN,
            name: "invite-test-plan.pdf",
            mediaType: AGENT_ATTACHMENT_TYPE.PDF,
          },
        ],
      },
    ],
    { unread: true },
  ),
];

const DIGEST_ITEMS: readonly InboxItem[] = [
  item(11, AGENT.DIGEST, "sender-domain", "Verify the digest's sender domain", [
    agentSaid(
      201,
      25 * MINUTE,
      "The digest sends from `digest@relay.example.com`, which the mail provider won't send from until the domain is verified.",
      {
        type: INBOX_ASK.DO,
        steps: [
          `Open the task ${linkOf({ kind: LINK_DESTINATION.TASK, taskId: "42" }, FIXTURE_WORKSPACE_SLUG)} for the provider's login, then add \`relay.example.com\` on its **Domains** page.`,
          [
            "Add the three DNS records it shows at your registrar.",
            "```bash",
            "dig +short TXT relay.example.com _dmarc.relay.example.com",
            "```",
            "`dig` prints each record once your registrar serves it.",
          ].join("\n"),
          "Press **Verify** once they've spread, which can take an hour.",
        ],
        ...OPEN,
      },
    ),
  ]),
  item(12, AGENT.DIGEST, "digest-subject", "The digest's subject line", [
    agentSaid(
      202,
      90 * MINUTE,
      "Right now it's \"Your week in Relay\". Something that says what's inside would get opened more.",
      { type: INBOX_ASK.ANSWER, ...OPEN },
    ),
  ]),
  item(
    13,
    AGENT.DIGEST,
    "digest-day",
    "Which day the digest goes out",
    [
      agentSaid(203, 3 * DAY, "Which morning should it land?", {
        type: INBOX_ASK.DECIDE,
        options: [{ label: "Monday" }, { label: "Friday" }],
        status: INBOX_ASK_STATUS.ANSWERED,
      }),
      adaSaid(204, 3 * DAY - 2 * HOUR, "Monday, before standup.", {
        ask: fixtureId(203),
        reply: INBOX_REPLY.CHOSE,
        choices: ["Monday"],
      }),
      {
        ...adaSaid(
          205,
          3 * DAY - 3 * HOUR,
          "This is the digest Monday's would replace: [Picture 1]",
        ),
        files: [
          {
            attachmentId: DIGEST_PICTURE,
            name: "Picture 1",
            mediaType: AGENT_ATTACHMENT_TYPE.PNG,
            width: 320,
            height: 180,
          },
        ],
      },
    ],
    {
      status: INBOX_STATUS.ANSWERED,
      answeredBy: DEAN,
      settledAt: LANDED - 3 * DAY + 2 * HOUR,
    },
  ),
];

const ROUNDING_ITEMS: readonly InboxItem[] = [
  item(
    21,
    AGENT.ROUNDING,
    "rounding-mode",
    "Round half-cents up or to even?",
    [
      agentSaid(
        301,
        4 * DAY,
        "Totals round half-cents up today. Banker's rounding would match the bank's statements.",
        {
          type: INBOX_ASK.DECIDE,
          options: [{ label: "Up" }, { label: "To even" }],
          status: INBOX_ASK_STATUS.WITHDRAWN,
          withdrawnReason: "The ledger's spec already says to even.",
        },
      ),
    ],
    {
      status: INBOX_STATUS.CLOSED,
      closedReason: "The ledger's spec already says to even.",
      settledAt: LANDED - 4 * DAY + HOUR,
    },
  ),
  item(22, AGENT.ROUNDING, "tax-rounding", "Where the invoice's tax rounds", [
    agentSaid(
      320,
      3 * DAY,
      "Tax rounds per line today, so a three-line invoice can come out a cent off the tax on its total. Should it round once, on the total?",
      {
        type: INBOX_ASK.DECIDE,
        options: [{ label: "Per line" }, { label: "On the total" }],
        status: INBOX_ASK_STATUS.WITHDRAWN,
        withdrawnReason: "The tax spec says to round once, on the total.",
        withdrawnAt: LANDED - 3 * DAY + MINUTE,
      },
    ),
    agentSaid(321, 3 * DAY - 2 * MINUTE, "Tax now rounds once, on the invoice's total."),
    agentSaid(
      322,
      3 * DAY - 3 * MINUTE,
      "Added a test with three lines whose per-line tax comes to a cent more than the total's.",
    ),
  ]),
  item(23, AGENT.ROUNDING, "refund-rounding", "How a refund's cents round", [
    agentSaid(
      330,
      2 * DAY,
      "Refunds round down to the cent today. Should they round as charges do?",
      {
        type: INBOX_ASK.DECIDE,
        options: [{ label: "Down" }, { label: "Nearest cent" }],
        status: INBOX_ASK_STATUS.REPLACED,
      },
    ),
    agentSaid(
      331,
      2 * DAY - 5 * MINUTE,
      "Charges round to the nearest cent, so refunds do too now; a refund never comes to a cent more than its charge.",
    ),
  ]),
];

const NEWER_ASK = Schema.decodeUnknownSync(inboxReadAskSchema)({ type: "rank", ...OPEN });

const NEWER_ASK_ITEM = item(
  24,
  AGENT.ROUNDING,
  "rank-currencies",
  "Which currencies round first?",
  [
    agentSaid(
      340,
      4 * DAY,
      "Three currencies settle on the same day. Rank them in the order their totals should round.",
      NEWER_ASK,
    ),
  ],
);

const INBOXES: ReadonlyMap<string, readonly InboxItem[]> = new Map([
  [TASK.INVITES, INVITES_ITEMS],
  [TASK.DIGEST, DIGEST_ITEMS],
  [TASK.ROUNDING, [...ROUNDING_ITEMS, NEWER_ASK_ITEM]],
]);

const CLOSED_WITH_NOTE = item(
  27,
  AGENT.ROUNDING,
  "rounding-display",
  "Show half-cents on the invoice?",
  [
    agentSaid(
      350,
      5 * DAY,
      "The invoice could show the half-cent before it rounds, so a customer sees why a line came out a cent up. Worth it?",
    ),
    adaSaid(351, 5 * DAY - HOUR, "Not needed: the statement already explains rounding."),
  ],
  {
    status: INBOX_STATUS.CLOSED,
    closedBy: DEAN,
    needsReply: false,
    settledAt: LANDED - 5 * DAY + HOUR,
  },
);

const DEVICE_INBOXES: ReadonlyMap<string, readonly InboxItem[]> = new Map([
  ...INBOXES,
  [TASK.ROUNDING, [...ROUNDING_ITEMS, NEWER_ASK_ITEM, CLOSED_WITH_NOTE]],
]);

const DEVICE_MARKS: DeviceMarksStaged = {
  reactions: [
    { messageId: fixtureId(106), kind: MANAGER_CHAT_REACTION.THUMBS_UP, by: CHARLES },
    { messageId: fixtureId(112), kind: MANAGER_CHAT_REACTION.THUMBS_UP, by: CHARLES },
    { messageId: fixtureId(351), kind: MANAGER_CHAT_REACTION.THUMBS_UP, by: CHARLES },
    { messageId: fixtureId(621), kind: MANAGER_CHAT_REACTION.THUMBS_UP, by: CHARLES },
  ],
  pins: [
    {
      messageId: fixtureId(111),
      pinned: true,
      pinnedAt: LANDED - HOUR,
      pinnedByName: CHARLES.name,
      pinnedById: CHARLES.userId,
    },
  ],
};

const DEVICE_UNTWINNED: ReadonlySet<string> = new Set(["f2b8d415"]);

const MANAGER_THREAD_ROOT = "7b2d40e8";

const MANAGER_DUE_REPLY = "5d9e2a70";

const MANAGER_ASK_ROOT = "a3c9e1f4";

const AGENT_INBOXES = {
  [AGENT.MANAGER]: [
    item(
      61,
      AGENT.MANAGER,
      MANAGER_ASK_ROOT,
      "Ship invites without the audit log line?",
      [
        agentSaid(
          610,
          20 * MINUTE,
          `The Resend button lands today, but the audit log line needs a schema change. Ship invites without it, or hold the release for it? ${mentionMarkdownLink(
            FIXTURE_MANAGER_PAGE.title,
            linkOf(
              {
                kind: LINK_DESTINATION.PAGE,
                agentId: AGENT.MANAGER,
                pageId: FIXTURE_MANAGER_PAGE.id,
              },
              FIXTURE_WORKSPACE_SLUG,
            ),
          )} has both paths.`,
          {
            type: INBOX_ASK.DECIDE,
            options: [{ label: "Ship without it" }, { label: "Hold for the audit log" }],
            ...OPEN,
          },
        ),
      ],
      { chatThread: MANAGER_ASK_ROOT },
    ),
    item(
      62,
      AGENT.MANAGER,
      "c81f0b37",
      "Merge #128 now?",
      [
        agentSaid(
          620,
          114 * MINUTE,
          "Merge #128 now, or wait for the audit log line? Its checks pass, and it waits on your review.",
          {
            type: INBOX_ASK.DECIDE,
            options: [{ label: "Merge now" }, { label: "Wait" }],
            status: INBOX_ASK_STATUS.ANSWERED,
          },
        ),
        adaSaid(621, 112 * MINUTE, "Merge it, the dialog looks right.", {
          ask: fixtureId(620),
          reply: INBOX_REPLY.CHOSE,
          choices: ["Merge now"],
        }),
      ],
      {
        status: INBOX_STATUS.ANSWERED,
        answeredBy: DEAN,
        settledAt: LANDED - 112 * MINUTE,
        chatThread: MANAGER_THREAD_ROOT,
      },
    ),
    item(
      63,
      AGENT.MANAGER,
      MANAGER_THREAD_ROOT,
      "Who reviews #128?",
      [
        agentSaid(630, 110 * MINUTE, "Charles, can you review #128 before it ships?", {
          type: INBOX_ASK.DECIDE,
          options: [{ label: "I'll review it" }, { label: "Ask someone else" }],
          ...OPEN,
        }),
      ],
      { waitsOn: CHARLES, chatThread: MANAGER_THREAD_ROOT },
    ),
    item(60, AGENT.MANAGER, "cut-the-release", "Cut the release?", [
      agentSaid(
        600,
        30 * MINUTE,
        "Invites and the digest are merged and CI is green on main. Should I cut 0.25.0 now, or wait for the rounding fix?",
        {
          type: INBOX_ASK.DECIDE,
          options: [{ label: "Cut it now" }, { label: "Wait for rounding" }],
          ...OPEN,
        },
      ),
    ]),
  ],
} satisfies Readonly<Record<string, readonly InboxItem[]>>;

const DIGEST_SENDER = { ROOT: "5f1c8a3d", ASK: "5f1c8a44" } as const;

const DIGEST_REVIEWS = { ROOT: "6a2d9b10", REPLACED: "6a2d9b11", ASK: "6a2d9b12" } as const;

const DIGEST_REVIEWS_WORDS = {
  REPLACED: "The digest's layout is ready. Merge it?",
  ASK: "The digest's schedule is ready too, so here are both. Which go out?",
} as const;

const DIGEST_REVIEWS_AGO = { ROOT: 12 * HOUR, REPLACED: 11.5 * HOUR, ASK: 11 * HOUR } as const;

const SETTLED_AFTER_REPLACING = 400;

const DIGEST_REVIEWS_REPLACING = item(
  77,
  AGENT.MANAGER,
  DIGEST_REVIEWS.ASK,
  "Merge the digest's layout and schedule?",
  [
    agentSaid(770, DIGEST_REVIEWS_AGO.ASK, DIGEST_REVIEWS_WORDS.ASK, {
      type: INBOX_ASK.ANSWER,
      fields: [
        {
          type: INBOX_FIELD.SELECT,
          label: "Digest layout",
          required: true,
          options: [
            "Merge it and start on the schedule",
            "Merge the layout only, and hold the schedule",
            "Request changes",
          ],
          recommended: "Merge it and start on the schedule",
        },
        {
          type: INBOX_FIELD.SELECT,
          label: "Digest schedule",
          required: true,
          options: ["Merge it", "Request changes"],
          recommended: "Merge it",
        },
      ],
      ...OPEN,
    }),
  ],
  { chatThread: DIGEST_REVIEWS.ROOT },
);

const ASKS_MANAGER_ITEMS: readonly InboxItem[] = [
  item(
    70,
    AGENT.MANAGER,
    "approve-screenshots",
    "[@Charles Pan](https://vespin.dev/stage/person/user-charles) Agents filter screenshots, [@#128](https://github.com/stageinc/vespin/pul…",
    [
      agentSaid(
        700,
        5 * MINUTE,
        "[@Charles Pan](https://vespin.dev/stage/person/user-charles) Agents filter screenshots, [@#128](https://github.com/stageinc/vespin/pull/128): approve the screenshots, or ask for changes?",
        {
          type: INBOX_ASK.DECIDE,
          options: [{ label: "Approve" }, { label: "Request changes" }],
          recommended: "Approve",
          ...OPEN,
        },
      ),
    ],
  ),
  item(
    71,
    AGENT.MANAGER,
    "digest-unsubscribe",
    "Where should the digest's unsubscribe link stand?",
    [
      agentSaid(
        710,
        6 * MINUTE,
        "The digest needs an unsubscribe link the mail provider can find. Where should it stand?",
        {
          type: INBOX_ASK.DECIDE,
          options: [
            { label: "At the foot of every digest, under the summary" },
            { label: "In the header, beside the workspace's name" },
            { label: "Only in the List-Unsubscribe header the provider reads" },
            { label: "At the foot, and in the List-Unsubscribe header" },
            { label: "On a settings page the digest links to" },
            { label: "Leave it to the provider's own footer" },
          ],
          recommended: "At the foot, and in the List-Unsubscribe header",
          ...OPEN,
        },
      ),
    ],
  ),
  item(72, AGENT.MANAGER, "digest-wording", "Which wording for the digest's button?", [
    agentSaid(
      720,
      7 * MINUTE,
      "The button under each digest reads long on a phone. Keep it, or take the shorter one?",
      {
        type: INBOX_ASK.DECIDE,
        options: [{ label: "Keep the current wording" }, { label: "Use the shorter wording" }],
        recommended: "Use the shorter wording",
        ...OPEN,
      },
    ),
  ]),
  item(73, AGENT.MANAGER, "digest-sections", "Which sections go in the digest?", [
    agentSaid(730, 8 * MINUTE, "Pick every section the weekly digest should carry.", {
      type: INBOX_ASK.DECIDE,
      options: [
        { label: "Merged pull requests" },
        { label: "Tasks finished this week" },
        { label: "Questions still waiting on you" },
        { label: "New members" },
      ],
      multiple: true,
      recommended: "Questions still waiting on you",
      ...OPEN,
    }),
  ]),
  item(
    75,
    AGENT.MANAGER,
    DIGEST_SENDER.ASK,
    "Which address sends the digest?",
    [
      agentSaid(
        750,
        4 * HOUR,
        "Both addresses pass the mail provider's checks. Which one should send the digest?",
        {
          type: INBOX_ASK.DECIDE,
          options: [{ label: "digest@vespin.dev" }, { label: "hello@vespin.dev" }],
          recommended: "digest@vespin.dev",
          ...OPEN,
        },
      ),
    ],
    { chatThread: DIGEST_SENDER.ROOT },
  ),
  item(
    76,
    AGENT.MANAGER,
    DIGEST_REVIEWS.REPLACED,
    "Merge the digest's layout?",
    [
      agentSaid(760, DIGEST_REVIEWS_AGO.REPLACED, DIGEST_REVIEWS_WORDS.REPLACED, {
        type: INBOX_ASK.DECIDE,
        options: [{ label: "Merge it" }, { label: "Request changes" }],
        status: INBOX_ASK_STATUS.REPLACED,
      }),
    ],
    {
      status: INBOX_STATUS.CLOSED,
      closedReason: "Asked again later in this thread.",
      settledAt: LANDED - DIGEST_REVIEWS_AGO.ASK + SETTLED_AFTER_REPLACING,
      chatThread: DIGEST_REVIEWS.ROOT,
      replacedBy: {
        id: DIGEST_REVIEWS_REPLACING.id,
        key: DIGEST_REVIEWS_REPLACING.key,
        title: DIGEST_REVIEWS_REPLACING.title,
      },
    },
  ),
  DIGEST_REVIEWS_REPLACING,
  item(74, AGENT.MANAGER, "digest-send-day", "Which day does the digest go out?", [
    agentSaid(
      740,
      9 * HOUR,
      "The digest can go out on Monday morning, to start the week, or on Friday afternoon, to close it. Which day?",
      {
        type: INBOX_ASK.DECIDE,
        options: [
          { label: "Monday morning", detail: "Readers plan the week from it." },
          { label: "Friday afternoon", detail: "Readers see what shipped before the weekend." },
        ],
        recommended: "Monday morning",
        ...OPEN,
      },
    ),
    adaSaid(
      741,
      8 * HOUR,
      "Before I pick: how many readers open a Friday mail at all? Our last survey said most of the team reads mail on Monday, but the support folks read it on Friday.",
    ),
    adaSaid(
      742,
      7 * HOUR,
      "I asked Charles, who thinks Monday, since the digest names what's still waiting on someone, and that's what a Monday needs.",
    ),
    adaSaid(
      743,
      6 * HOUR,
      "One more thought: whichever day it is, the digest should name the week it covers in its subject, so a late reader knows what they're reading.",
    ),
    adaSaid(
      744,
      5 * HOUR,
      "And it should skip a week where nothing merged, rather than send an empty digest that reads as a mistake.",
    ),
    adaSaid(
      745,
      4 * HOUR,
      "Charles sent the numbers: two thirds of the team open the Monday mail before ten, and fewer than half open a Friday one at all.",
    ),
    adaSaid(
      746,
      3 * HOUR,
      "Support reads on Friday because their week ends there, but they'd read a Monday digest too if it named their open tickets.",
    ),
    adaSaid(
      747,
      2 * HOUR,
      "So the digest should carry a section for support's open tickets, whichever day it goes out. I'll add that to the sections thread.",
    ),
    adaSaid(
      748,
      HOUR,
      "I'll pick the day after one more look at the numbers. Hold the schedule until then.",
    ),
  ]),
];

const DEVICE_ITEMS = [...DEVICE_INBOXES.values(), AGENT_INBOXES[AGENT.MANAGER]].flat();

const SETUP_STARTED = LANDED - 3 * HOUR;

const ASKS_AGENT_INBOXES = {
  ...AGENT_INBOXES,
  [AGENT.MANAGER]: [...AGENT_INBOXES[AGENT.MANAGER], ...ASKS_MANAGER_ITEMS],
  [AGENT.CHIEF_OF_STAFF]: fixtureSetupItems(AGENT.CHIEF_OF_STAFF, DEAN, SETUP_STARTED),
} satisfies Readonly<Record<string, readonly InboxItem[]>>;

const LARGE_THREADS = 600;

const LARGE_HOLDERS = [
  { taskId: TASK.INVITES, agentId: AGENT.INVITES },
  { taskId: TASK.DIGEST, agentId: AGENT.DIGEST },
  { taskId: TASK.ROUNDING, agentId: AGENT.ROUNDING },
] as const;

const LARGE_WORDS =
  "I read through `src/billing/invoice.ts` and the **rounding** rules the description settles. Two of the cases disagree with what the tests expect, so I'd like a decision before I change either: should a partial cent round half up, as the invoice does today, or to even, as the ledger does? Either way I'll add a test for each case and note it in the description.";

function largeThread(n: number): InboxItem {
  const holder = LARGE_HOLDERS[n % LARGE_HOLDERS.length] ?? LARGE_HOLDERS[0];
  const ago = (n + 1) * HOUR;
  const at = 10_000 + n * 4;

  return item(
    1000 + n,
    holder.agentId,
    `bulk-${n}`,
    `Thread ${n + 1}: decide how a partial cent rounds`,
    [
      agentSaid(at, ago, LARGE_WORDS),
      adaSaid(at + 1, ago - 10 * MINUTE, "Round to even, as the ledger does. Say why in the PR."),
      agentSaid(at + 2, ago - 20 * MINUTE, LARGE_WORDS, { type: INBOX_ASK.ANSWER, ...OPEN }),
    ],
    n % 3 === 0 ? { status: INBOX_STATUS.ANSWERED } : {},
  );
}

const OLDER_PAGE_ITEMS = [6, 3] as const;

const OLDER_PAGES = OLDER_PAGE_ITEMS.length;

function olderCursor(page: number): string {
  return `older-${page}`;
}

function olderThread(n: number): InboxItem {
  const holder = LARGE_HOLDERS[n % LARGE_HOLDERS.length] ?? LARGE_HOLDERS[0];
  const ago = 35 * DAY + n * 9 * HOUR;
  const at = 20_000 + n * 2;

  return item(
    2000 + n,
    holder.agentId,
    `older-${n}`,
    `Older thread ${n + 1}: how a partial cent rounds`,
    [
      agentSaid(at, ago, LARGE_WORDS),
      adaSaid(at + 1, ago - 10 * MINUTE, "Round half up, as the invoice does."),
    ],
    { status: INBOX_STATUS.CLOSED, settledAt: LANDED - ago + 10 * MINUTE },
  );
}

function foundOnlyThread(): InboxItem {
  const ago = 92 * DAY;
  const at = 21_000;

  return item(
    2100,
    AGENT.ROUNDING,
    "found-0",
    "Quarter close: why the ledger rounds to even",
    [
      agentSaid(at, ago, LARGE_WORDS),
      adaSaid(at + 1, ago - 10 * MINUTE, "To even, as the ledger does; the invoice follows it."),
    ],
    { status: INBOX_STATUS.CLOSED, settledAt: LANDED - ago + 10 * MINUTE },
  );
}

function searchableItems(): readonly { readonly taskId: string; readonly item: InboxItem }[] {
  const total = OLDER_PAGE_ITEMS.reduce((sum, each) => sum + each, 0);

  const older = Array.from({ length: total }, (_, n) => ({
    taskId: (LARGE_HOLDERS[n % LARGE_HOLDERS.length] ?? LARGE_HOLDERS[0]).taskId,
    item: olderThread(n),
  }));

  return [...older, { taskId: TASK.ROUNDING, item: foundOnlyThread() }];
}

function stagedFound(query: string): AppInboxItems {
  const tokens = searchTokens(query);
  const onTasks = new Map<string, InboxItem[]>();

  for (const { taskId, item: found } of searchableItems()) {
    if (!matchesTokens([found.title], tokens)) continue;
    onTasks.set(taskId, [...(onTasks.get(taskId) ?? []), found]);
  }

  return { [INBOX_SCOPE_KIND.TASK]: Object.fromEntries(onTasks) };
}

const foundAt = new Map<InboxSearchPlace, AppInboxFound>();

let olderPagesRead = 0;

function olderItemsRead(): AppInboxItems {
  const onTasks = new Map<string, InboxItem[]>();

  const read = OLDER_PAGE_ITEMS.slice(0, olderPagesRead).reduce((sum, each) => sum + each, 0);

  for (let n = 0; n < read; n += 1) {
    const holder = LARGE_HOLDERS[n % LARGE_HOLDERS.length] ?? LARGE_HOLDERS[0];
    onTasks.set(holder.taskId, [...(onTasks.get(holder.taskId) ?? []), olderThread(n)]);
  }

  return { [INBOX_SCOPE_KIND.TASK]: Object.fromEntries(onTasks) };
}

const LARGE_INBOXES: ReadonlyMap<string, readonly InboxItem[]> = new Map(
  [...INBOXES].map(([taskId, items]) => [
    taskId,
    [
      ...items,
      ...Array.from({ length: LARGE_THREADS }, (_, n) => n)
        .filter((n) => LARGE_HOLDERS[n % LARGE_HOLDERS.length]?.taskId === taskId)
        .map(largeThread),
    ],
  ]),
);

function newest(items: readonly InboxItem[]): number {
  return Math.max(...items.map((each) => each.updatedAt));
}

function asking(item: InboxItem): boolean {
  return (
    item.status === INBOX_STATUS.OPEN &&
    (item.thread ?? []).some((message) => message.ask?.status === INBOX_ASK_STATUS.OPEN)
  );
}

const HOLDINGS: readonly AppInboxTaskHolding[] = [...INBOXES]
  .map(([taskId, items]) => ({
    taskId,
    items: items.length,
    toDo: items.filter((each) => each.status === INBOX_STATUS.OPEN).length,
    updatedAt: newest(items),
  }))
  .toSorted((a, b) => b.updatedAt - a.updatedAt);

const WAITING: readonly AppInboxTask[] = HOLDINGS.flatMap(({ taskId }) => {
  const open = (INBOXES.get(taskId) ?? []).filter((each) => each.status === INBOX_STATUS.OPEN);

  return open.length === 0
    ? []
    : [
        {
          taskId,
          items: open.map((each) => {
            const { id, agentId, title, postedAt } = each;

            return { id, agentId, title, postedAt, asking: asking(each) };
          }),
        },
      ];
});

function agentOn(
  id: string,
  taskId: string,
  title: string,
  status: AgentSummary["status"],
  startedAgo: number,
): AgentSummary {
  return {
    id,
    taskId: taskId,
    model: MODEL,
    effort: "high",
    title,
    createdAt: LANDED - startedAgo,
    status,
    turnId: null,
    ...(status === AGENT_STATUS.RUNNING
      ? {
          turnId: id,
          turn: { id, queuedAt: LANDED - startedAgo, status: TURN_STATUS.RUNNING },
        }
      : undefined),
    runStartedAt: LANDED - startedAgo,
    startedBy: DEAN,
    runtime: AGENT_RUNTIME.CLAUDE_CODE,
  };
}

const INVITES_STARTED = LANDED - 3 * DAY;

const DIGEST_AGO = 4 * HOUR;
const DIGEST_STARTED = LANDED - DIGEST_AGO;

const INVITES_HELD: AgentPendingApproval = {
  id: fixtureId(94),
  toolUseId: "fixture-invites-resend-test",
  toolName: "Bash",
  title: "Run pnpm test src/members",
  description: "Run the members tests",
  input: { command: "pnpm test src/members", description: "Run the members tests" },
  askedAt: INVITES_STARTED + 72 * MINUTE,
  commandPrefix: ["pnpm", "test"],
};

const AGENTS: ReadonlyMap<string, AgentSummary> = new Map([
  [
    TASK.INVITES,
    {
      ...agentOn(
        AGENT.INVITES,
        TASK.INVITES,
        "Build teammate invitations",
        AGENT_STATUS.RUNNING,
        3 * DAY,
      ),
      permissionMode: AGENT_PERMISSION_MODE.ASK,
      pendingApprovals: [INVITES_HELD],
      startedByAgentId: AGENT.MANAGER,
      fromMessage: fromManagerChat(MANAGER_ASKED.INVITES),
    },
  ],
  [
    TASK.DIGEST,
    {
      ...agentOn(
        AGENT.DIGEST,
        TASK.DIGEST,
        "Send the weekly digest",
        AGENT_STATUS.RUNNING,
        DIGEST_AGO,
      ),
      model: CODEX_MODEL,
      runtime: AGENT_RUNTIME.CODEX,
      startedByAgentId: AGENT.MANAGER,
    },
  ],
  [
    TASK.ROUNDING,
    agentOn(AGENT.ROUNDING, TASK.ROUNDING, "Fix ledger rounding", AGENT_STATUS.COMPLETED, 5 * DAY),
  ],
]);

const DESCRIPTION_AGENT_AGO = 6 * DAY;

const DESCRIPTION_AGENT = fixtureDescriptionAgent(
  agentOn(AGENT.ROUNDING, TASK.ROUNDING, "", AGENT_STATUS.COMPLETED, DESCRIPTION_AGENT_AGO),
);

const STEERED_AGENT_AGO = 2 * DAY;

const STEERED_AGENT = fixtureSteeredAgent(
  agentOn(AGENT.INVITES, TASK.INVITES, "", AGENT_STATUS.COMPLETED, STEERED_AGENT_AGO),
);

const NOTICES_AGENT_AGO = 2 * DAY;

const NOTICES_AGENT = fixtureNoticesAgent(
  agentOn(AGENT.ROUNDING, TASK.ROUNDING, "", AGENT_STATUS.RUNNING, NOTICES_AGENT_AGO),
);

const USAGE_LIMIT_AGENT_AGO = 6 * HOUR;

const USAGE_LIMIT_AGENT = fixtureUsageLimitAgent(
  {
    ...agentOn(AGENT.ROUNDING, TASK.ROUNDING, "", AGENT_STATUS.RUNNING, USAGE_LIMIT_AGENT_AGO),
    model: CODEX_MODEL,
    runtime: AGENT_RUNTIME.CODEX,
  },
  LANDED,
);

const LIMITED_MANAGER = fixtureLimitedManager(
  agentOn(FIXTURE_LIMITED_MANAGER_ID, "", "", AGENT_STATUS.RUNNING, 30 * MINUTE),
  LANDED,
);

const THINKING_AGENT_AGO = 2 * DAY;

const THINKING_AGENT = fixtureThinkingAgent(
  agentOn(AGENT.INVITES, TASK.INVITES, "", AGENT_STATUS.COMPLETED, THINKING_AGENT_AGO),
);

const ORCHESTRATOR_AGO = 5 * HOUR;

const ORCHESTRATOR = fixtureOrchestratorAgent(
  agentOn(AGENT.DIGEST, TASK.DIGEST, "", AGENT_STATUS.COMPLETED, ORCHESTRATOR_AGO),
);

const WORKER_AGENT_AGO = 3 * MINUTE;

const WORKER_AGENT = fixtureWorkerAgent(
  agentOn(AGENT.ROUNDING, TASK.ROUNDING, "", AGENT_STATUS.RUNNING, WORKER_AGENT_AGO),
);

const ENDED_AGENTS_AGO = 3 * HOUR;

const ENDED_AGENTS: readonly AgentSummary[] = FIXTURE_ENDED_AGENT_IDS.map((agentId) =>
  fixtureEndedAgent(
    agentOn(AGENT.ROUNDING, TASK.ROUNDING, "", AGENT_STATUS.COMPLETED, ENDED_AGENTS_AGO),
    agentId,
  ),
);

const MANAGER_STARTED = LANDED - 2 * HOUR;

const TODOS_AGENT_AGO = 30 * MINUTE;

const TODOS_AGENT = fixtureTodosAgent(
  agentOn(AGENT.INVITES, TASK.INVITES, "", AGENT_STATUS.RUNNING, TODOS_AGENT_AGO),
);

const MANAGER_REPOSITORIES = ["stageinc/vespin", "stageinc/ledger"] as const;

const RELEASE_MANAGER_FACE = {
  character: MANAGER_FACE_CHARACTER.PLANET,
  color: MANAGER_FACE_COLOR.BLUE,
  emoji: "🚀",
} as const;

const MANAGER: AgentSummary = {
  ...agentOn(AGENT.MANAGER, "", "Release manager", AGENT_STATUS.COMPLETED, 2 * HOUR),
  taskId: null,
  kind: AGENT_KIND.MANAGER,
  face: RELEASE_MANAGER_FACE,
  readThrough: MANAGER_STARTED,
  saidAt: MANAGER_STARTED + 4 * MINUTE,
};

const WORKING_MANAGER_TURN_ID = "fixture-manager-working";

const WORKING_MANAGER_STARTED = LANDED - 2 * MINUTE;

const WORKING_MANAGER: AgentSummary = {
  ...MANAGER,
  status: AGENT_STATUS.RUNNING,
  turnId: WORKING_MANAGER_TURN_ID,
  turn: {
    id: WORKING_MANAGER_TURN_ID,
    queuedAt: WORKING_MANAGER_STARTED,
    status: TURN_STATUS.RUNNING,
  },
};

const PLACED_MANAGERS: readonly AgentSummary[] = [
  {
    ...agentOn(AGENT.DOCS_MANAGER, "", "Docs manager", AGENT_STATUS.COMPLETED, DAY),
    taskId: null,
    kind: AGENT_KIND.MANAGER,
    isPrivate: true,
    fromMessage: fromManagerChat(MANAGER_ASKED.DOCS),
    face: {
      character: MANAGER_FACE_CHARACTER.MUG,
      color: MANAGER_FACE_COLOR.GREEN,
      emoji: "📚",
    },
  },
  {
    ...agentOn(AGENT.TRIAGE_MANAGER, "", "Triage manager", AGENT_STATUS.COMPLETED, 2 * DAY),
    taskId: null,
    kind: AGENT_KIND.MANAGER,
    face: MESSAGING_AGENT.face,
  },
  {
    ...agentOn(AGENT.ALERTS_MANAGER, "", "Alerts manager", AGENT_STATUS.COMPLETED, 3 * DAY),
    startedBy: CHARLES,
    taskId: null,
    kind: AGENT_KIND.MANAGER,
    face: {
      character: MANAGER_FACE_CHARACTER.PLANET,
      color: MANAGER_FACE_COLOR.ORANGE,
      emoji: "🔔",
    },
  },
];

const CHIEF_OF_STAFF_INTRO_TURN = "5b0e2c4a-7d3f-4e91-a6b8-0c1d2e3f4a5b";

const CHIEF_OF_STAFF: AgentSummary = {
  ...agentOn(AGENT.CHIEF_OF_STAFF, "", "Chief of Staff", AGENT_STATUS.COMPLETED, 4 * DAY),
  turnId: CHIEF_OF_STAFF_INTRO_TURN,
  taskId: null,
  kind: AGENT_KIND.MANAGER,
  managerRole: MANAGER_ROLE.CHIEF_OF_STAFF,
  isPrivate: true,
  face: { character: MANAGER_FACE_CHARACTER.MUG, color: MANAGER_FACE_COLOR.TEAL, emoji: "🧭" },
};

const RELAY_CHIEF_OF_STAFF: AgentSummary = {
  ...CHIEF_OF_STAFF,
  id: AGENT.RELAY_CHIEF_OF_STAFF,
  turnId: null,
};

const MANAGER_PINS: readonly { agentId: string; taskId: null; pinnedAt: number }[] = [];

const ALERTS_FAILED_AGO = 70 * MINUTE;

const FLAKE_CHECK_AGO = 90 * MINUTE;

const FLAKE_CHECK_AGENT: AgentSummary = {
  ...agentOn(
    AGENT.FLAKE_CHECK,
    "",
    RELEASE_FLAKE_CHECK.title,
    RELEASE_FLAKE_CHECK.status,
    FLAKE_CHECK_AGO,
  ),
  taskId: sweepId(100 + RELEASE_SWEEP.length),
  startedByAgentId: AGENT.MANAGER,
  fromMessage: fromManagerChat(MANAGER_ASKED.FLAKE),
};

function sweepId(n: number): string {
  return `81e2a425-6d9f-4ab7-92df-5eee${n.toString(16).padStart(8, "0")}`;
}

function sweepAgo(index: number): number {
  return 40 * MINUTE - index * MINUTE;
}

const APART_TITLES: ReadonlySet<string> = new Set([
  "Paginate the audit log export",
  "Drop the legacy invite table",
  "Cache workspace logos at the edge",
]);

const SWEEP_AGENTS: readonly AgentSummary[] = RELEASE_SWEEP.map(({ title, status }, index) => ({
  ...agentOn(sweepId(index), "", title, status, sweepAgo(index)),
  taskId: sweepId(100 + index),
  ...(APART_TITLES.has(title)
    ? undefined
    : {
        startedByAgentId: AGENT.MANAGER,
        fromMessage: fromManagerChat(MANAGER_ASKED.SWEEP),
      }),
}));

const SWEEP_PULL_REQUESTS = SWEEP_AGENTS.flatMap((agent, index) =>
  agent.taskId === null || agent.status !== AGENT_STATUS.RUNNING
    ? []
    : [
        {
          agentId: agent.id,
          taskId: agent.taskId,
          pullRequest: {
            number: 318 + index * 2,
            title: agent.title ?? "",
            url: `https://github.com/stageinc/vespin/pull/${318 + index * 2}`,
            state: PULL_REQUEST_STATE.OPEN,
            checks: CHECK_SUMMARY.PASSING,
            additions: 120 + index * 31,
            deletions: 12 + index * 7,
            changedFiles: 4 + index,
          },
        },
      ],
);

const ALERTS_TURN = "d637f97a-b2e3-4f0c-87ce-e3f4051627b5";

const FAILED_ALERTS_AGENT: AgentSummary = {
  ...agentOn(AGENT.ALERTS, LISTED.ALERTS, "Wire usage alerts", AGENT_STATUS.COMPLETED, 2 * HOUR),
  readThrough: LANDED - 2 * HOUR,
  turnId: ALERTS_TURN,
  turn: {
    id: ALERTS_TURN,
    queuedAt: LANDED - 2 * HOUR,
    status: TURN_STATUS.SETTLED,
  },
};

function agentsLine(taskId: string): Pick<TaskSummary, "agents"> {
  const agent = AGENTS.get(taskId);

  if (agent === undefined) return {};
  const working = agent.status === AGENT_STATUS.RUNNING ? 1 : 0;

  return {
    agents: {
      total: 1,
      working,
      activityAt: newest(INBOXES.get(taskId) ?? []),
      pullRequestTotal: taskId === TASK.INVITES ? 1 : 0,
    },
  };
}

const RELEASE_MANAGER_REF = {
  agentId: AGENT.MANAGER,
  name: "Release manager",
  face: RELEASE_MANAGER_FACE,
};

const DIGEST_TASK: TaskSummary = {
  id: TASK.DIGEST,
  workspaceId: FIXTURE_IDS.WORKSPACE,
  name: "Weekly digest email",
  createdAt: LANDED - 2 * DAY,
  updatedAt: LANDED - 25 * MINUTE,
  repository: "stageinc/vespin",
  status: TASK_STATUS.IN_PROGRESS,
  priority: TASK_PRIORITY.MEDIUM,
  number: 43,
  ownerId: DEAN.userId,
  createdBy: DEAN,
  assignee: DEAN,
  fromMessage: fromManagerChat(MANAGER_ASKED.DIGEST),
  manager: RELEASE_MANAGER_REF,
  pinnedAt: LANDED - 9 * DAY,
  blockedBy: [],
  blocks: [],
  followers: [
    { userId: DEAN.userId, assignee: true, machines: true },
    { userId: CHARLES.userId, assignee: false, machines: true },
  ],
  ...agentsLine(TASK.DIGEST),
};

const RELEASE_WORK = [
  ...RELEASE_SWEEP.map((work, index) => ({
    work,
    agentId: sweepId(index),
    agoMs: sweepAgo(index),
    asked: MANAGER_ASKED.SWEEP,
    opened: work.status === AGENT_STATUS.RUNNING,
  })),
  {
    work: RELEASE_FLAKE_CHECK,
    agentId: AGENT.FLAKE_CHECK,
    agoMs: FLAKE_CHECK_AGO,
    asked: MANAGER_ASKED.FLAKE,
    opened: false,
  },
];

const SWEEP_TASKS: readonly TaskSummary[] = RELEASE_WORK.map(
  ({ work, agoMs, asked, opened }, index) => {
    const { pinnedAt: _pinned, fromMessage: _from, manager: _manager, ...digest } = DIGEST_TASK;
    const running = work.status === AGENT_STATUS.RUNNING;

    return {
      ...digest,
      id: sweepId(100 + index),
      name: work.task,
      number: 60 + index,
      status: running ? TASK_STATUS.IN_PROGRESS : TASK_STATUS.DONE,
      agents: {
        total: 1,
        working: running ? 1 : 0,
        activityAt: LANDED - agoMs + MINUTE,
        pullRequestTotal: opened ? 1 : 0,
      },
      createdAt: LANDED - agoMs - MINUTE,
      updatedAt: LANDED - agoMs + MINUTE,
      ...(APART_TITLES.has(work.title)
        ? undefined
        : { fromMessage: fromManagerChat(asked), manager: RELEASE_MANAGER_REF }),
    };
  },
);

const SWEEP_BRIEFS: ReadonlyMap<string, string> = new Map(
  RELEASE_WORK.map(({ work }, index) => [sweepId(100 + index), work.brief]),
);

const OWN_TASKS: readonly TaskSummary[] = [
  DIGEST_TASK,
  ...SWEEP_TASKS,
  {
    id: TASK.ROUNDING,
    workspaceId: FIXTURE_IDS.WORKSPACE,
    name: "Ledger rounding",
    createdAt: LANDED - 6 * DAY,
    updatedAt: LANDED - 4 * DAY,
    repository: "stageinc/ledger",
    status: TASK_STATUS.DONE,
    completedAt: LANDED - 4 * DAY,
    priority: TASK_PRIORITY.LOW,
    number: 41,
    ownerId: DEAN.userId,
    createdBy: DEAN,
    blockedBy: [],
    blocks: [],
    ...agentsLine(TASK.ROUNDING),
  },
];

function listedTask(
  id: string,
  name: string,
  more: Pick<TaskSummary, "repository" | "status" | "number" | "updatedAt"> & Partial<TaskSummary>,
): TaskSummary {
  return {
    id,
    workspaceId: FIXTURE_IDS.WORKSPACE,
    name,
    createdAt: LANDED - 3 * DAY,
    priority: TASK_PRIORITY.MEDIUM,
    ownerId: DEAN.userId,
    createdBy: DEAN,
    assignee: DEAN,
    blockedBy: [],
    blocks: [],
    ...more,
  };
}

const LISTED_TASKS: readonly TaskSummary[] = [
  listedTask(LISTED.COPY, "Invite email copy", {
    repository: "stageinc/vespin",
    status: TASK_STATUS.TODO,
    number: 44,
    updatedAt: LANDED - 3 * HOUR,
    parentTaskId: TASK.INVITES,
    blocks: [LISTED.LAUNCH],
    priority: TASK_PRIORITY.NONE,
  }),
  listedTask(LISTED.LANDING, "Invite landing page", {
    repository: "stageinc/vespin",
    status: TASK_STATUS.DONE,
    number: 50,
    updatedAt: LANDED - 1 * DAY,
    completedAt: LANDED - 1 * DAY,
    parentTaskId: TASK.INVITES,
    blocks: [TASK.INVITES],
  }),
  listedTask(LISTED.ALERTS, "Usage alerts", {
    repository: "stageinc/ledger",
    status: TASK_STATUS.TODO,
    number: 45,
    updatedAt: LANDED - 5 * HOUR,
    priority: TASK_PRIORITY.LOW,
    blocks: [TASK.INVITES],
    followers: [{ userId: DEAN.userId, assignee: true, machines: true }],
  }),
  listedTask(LISTED.LAUNCH, "Launch checklist", {
    repository: "stageinc/vespin",
    status: TASK_STATUS.IN_PROGRESS,
    number: 46,
    updatedAt: LANDED - 7 * HOUR,
    blocked: true,
    blockedBy: [LISTED.COPY],
    priority: TASK_PRIORITY.URGENT,
  }),
  listedTask(LISTED.BILLING, "Billing export", {
    repository: "stageinc/vespin",
    status: TASK_STATUS.IN_PROGRESS,
    number: 47,
    updatedAt: LANDED - 9 * HOUR,
    ownerId: CHARLES.userId,
    createdBy: CHARLES,
    assignee: CHARLES,
    followers: [
      { userId: CHARLES.userId, assignee: true, machines: true },
      { userId: DEAN.userId, assignee: false, machines: false },
    ],
  }),
  listedTask(LISTED.EXPORT, "Ledger *CSV* export (v2_final)", {
    repository: "stageinc/ledger",
    status: TASK_STATUS.BACKLOG,
    number: 48,
    updatedAt: LANDED - 2 * DAY,
    priority: TASK_PRIORITY.LOW,
  }),
  listedTask(LISTED.DIGEST_V1, "Daily digest 日報 for Zoë 📬", {
    repository: "stageinc/vespin",
    status: TASK_STATUS.CANCELED,
    number: 49,
    createdAt: LANDED - 8 * DAY,
    updatedAt: LANDED - 5 * DAY,
    completedAt: LANDED - 5 * DAY,
  }),
];

const STAGED_TASK_IDS: ReadonlySet<string> = new Set(
  [...OWN_TASKS, ...LISTED_TASKS].map((task) => task.id),
);

const INVITES_PULL_REQUEST = {
  number: 128,
  title: "Invite a teammate by email",
  url: "https://github.com/stageinc/vespin/pull/128",
  state: PULL_REQUEST_STATE.OPEN,
  checks: CHECK_SUMMARY.PASSING,
  additions: 412,
  deletions: 37,
} as const;

const INVITES_LINK_STANDING: GitHubRepositoryPullRequestAnswer = {
  pullRequest: {
    ...INVITES_PULL_REQUEST,
    author: DEAN_LOGIN,
    changedFiles: 14,
    openedAt: LANDED - 3 * HOUR,
    baseRef: "main",
    headRef: "agent/invite-by-email",
  },
};

const ROLES_LINK_STANDING = {
  pullRequest: {
    number: 126,
    title: "Name a role when inviting",
    url: "https://github.com/stageinc/vespin/pull/126",
    state: PULL_REQUEST_STATE.MERGED,
    additions: 96,
    deletions: 12,
    author: DEAN_LOGIN,
    changedFiles: 5,
    openedAt: LANDED - 9 * HOUR,
    baseRef: "main",
    headRef: "agent/invite-roles",
  },
} as const satisfies GitHubRepositoryPullRequestAnswer;

const RESEND_LINK_STANDING = {
  pullRequest: {
    number: 132,
    title: "Let an owner resend an invite that expired from the members page, with a fresh link",
    url: "https://github.com/stageinc/vespin/pull/132",
    state: PULL_REQUEST_STATE.DRAFT,
    additions: 208,
    deletions: 41,
    author: DEAN_LOGIN,
    changedFiles: 9,
    openedAt: LANDED - HOUR,
    baseRef: "main",
    headRef: "agent/invite-resend",
  },
} as const satisfies GitHubRepositoryPullRequestAnswer;

const WITHDRAW_LINK_STANDING = {
  issue: {
    number: 119,
    title: "Withdraw an invite nobody has accepted",
    url: "https://github.com/stageinc/vespin/issues/119",
    state: ISSUE_STATE.OPEN,
    author: DEAN_LOGIN,
  },
} as const satisfies GitHubRepositoryIssueAnswer;

const FIXTURE_WORKSPACE = LIVED_IN_WORKSPACE;

const PERSONAL_WORKSPACE = LIVED_IN_PERSONAL_WORKSPACE;

const MEMBERS: WorkspaceMembersAnswer = { members: LIVED_IN_MEMBERS };

export const MEMORY_SAVE_REFUSED = { failure: MEMORY_SAVE_FAILURE.MEMORY_FULL } as const;

export const NEW_MEMORY_ID = "5b0c4c1e-3f7a-4d8e-9a51-1c2d3e4f5a64";

function savedMemory(
  text: string,
  corrected: MemorySummary | undefined,
  pinned?: boolean,
): MemorySummary {
  const pin = pinned ?? corrected?.pinned;

  return {
    id: corrected?.id ?? NEW_MEMORY_ID,
    text,
    keptBy: { userId: DEAN.userId, name: DEAN.name },
    forgettable: true,
    createdAt: corrected?.createdAt ?? LANDED,
    updatedAt: LANDED,
    source: null,
    recalls30d: corrected?.recalls30d ?? 0,
    lastRecalledAt: corrected?.lastRecalledAt ?? null,
    ...(pin === undefined ? undefined : { pinned: pin }),
  };
}

const MEMORIES: readonly MemorySummary[] = [
  {
    id: "5b0c4c1e-3f7a-4d8e-9a51-1c2d3e4f5a61",
    text: "The web server's tests run on PGlite through `test:store`.",
    keptBy: { userId: DEAN.userId, name: DEAN.name },
    forgettable: true,
    createdAt: LANDED - 20 * DAY,
    updatedAt: LANDED - 20 * DAY,
    source: null,
    recalls30d: 14,
    lastRecalledAt: LANDED - 2 * HOUR,
    pinned: true,
  },
  {
    id: "5b0c4c1e-3f7a-4d8e-9a51-1c2d3e4f5a62",
    text: "Release dates are written in Eastern time, never UTC.",
    keptBy: { userId: "user-charles", name: "Charles Pan" },
    forgettable: true,
    createdAt: LANDED - 2 * DAY,
    updatedAt: LANDED - 2 * DAY,
    source: {
      agentId: AGENT.INVITES,
      messageId: null,
      taskId: TASK.INVITES,
      taskName: FIXTURE_TASK_NAME,
    },
    recalls30d: 3,
    lastRecalledAt: LANDED - DAY,
  },
  {
    id: "5b0c4c1e-3f7a-4d8e-9a51-1c2d3e4f5a63",
    text: "The staging database is reset every Sunday night.",
    keptBy: CHARLES,
    forgettable: true,
    createdAt: LANDED - 60 * DAY,
    updatedAt: LANDED - 60 * DAY,
    source: null,
    recalls30d: 0,
    lastRecalledAt: null,
  },
];

const MANAGER_MEMORIES: readonly MemorySummary[] = [
  {
    id: "5b0c4c1e-3f7a-4d8e-9a51-1c2d3e4f5a71",
    text: "Dean wants a coder's pull request left unarmed until he has read it.",
    keptBy: { userId: DEAN.userId, name: DEAN.name },
    forgettable: true,
    createdAt: LANDED - 3 * DAY,
    updatedAt: LANDED - 3 * DAY,
    source: null,
    recalls30d: 6,
    lastRecalledAt: LANDED - 3 * HOUR,
  },
  {
    id: "5b0c4c1e-3f7a-4d8e-9a51-1c2d3e4f5a72",
    text: "Screenshots for a UI change are taken light and dark, on desktop and on a phone.",
    keptBy: { userId: DEAN.userId, name: DEAN.name },
    forgettable: true,
    createdAt: LANDED - 9 * DAY,
    updatedAt: LANDED - 9 * DAY,
    source: null,
    managerSource: { agentId: AGENT.MANAGER, messageId: null, name: "Release manager" },
    recalls30d: 2,
    lastRecalledAt: LANDED - 2 * DAY,
  },
];

const INSTALL_SCRIPT_URL = "https://vespin.dev/install.sh";

const PENDING_PAIRING_CODE = "BCDFGHJK";

const PENDING_PAIRING: HostPairingAnswer = {
  name: "Dean's Mac mini",
  platform: DEVICE_PLATFORM.DARWIN,
  arch: DEVICE_ARCH.ARM64,
  ip: "203.0.113.7",
  expiresAt: LANDED + 10 * 60_000,
};

function pairingAnswer<Answer>(code: string, answer: Answer) {
  return code === PENDING_PAIRING_CODE ? answer : { failure: HOST_PAIRING_CALL_FAILURE.NOT_FOUND };
}

const PAIRED_HOST: HostLine = {
  id: "00000000-0000-4000-8000-0000000000a1",
  name: PENDING_PAIRING.name,
  platform: DEVICE_PLATFORM.DARWIN,
  calledIn: false,
};

const HOSTS: readonly HostLine[] = [
  {
    id: "7a1c9e3b-2f4d-4c6a-8b0e-5d7f9a1c3e52",
    name: "Dean's MacBook Pro",
    platform: DEVICE_PLATFORM.DARWIN,
    model: "MacBook Pro (M4 Pro, 2024)",
    calledIn: true,
  },
  {
    id: "3f6b0c2e-8d1a-4b5e-9c7d-2a4e6f8b0d14",
    name: "build-box",
    platform: DEVICE_PLATFORM.LINUX,
    calledIn: true,
    away: true,
  },
];

const RUNNING_ON_HOST: ReadonlyMap<string, NonNullable<WorkspaceMachine["running"]>> = new Map([
  [
    HOSTS[0]?.id ?? "",
    [
      { id: AGENT.INVITES, name: "Build teammate invitations", taskId: TASK.INVITES },
      { id: AGENT.DIGEST, name: "Send the weekly digest", taskId: TASK.DIGEST },
    ],
  ],
]);

const USAGE_ON_HOST: ReadonlyMap<string, MachineUsage> = new Map([
  [HOSTS[0]?.id ?? "", { cpu: 34, memory: 72 }],
]);

function usageOnHost(host: (typeof HOSTS)[number]): { usage: MachineUsage } | undefined {
  const usage = USAGE_ON_HOST.get(host.id);

  return host.away === true || usage === undefined ? undefined : { usage };
}

const CHARLES_MACHINE: WorkspaceMachine = {
  id: "5c2e8a71-4b9d-4f36-a0e2-7d1b3c5e9f48",
  name: "Charles's Mac Studio",
  platform: DEVICE_PLATFORM.DARWIN,
  userId: CHARLES.userId,
  online: true,
  running: [
    { id: AGENT.FLAKE_CHECK, name: RELEASE_FLAKE_CHECK.title, taskId: FLAKE_CHECK_AGENT.taskId },
  ],
  usage: { cpu: 93, memory: 58 },
  commandMode: MACHINE_COMMAND_MODE.ASK,
  computerUse: true,
};

const DEAN_MACHINES: readonly WorkspaceMachine[] = HOSTS.flatMap((host) =>
  host.platform === undefined
    ? []
    : [
        {
          id: host.id,
          name: host.name,
          platform: host.platform,
          userId: DEAN.userId,
          online: host.away !== true,
          running: RUNNING_ON_HOST.get(host.id) ?? [],
          ...usageOnHost(host),
        },
      ],
);

const WORKSPACE_MACHINES: readonly WorkspaceMachine[] = [...DEAN_MACHINES, CHARLES_MACHINE];

function workspaceMachinesOf(userId: string | undefined): readonly WorkspaceMachine[] {
  return userId === undefined
    ? WORKSPACE_MACHINES
    : WORKSPACE_MACHINES.filter((machine) => machine.userId === userId);
}

const ALLOWED_LOOKS: readonly AllowedAppLook[] = [
  { app: "com.google.Chrome", name: "Google Chrome", iconPng: FIXTURE_CHROME_ICON_PNG },
  { app: "com.apple.Notes", name: "Notes" },
  { app: "com.apple.dt.Xcode", name: "Xcode", iconPng: FIXTURE_XCODE_ICON_PNG },
];

const MACHINES: readonly MachineLine[] = [
  ...HOSTS.map((host, index) => ({
    id: host.id,
    name: host.name,
    ...(host.platform === undefined ? undefined : { platform: host.platform }),
    host: true,
    listening: host.away !== true,
    isDefault: index === 0,
    settings: {
      commandMode: MACHINE_COMMAND_MODE.ASK,
      alwaysAllowedApps: index === 0 ? ALLOWED_LOOKS.map((look) => look.app) : [],
    },
  })),
  {
    id: "b2d4f6a8-1c3e-4a5b-8d7f-9e0c2b4d6f81",
    name: "MacBook Air",
    platform: DEVICE_PLATFORM.DARWIN,
    host: false,
    listening: true,
    isDefault: false,
    settings: { commandMode: MACHINE_COMMAND_MODE.ASK, alwaysAllowedApps: [] },
  },
];

const MACHINE_ASKS: readonly MachineAskLine[] = [
  {
    id: "c41d7a2e-9b3f-4e15-8a6c-0d2f4b6e8a91",
    deviceId: HOSTS[0]?.id ?? "",
    agentId: AGENT.INVITES,
    subject: { command: "pnpm --filter @app/members test -- invite.test.ts" },
    askedAt: LANDED - 52_000,
    expiresAt: LANDED + 248_000,
    lapsed: false,
  },
];

const SOURCE_SKILLS: readonly InstalledSkillCandidate[] = [
  {
    name: "frontend-design",
    description: "Lay out a screen from the team's design tokens.",
    path: "skills/frontend-design",
    bytes: 2_048,
    selected: true,
    fileCount: 2,
    problems: [],
  },
  {
    name: "changelog",
    description: "Write a changelog entry from the commits since the last tag.",
    path: "skills/changelog",
    bytes: 1_536,
    selected: false,
    fileCount: 1,
    problems: [],
  },
];

const SKILL_SOURCE_PREVIEW: InstalledSkillPreview = {
  kind: SKILL_PASTE_KIND.SOURCE,
  owner: LIVED_IN_ORG,
  repo: "agent-skills",
  ref: "main",
  sha: "7a1b2c3d4e5f60718293a4b5c6d7e8f901a2b3c4",
  skills: SOURCE_SKILLS,
  missing: [],
};

function frontmatterValue(text: string, key: string): string | undefined {
  const line = text.split("\n").find((each) => each.startsWith(`${key}:`));

  return line?.slice(key.length + 1).trim();
}

function skillPreviewOf(text: string): InstalledSkillPreview {
  const pasted = text.trim();

  if (!pasted.startsWith("---")) {
    return /github\.com|^npx skills add |^[\w.-]+\/[\w.-]+$/.test(pasted)
      ? SKILL_SOURCE_PREVIEW
      : UNSUPPORTED_PREVIEW;
  }

  return {
    kind: SKILL_PASTE_KIND.TEXT,
    name: frontmatterValue(pasted, "name") ?? "",
    description: frontmatterValue(pasted, "description") ?? "",
    bytes: pasted.length,
    problems: [],
  };
}

function skillDraftOf(text: string, chosen: string | undefined): InstalledSkillDraft {
  const named = chosen ?? /--skill\s+(\S+)/u.exec(text)?.[1];
  const found = SOURCE_SKILLS.find((each) => each.name === named);

  if (found === undefined) {
    return {
      kind: SKILL_DRAFT_KIND.CHOOSE,
      owner: LIVED_IN_ORG,
      repo: "agent-skills",
      skills: SOURCE_SKILLS.map(({ name, description, path }) => ({
        name,
        path,
        ...(description === undefined ? undefined : { description }),
      })),
    };
  }

  return {
    kind: SKILL_DRAFT_KIND.DRAFT,
    form: {
      name: found.name,
      description: found.description ?? "",
      instructions: `# ${found.name}\n\n${found.description ?? ""}`,
    },
    leftOut: found.fileCount - 1,
  };
}

function installedSkill(name: string, description: string): InstalledSkillSummary {
  return {
    id: "9c1e2d3f-4a5b-4c6d-8e7f-0a1b2c3d4e59",
    scope: INSTALLED_SKILL_SCOPE.PERSONAL,
    name,
    description,
    userInvocable: true,
    source: { type: INSTALLED_SKILL_SOURCE.TEXT },
    enabled: true,
    installedBy: DEAN.userId,
    manageable: true,
    createdAt: LANDED,
    updatedAt: LANDED,
  };
}

const ACME_INSTALLED = [
  {
    id: "9c1e2d3f-4a5b-4c6d-8e7f-0a1b2c3d4e53",
    name: "changelog",
    description: "Keep CHANGELOG.md in the team's voice, one line per change.",
  },
  {
    id: "9c1e2d3f-4a5b-4c6d-8e7f-0a1b2c3d4e54",
    name: "test-plan",
    description: "Write the test plan a release needs before it ships.",
  },
  {
    id: "9c1e2d3f-4a5b-4c6d-8e7f-0a1b2c3d4e55",
    name: "migration-guide",
    description: "Explain what a breaking change asks of the people upgrading.",
  },
] as const;

const INSTALLED_SKILLS: readonly InstalledSkillSummary[] = [
  {
    id: "9c1e2d3f-4a5b-4c6d-8e7f-0a1b2c3d4e51",
    scope: INSTALLED_SKILL_SCOPE.PERSONAL,
    name: "release-notes",
    description: "Write a release's notes from the pull requests merged since the last tag.",
    userInvocable: true,
    source: {
      type: INSTALLED_SKILL_SOURCE.GITHUB,
      owner: LIVED_IN_ORG,
      repo: "skills",
      path: "release-notes",
      ref: "main",
      sha: "3f9c2e1a7b4d6e8f0a1b2c3d4e5f6a7b8c9d0e1f",
    },
    enabled: true,
    installedBy: DEAN.userId,
    manageable: true,
    createdAt: LANDED - 9 * DAY,
    updatedAt: LANDED - 9 * DAY,
  },
  {
    id: "9c1e2d3f-4a5b-4c6d-8e7f-0a1b2c3d4e52",
    scope: INSTALLED_SKILL_SCOPE.PERSONAL,
    name: "pr-style",
    description: "Title and describe a pull request the way this team does.",
    userInvocable: false,
    source: { type: INSTALLED_SKILL_SOURCE.TEXT },
    enabled: true,
    installedBy: DEAN.userId,
    manageable: true,
    createdAt: LANDED - 3 * DAY,
    updatedAt: LANDED - 3 * DAY,
  },
  ...ACME_INSTALLED.map(({ id, name, description }) => ({
    id,
    scope: INSTALLED_SKILL_SCOPE.PERSONAL,
    name,
    description,
    userInvocable: true,
    source: {
      type: INSTALLED_SKILL_SOURCE.GITHUB,
      owner: LIVED_IN_ORG,
      repo: "skills",
      path: name,
      ref: "main",
      sha: "4f2c9d1e8b7a6c5d4e3f2a1b0c9d8e7f6a5b4c3d",
    },
    enabled: true as const,
    installedBy: DEAN.userId,
    manageable: true,
    createdAt: LANDED - 2 * HOUR,
    updatedAt: LANDED - 2 * HOUR,
  })),
];

interface InstalledSkillFile {
  readonly skillFile: string;
  readonly files: readonly { readonly path: string; readonly bytes: number }[];
}

const INSTALLED_SKILL_FILES: ReadonlyMap<string, InstalledSkillFile> = new Map<
  string,
  InstalledSkillFile
>([
  [
    "9c1e2d3f-4a5b-4c6d-8e7f-0a1b2c3d4e51",
    {
      skillFile:
        "---\nname: release-notes\ndescription: Write a release's notes from the pull requests merged since the last tag.\n---\n\n# Release notes\n\nList each merged pull request under its kind.\n\n[@Teammate invitations](https://vespin.dev/stage/task/0f6a2c4e-8b1d-4e3f-9a57-1c2b3d4e5f60) holds this release's checklist.\n",
      files: [
        { path: "SKILL.md", bytes: 214 },
        { path: "template.md", bytes: 1_204 },
      ],
    },
  ],
  [
    "9c1e2d3f-4a5b-4c6d-8e7f-0a1b2c3d4e52",
    {
      skillFile:
        "---\nname: pr-style\ndescription: Title and describe a pull request the way this team does.\n---\n\n# Pull request style\n\nTitle it as a Conventional Commit, and say what changed and why.\n",
      files: [{ path: "SKILL.md", bytes: 196 }],
    },
  ],
  ...ACME_INSTALLED.map(
    ({ id, name, description }) =>
      [
        id,
        {
          skillFile: `---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n\n${description}\n`,
          files: [{ path: "SKILL.md", bytes: 180 }],
        },
      ] satisfies [string, InstalledSkillFile],
  ),
]);

const INSTALLED_SKILL_CONTENTS = Object.fromEntries(
  [...INSTALLED_SKILL_FILES].map(([id, read]) => [
    id,
    { rows: { id, skillFile: read.skillFile, files: [...read.files] } },
  ]),
);

const MCP_CLIENTS: readonly McpClient[] = [
  {
    clientId: "mcp-client-terminal",
    name: "Claude Code",
    redirectUris: ["http://localhost:53682/callback"],
    allowedAt: LANDED - 12 * DAY,
    lastRefreshedAt: LANDED - 3 * HOUR,
  },
  {
    clientId: "mcp-client-web",
    name: "ChatGPT",
    redirectUris: ["https://chatgpt.com/connector_platform_oauth_redirect"],
    allowedAt: LANDED - 30 * DAY,
    lastRefreshedAt: null,
  },
];

const CLOUD_ENVIRONMENT = {
  SIZE: { vcpus: 4 },
  VARIABLES: {
    variables: [
      {
        name: "DATABASE_URL",
        secret: true,
        createdAt: LANDED - 20 * DAY,
        updatedAt: LANDED - 2 * DAY,
        createdBy: CHARLES,
        updatedBy: DEAN,
      },
      {
        name: "NODE_ENV",
        secret: false,
        value: "development",
        createdAt: LANDED - 20 * DAY,
        updatedAt: LANDED - 20 * DAY,
        createdBy: CHARLES,
      },
      {
        name: "STRIPE_SECRET_KEY",
        secret: true,
        createdAt: LANDED - 6 * HOUR,
        updatedAt: LANDED - 6 * HOUR,
        createdBy: DEAN,
      },
    ],
  },
  SETUP: {
    install: {
      script: "sudo apt-get update\nsudo apt-get install -y postgresql-client",
      updatedAt: LANDED - 9 * DAY,
      lastRun: {
        ranAt: LANDED - 3 * HOUR,
        exitCode: 0,
        agent: { id: AGENT.INVITES, taskId: TASK.INVITES, name: "Build teammate invitations" },
      },
    },
    setups: [
      {
        repository: "stageinc/vespin",
        script: "pnpm install\npnpm db:migrate",
        updatedAt: LANDED - 4 * DAY,
      },
    ],
    archives: [],
    runActions: [
      {
        repository: "stageinc/vespin",
        updatedAt: LANDED - 2 * DAY,
        actions: [
          {
            id: "run-action-dev",
            label: "Dev server",
            command: "pnpm dev",
            icon: {
              kind: TASK_SECTION_ICON_KIND.GLYPH,
              glyph: TASK_SECTION_GLYPH.ROCKET,
              color: TASK_SECTION_ICON_COLOR.ORANGE,
            },
            isDefault: true,
          },
          {
            id: "run-action-test",
            label: "Run tests",
            command: "pnpm test",
            icon: {
              kind: TASK_SECTION_ICON_KIND.GLYPH,
              glyph: TASK_SECTION_GLYPH.FLASK,
              color: TASK_SECTION_ICON_COLOR.GREEN,
            },
          },
          {
            id: "run-action-db",
            label: "Seed database",
            command: "pnpm db:seed",
            icon: {
              kind: TASK_SECTION_ICON_KIND.GLYPH,
              glyph: "database",
              color: TASK_SECTION_ICON_COLOR.BLUE,
            },
          },
          {
            id: "run-action-deploy",
            label: "Preview build",
            command: "pnpm build:preview",
            icon: { kind: TASK_SECTION_ICON_KIND.EMOJI, emoji: "🚀" },
          },
          {
            id: "run-action-lint",
            label: "Lint",
            command: "pnpm lint",
          },
        ],
      },
    ],
  },
} as const;

const INVITATIONS: readonly WorkspaceInvitation[] = [
  {
    id: "invitation-katherine",
    email: "katherine@example.com",
    role: INVITATION_ROLE.MEMBER,
    expiresAt: new Date(LANDED + 7 * DAY).toISOString(),
    acceptUrl: "https://vespin.dev/accept-invitation/invitation-katherine",
  },
];

const VESPIN_PHOTO = {
  version: "vespin-photo-1",
  url: "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAQAAAAEACAIAAADTED8xAAAQAElEQVR4nOzde2xUV34H8HPnPR6/MHYAG4MB8zJgG8KGPEiAJCQkJCxdXklWqrTa/aON2qrqY5V9tFlV6rZaqa1Wilq1Uv/pduliNs0uIYRASCCk4RGITRweBsPaBmyDjc3Y45m587o9xlnywOBzZ+7MPXN+34/QShsG8Mzc7z2v3znXNaW8jAFQ5WAAhCEAQBoCAKQhAEAaAgCkIQBAGgIApCEAQBoCAKQhAEAaAgCkIQBAGgIApCEAQBoCAKQhAEAaAgCkIQBAGgIApCEAQBoCAKQhAEAaAgCkIQBAGgIApCEAQBoCAKQhAEAaAgCkIQBAGgIApCEAQBoCAKQhAEAaAgCkIQBAGgIApCEAQBoCAKQhAEAaAgCkIQBAGgIApCEAQBoCAKQhAEAaAgCkIQBAGgIApCEAQBoCAKQhAEAaAgCkIQBAGgIApCEAQBoCAKQhAEAaAgCkIQBAGgIApCEAQBoCAKS5GGST18kqSxyVJa7KYsckv7PQy4p8jiIv/6UVerXJAaeeSIV0Y5j/iqZCsdH/HdbZYDjZPZTqDiY6BlMMsgkBsFhFQHuoxjtrsqtq9Lp3lgec93691+XwutjkwF1f0BdKXg0me4Kp9v74kc7YQNhgYB1tSnkZg8xozKib6n5ghmfFTE9NWXbvKRf74kc7Y8e74m3X40zTGGQGAcjIAzPcj872PlTjKfTmejR1M5I6+rvY+xf1U91xBulCANLB+znrFvieWuCrKHQyu/UEE++06e+0RQfROzIPATDBqRkP1nifWeBbVu12SNb9SKaMjy/H9p6JHu+KpRi6RqIQAFE1ZY5XnyqeViL7tEHvUPIne4OYPhKEdQBRP3iySP6rn5ta7HzlyWIGYhAAIY/Nds+c5GZ5gs9ErZiRNz+tvRAAIZMD9g92TakqzbMf2C5YCBMyEM6zLvWNEYwBhKAFEMLXnoKRvLmkQnrqWGeMgQAEQIieYG+ejrI8sft0NJpgIAIBEPWb1nA0ngeNQDxpvNEaYSAGARAVirG95/KgEeBLwsEoloRFIQAmNDVHEympr62UYexsDjMQhgCYMBBJHWrXmcQOX4xdC+H2bwICYM7OFqnvr//zyQgDM4iuA3icbHOjf16Fi8+X72/Tz10XnTTpGEwd74w9MNPD5PPJZd1UCRBfLV4521vo1c70xneeyps5LmtRDEDAw376XMn8is+LBdbX+d8+G/35ByHBP97UEpYzADtaTFzE/7C+eOn0z9/FQzXe+6s9r749pCcZNRS7QH+37ourf8wzC32Pzha9pj/rTZy7Jt0yU3tfXHxnzIZFvttX/5jGKs8P1hYxeogFwDBefbpo0bRxCsW+vayACdvRLF2HYUeL6Ny/UzO2LvXf+d8fnOn9s0cDjBhaAXh5ZSFv7sf9rZrJruXVoh3CIx36lZsSrbX2DiU/vCQ6PbW61ne3rfrP1vm3NfoZJYQCsLnet2Hxvb7drY3CjYCm7WyRaLW1qTlsCO4CM4wXl93rQ/jOisCqOTKOcLKESgAWT3N998EJ2vf6Ss/cctEq4nfPR2+GpRgz8h9j33nR2/+DMz3TSydo6P5qTVFNGZULg8T7LPSwHz5RpAns4n1ReCSQNLSdp6RoBN5o5evToi9+cfnEb9Dt1H60tthDY0MBiQD89ZqiMrEdLQ/VeKpKRD+TPWf0cMzm8jj+A+z6THREvmiq62vTX3dTXcobTBOzAvlL/QCsW+hdcZeB7514K7FVeBQYSRjiF1+W7Dkb5T+G4Iu3mBngfnNxwbLp6u+rVDwAU4scf/ywuam9J+b5yvyiH8sbrZF40rbam0TKEB+L85ZtxQxzo9vvryks8Sl+woriAfj+40Vel7n36HJomxpE75TBqLGvzbZGYH+bLl75zIc3msmzjEoLnC8/UsiUpnIAeOenbmo6jfj6Om+h8L2ST0GmDBsaAcMwfn1KtDKPt2mra0X7gV+2qtbbME3lehllA1DsZd9bkea6ps/teG6RaCNwLWR8eMmGyoiPOvSrQdEh+NalPt6ysbT8+apCt7r3SWXf2R89UpjJgbUbF/vEu07bT9pQhPyrT0R7/7w1W7fAx9I1rcT10jJll4fVDEB9pevxuel/5exW93fdAtE+Q8dgqvlKThuBT7tjF/pFl+E2LinwZXYP39xYML1EzUtFzXdlydBtc0OBxkQ79025rYxoEt6X43XyCc2M7gXs1tLYd1aouSygYACWV7sseUrF1GLnKuGBY/PVeMeNHJXH8X/oxGXRf+uZhb4inwXf8sM13ioVGwEF39K2RsvuVS+Y+au252o74g7h279TMzZbVN3Jp1CVLBRVLQALpziXVFpWzGiqRvrwpVjvUNbL4/pHkgfbLah8TsPjZpYI84Vq7+fFpRZv6dgi3AgYTGvK/pb5puaIVZXPZvGJVD6dytSiVACqS5yW79ZtMFMjveesntUa6ZuR1DvCh3OtEKh8NouPKArUqg9SKgBPzE9nsXNCL5i5j/4mm+Vxu05HxPetb220ft7G63KsnJ2VD9kuagVgbla+G1MTIL9tjWbpCFH+1+4SPvSTt1rjbn3OnGL7xdQJwIL7XFl6ZiOfAOFrAoIvjiSMt85kpRHYezYaEl5t+/bybE3bN1Z5ChWKgDoBWF2bxa9l7XyveGHw66esP0KU/4VNwsf+pFH5LM7p0FbNUacXpEoADGN1Nr8VPgEivptkIJI6cN7iRoBPfQ4IP6HjhaWmK59NWVWLAEhmSaW7tCC7m1jX1/kC4jXSVldG8NlPwVdWBLS187M7WVlf6ZlUoMhGGUUCsKwq65NzfrfjeeEa6avB1JEOy86RPtqpd90Unf3ZVJ+L9dqGaYrMhioSgIaqXIzLTNZIW7YoJr7vcbTyeWEu1qoaKxUZCKsQALeDzbsvF7uWeC/rKeGlhgv9ydZuC2qk2/rip3tFS9++mXHls6AllYpsE1MhAA1VrrS3O5nFV5fEa6QtOTho+wkTlc8bF+eoVKGq1KXGMECFANTnsDmeWux8THi66XhXPMMjRPkfF3/g6TqLKp8F5WDclQMqBGBJbgdkWxtMjDIzHAns4JM/whOa36rPabnyoqkIgBxqynJ6it+cCrf4iVGHLur9I2mWx/E/+N4F0fWEJ+Z6phTl9HOYMUmFYUDeB6DUr/lzfmiB+OlxSUP7dbprAq+fivA/LvTS0crnXG9ZVGOXcN6/h+mlNhzi2lhlokb67bPR4ajp8jj+R/acsbPyeUJ8TqzAnffj4PwPgE33oXEfsjIuPcl2fWa6EXjTTOXzlkZ7dqwrsEs4799AVYk9PdGVs7xTCkXvf2+0RkzVSMeTxm+F9xXwtmixTeuyVSV5f4a6AgGw5zsY3SS+VPS+G4qxvedMlMfxXpP4oZ8v3W/bgSWVpQiA3Yp9tr2FtfN94jXSTc1RwSNE+cteFz70k3dCHrTvma2T8n+PfN6/Ab99c3Fup4lzpAciKcHTHA6169dCorf/bFc+31vAg0Gw3Xy2TkQ8V+fzu8QbAaH7+o5mE2c+r5lrZ2l+ALNAtrM3AAUex/OLTRwhenyiuoYTXTH+MiZmS6MvZ0VQ4wp40QWym8/um9C3lvjFa6R3TtS53yl8slChZ/SQEmYrdIHsF/DY/Bb4etBa4Rrp1p5EW1/8br/Lf+tUj2jx3IYlfp/d5/YHvAgAjD6C20QV2q9O3nVRrEn4yH+vk21YZP9JnQrUQyMAFqgqdT06W3Qu8kiHPm6NdO9Q8iPhXZRPL/CVSjAFGYnb9oBAqyAA1jBxcrKm/fd4e1x+cWLEEL6lbmqQ4qBm2x+TnDkEwBq1Fe6GStF6hIMXYwfbv7IwzP/vgQuiG1/W1Oa68vluFGgB8r6km/ccphZLcTVsa/Sd6o4LvvgfD4S2n4zUTRtdRDjdkxA/9GH0H1oqy8NawgiA7QYjKUkCsKzaWzNpRHwWn1/0pq77MQ/McFvy/BtLhG14OqbF8r4LNBDO+jMpxL10v8VPJ7jTFjl6/2NGdIwB7DYQlqgVXjnbI14jnYa55VY+/yZz3UMIgN0GwhJ9Bw4zNdJpsLHyeVxXghI1v+nJ+wD0h+S6CT1b58/SgTnVpc6HauQ6lTbDQ19kkPcBuDQg3XewcXFWuulbG+V6PlcskboewkKY3TpuJOJJub6G5xeZqJEWdKvyWa4AXA3m/QCAKRCApKH9TrJGoMDjeG6RxX0V2yuf76RA/4epsRLc3ifdN7Gp3kSN9IRkqHy+03n5PvY0qBCAC/3SfROlBc4nrXtkpQyVz3dquSq67C0zFQLQdl3GW9EWi07qlKTy+WuGo6kL/Xk/B8rUCMClG8mbMq0Hj6kqda2cZcGilSSVz1/T0p3/VRC3KFINeqxLxu9jy9JM79waM7Yule72z7VcUaH/w5QJwMddMn4f8yvcjZk9SWV1rbc8IOPhU83dCIBMTlyOJVMyLsqInyM9rm2NctU+jOkJJrqVWARgygQgmmCtPTLek27VSKf5IX9jhrtmsoz16u+0WfYATNupsyPsaIekw7IXlqVZIy1V5fOXWf4YcBupE4B9bXosIWO7/NicdGqk55Y766V8FGlrd6xvJO9LgG5TJwDhuCF4+GaOOTRti/kaadkqn297T8oPOW1KbYrffVrS7+ZpM+dIM7vPfL6HeNI4fBEBkNX5/sT5PhmHwm6n9gdLTHTotzX6bTzz+R547z+kyArY51Q7FmX3aUnHZxsWi9ZIl/kdj8+TrvSN3XpwQYZPfZWQagF474J+PSRjjUqBx7G+Tqg8bnODX7bK5zEHzuvXFRr+jlEtAHwe6L8+lvQutaneXzRRBCoC2jN1cu17vG37J6rd/pmSJ8O9e17vlG+fJDcp4PyTlUX3fs1frinyy1f5zEab1mhP/p8BcSdnYYGkqy2ZuDGSWl0r4320pszl1IxT3ePn8y9WBR6ZLWPvn/v7/UNDumr9H6ZqAK4Ek8tnuOQsI1tS6eGznFeDiZuRL66nhmmulx8JrKqV9OpvagkfuqjW7M/vaVPKy5iKFk5x/svGSUxiIT3VO5R0OrSpxQ45uz1j+kLJ7+0Y1FXY/zgONVsArn/EqCjUasvteYK0CI9LKws4JxU4+CoBk9g/vR/qGFBh89e4VD4e/T+OjITy//BKe53oin0ka5WhJVQOwEiM/ftHIwzSFY2nfv7BMFOa4g/I2H9eP9OryN6l3Pu3/xtRqfBzXOo/IeafDw7rUpZJS+5gu67Sxpe7UXYQfBufve4cSMq5LCAtPj31oz3BJIH7hvoBYL8/xbu+Ut4ZIanEk8YrbwX7Ve/8jCERAO7TnvisyY4Zk/L+kVA5wGcOjnVSGTgRekrkzw6EOm4oupxjnd1nIrtkLSnPBkIB0JPsh28N9Y8ou6aTuYPt0dc+CDFKaD0neCCSeuXNIFbHxnXysv6zA8NMyp1o2UNlDHAbnxQ6dTW+Zo7HJXcBQo7x1ZK/eXsoYZD7TMgFgLsRTrX1A07shgAAAzlJREFUJZ6UctuhLc5ei/94TzBKcnxEMQBc73CqczDx2BwsDrDmK/qP9wzRvPoZ2QBwXYPJ452xh2d5fG66faGjnfpP9g7FU3Q/AboBYLf6Qofao8urPSXyHcCfA+9fiP50/3CKkR4LkQ4AGz1Pju0/H51d5qoqlXH7WPbsaA6/9uEIo331MwSA3TpI4v12XWOGnGdxWm5wJMm7PXsJFLqJQAA+92lPovlqbHm1u8CjcneId/pf2R28rMrp/plDAL7QF0rtOxedXuqsVrFkKBJPvXY49J/HwnEshX8JAvAVsSQ7dDE2MJKsr3JLvlXXFD7f9bd7gryVY/BVyp4KkaFSv/bdFYEn53nlPKRW3LXh5L9+GDom5TPUZIAA3MvccuefPlY4ryIvNxIkUsb/fhr55cmwqieaWAIBmNhT871/+A1/eSCfBgaHL0V/8XGk6yb6+xNAAIQ4NWN1rW9Lg1/Op9bdlkwZH1zU+V3/CuZ5xCAA5iyvdm1pLGiQb8WAd3j4yu4vT0Z6h3Hpm4AApKO23PnsQt/jc70+CY407A4m9p6LvtsWG4jg0jcNAUifz81Wz/GsW+hbcJ8NDQKf1+e9nX1t+uleDHLThwBYoKbMsabWt3CKa165y5flheSOG4mW7lhrT+LE5RimdzKHAFhsVpljboV73n0u3k2qKbUgDyOxVNdg8ty1eMvVeGtPPIwJfUshANlVEdCml7pmljlnlrqmlTj8Hs3n1LwuzediXrc2dio6v8T1uKEn+C8WTaZCUXYlmLhyM3l5MHk5mBwIkzifxy4IAJBGcSMIwG0IAJCGAABpCACQhgAAaQgAkIYAAGkIAJCGAABpCACQhgAAaQgAkIYAAGkIAJCGAABpCACQhgAAaQgAkIYAAGkIAJCGAABpCACQhgAAaQgAkIYAAGkIAJCGAABpCACQhgAAaQgAkIYAAGkIAJCGAABpCACQhgAAaQgAkIYAAGkIAJCGAABpCACQhgAAaQgAkIYAAGkIAJCGAABpCACQhgAAaQgAkIYAAGkIAJCGAABpCACQhgAAaQgAkIYAAGkIAJCGAABpCACQhgAAaQgAkIYAAGkIAJCGAABp/w8AAP//WJXOtQAAAAZJREFUAwBA0Lra2NN7mwAAAABJRU5ErkJggg==",
} as const;

const TEAM_PHOTO = {
  version: "relay-photo-4",
  url: "data:image/webp;base64,UklGRrAHAABXRUJQVlA4WAoAAAAgAAAA/wAA/wAASUNDUEwCAAAAAAJMbGNtcwRAAABtbnRyUkdCIFhZWiAH6gAMAAsAEQAdADphY3NwQVBQTAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA9tYAAQAAAADTLWxjbXMAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAtkZXNjAAABCAAAADZjcHJ0AAABQAAAAEx3dHB0AAABjAAAABRjaGFkAAABoAAAACxyWFlaAAABzAAAABRiWFlaAAAB4AAAABRnWFlaAAAB9AAAABRyVFJDAAACCAAAACBnVFJDAAACCAAAACBiVFJDAAACCAAAACBjaHJtAAACKAAAACRtbHVjAAAAAAAAAAEAAAAMZW5VUwAAABoAAAAcAHMAUgBHAEIAIABiAHUAaQBsAHQALQBpAG4AAG1sdWMAAAAAAAAAAQAAAAxlblVTAAAAMAAAABwATgBvACAAYwBvAHAAeQByAGkAZwBoAHQALAAgAHUAcwBlACAAZgByAGUAZQBsAHlYWVogAAAAAAAA9tYAAQAAAADTLXNmMzIAAAAAAAEMQgAABd7///MlAAAHkwAA/ZD///uh///9ogAAA9wAAMBuWFlaIAAAAAAAAG+gAAA49QAAA5BYWVogAAAAAAAAJJ8AAA+EAAC2w1hZWiAAAAAAAABilwAAt4cAABjZcGFyYQAAAAAAAwAAAAJmZgAA8qcAAA1ZAAAT0AAACltjaHJtAAAAAAADAAAAAKPXAABUewAATM0AAJmaAAAmZgAAD1xWUDggPgUAAFAxAJ0BKgABAAE+kUSdSqWjoqGoNDjgsBIJZW7hauXuWXqv9Tf4btq8NnkeNHQPdH9DHlZ+n/0G//foUf+L6Ye/Jfyv1AP2jtIcBRr95y60vH6v0HHf7vtm/mo+1VVVVVVVVVVVVVVVVVVVVVVUqlJVXM4l0tPHOe/W33FxTDuiT2nQSRmwqKUf4TaoLDatieQcRof24fyPaumKdApj7uGMB1wiD7eYbiX6qepKiIuw3JKDfy2gNwxgOvZJPtJIFXYJOhNTQRkLx1LRl0QpqfwRuFOj8ehLjxk/xJPmh0ldzS16avUNCysicqGFln0YGMr3v2vLfNcsRUpcRrZDOuF4Q9SSTLXoOBPKMMpEIlVFU2Mbw8Ml0A3lOtThcumD7plzH0zRwVr4GxQfb7zSWbT0GRjNFHdFDx1TLpX4IQZgPn4xQ7FMlkS2/LzKbByk4ZmirEZwJ+RL2nbqvsXEN6uOM0Jy0Kg2X7IZyzJBd545T+QikshCiOzVgCm3qae06AAhMz4Sh4EcBZTMzMzMzMzMygAA/v4AgAAAAACPtpRz1ogPHE8bsbV6u936hn3n+BAW6wtv1jyVouddj/irya/WAVKHZLQlyz8e52P7TUSEI3v7wI8/cPkjZuBdj1Qcqk8ga2sWyfJb7rawt341K1u5Tw8Kb3EoMN3bC4Uj0DjuWfGeeQh0QhvePl095y2E/BXXqmEJXrp0s0K6yNJ/qyLk1V2xAo/+/3P7yEYe1KecebbDCyHVPQ+GrSzZLd/Vv1TvJsZUn+DjBGgFsowdrQmrkZgwW4vBjppbHyT+WJG2lHPWiA8cXgY6gEgueAt1eOq08iB62HmuJzaEhDQCpQ8P9z+9zKSoT0w0CYGLQ+ssVQknVFg0Ak2bYly3BZrSmZDQ9HuMEfhJSg8dA/UT1dR8chagJyv4guUFsK42wavOZKd3Ax0+RvuYb/nUFl+F61J9+4k+D9Tbc2e45S6Qh+Ur7u86fXtgaEsbsrEtSUvG2rEcy26/hrlIxEK5SzXy/jQ3jHksYwavNZIAuA4j9Cjzz4EVYCHlZ+JPk0RLcb/Y97GM/Dn1V1/OV678tl9Za9qVwt+MaR6J/t+HCocS3kg9IEaEs3dre54GViffNSjppIj56G/jxUf/3bz+KaUprOT1mV2DDZk2RQYLz95WxQ0lhgNwSj4FwjQ5FcFBDWkY4W8St+lAvZMeZPi/fgzO++cYtNl+RMJwz1bFhtshwXmdEwNXTQJiavb9xAuwYBwr6n/vH+dMoc93MtvhdAbFku2BbCB0pXy5uaOwN32p9JmDHbZF88I6q2tZapIsgB/MuFsQO4io2QjCQDcTCqMfnwqm6io8SLrkO804jGk7DnRrucLnWiUONutzKJ/jQZOuCqJQTfew3+1eEGDlgzwMt03R2G4rxrOWjCvlfxwc1FBq+yMqNWBqDRUS7wQZXnfCnjievpX/yDIJjPyfnb7Vql5dEisX8RLU1rJjPdueG0mHZYmUE/tLSOXeOWaypCZ13V/CGqnQpo3iDekqElqtSKeWosubjlvO5diSGb01dsPv59zfcnJpRtS2Mw8occZBeh0rBVltx6Iun4wFek/VRD6vViNeiHwQ47j8tKyxEYzv1aORiemLEJsMXlkKpd8gN228qYuRkVEmO7sDNHh0W0nQtbe4tQcslSqoMwMDv3TYx0XG52uCA40vR7EyFBBIzGp+mW0HiF1s0Wa7y9pgNncr/2otLTquHwX13LI3zaW3MF2PvlQRO42Si7bftJBwhAxFPCQewAAAAAAAAAA=",
} as const;

const TEAM_WORKSPACE: Workspace = {
  id: "workspace-relay",
  name: "Relay",
  slug: "relay",
  role: WORKSPACE_ROLE.MEMBER,
  github: { login: "relay-dev", active: true },
  memberCount: 6,
  photoVersion: TEAM_PHOTO.version,
  invitedBy: { name: "Charles Pan" },
};

const ATLAS_PHOTO = {
  version: "atlas-photo-1",
  url: "data:image/png;base64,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",
} as const;

const ATLAS_WORKSPACE: Workspace = {
  id: "workspace-atlas",
  name: "Atlas",
  slug: "atlas",
  role: WORKSPACE_ROLE.MEMBER,
  github: null,
  githubApprovalRequestedAt: LANDED - DAY,
  memberCount: 3,
  photoVersion: ATLAS_PHOTO.version,
};

const BRAMBLE_PHOTO = {
  version: "bramble-photo-1",
  url: "data:image/jpeg;base64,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",
} as const;

const BRAMBLE_WORKSPACE: Workspace = {
  id: "workspace-bramble",
  name: "Bramble",
  slug: "bramble",
  role: WORKSPACE_ROLE.OWNER,
  github: null,
  memberCount: 4,
  photoVersion: BRAMBLE_PHOTO.version,
};

const BRAMBLE_MEMBERS: WorkspaceMembersAnswer = {
  members: [
    {
      userId: DEAN.userId,
      name: DEAN.name,
      email: LIVED_IN_ME.email,
      role: WORKSPACE_ROLE.OWNER,
      pictureUrl: LIVED_IN_ME.pictureUrl,
    },
    {
      userId: "user-priya",
      name: "Priya Shah",
      email: "priya@example.com",
      role: WORKSPACE_ROLE.ADMIN,
    },
    {
      userId: "user-marco",
      name: "Marco Silva",
      email: "marco@example.com",
      role: WORKSPACE_ROLE.ADMIN,
    },
    {
      userId: "user-lena",
      name: "Lena Fischer",
      email: "lena@example.com",
      role: WORKSPACE_ROLE.MEMBER,
    },
  ],
};

const LISTED_WORKSPACE_IDS = [
  FIXTURE_WORKSPACE.id,
  PERSONAL_WORKSPACE.id,
  TEAM_WORKSPACE.id,
  ATLAS_WORKSPACE.id,
  BRAMBLE_WORKSPACE.id,
] as const;

const INVITES_TASK: TaskSummary = {
  id: TASK.INVITES,
  workspaceId: FIXTURE_IDS.WORKSPACE,
  name: FIXTURE_TASK_NAME,
  createdAt: LANDED - 2 * DAY,
  updatedAt: LANDED - 4 * MINUTE,
  repository: "stageinc/vespin",
  status: TASK_STATUS.IN_PROGRESS,
  priority: TASK_PRIORITY.HIGH,
  number: 42,
  ownerId: DEAN.userId,
  createdBy: DEAN,
};

function ownInvites(task: TaskSummary): TaskSummary {
  return {
    ...task,
    ownerId: DEAN.userId,
    createdBy: DEAN,
    assignee: DEAN,
    fromMessage: fromManagerChat(MANAGER_ASKED.INVITES),
    ...agentsLine(task.id),
  };
}

const HERO_MANAGER = {
  BACKEND: "1a0c5e70-4b1d-4c5e-9a01-000000000001",
  FRONTEND: "1a0c5e70-4b1d-4c5e-9a01-000000000002",
  QA: "1a0c5e70-4b1d-4c5e-9a01-000000000003",
} as const;

export const HERO_OPEN_MANAGERS: readonly string[] = Object.values(HERO_MANAGER);

function heroManager(
  id: string,
  draft: { readonly name: string; readonly face: ManagerFace },
  ago: number,
): AgentSummary & { settledAt: number } {
  return {
    ...agentOn(id, "", draft.name, AGENT_STATUS.COMPLETED, ago),
    taskId: null,
    kind: AGENT_KIND.MANAGER,
    face: draft.face,
    settledAt: LANDED - ago,
  };
}

function heroAgent(
  n: number,
  title: string,
  manager: string,
  ago: number,
  more: Partial<AgentSummary> & { readonly working: boolean },
): AgentSummary & { settledAt?: number } {
  const { working, ...rest } = more;

  return {
    ...agentOn(
      `1a0c5e70-4b1d-4c5e-9a02-00000000000${n}`,
      `1a0c5e70-4b1d-4c5e-9a03-00000000000${n}`,
      title,
      working ? AGENT_STATUS.RUNNING : AGENT_STATUS.COMPLETED,
      ago,
    ),
    startedByAgentId: manager,
    ...rest,
    ...(working ? undefined : { settledAt: LANDED - ago }),
  };
}

const HERO_AGENTS = [
  {
    ...CHIEF_OF_STAFF,
    createdAt: LANDED,
    runStartedAt: LANDED,
    settledAt: LANDED,
    face: {
      character: MANAGER_FACE_CHARACTER.GHOST,
      color: MANAGER_FACE_COLOR.BLUE,
      emoji: "👨‍💼",
    },
  },
  heroManager(HERO_MANAGER.BACKEND, MANAGER_TEMPLATE_DRAFT.backend, 3 * MINUTE),
  heroManager(HERO_MANAGER.FRONTEND, MANAGER_TEMPLATE_DRAFT.frontend, 12 * MINUTE),
  heroManager(HERO_MANAGER.QA, MANAGER_TEMPLATE_DRAFT.qa, 95 * MINUTE),
  heroAgent(1, "Stay under GitHub's rate limit", HERO_MANAGER.BACKEND, 3 * MINUTE, {
    working: true,
  }),
  heroAgent(2, "Weekly digest email", HERO_MANAGER.BACKEND, 40 * MINUTE, {
    working: false,
    model: CODEX_MODEL,
    runtime: AGENT_RUNTIME.CODEX,
  }),
  heroAgent(3, "Onboarding checklist", HERO_MANAGER.FRONTEND, 12 * MINUTE, { working: true }),
  heroAgent(4, "Quarantine the billing export test", HERO_MANAGER.QA, 95 * MINUTE, {
    working: false,
    model: AGENT_FALLBACK_CHOICE[MODEL_PROVIDER.GOOGLE].model,
    runtime: AGENT_RUNTIME.GEMINI,
  }),
].map((agent) => ({ ...agent, workspaceId: FIXTURE_IDS.WORKSPACE, repository: null }));

export function inboxTasksView(profile: string, list: ListedTasksView): ListedTasksView {
  if (!STAGED_PROFILES.has(profile)) return list;

  const listed = list.tasks.some((task) => task.id === TASK.INVITES)
    ? list.tasks
    : [INVITES_TASK, ...list.tasks];

  const tasks = [
    ...listed
      .filter((task) => !STAGED_TASK_IDS.has(task.id))
      .map((task) => (task.id === TASK.INVITES ? ownInvites(task) : task)),
    ...OWN_TASKS,
    ...LISTED_TASKS,
  ];

  const _followed = tasks.flatMap((task) => {
    const agent = AGENTS.get(task.id);

    return agent === undefined
      ? []
      : [
          {
            ...agent,
            workspaceId: task.workspaceId,
            repository: task.repository,
            ...(agent.status === AGENT_STATUS.RUNNING ? undefined : { settledAt: agent.createdAt }),
          },
        ];
  });

  const _manager = {
    ...(profile === RUN_PROFILE.INBOX_MANAGER_WORKING
      ? WORKING_MANAGER
      : { ...MANAGER, settledAt: MANAGER.createdAt }),
    workspaceId: FIXTURE_IDS.WORKSPACE,
    repository: MANAGER_REPOSITORIES[0],
  };

  const _chiefOfStaff = {
    ...CHIEF_OF_STAFF,
    workspaceId: FIXTURE_IDS.WORKSPACE,
    repository: null,
    settledAt: CHIEF_OF_STAFF.createdAt,
  };

  const _placedManagers = PLACED_MANAGERS.map((agent) => ({
    ...agent,
    workspaceId: FIXTURE_IDS.WORKSPACE,
    repository: null,
    settledAt: agent.createdAt,
  }));

  const _limitedAgents =
    profile === RUN_PROFILE.INBOX_MANAGER_LIMIT
      ? [LIMITED_MANAGER, { ...USAGE_LIMIT_AGENT, startedByAgentId: LIMITED_MANAGER.id }].map(
          (agent) => ({ ...agent, workspaceId: FIXTURE_IDS.WORKSPACE, repository: null }),
        )
      : [];

  const _failedAgent = {
    ...FAILED_ALERTS_AGENT,
    workspaceId: FIXTURE_IDS.WORKSPACE,
    repository: "stageinc/ledger",
    settledAt: LANDED - ALERTS_FAILED_AGO,
  };

  const _flakeCheckAgent = {
    ...FLAKE_CHECK_AGENT,
    workspaceId: FIXTURE_IDS.WORKSPACE,
    repository: "stageinc/vespin",
  };

  const invitesAgent = AGENTS.get(TASK.INVITES);

  return {
    ...list,
    tasks,
    listed: true,
    listStatus: TASKS_READ.READY,
    listAnswered: true,
    taskAgents: HERO_AGENTS,
    taskAgentPins: [
      ...(list.taskAgentPins ?? []).filter(
        (pin) => !MANAGER_PINS.some(({ agentId }) => agentId === pin.agentId),
      ),
      ...MANAGER_PINS,
    ],
    taskSections: { sections: [], entries: [], agentEntries: [] },
    workspaces: list.workspaces.some((workspace) => workspace.id === FIXTURE_IDS.WORKSPACE)
      ? list.workspaces
      : [
          FIXTURE_WORKSPACE,
          PERSONAL_WORKSPACE,
          TEAM_WORKSPACE,
          ATLAS_WORKSPACE,
          BRAMBLE_WORKSPACE,
          ...list.workspaces,
        ],
    taskPullRequests: [
      ...(list.taskPullRequests ?? []).filter((each) => each.taskId !== TASK.INVITES),
      { taskId: TASK.INVITES, pullRequests: [{ ...INVITES_PULL_REQUEST, agentId: AGENT.INVITES }] },
      ...SWEEP_PULL_REQUESTS.map(({ agentId, taskId, pullRequest }) => ({
        taskId,
        pullRequests: [{ ...pullRequest, agentId }],
      })),
    ],
    agentPullRequests: [
      ...(list.agentPullRequests ?? []).filter((each) => each.taskId !== TASK.INVITES),
      ...SWEEP_PULL_REQUESTS,
      ...(invitesAgent === undefined
        ? []
        : [
            {
              agentId: invitesAgent.id,
              taskId: TASK.INVITES,
              pullRequest: { ...INVITES_PULL_REQUEST, changedFiles: 14 },
            },
          ]),
    ],
  };
}

const INVITES_DESCRIPTION = [
  "## Context",
  "",
  "Only an admin can add someone to a workspace, so members wait on an admin to bring a " +
    "teammate in. **Invites** let any member do it, and *expire* after a week.",
  "",
  "## Goal",
  "",
  "- A member invites a teammate by email.",
  "- The teammate joins the workspace by opening the link.",
  "",
  "> A withdrawn or accepted link grants nothing when it is opened again.",
  "",
  "## Approach",
  "",
  "Model an invite as a `memberships` row with `state = pending`, so removal covers invites " +
    "and members alike.",
  "",
  "```ts",
  "export function inviteMember(workspaceId: string, email: string): Promise<Membership>;",
  "```",
  "",
  "| Step | Owner | Where | Done |",
  "| :-- | :-- | :-- | :-: |",
  "| Send the invite | Agent | src/members/invite.ts | yes |",
  "| Accept the link | Agent | src/members/accept.ts | no |",
  "",
  "## Links",
  "",
  "- Task: [@Usage alerts](https://vespin.dev/stage/task/45)",
  "- Pull request: [@#128 Invite a teammate by email](https://github.com/stageinc/vespin/pull/128)",
  "- Follow-up: [@#131 Let an owner resend an invite that expired from the members page, with a fresh link](https://github.com/stageinc/vespin/pull/131)",
  "- File: [@invite.ts](https://github.com/stageinc/vespin/blob/HEAD/src/members/invite.ts)",
  "- Date: [@Nov 16, 2026](mention://date/2026-11-16)",
  "",
  `![Invite flow spec](https://vespin.dev/stage/task/${FIXTURE_IDS.TASK}/files/${DESCRIPTION_PDF})`,
  "",
  "## Checks",
  "",
  "- [x] An invite is sent once per address",
  "- [ ] A withdrawn link grants nothing",
  "",
  `![The invite page](data:image/png;base64,${FIXTURE_PICTURE_PNG})`,
  "",
].join("\n");

function invitesDocument(listed: TaskSummary): Task {
  const { agents: _agents, ...task } = listed;

  return {
    ...task,
    description: { body: INVITES_DESCRIPTION, assumptions: [] },
    blockedBy: [LISTED.ALERTS, LISTED.LANDING],
    blocks: [],
  };
}

function blankDocument(listed: TaskSummary): Task {
  const { agents: _agents, ...task } = listed;

  return { ...task, description: { body: "", assumptions: [] } };
}

function describedDocument(listed: TaskSummary): Task {
  const blank = blankDocument(listed);

  return {
    ...blank,
    description: { ...blank.description, body: SWEEP_BRIEFS.get(listed.id) ?? "" },
  };
}

const INVITES_HISTORY: DescriptionRevisionsAnswer = {
  revisions: [
    {
      seq: 3,
      lastEdit: {
        actor: DESCRIPTION_ACTOR.AGENT,
        label: "Build the invite flow",
        agentId: AGENT.INVITES,
        at: LANDED - HOUR,
        duringCall: false,
      },
      agentId: AGENT.INVITES,
      startedAt: LANDED - 2 * HOUR,
      changes: 4,
    },
    {
      seq: 2,
      lastEdit: {
        actor: DESCRIPTION_ACTOR.DEVELOPER,
        by: { userId: DEAN.userId, name: DEAN.name },
        at: LANDED - DAY,
        duringCall: false,
      },
      startedAt: LANDED - DAY - HOUR,
      changes: 2,
    },
    {
      seq: 1,
      lastEdit: { actor: DESCRIPTION_ACTOR.EARLIER, at: LANDED - 3 * DAY, duringCall: false },
      startedAt: LANDED - 3 * DAY,
      changes: 0,
    },
  ],
};

const INVITES_DRAFT = [
  "## Context",
  "",
  "Only an admin can add someone to a workspace.",
  "",
  "## Open questions",
  "",
  "- Should an invite expire?",
  "",
  "## Goal",
  "",
  "- A member invites a teammate by email.",
  "",
].join("\n");

function invitesVersionBody(seq: number): string {
  const newest = INVITES_HISTORY.revisions[0]?.seq;

  if (seq === newest) return INVITES_DESCRIPTION;

  return seq === 1 ? (INVITES_DRAFT.split("\n\n## Open questions")[0] ?? "") : INVITES_DRAFT;
}

const INVITES_PAGES: readonly PageLine[] = [
  {
    id: FIXTURE_PAGE.id,
    title: FIXTURE_PAGE.title,
    version: FIXTURE_PAGE.version,
    at: LANDED - 2 * HOUR,
    shownBy: { kind: PAGE_SHOWER.AGENT, agentId: AGENT.INVITES },
  },
];

const MANAGER_PAGES: readonly PageLine[] = [
  {
    id: FIXTURE_MANAGER_PAGE.id,
    title: FIXTURE_MANAGER_PAGE.title,
    version: FIXTURE_MANAGER_PAGE.version,
    at: MANAGER_STARTED + 6 * MINUTE,
    shownBy: { kind: PAGE_SHOWER.AGENT, agentId: AGENT.MANAGER },
  },
];

const STAGED_DOCUMENTS = new WeakMap<
  AppStateSnapshot[typeof LIVE_READ.HELD_TASK],
  AppStateSnapshot[typeof LIVE_READ.HELD_TASK]
>();

function stagedDocuments(state: AppStateSnapshot): AppStateSnapshot[typeof LIVE_READ.HELD_TASK] {
  const held = state[LIVE_READ.HELD_TASK];
  const staged = STAGED_DOCUMENTS.get(held);

  if (staged !== undefined) return staged;

  const laid = {
    ...held,
    [TASK.INVITES]: { rows: { task: invitesDocument(ownInvites(INVITES_TASK)) } },
    [TASK.DIGEST]: { rows: { task: blankDocument(DIGEST_TASK) } },
    ...Object.fromEntries(
      SWEEP_TASKS.map((task) => [task.id, { rows: { task: describedDocument(task) } }]),
    ),
  };

  STAGED_DOCUMENTS.set(held, laid);
  STAGED_DOCUMENTS.set(laid, laid);

  return laid;
}

const STAGED_PAGES = new WeakMap<
  AppStateSnapshot[typeof LIVE_READ.PAGES],
  AppStateSnapshot[typeof LIVE_READ.PAGES]
>();

function stagedPages(state: AppStateSnapshot): AppStateSnapshot[typeof LIVE_READ.PAGES] {
  const held = state[LIVE_READ.PAGES];
  const staged = STAGED_PAGES.get(held);

  if (staged !== undefined) return staged;

  const laid = {
    ...held,
    [PAGE_OWNER.TASK]: { ...held[PAGE_OWNER.TASK], [TASK.INVITES]: { rows: INVITES_PAGES } },
    [PAGE_OWNER.AGENT]: { ...held[PAGE_OWNER.AGENT], [AGENT.MANAGER]: { rows: MANAGER_PAGES } },
  };

  STAGED_PAGES.set(held, laid);
  STAGED_PAGES.set(laid, laid);

  return laid;
}

const COMMENT_FILES = {
  PICTURE: "c5169e82-a1d3-4efb-96b3-4d5e6f718293",
  PLAN: "d627af93-b2e4-4f0c-a7c4-5e6f718293a4",
} as const;

const INVITES_THREADS: readonly DescriptionCommentThread[] = [
  {
    id: fixtureId(301),
    scope: DESCRIPTION_COMMENT_SCOPE.WORDS,
    quote: "Invites expire after seven days",
    anchor: { from: 0, to: 31 },
    section: "Goal",
    status: DESCRIPTION_COMMENT_STATUS.OPEN,
    entries: [
      {
        id: fixtureId(302),
        kind: DESCRIPTION_COMMENT_ENTRY.COMMENT,
        writer: { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, by: DEAN },
        words: "Should an owner be able to resend an expired invite from this page?",
        files: [
          {
            attachmentId: COMMENT_FILES.PICTURE,
            name: "expired-invite.png",
            mediaType: AGENT_ATTACHMENT_TYPE.PNG,
          },
          {
            attachmentId: COMMENT_FILES.PLAN,
            name: "resend-flow.pdf",
            mediaType: AGENT_ATTACHMENT_TYPE.PDF,
          },
        ],
        at: LANDED - 3 * HOUR,
      },
      {
        id: fixtureId(303),
        kind: DESCRIPTION_COMMENT_ENTRY.COMMENT,
        writer: { actor: DESCRIPTION_COMMENT_ACTOR.AGENT, agentId: AGENT.INVITES },
        words: "Yes: Resend stands beside each expired invite, and it mints a new link.",
        reactions: [
          { kind: "thumbsup::skin-tone-4", emoji: "👍🏽", by: CHARLES },
          { kind: "tada", emoji: "🎉", by: CHARLES },
          { kind: "tada", emoji: "🎉", by: DEAN },
        ],
        at: LANDED - 2 * HOUR,
      },
    ],
    createdAt: LANDED - 3 * HOUR,
    updatedAt: LANDED - 2 * HOUR,
    revision: 2,
  },
  {
    id: fixtureId(304),
    scope: DESCRIPTION_COMMENT_SCOPE.BLOCK,
    quote: "Send the invite email from the workspace's own domain",
    section: "Goal",
    status: DESCRIPTION_COMMENT_STATUS.RESOLVED,
    entries: [
      {
        id: fixtureId(305),
        kind: DESCRIPTION_COMMENT_ENTRY.COMMENT,
        writer: { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, by: DEAN },
        words: "Done in the email template.",
        at: LANDED - 5 * HOUR,
      },
    ],
    createdAt: LANDED - 5 * HOUR,
    updatedAt: LANDED - 4 * HOUR,
    revision: 3,
  },
];

const EXPIRED_STEP =
  "body > table:nth-of-type(1) > tbody:nth-of-type(1) > tr:nth-of-type(5) > td:nth-of-type(1)";

const PAGE_THREADS: readonly DescriptionCommentThread[] = [
  {
    id: EXPIRED_THREAD,
    scope: DESCRIPTION_COMMENT_SCOPE.WORDS,
    quote: "Expired",
    page: { id: FIXTURE_PAGE.id, version: FIXTURE_PAGE.version, element: EXPIRED_STEP },
    section: "Invite funnel",
    status: DESCRIPTION_COMMENT_STATUS.OPEN,
    entries: [
      {
        id: fixtureId(311),
        kind: DESCRIPTION_COMMENT_ENTRY.COMMENT,
        writer: { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, by: CHARLES },
        words: "Do expired invites count once each, or again after a resend?",
        reactions: [{ kind: "eyes", emoji: "👀", by: DEAN }],
        at: LANDED - HOUR,
      },
    ],
    createdAt: LANDED - HOUR,
    updatedAt: LANDED - HOUR,
    revision: 1,
  },
];

const MANAGER_PAGE_THREADS: readonly DescriptionCommentThread[] = [
  {
    id: fixtureId(330),
    scope: DESCRIPTION_COMMENT_SCOPE.ELEMENT,
    quote: "Rollout window",
    page: {
      id: FIXTURE_MANAGER_PAGE.id,
      version: FIXTURE_MANAGER_PAGE.version,
      element: "body > div:nth-of-type(1) > div:nth-of-type(1)",
    },
    section: "",
    status: DESCRIPTION_COMMENT_STATUS.OPEN,
    entries: [
      {
        id: fixtureId(331),
        kind: DESCRIPTION_COMMENT_ENTRY.COMMENT,
        writer: { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, by: CHARLES },
        words: "Can the rollout say which pull request lands first?",
        at: LANDED - HOUR,
      },
    ],
    createdAt: LANDED - HOUR,
    updatedAt: LANDED - HOUR,
    revision: 1,
  },
];

const MEDIA_THREADS: readonly DescriptionCommentThread[] = [
  {
    id: DIALOG_THREAD,
    scope: DESCRIPTION_COMMENT_SCOPE.MEDIA,
    quote: DIALOG_PICTURE_NAME,
    media: {
      id: FIXTURE_DIALOG_PICTURE_ID,
      region: { x: 0.18, y: 0.22, width: 0.42, height: 0.3 },
    },
    section: "",
    status: DESCRIPTION_COMMENT_STATUS.OPEN,
    entries: [
      {
        id: fixtureId(321),
        kind: DESCRIPTION_COMMENT_ENTRY.COMMENT,
        writer: { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, by: CHARLES },
        words: "Should the email field say who already has an invite, and since when?",
        reactions: [{ kind: "thumbsup::skin-tone-4", emoji: "👍🏽", by: DEAN }],
        at: LANDED - HOUR,
        editedAt: LANDED - HOUR / 2,
      },
    ],
    createdAt: LANDED - HOUR,
    updatedAt: LANDED - HOUR,
    revision: 1,
  },
];

function mediaThreadsNow(): readonly DescriptionCommentThread[] {
  return [
    ...MEDIA_THREADS.map((thread) => RUN_THREADS.get(thread.id) ?? thread),
    ...[...RUN_THREADS.values()].filter(
      (thread) =>
        thread.media !== undefined && !MEDIA_THREADS.some((each) => each.id === thread.id),
    ),
  ];
}

const RUN_THREADS = new Map<string, DescriptionCommentThread>();

let runThreadWrites = 0;

let nextReplyId = 1000;

const sharedPorts = new Map<string, { readonly port: number; readonly url: string }>();

function fixtureShareLink(port: number): string {
  return `https://sb-fixture-${port}.vercel.run`;
}

function keepRunThread(thread: DescriptionCommentThread): DescriptionCommentThread {
  RUN_THREADS.set(thread.id, thread);
  runThreadWrites += 1;

  return thread;
}

function keepChanged(thread: DescriptionCommentThread): DescriptionCommentThread {
  return keepRunThread({ ...thread, revision: thread.revision + 1, updatedAt: Date.now() });
}

const STAGED_COMMENTS = new WeakMap<
  AppStateSnapshot[typeof LIVE_READ.DESCRIPTION_COMMENTS],
  {
    readonly writes: number;
    readonly laid: AppStateSnapshot[typeof LIVE_READ.DESCRIPTION_COMMENTS];
  }
>();

function stagedComments(
  state: AppStateSnapshot,
): AppStateSnapshot[typeof LIVE_READ.DESCRIPTION_COMMENTS] {
  const held = state[LIVE_READ.DESCRIPTION_COMMENTS];
  const staged = STAGED_COMMENTS.get(held);

  if (staged?.writes === runThreadWrites) return staged.laid;

  const laidOver = (
    staged: readonly DescriptionCommentThread[],
    pageId: string | undefined,
    drawn: readonly DescriptionCommentThread[] | undefined,
  ) => [
    ...staged.map((thread) => RUN_THREADS.get(thread.id) ?? thread),
    ...[...RUN_THREADS.values()].filter(
      (thread) =>
        thread.media === undefined &&
        thread.page?.id === pageId &&
        !staged.some((each) => each.id === thread.id),
    ),
    ...(drawn ?? []).filter(
      (thread) => !RUN_THREADS.has(thread.id) && !staged.some((each) => each.id === thread.id),
    ),
  ];

  const mediaById = { ...held[COMMENT_SUBJECT.MEDIA] };

  for (const thread of mediaThreadsNow()) {
    const mediaId = thread.media?.id;

    if (mediaId === undefined) continue;
    const existing = mediaById[mediaId]?.rows ?? [];

    mediaById[mediaId] = {
      rows: [...existing.filter((each) => each.id !== thread.id), thread],
    };
  }

  const laid = {
    ...held,
    [COMMENT_SUBJECT.DESCRIPTION]: {
      ...held[COMMENT_SUBJECT.DESCRIPTION],
      [TASK.INVITES]: {
        rows: laidOver(
          INVITES_THREADS,
          undefined,
          held[COMMENT_SUBJECT.DESCRIPTION][TASK.INVITES]?.rows,
        ),
      },
    },
    [COMMENT_SUBJECT.PAGE]: {
      ...held[COMMENT_SUBJECT.PAGE],
      [FIXTURE_PAGE.id]: {
        rows: laidOver(
          PAGE_THREADS,
          FIXTURE_PAGE.id,
          held[COMMENT_SUBJECT.PAGE][FIXTURE_PAGE.id]?.rows,
        ),
      },
      [FIXTURE_MANAGER_PAGE.id]: {
        rows: laidOver(
          MANAGER_PAGE_THREADS,
          FIXTURE_MANAGER_PAGE.id,
          held[COMMENT_SUBJECT.PAGE][FIXTURE_MANAGER_PAGE.id]?.rows,
        ),
      },
    },
    [COMMENT_SUBJECT.MEDIA]: mediaById,
  };

  const entry = { writes: runThreadWrites, laid };
  STAGED_COMMENTS.set(held, entry);
  STAGED_COMMENTS.set(laid, entry);

  return laid;
}

export function inboxReader(profile: string): string | undefined {
  return STAGED_PROFILES.has(profile) ? DEAN.userId : undefined;
}

const STAGED_INBOX = new WeakMap<AppStateSnapshot["inbox"], AppStateSnapshot["inbox"]>();

function stagedInbox(inbox: AppStateSnapshot["inbox"]): AppStateSnapshot["inbox"] {
  const held = STAGED_INBOX.get(inbox);

  if (held !== undefined) return held;
  const staged = { ...inbox, waiting: WAITING, tasks: HOLDINGS };
  STAGED_INBOX.set(inbox, staged);

  return staged;
}

function noneHeldIn(workspaceIds: readonly string[]): AppHeldById<readonly never[]> {
  return Object.fromEntries(workspaceIds.map((id) => [id, { rows: [] }]));
}

const INVITES_TRANSCRIPT = withQueued(
  fixtureAgentTranscript(INVITES_STARTED, DEAN, {
    id: AGENT.INVITES,
    title: "Build teammate invitations",
    model: MODEL,
  }),
);

const ROUNDING_TRANSCRIPT = fixtureLongTranscript(LANDED - 5 * DAY, DEAN, "Fix ledger rounding");

const DIGEST_TRANSCRIPT = fixtureDigestTranscript(DIGEST_STARTED, DEAN, "Send the weekly digest");
const DESCRIPTION_TRANSCRIPT = fixtureDescriptionTranscript(LANDED - DESCRIPTION_AGENT_AGO, DEAN);

const STEERED_TRANSCRIPT = fixtureSteeredTranscript(LANDED - STEERED_AGENT_AGO, DEAN);

const NOTICES_TRANSCRIPT = fixtureNoticesTranscript(LANDED - NOTICES_AGENT_AGO, DEAN);

const USAGE_LIMIT_TRANSCRIPT = fixtureUsageLimitTranscript(
  LANDED - USAGE_LIMIT_AGENT_AGO,
  LANDED,
  DEAN,
);

const THINKING_TRANSCRIPT = fixtureThinkingTranscript(LANDED - THINKING_AGENT_AGO, DEAN);

const TODOS_TRANSCRIPT = fixtureTodosTranscript(LANDED - TODOS_AGENT_AGO, DEAN);

const ORCHESTRATOR_TRANSCRIPT = fixtureOrchestratorTranscript(LANDED - ORCHESTRATOR_AGO, DEAN);

const ALERTS_TRANSCRIPT = fixtureAlertsTranscript(LANDED - 2 * HOUR, DEAN);

const ENDED_TRANSCRIPTS = new Map(
  FIXTURE_ENDED_AGENT_IDS.map((agentId) => [
    agentId,
    fixtureEndedTranscript(agentId, LANDED - ENDED_AGENTS_AGO, DEAN),
  ]),
);

const MANAGER_TRANSCRIPT = fixtureManagerTranscript(MANAGER_STARTED, DEAN, "Release manager");

const WORKING_MANAGER_TRANSCRIPT: AppTranscript = {
  ...MANAGER_TRANSCRIPT,
  messages: [
    ...MANAGER_TRANSCRIPT.messages,
    {
      id: WORKING_MANAGER_TURN_ID,
      role: MESSAGE_ROLE.ASSISTANT,
      parts: [
        { type: "step-start" },
        ran("fixture-manager-working-run", "gh pr checks 128", "build  pass\ntest  pending"),
      ],
      startedAt: WORKING_MANAGER_STARTED,
    },
  ],
  cursor: `${String(MANAGER_TRANSCRIPT.messages.length + 1)}:0`,
  word: {
    status: AGENT_STATUS.RUNNING,
    runStartedAt: WORKING_MANAGER_STARTED,
    title: "Release manager",
    caughtUp: true,
  },
};

const RELEASE_TRANSCRIPTS: ReadonlyMap<string, AppTranscript> = new Map(
  RELEASE_WORK.map(({ work, agentId, agoMs }) => {
    const pullRequest = SWEEP_PULL_REQUESTS.find((each) => each.agentId === agentId)?.pullRequest;

    return [
      agentId,
      fixtureReleaseTranscript(work, {
        startedAt: LANDED - agoMs,
        reader: DEAN,
        ...(pullRequest === undefined ? undefined : { pullRequest }),
      }),
    ];
  }),
);

const LONG_MANAGER_STARTED = LANDED - DAY - 12 * HOUR;

const LONG_MANAGER_TRANSCRIPT = fixtureLongManagerTranscript(
  LONG_MANAGER_STARTED,
  DEAN,
  "Release manager",
);

const LONG_MANAGER_CHAT = fixtureLongManagerChat(LONG_MANAGER_STARTED, DEAN, "Release manager");

const HELD_MANAGER_CHAT = fixtureHeldManagerChat(LONG_MANAGER_STARTED, DEAN, "Release manager");

const APART_MANAGER = fixtureApartManagerThread(LONG_MANAGER_CHAT, DEAN);

const LONG_MANAGER_PROFILES: ReadonlySet<string> = new Set<string>([
  RUN_PROFILE.INBOX_MANAGER_LONG,
  RUN_PROFILE.INBOX_MANAGER_HELD,
  RUN_PROFILE.INBOX_MANAGER_APART,
]);

const LIMITED_MANAGER_TRANSCRIPT = fixtureLimitedManagerTranscript(LANDED, DEAN);

const LIMITED_MANAGER_CHAT = fixtureLimitedManagerChat(LANDED, DEAN);

const FALLBACKS_AGENT_AGO = 7 * DAY;

const FALLBACKS_AGENT = fixtureFallbacksAgent(
  agentOn(AGENT.ROUNDING, TASK.ROUNDING, "", AGENT_STATUS.COMPLETED, FALLBACKS_AGENT_AGO),
);

const FALLBACKS_TRANSCRIPT = fixtureFallbacksTranscript(LANDED - FALLBACKS_AGENT_AGO, DEAN);

const WORKER_AGENT_TRANSCRIPT = fixtureWorkerTranscript(LANDED - WORKER_AGENT_AGO, DEAN);
const DONE_WORKER_TRANSCRIPT = fixtureDoneWorkerTranscript(LANDED - WORKER_AGENT_AGO);

const MANAGER_TURN = "fixture-manager-turn";

function chiefIntroMessage(seq: number, id: string, text: string, at = LANDED - 4 * DAY) {
  return {
    id,
    clientKey: `fixture-chief-of-staff-chat-${id}`,
    seq,
    authorKind: MANAGER_CHAT_AUTHOR.AGENT,
    authorUserId: null,
    authorName: "Chief of Staff",
    text,
    attachments: [],
    threadRoot: null,
    broadcast: false,
    turnId: CHIEF_OF_STAFF_INTRO_TURN,
    lineId: null,
    createdAt: at + MINUTE + seq * 1_000,
    editedAt: null,
  };
}

const CHIEF_OF_STAFF_CHAT: AppManagerChat = {
  messages: [
    chiefIntroMessage(
      3,
      "e4a1c27f",
      "How should I get started? I can look through stageinc/vespin and stageinc/ledger and suggest a few Managers for your team, hand some work to a Manager, or check in on what's in flight.",
    ),
    chiefIntroMessage(
      2,
      "e4a1c27e",
      "I'll be in charge of setting up the team's Managers, handing work to them, and checking in on how things are going.",
    ),
    chiefIntroMessage(1, "e4a1c27d", "Hi, I'm your Chief of Staff."),
  ],
};

const UNTOUCHED_MANAGER_CHAT: AppManagerChat = { messages: [] };

const DOCS_MANAGER_NAME = "Docs manager";

const DOCS_PLAN_MESSAGE = "d0c5a1b2";

function docsMessage(
  seq: number,
  id: string,
  by: typeof DEAN | undefined,
  text: string,
): ManagerChatLiveMessage {
  return {
    id,
    clientKey: `fixture-docs-manager-chat-${id}`,
    seq,
    authorKind: by === undefined ? MANAGER_CHAT_AUTHOR.AGENT : MANAGER_CHAT_AUTHOR.PERSON,
    authorUserId: by?.userId ?? null,
    authorName: by?.name ?? DOCS_MANAGER_NAME,
    text,
    attachments: [],
    threadRoot: null,
    broadcast: false,
    turnId: null,
    lineId: null,
    createdAt: LANDED - DAY + seq * 10 * MINUTE,
    editedAt: null,
  };
}

const DOCS_MANAGER_CHAT: AppManagerChat = {
  messages: [
    docsMessage(
      3,
      "d0c5a1b4",
      DEAN,
      `Go with this plan:\n${forwardedMessageLine(
        { agentId: AGENT.DOCS_MANAGER, messageId: DOCS_PLAN_MESSAGE },
        FIXTURE_WORKSPACE_SLUG,
      )}`,
    ),
    docsMessage(
      2,
      "d0c5a1b3",
      DEAN,
      `The release waits on two things, so hold the invites page.\n${forwardedMessageLine(
        { agentId: AGENT.MANAGER, messageId: MANAGER_ASK_ROOT },
        FIXTURE_WORKSPACE_SLUG,
      )}`,
    ),
    docsMessage(
      1,
      DOCS_PLAN_MESSAGE,
      undefined,
      [
        "The onboarding guide needs **three** changes:",
        "- Replace the invite screenshots, which show the old dialog with no email check.",
        "- Add a section on pending invites, with who sent each one and when it expires.",
        "- Move the billing steps to their own page, since most new members never see them.",
        "I can open one pull request for each, starting with the screenshots.",
      ].join("\n\n"),
    ),
  ],
};

const MANAGER_LATER_TURN = "fixture-manager-turn-later";

const MANAGER_CHAT: AppManagerChat = {
  messages: [
    {
      id: MANAGER_ASKED.SWEEP,
      clientKey: "fixture-manager-chat-6c9d4fb7",
      seq: 13,
      authorKind: MANAGER_CHAT_AUTHOR.PERSON,
      authorUserId: DEAN.userId,
      authorName: DEAN.name,
      text: "Clear the release backlog: docs trims, the Terminal timeout, the flaky tests and the webhook work. Ask me anything you need decided.",
      attachments: [],
      threadRoot: null,
      broadcast: false,
      turnId: MANAGER_LATER_TURN,
      lineId: null,
      createdAt: MANAGER_STARTED + 23 * MINUTE,
      editedAt: null,
    },
    {
      id: MANAGER_ASKED.FLAKE,
      clientKey: "fixture-manager-chat-5b8c3ea6",
      seq: 12,
      authorKind: MANAGER_CHAT_AUTHOR.PERSON,
      authorUserId: DEAN.userId,
      authorName: DEAN.name,
      text: "And have an agent find out why the rounding test flakes.",
      attachments: [],
      threadRoot: null,
      broadcast: false,
      turnId: MANAGER_LATER_TURN,
      lineId: null,
      createdAt: MANAGER_STARTED + 22 * MINUTE,
      editedAt: null,
    },
    {
      id: MANAGER_ASKED.DOCS,
      clientKey: "fixture-manager-chat-4a7b2d95",
      seq: 11,
      authorKind: MANAGER_CHAT_AUTHOR.PERSON,
      authorUserId: DEAN.userId,
      authorName: DEAN.name,
      text: "Set up a Manager to look after the docs site.",
      attachments: [],
      threadRoot: null,
      broadcast: false,
      turnId: MANAGER_LATER_TURN,
      lineId: null,
      createdAt: MANAGER_STARTED + 21 * MINUTE,
      editedAt: null,
    },
    {
      id: MANAGER_ASKED.DIGEST,
      clientKey: "fixture-manager-chat-3f6a1c84",
      seq: 10,
      authorKind: MANAGER_CHAT_AUTHOR.PERSON,
      authorUserId: DEAN.userId,
      authorName: DEAN.name,
      text: "Next, someone should write the weekly digest email.",
      attachments: [],
      threadRoot: null,
      broadcast: false,
      turnId: MANAGER_LATER_TURN,
      lineId: null,
      createdAt: MANAGER_STARTED + 20 * MINUTE,
      editedAt: null,
    },
    {
      id: "b6d3f9e2",
      clientKey: "fixture-manager-chat-b6d3f9e2",
      seq: 9,
      authorKind: MANAGER_CHAT_AUTHOR.AGENT,
      authorUserId: null,
      authorName: "Release manager",
      text: mediaCommentReplyText({
        href: linkOf(
          {
            kind: LINK_DESTINATION.COMMENT,
            agentId: AGENT.MANAGER,
            mediaId: FIXTURE_DIALOG_PICTURE_ID,
            threadId: DIALOG_THREAD,
          },
          FIXTURE_WORKSPACE_SLUG,
        ),
        quote: DIALOG_PICTURE_NAME,
        words: "Yes: the email field now says who already has an invite, and since when.",
      }),
      attachments: [],
      threadRoot: null,
      broadcast: false,
      turnId: MANAGER_TURN,
      lineId: null,
      createdAt: MANAGER_STARTED + 9 * MINUTE,
      editedAt: null,
    },
    {
      id: "f2b8d415",
      clientKey: "fixture-manager-chat-f2b8d415",
      seq: 8,
      authorKind: MANAGER_CHAT_AUTHOR.PERSON,
      authorUserId: DEAN.userId,
      authorName: DEAN.name,
      text: "Merge it, the dialog looks right.",
      attachments: [],
      threadRoot: MANAGER_THREAD_ROOT,
      broadcast: false,
      turnId: null,
      lineId: null,
      inboxMessageId: fixtureId(621),
      answers: { ask: fixtureId(620), reply: INBOX_REPLY.CHOSE, choices: ["Merge now"] },
      createdAt: MANAGER_STARTED + 8 * MINUTE,
      editedAt: null,
      reactions: [
        {
          kind: MANAGER_CHAT_REACTION.THUMBS_UP,
          count: 1,
          reacted: false,
          by: ["Release manager"],
          byUserIds: [""],
        },
      ],
    },
    {
      id: "e0a7c3d9",
      clientKey: "fixture-manager-chat-e0a7c3d9",
      seq: 7,
      authorKind: MANAGER_CHAT_AUTHOR.AGENT,
      authorUserId: null,
      authorName: "Release manager",
      text: mentionMarkdownLink(
        FIXTURE_PAGE.title,
        linkOf(
          { kind: LINK_DESTINATION.PAGE, taskId: TASK.INVITES, pageId: FIXTURE_PAGE.id },
          FIXTURE_WORKSPACE_SLUG,
        ),
      ),
      attachments: [],
      threadRoot: null,
      broadcast: false,
      turnId: MANAGER_TURN,
      lineId: null,
      createdAt: MANAGER_STARTED + 7 * MINUTE,
      editedAt: null,
    },
    {
      id: "d4f8b2a6",
      clientKey: "fixture-manager-chat-d4f8b2a6",
      seq: 6,
      authorKind: MANAGER_CHAT_AUTHOR.AGENT,
      authorUserId: null,
      authorName: "Release manager",
      text: mentionMarkdownLink(
        FIXTURE_MANAGER_PAGE.title,
        linkOf(
          { kind: LINK_DESTINATION.PAGE, agentId: AGENT.MANAGER, pageId: FIXTURE_MANAGER_PAGE.id },
          FIXTURE_WORKSPACE_SLUG,
        ),
      ),
      attachments: [],
      threadRoot: null,
      broadcast: false,
      turnId: MANAGER_TURN,
      lineId: null,
      createdAt: MANAGER_STARTED + 6 * MINUTE,
      editedAt: null,
    },
    {
      id: "c81f0b37",
      clientKey: "fixture-manager-chat-c81f0b37",
      seq: 5,
      authorKind: MANAGER_CHAT_AUTHOR.AGENT,
      authorUserId: null,
      authorName: "Release manager",
      text: "Merge #128 now, or wait for the audit log line? Its checks pass, and it waits on your review.",
      attachments: [
        {
          id: FIXTURE_DIALOG_PICTURE_ID,
          mediaType: AGENT_ATTACHMENT_TYPE.PNG,
          caption: "The invite dialog",
          width: 320,
          height: 180,
        },
      ],
      threadRoot: MANAGER_THREAD_ROOT,
      broadcast: false,
      turnId: MANAGER_TURN,
      lineId: null,
      createdAt: MANAGER_STARTED + 5 * MINUTE,
      editedAt: null,
      reactions: [{ kind: MANAGER_CHAT_REACTION.THUMBS_UP, count: 1, reacted: true }],
    },
    {
      id: "5d9e2a70",
      clientKey: "fixture-manager-chat-5d9e2a70",
      seq: 4,
      authorKind: MANAGER_CHAT_AUTHOR.PERSON,
      authorUserId: DEAN.userId,
      authorName: DEAN.name,
      text: "Which pull request is it?",
      attachments: [],
      threadRoot: MANAGER_THREAD_ROOT,
      broadcast: false,
      turnId: null,
      lineId: null,
      createdAt: MANAGER_STARTED + 4 * MINUTE,
      editedAt: null,
    },
    {
      id: MANAGER_ASK_ROOT,
      clientKey: "fixture-manager-chat-a3c9e1f4",
      seq: 3,
      authorKind: MANAGER_CHAT_AUTHOR.AGENT,
      authorUserId: null,
      authorName: "Release manager",
      text: "Left before it ships: a Resend button on pending invites, and the audit log line. I'll tell you once both land.",
      attachments: [
        {
          id: FIXTURE_DIALOG_PICTURE_ID,
          mediaType: AGENT_ATTACHMENT_TYPE.PNG,
          caption: "The invite dialog",
          width: 320,
          height: 180,
        },
      ],
      threadRoot: null,
      broadcast: false,
      turnId: MANAGER_TURN,
      lineId: null,
      createdAt: MANAGER_STARTED + 3 * MINUTE,
      editedAt: null,
    },
    {
      id: MANAGER_THREAD_ROOT,
      clientKey: "fixture-manager-chat-7b2d40e8",
      seq: 2,
      authorKind: MANAGER_CHAT_AUTHOR.AGENT,
      authorUserId: null,
      authorName: "Release manager",
      text: "On it. The invitations agent has its pull request open and its tests pass.",
      attachments: [],
      threadRoot: null,
      broadcast: false,
      turnId: MANAGER_TURN,
      lineId: null,
      createdAt: MANAGER_STARTED + 2 * MINUTE,
      editedAt: null,
      reactions: [
        {
          kind: MANAGER_CHAT_REACTION.THUMBS_UP,
          count: 3,
          reacted: true,
          by: [CHARLES.name, "Release manager"],
          byUserIds: [CHARLES.userId, ""],
        },
        {
          kind: "tada",
          count: 1,
          reacted: false,
          emoji: "🎉",
          by: ["Release manager"],
          byUserIds: [""],
        },
        {
          kind: "eyes",
          count: 1,
          reacted: false,
          emoji: "👀",
          by: [CHARLES.name],
          byUserIds: [CHARLES.userId],
        },
      ],
    },
    {
      id: MANAGER_ASKED.INVITES,
      clientKey: "fixture-manager-chat-e0f5a612",
      seq: 1,
      authorKind: MANAGER_CHAT_AUTHOR.PERSON,
      authorUserId: DEAN.userId,
      authorName: DEAN.name,
      text: "Get the invitations work ready to ship this week, and tell me what's left.",
      attachments: [],
      threadRoot: null,
      broadcast: false,
      turnId: MANAGER_TURN,
      lineId: "fixture-manager-ask",
      createdAt: MANAGER_STARTED,
      editedAt: MANAGER_STARTED + MINUTE,
      reactions: [
        {
          kind: MANAGER_CHAT_REACTION.THUMBS_UP,
          count: 1,
          reacted: false,
          by: ["Release manager"],
          byUserIds: [""],
        },
      ],
    },
    {
      id: "9a41c6d2",
      clientKey: "fixture-manager-chat-9a41c6d2",
      seq: 0,
      authorKind: MANAGER_CHAT_AUTHOR.PERSON,
      authorUserId: DEAN.userId,
      authorName: DEAN.name,
      text: "",
      attachments: [
        {
          name: "invite-preview.png",
          mediaType: AGENT_ATTACHMENT_TYPE.PNG,
          url: `data:image/png;base64,${FIXTURE_PICTURE_PNG}`,
        },
      ],
      threadRoot: null,
      broadcast: false,
      turnId: null,
      lineId: null,
      createdAt: MANAGER_STARTED,
      editedAt: null,
    },
  ],
};

const TOP_RELEASE_MANAGER = fixtureTopReleaseManager(
  MANAGER_CHAT,
  { answered: MANAGER_THREAD_ROOT, asked: ["c81f0b37"], long: MANAGER_ASK_ROOT },
  { reader: DEAN, teammate: CHARLES },
);

const TOP_CHIEF_OF_STAFF_CHAT = fixtureTopChiefOfStaff(
  LANDED - 4 * DAY,
  CHIEF_OF_STAFF_INTRO_TURN,
  CHARLES,
);

const FIXTURE_SENT_INSTRUCTIONS = [
  `You are Release manager, a Manager in ${PRODUCT_NAME} for Dean Stratakos.`,
  "Hand each piece of work to a coding agent, follow it through review, and tell Dean in this chat what is left.",
].join("\n\n");

const FIXTURE_PICTURE_BYTES =
  (FIXTURE_PICTURE_PNG.length * 3) / 4 - (FIXTURE_PICTURE_PNG.match(/=+$/u)?.[0].length ?? 0);

function fixtureSentBlocks(message: ManagerChatLiveMessage): readonly SentBlock[] {
  const pictures = message.attachments.flatMap((file, at): SentBlock[] => {
    const name = file.name ?? `picture-${at + 1}.png`;

    return [
      {
        type: SENT_BLOCK.IMAGE,
        mediaType: file.mediaType,
        byteCount: FIXTURE_PICTURE_BYTES,
        width: 320,
        height: 180,
        pictureId: FIXTURE_DIALOG_PICTURE_ID,
      },
      { type: SENT_BLOCK.TEXT, text: `Image ${name} is attachment ${FIXTURE_DIALOG_PICTURE_ID}` },
    ];
  });

  const head = [
    '<turn now="2026-12-14T10:02:00-05:00" tz="America/New_York">',
    `  <event kind="member" from="${message.id}" sender="${message.authorName}">`,
    "    <message>",
  ].join("\n");

  const tail = "</message>\n  </event>\n</turn>";

  if (pictures.length === 0) {
    return [{ type: SENT_BLOCK.TEXT, text: `${head}${message.text}${tail}` }];
  }

  return [
    { type: SENT_BLOCK.TEXT, text: head },
    ...(message.text === "" ? [] : [{ type: SENT_BLOCK.TEXT, text: message.text }]),
    ...pictures,
    { type: SENT_BLOCK.TEXT, text: tail },
  ];
}

function fixtureSentTurn(messageId: string): SentTurnAnswer {
  const message = MANAGER_CHAT.messages.find((each) => each.id === messageId);

  if (message === undefined || message.authorKind !== MANAGER_CHAT_AUTHOR.PERSON) {
    return { unsent: true };
  }

  return {
    turn: {
      source: SENT_TURN_SOURCE.TRANSCRIPT,
      harness: SENT_TURN_HARNESS.CLAUDE_CODE,
      blocks: fixtureSentBlocks(message),
      instructions: FIXTURE_SENT_INSTRUCTIONS,
    },
  };
}

function fixtureAsk(message: InboxMessage | undefined) {
  return message?.ask === undefined ? undefined : { ask: Struct.omit(message.ask, ["status"]) };
}

function fixtureChatSend(
  text: string,
  thread: string | null | undefined,
  asked: InboxItem | undefined,
): ChatCreatingCallAnswerView {
  const ask = fixtureAsk(asked?.thread?.find((message) => message.ask !== undefined));

  return {
    call: {
      tool: AGENT_TOOL.SEND_TO_USER,
      input: {
        text,
        thread: thread ?? "new",
        intent: ask === undefined ? MANAGER_CHAT_INTENT.ANSWER : MANAGER_CHAT_INTENT.ASK,
        to: mentionMarkdownLink(
          DEAN.name,
          linkOf({ kind: LINK_DESTINATION.PERSON, userId: DEAN.userId }, FIXTURE_WORKSPACE_SLUG),
        ),
        ...(ask === undefined ? undefined : { title: asked?.title ?? "", ...ask }),
        fromMessage: MANAGER_ASKED.INVITES,
      },
    },
  };
}

function fixtureCreatingCall(agentId: string, messageId: string): ChatCreatingCallAnswerView {
  const items = [...INBOXES.values(), ...Object.values(AGENT_INBOXES)].flat();
  const said = MANAGER_CHAT.messages.find((each) => each.id === messageId);

  if (said?.authorKind === MANAGER_CHAT_AUTHOR.AGENT) {
    return fixtureChatSend(
      wordsWithPictures(said.text, markedPictures(said.attachments)).markdown,
      said.threadRoot,
      items.find((item) => item.key === messageId),
    );
  }

  const item = items.find(
    (each) => each.agentId === agentId && each.thread?.some(({ id }) => id === messageId),
  );

  const message = item?.thread?.find(({ id }) => id === messageId);

  if (item === undefined || message?.author !== INBOX_MESSAGE_AUTHOR.AGENT) {
    return { uncalled: true };
  }

  if (item.chatThread !== undefined) {
    return fixtureChatSend(
      message.text,
      item.chatThread === item.key ? undefined : item.chatThread,
      item,
    );
  }

  return {
    call: {
      tool: AGENT_TOOL.POST_THREAD,
      input: { key: item.key, title: item.title, body: message.text, ...fixtureAsk(message) },
    },
  };
}

function managerThreadMessage(id: string): ManagerThreadMessage {
  const message = MANAGER_CHAT.messages.find((each) => each.id === id);

  if (message === undefined) throw new Error(`The release Manager's chat holds no message ${id}.`);

  return { ...message, agentId: AGENT.MANAGER };
}

const MANAGER_THREADS: ManagerThreadsPageView = {
  threads: [
    {
      agentId: AGENT.MANAGER,
      rootId: MANAGER_THREAD_ROOT,
      rootSeq: 2,
      latestSeq: 5,
      replyCount: 2,
      managerTitle: MANAGER.title ?? null,
      managerFace: MANAGER.face ?? null,
      lastActivityAt: MANAGER_STARTED + 5 * MINUTE,
      unread: true,
      readThrough: MANAGER_STARTED + 4 * MINUTE,
      markedUnread: false,
      remindAt: null,
      remindThrough: null,
      root: managerThreadMessage(MANAGER_THREAD_ROOT),
      replies: [managerThreadMessage("5d9e2a70"), managerThreadMessage("c81f0b37")],
      askedEarlier: [],
    },
  ],
};

interface DigestSaid {
  readonly id: string;
  readonly by?: typeof DEAN;
  readonly ago: number;
  readonly text: string;
  readonly settlesAsk?: boolean;
}

function digestMessage(
  { id, by, ago, text, settlesAsk }: DigestSaid,
  root: string,
  seq: number,
): ManagerThreadMessage {
  return {
    agentId: AGENT.MANAGER,
    id,
    clientKey: `fixture-manager-chat-${id}`,
    seq,
    authorKind: by === undefined ? MANAGER_CHAT_AUTHOR.AGENT : MANAGER_CHAT_AUTHOR.PERSON,
    authorUserId: by?.userId ?? null,
    authorName: by?.name ?? "Release manager",
    text,
    attachments: [],
    threadRoot: id === root ? null : root,
    broadcast: false,
    turnId: null,
    lineId: null,
    ...(settlesAsk === undefined ? undefined : { settlesAsk }),
    createdAt: LANDED - ago,
    editedAt: null,
  };
}

const DIGEST_REVIEWS_MESSAGES: readonly ManagerThreadMessage[] = [
  {
    id: DIGEST_REVIEWS.ROOT,
    by: DEAN,
    ago: DIGEST_REVIEWS_AGO.ROOT,
    text: "Send me the digest's pull requests as they come ready.",
  },
  {
    id: DIGEST_REVIEWS.REPLACED,
    ago: DIGEST_REVIEWS_AGO.REPLACED,
    text: DIGEST_REVIEWS_WORDS.REPLACED,
  },
  { id: DIGEST_REVIEWS.ASK, ago: DIGEST_REVIEWS_AGO.ASK, text: DIGEST_REVIEWS_WORDS.ASK },
].map((said, index) => digestMessage(said, DIGEST_REVIEWS.ROOT, 190 + index));

const DIGEST_SENDER_MESSAGES: readonly ManagerThreadMessage[] = [
  { by: DEAN, ago: 10 * HOUR, text: "Before the digest goes out, sort out who it comes from." },
  { ago: 9.5 * HOUR, text: "Looking at what the provider allows for a new sender." },
  { ago: 9 * HOUR, text: "A new address needs its own DNS records. The one we have does not." },
  { by: DEAN, ago: 8 * HOUR, text: "Set both up, then we can pick." },
  { ago: 7 * HOUR, text: "The records for the new address are in. They take an hour to settle." },
  {
    by: DEAN,
    ago: 5.5 * HOUR,
    text: "Do both addresses reach the inbox, or does one land in spam?",
    settlesAsk: true,
  },
  { ago: 5 * HOUR, text: "A test digest from each address reached the inbox, not spam." },
  {
    ago: 4 * HOUR,
    text: "Both addresses pass the mail provider's checks. Which one should send the digest?",
  },
].map((said, index, { length }) => {
  const id =
    index === 0 ? DIGEST_SENDER.ROOT : index === length - 1 ? DIGEST_SENDER.ASK : `5f1c8a3${index}`;

  return digestMessage({ ...said, id }, DIGEST_SENDER.ROOT, 200 + index);
});

function digestThreadsRead(): StagedThreads {
  return Object.fromEntries(
    [DIGEST_SENDER_MESSAGES, DIGEST_REVIEWS_MESSAGES].flatMap(([root, ...replies]) =>
      root === undefined
        ? []
        : [[root.id, { rows: { root, messages: replies.toReversed() } }] as const],
    ),
  );
}

function digestSenderThread(): ManagerThreadView {
  const [root, ...held] = DIGEST_SENDER_MESSAGES;
  const replies = held.filter((message) => message.settlesAsk !== true);
  const [staged] = MANAGER_THREADS.threads;

  if (root === undefined || staged === undefined) throw new Error("No thread is staged.");

  return {
    ...staged,
    rootId: root.id,
    rootSeq: root.seq,
    latestSeq: root.seq + held.length,
    replyCount: replies.length,
    lastActivityAt: LANDED - 4 * HOUR,
    unread: true,
    readThrough: LANDED - 6 * HOUR,
    root,
    replies: replies.slice(-3),
    askedEarlier: [],
  };
}

const LARGE_MANAGER_THREADS = 50;

function largeManagerThread(n: number): ManagerThreadView {
  const [staged] = MANAGER_THREADS.threads;

  if (staged === undefined) throw new Error("The release Manager holds no staged thread.");
  const rootId = `bulk-root-${n}`;
  const back = (n + 1) * DAY;
  const at = (message: ManagerThreadMessage) => message.createdAt - back;

  return {
    ...staged,
    rootId,
    rootSeq: 1000 + n * 10,
    latestSeq: 1000 + n * 10 + 2,
    lastActivityAt: staged.lastActivityAt - back,
    unread: n % 4 === 0,
    readThrough: n % 4 === 0 ? (staged.readThrough ?? 0) - back : null,
    root: { ...staged.root, id: rootId, createdAt: at(staged.root) },
    replies: staged.replies.map((reply, index) => ({
      ...reply,
      id: `${rootId}-reply-${index}`,
      threadRoot: rootId,
      createdAt: at(reply),
    })),
  };
}

const LARGE_MANAGER_THREADS_PAGE: ManagerThreadsPageView = {
  threads: [
    ...MANAGER_THREADS.threads,
    ...Array.from({ length: LARGE_MANAGER_THREADS }, (_, n) => largeManagerThread(n)),
  ],
};

function itemHoldingMessage(messageId: string): InboxItem | undefined {
  return [...INBOXES.values(), ...Object.values(ASKS_AGENT_INBOXES)]
    .flat()
    .find((each) => each.thread?.some((message) => message.id === messageId));
}

function stagedLaterSubject(subject: LaterSubject): LaterLiveRow["subject"] {
  if (!("chatId" in subject)) {
    const held = stagedItem(subject.itemId);

    const message = held?.thread?.find((each) => each.id === subject.messageId);
    const twin = MANAGER_CHAT.messages.find((each) => each.inboxMessageId === subject.messageId);

    return {
      kind: LATER_SUBJECT.MESSAGE,
      messageId: subject.messageId,
      agentId: twin === undefined ? (held?.agentId ?? null) : AGENT.MANAGER,
      chatId: twin?.id ?? null,
      threadRoot: null,
      itemId: subject.itemId,
      taskId: null,
      title: held?.title ?? null,
      authorUserId: null,
      authorName: null,
      preview: message?.text ?? "",
      sentAt: message?.createdAt ?? LANDED,
    };
  }

  const message = MANAGER_CHAT.messages.find((each) => each.id === subject.chatId);
  const inboxMessageId = message?.inboxMessageId ?? undefined;
  const holder = inboxMessageId === undefined ? undefined : itemHoldingMessage(inboxMessageId);

  return {
    kind: LATER_SUBJECT.MESSAGE,
    messageId: inboxMessageId ?? subject.chatId,
    agentId: subject.agentId,
    chatId: subject.chatId,
    threadRoot: message?.threadRoot ?? null,
    itemId: holder?.id ?? null,
    taskId: null,
    title: "Release manager",
    authorUserId: message?.authorUserId ?? null,
    authorName: message?.authorName ?? null,
    preview: message?.text ?? "",
    sentAt: message?.createdAt ?? LANDED,
  };
}

function stagedLater(id: string, subject: LaterSubject, remindAt: number | null): LaterLiveRow {
  return {
    id,
    subject: stagedLaterSubject(subject),
    savedAt: LANDED - HOUR,
    remindAt,
    completedAt: null,
  };
}

let laterRows: readonly LaterLiveRow[] = [
  stagedLater(
    fixtureId(9701),
    { kind: LATER_SUBJECT.MESSAGE, agentId: AGENT.MANAGER, chatId: "e0f5a612" },
    null,
  ),
  stagedLater(
    fixtureId(9702),
    { kind: LATER_SUBJECT.MESSAGE, agentId: AGENT.MANAGER, chatId: "9a41c6d2" },
    LANDED + DAY,
  ),
  stagedLater(
    fixtureId(9704),
    { kind: LATER_SUBJECT.MESSAGE, itemId: fixtureId(60), messageId: fixtureId(600) },
    LANDED + 3 * HOUR,
  ),
  stagedLater(
    fixtureId(9703),
    { kind: LATER_SUBJECT.MESSAGE, agentId: AGENT.MANAGER, chatId: MANAGER_THREAD_ROOT },
    LANDED - 10 * MINUTE,
  ),
];

let laterPuts = 0;

function laterPut(subject: LaterSubject, remindAt: number | null): LaterLiveRow {
  const standing = laterRowOn(laterRows, subject);

  laterPuts += 1;
  const row = { ...stagedLater(standing?.id ?? fixtureId(9800 + laterPuts), subject, remindAt) };
  laterRows = [row, ...laterRows.filter((each) => each.id !== row.id)];

  return row;
}

function laterChange(
  id: string,
  remindAt: number | null | undefined,
  completed: boolean | undefined,
): LaterLiveRow | undefined {
  const standing = laterRows.find((row) => row.id === id);

  if (standing === undefined) return undefined;

  const row: LaterLiveRow = {
    ...standing,
    ...(remindAt === undefined ? undefined : { remindAt }),
    ...(completed === undefined ? undefined : { completedAt: completed ? LANDED : null }),
  };

  laterRows = laterRows.map((each) => (each.id === id ? row : each));

  return row;
}

let managerChatPresses: readonly ManagerChatReactionPress[] = [];

let managerChatEdits: readonly ManagerChatEditPress[] = [];

let managerChatPins: readonly ManagerChatPinPress[] = [
  {
    messageId: "e0f5a612",
    pinned: true,
    pinnedAt: MANAGER_STARTED + 20 * MINUTE,
    pinnedByName: CHARLES.name,
  },
  {
    messageId: "c81f0b37",
    pinned: true,
    pinnedAt: MANAGER_STARTED + 40 * MINUTE,
    pinnedByName: DEAN.name,
  },
];

const managerInstructions = new Map<string, string>();

function instructionsOf(agentId: string): { readonly instructions?: string } {
  const instructions = managerInstructions.get(agentId);

  return instructions === undefined || instructions === "" ? {} : { instructions };
}

function reactedManagerThreads(): ManagerThreadsPageView {
  return threadsWithMessages(MANAGER_THREADS, AGENT.MANAGER, (messages) =>
    managerChatPins.reduce(withPinPress, managerChatPresses.reduce(withReactionPress, messages)),
  );
}

function reactedManagerChat(): AppManagerChat {
  const edited = managerChatEdits.reduce(withEditPress, MANAGER_CHAT.messages);

  const reacted = managerChatPresses.reduce(withReactionPress, edited);

  return { messages: managerChatPins.reduce(withPinPress, reacted) };
}

function askedLastManagerChat(chat: AppManagerChat): AppManagerChat {
  const newest = Math.max(...chat.messages.map((message) => message.seq));
  const latest = Math.max(...chat.messages.map((message) => message.createdAt));

  const messages = chat.messages
    .map((message) =>
      message.id === MANAGER_ASK_ROOT
        ? { ...message, seq: newest + 1, createdAt: latest + MINUTE }
        : message,
    )
    .toSorted((one, other) => other.seq - one.seq);

  const shown = new Set(messages.map((message) => message.id));

  return {
    messages,
    asks: AGENT_INBOXES[AGENT.MANAGER].filter((asked) => shown.has(asked.key)),
  };
}

function withQueued(transcript: AppTranscript): AppTranscript {
  const queued = [
    {
      id: fixtureId(90),
      text: "Then add a Resend button beside each pending invite.",
      queuedBy: DEAN.userId,
    },
    { id: fixtureId(95), text: "Also log each resend to the audit trail.", queuedBy: DEAN.userId },
  ];

  const { word } = transcript;

  if (word === undefined) return transcript;

  return { ...transcript, word: { ...word, queue: { messages: queued, revision: 1 } } };
}

const STAGED_TRANSCRIPTS = new WeakMap<
  AppStateSnapshot[typeof LIVE_READ.TRANSCRIPT],
  AppStateSnapshot[typeof LIVE_READ.TRANSCRIPT]
>();

function stagedTranscripts(
  held: AppStateSnapshot[typeof LIVE_READ.TRANSCRIPT],
  profile: string,
): AppStateSnapshot[typeof LIVE_READ.TRANSCRIPT] {
  const kept = STAGED_TRANSCRIPTS.get(held);

  if (kept !== undefined) return kept;

  const staged = {
    ...held,
    [AGENT.INVITES]: { ...held[AGENT.INVITES], [OWN_TRANSCRIPT]: { rows: INVITES_TRANSCRIPT } },
    [FIXTURE_FALLBACKS_AGENT_ID]: {
      ...held[FIXTURE_FALLBACKS_AGENT_ID],
      [OWN_TRANSCRIPT]: { rows: FALLBACKS_TRANSCRIPT },
    },
    [AGENT.ROUNDING]: { ...held[AGENT.ROUNDING], [OWN_TRANSCRIPT]: { rows: ROUNDING_TRANSCRIPT } },
    [AGENT.DIGEST]: { ...held[AGENT.DIGEST], [OWN_TRANSCRIPT]: { rows: DIGEST_TRANSCRIPT } },
    [AGENT.ALERTS]: { ...held[AGENT.ALERTS], [OWN_TRANSCRIPT]: { rows: ALERTS_TRANSCRIPT } },
    [AGENT.MANAGER]: {
      ...held[AGENT.MANAGER],
      [OWN_TRANSCRIPT]: {
        rows: releaseManagerTranscript(profile),
      },
    },
    [FIXTURE_DESCRIPTION_AGENT_ID]: {
      ...held[FIXTURE_DESCRIPTION_AGENT_ID],
      [OWN_TRANSCRIPT]: { rows: DESCRIPTION_TRANSCRIPT },
    },
    [FIXTURE_STEERED_AGENT_ID]: {
      ...held[FIXTURE_STEERED_AGENT_ID],
      [OWN_TRANSCRIPT]: { rows: STEERED_TRANSCRIPT },
    },
    [FIXTURE_NOTICES_AGENT_ID]: {
      ...held[FIXTURE_NOTICES_AGENT_ID],
      [OWN_TRANSCRIPT]: { rows: NOTICES_TRANSCRIPT },
    },
    [FIXTURE_USAGE_LIMIT_AGENT_ID]: {
      ...held[FIXTURE_USAGE_LIMIT_AGENT_ID],
      [OWN_TRANSCRIPT]: { rows: USAGE_LIMIT_TRANSCRIPT },
    },
    [FIXTURE_LIMITED_MANAGER_ID]: {
      ...held[FIXTURE_LIMITED_MANAGER_ID],
      [OWN_TRANSCRIPT]: { rows: LIMITED_MANAGER_TRANSCRIPT },
    },
    [FIXTURE_THINKING_AGENT_ID]: {
      ...held[FIXTURE_THINKING_AGENT_ID],
      [OWN_TRANSCRIPT]: { rows: THINKING_TRANSCRIPT },
    },
    [FIXTURE_TODOS_AGENT_ID]: {
      ...held[FIXTURE_TODOS_AGENT_ID],
      [OWN_TRANSCRIPT]: { rows: TODOS_TRANSCRIPT },
    },
    [FIXTURE_ORCHESTRATOR_AGENT_ID]: {
      ...held[FIXTURE_ORCHESTRATOR_AGENT_ID],
      [OWN_TRANSCRIPT]: { rows: ORCHESTRATOR_TRANSCRIPT },
    },
    [FIXTURE_WORKER_AGENT_ID]: {
      ...held[FIXTURE_WORKER_AGENT_ID],
      [OWN_TRANSCRIPT]: { rows: WORKER_AGENT_TRANSCRIPT },
      [FIXTURE_DONE_WORKER_CALL]: { rows: DONE_WORKER_TRANSCRIPT },
    },
    ...Object.fromEntries(
      [...RELEASE_TRANSCRIPTS].map(([agentId, rows]) => [
        agentId,
        { ...held[agentId], [OWN_TRANSCRIPT]: { rows } },
      ]),
    ),
    ...Object.fromEntries(
      [...ENDED_TRANSCRIPTS].map(([agentId, rows]) => [
        agentId,
        { ...held[agentId], [OWN_TRANSCRIPT]: { rows } },
      ]),
    ),
    ...(profile === RUN_PROFILE.INBOX_ASKS
      ? {
          [AGENT.CHIEF_OF_STAFF]: {
            ...held[AGENT.CHIEF_OF_STAFF],
            [OWN_TRANSCRIPT]: { rows: fixtureSetupTranscript(DEAN, SETUP_STARTED) },
          },
        }
      : undefined),
  };

  STAGED_TRANSCRIPTS.set(held, staged);

  return staged;
}

export const STREAMED_AGENT_ID = AGENT.MANAGER;

export const STREAMED_AGENT_CHANGE: AgentChange = { status: AGENT_STATUS.RUNNING };

let lastStreamed:
  | { readonly changes: number; readonly streamed: ReturnType<typeof fixtureStreamedManager> }
  | undefined;

export function streamedTurnAppState(state: AppStateSnapshot, changes: number): AppStateSnapshot {
  if (changes === 0) return state;
  const transcripts = state[LIVE_READ.TRANSCRIPT];
  const held = transcripts[AGENT.MANAGER]?.[OWN_TRANSCRIPT]?.rows;

  if (held === undefined) return state;

  const streamed =
    lastStreamed?.changes === changes
      ? lastStreamed.streamed
      : fixtureStreamedManager(
          MANAGER_TRANSCRIPT,
          MANAGER_STARTED,
          DEAN,
          "Release manager",
          changes,
        );

  lastStreamed = { changes, streamed };

  const laid = {
    ...state,
    [LIVE_READ.TRANSCRIPT]: {
      ...transcripts,
      [AGENT.MANAGER]: {
        ...transcripts[AGENT.MANAGER],
        [OWN_TRANSCRIPT]: { rows: streamed.transcript },
      },
    },
  };

  return withChatMessages(laid, AGENT.MANAGER, streamed.chat);
}

const INVITES_OLDER_CURSOR = "0:0";

const OLDER_LANDS_ON = 2;

const INVITES_OLDER = {
  OFFERED: { ...INVITES_TRANSCRIPT, before: INVITES_OLDER_CURSOR },
  READ: {
    ...INVITES_TRANSCRIPT,
    messages: [...fixtureAgentOlderMessages(INVITES_STARTED, DEAN), ...INVITES_TRANSCRIPT.messages],
  },
} as const satisfies Record<string, AppTranscript>;

export function olderPageAppState(state: AppStateSnapshot, asks: number): AppStateSnapshot {
  if (!STAGED_PROFILES.has(state.run.profile)) return state;
  const held = state[LIVE_READ.TRANSCRIPT];
  const rows = asks >= OLDER_LANDS_ON ? INVITES_OLDER.READ : INVITES_OLDER.OFFERED;

  if (held[AGENT.INVITES]?.[OWN_TRANSCRIPT]?.rows === rows) return state;

  return {
    ...state,
    [LIVE_READ.TRANSCRIPT]: {
      ...held,
      [AGENT.INVITES]: { ...held[AGENT.INVITES], [OWN_TRANSCRIPT]: { rows } },
    },
  };
}

export function olderPageAnswer(
  profile: string,
  params: AgentTranscriptOlderParams,
  asks: number,
): AgentTranscriptOlderAnswer | undefined {
  if (!STAGED_PROFILES.has(profile) || params.agentId !== AGENT.INVITES) return undefined;

  return asks >= OLDER_LANDS_ON ? { landed: true } : { failure: AGENT_CALL_FAILURE.UNANSWERED };
}

function apartThreads(read: number): StagedThreads {
  const page = APART_MANAGER?.pages[Math.min(read, APART_MANAGER.pages.length - 1)];

  if (APART_MANAGER === undefined || page === undefined) return {};
  const { root, linked, pages } = APART_MANAGER;
  const reply = (pages.at(-1)?.messages ?? []).filter((message) => message.id === linked);

  return {
    [root.id]: { rows: { ...page, root } },
    [linked]: { rows: { messages: reply, root } },
  };
}

export function managerThreadGapAppState(state: AppStateSnapshot, read: number): AppStateSnapshot {
  if (state.run.profile !== RUN_PROFILE.INBOX_MANAGER_APART) return state;

  return withStagedThreads(state, AGENT.MANAGER, apartThreads(read));
}

const TOP_LANDING = {
  CHIEF_OF_STAFF: "chief-of-staff",
  LONG_THREAD: "long-thread",
  LONG_THREAD_WHOLE: "long-thread-whole",
} as const;

export type TopLanding = (typeof TOP_LANDING)[keyof typeof TOP_LANDING];

export function topLandingFollowed(
  profile: string,
  read: { readonly agentId: string; readonly root?: string },
): TopLanding | undefined {
  if (profile !== RUN_PROFILE.INBOX_MANAGER_TOP) return undefined;

  if (read.root === undefined)
    return read.agentId === AGENT.CHIEF_OF_STAFF ? TOP_LANDING.CHIEF_OF_STAFF : undefined;

  return read.agentId === AGENT.MANAGER && read.root === TOP_RELEASE_MANAGER.landing.root
    ? TOP_LANDING.LONG_THREAD
    : undefined;
}

export function topThreadGapLanding(
  profile: string,
  params: { readonly agentId: string; readonly root: string },
): TopLanding | undefined {
  return profile === RUN_PROFILE.INBOX_MANAGER_TOP &&
    params.agentId === AGENT.MANAGER &&
    params.root === TOP_RELEASE_MANAGER.landing.root
    ? TOP_LANDING.LONG_THREAD_WHOLE
    : undefined;
}

export function managerChatThreadsAppState(
  state: AppStateSnapshot,
  landed: ReadonlySet<TopLanding>,
): AppStateSnapshot {
  if (!STAGED_PROFILES.has(state.run.profile)) return state;
  const { kept, landing } = TOP_RELEASE_MANAGER;

  const more =
    state.run.profile !== RUN_PROFILE.INBOX_MANAGER_TOP
      ? state.run.profile === RUN_PROFILE.INBOX_ASKS
        ? digestThreadsRead()
        : undefined
      : landed.has(TOP_LANDING.LONG_THREAD_WHOLE)
        ? { ...kept, [landing.root]: landing.whole }
        : landed.has(TOP_LANDING.LONG_THREAD)
          ? { ...kept, [landing.root]: landing.read }
          : kept;

  return more === undefined ? state : withStagedThreads(state, AGENT.MANAGER, more);
}

export function topChiefOfStaffAppState(
  state: AppStateSnapshot,
  landed: ReadonlySet<TopLanding>,
): AppStateSnapshot {
  if (state.run.profile !== RUN_PROFILE.INBOX_MANAGER_TOP) return state;

  return withStagedChats(state, {
    [AGENT.CHIEF_OF_STAFF]: landed.has(TOP_LANDING.CHIEF_OF_STAFF)
      ? { rows: TOP_CHIEF_OF_STAFF_CHAT.live }
      : { rows: TOP_CHIEF_OF_STAFF_CHAT.kept, kept: true },
  });
}

export function managerThreadGapAnswer(
  profile: string,
  params: { readonly agentId: string; readonly root: string },
  read: number,
): { readonly more: boolean } | undefined {
  const named = params.root === APART_MANAGER?.root.id || params.root === APART_MANAGER?.linked;

  if (profile !== RUN_PROFILE.INBOX_MANAGER_APART || params.agentId !== AGENT.MANAGER || !named)
    return undefined;

  return { more: read + 2 < (APART_MANAGER?.pages.length ?? 0) };
}

export type KeptQueues = ReadonlyMap<string, AgentQueue>;

function unheld({ editing: _editing, ...message }: QueuedMessage): QueuedMessage {
  return message;
}

function messageChanged(
  queue: AgentQueue,
  id: string,
  change: (message: QueuedMessage) => QueuedMessage,
): readonly QueuedMessage[] {
  return queue.messages.map((message) => (message.id === id ? change(message) : message));
}

function changedMessages(queue: AgentQueue, change: AgentQueueChange): readonly QueuedMessage[] {
  switch (change.change) {
    case QUEUE_CHANGE.ADD: {
      const files = (change.attachments ?? []).map(({ name, mediaType }) => ({ name, mediaType }));
      const added = { id: change.id, text: change.text, queuedBy: DEAN.userId };

      return [...queue.messages, files.length === 0 ? added : { ...added, files }];
    }

    case QUEUE_CHANGE.EDIT:
      return messageChanged(queue, change.messageId, (message) => ({
        ...unheld(message),
        text: change.text,
      }));
    case QUEUE_CHANGE.HOLD:
      return messageChanged(queue, change.messageId, (message) =>
        change.held ? { ...message, editing: true } : unheld(message),
      );
    case QUEUE_CHANGE.DELETE:
    case QUEUE_CHANGE.STEER:
      return queue.messages.filter((message) => message.id !== change.messageId);
    case QUEUE_CHANGE.REORDER:
      return queueReordered(queue.messages, change.order);

    case QUEUE_CHANGE.RESUME:
      return queue.messages;
  }
}

export function queueAfter(
  queues: KeptQueues,
  act: PortActCall,
): { readonly agentId: string; readonly queue: AgentQueue } | undefined {
  if (act.kind !== ACT_KIND.AGENTS_QUEUE && act.kind !== ACT_KIND.AGENTS_STOP) return undefined;
  const { agentId } = act.payload;

  const held =
    queues.get(agentId) ?? (agentId === AGENT.INVITES ? INVITES_TRANSCRIPT.word?.queue : undefined);

  if (held === undefined) return undefined;
  const revision = held.revision + 1;

  if (act.kind === ACT_KIND.AGENTS_STOP) {
    return { agentId, queue: { ...held, paused: { because: QUEUE_PAUSE.STOPPED }, revision } };
  }

  const { change } = act.payload;
  const { paused: _paused, ...resumed } = held;
  const messages = changedMessages(held, change);
  const queue = change.change === QUEUE_CHANGE.RESUME ? resumed : held;

  return { agentId, queue: { ...queue, messages, revision } };
}

const QUEUED_TRANSCRIPTS = new WeakMap<AppTranscript, WeakMap<AgentQueue, AppTranscript>>();

function queuedTranscript(rows: AppTranscript, queue: AgentQueue): AppTranscript {
  const byQueue = QUEUED_TRANSCRIPTS.get(rows) ?? new WeakMap<AgentQueue, AppTranscript>();
  const kept = byQueue.get(queue);

  if (kept !== undefined) return kept;
  const { word } = rows;
  const queued = word === undefined ? rows : { ...rows, word: { ...word, queue } };
  QUEUED_TRANSCRIPTS.set(rows, byQueue.set(queue, queued));

  return queued;
}

export function queuedAppState(state: AppStateSnapshot, queues: KeptQueues): AppStateSnapshot {
  if (!STAGED_PROFILES.has(state.run.profile) || queues.size === 0) return state;
  const held = state[LIVE_READ.TRANSCRIPT];
  const laid = { ...held };

  for (const [agentId, queue] of queues) {
    const rows = held[agentId]?.[OWN_TRANSCRIPT]?.rows;

    if (rows !== undefined) {
      laid[agentId] = {
        ...held[agentId],
        [OWN_TRANSCRIPT]: { rows: queuedTranscript(rows, queue) },
      };
    }
  }

  return { ...state, [LIVE_READ.TRANSCRIPT]: laid };
}

function listedModel(id: string, name: string, listed: Partial<CatalogModel> = {}): CatalogModel {
  return {
    id,
    name,
    provider: providerOf(id) ?? MODEL_PROVIDER.ANTHROPIC,
    efforts: ["low", "medium", "high"],
    ...listed,
  };
}

const CODEX_WINDOWS: ContextWindows = {
  standardTokens: 272_000,
  longTokens: 1_050_000,
  longInputPriceFactor: 2,
  longOutputPriceFactor: 1.5,
};

const MODELS: ModelsAnswer = {
  macs: HOSTS.map((host) => ({
    deviceId: host.id,
    name: host.name,
    providers: [MODEL_PROVIDER.ANTHROPIC, MODEL_PROVIDER.OPENAI],
    ...(host.platform === undefined ? undefined : { platform: host.platform }),
    ...(host.model === undefined ? undefined : { model: host.model }),
  })),
  models: [
    {
      id: MODEL,
      name: `Claude ${modelLabel(MODEL)}`,
      provider: MODEL_PROVIDER.ANTHROPIC,
      featured: true,
      efforts: ["low", "medium", "high", "xhigh", "max"],
    },
    {
      id: `${MODEL}${MODEL_SPEED_SUFFIX[MODEL_SPEED.FAST]}`,
      name: `Claude ${modelLabel(MODEL)} Fast`,
      provider: MODEL_PROVIDER.ANTHROPIC,
      efforts: ["low", "medium", "high", "xhigh", "max"],
    },
    {
      id: "anthropic/claude-sonnet-5.5",
      name: "Claude Sonnet 5.5",
      provider: MODEL_PROVIDER.ANTHROPIC,
      featured: true,
      efforts: ["low", "medium", "high"],
    },
    {
      id: CODEX_MODEL,
      name: "GPT-6.1 Sol",
      provider: MODEL_PROVIDER.OPENAI,
      featured: true,
      efforts: ["low", "medium", "high", "xhigh"],
      contextWindows: CODEX_WINDOWS,
    },
    {
      id: `${CODEX_MODEL}${MODEL_SPEED_SUFFIX[MODEL_SPEED.FAST]}`,
      name: "GPT-6.1 Sol Fast",
      provider: MODEL_PROVIDER.OPENAI,
      efforts: ["low", "medium", "high", "xhigh"],
      contextWindows: CODEX_WINDOWS,
    },
    {
      id: `${CODEX_MODEL}${MODEL_SPEED_SUFFIX[MODEL_SPEED.ULTRAFAST]}`,
      name: "GPT-6.1 Sol Ultrafast",
      provider: MODEL_PROVIDER.OPENAI,
      efforts: ["low", "medium", "high", "xhigh"],
      contextWindows: CODEX_WINDOWS,
    },
    listedModel("anthropic/claude-fable-5.2", "Claude Fable 5.2", { featured: true }),
    listedModel("anthropic/claude-opus-5.5", "Claude Opus 5.5"),
    listedModel("anthropic/claude-haiku-5.5", "Claude Haiku 5.5"),
    listedModel("openai/gpt-6.3-astra", "GPT-6.3 Astra", { featured: true }),
    listedModel("openai/gpt-6-luna", "GPT-6 Luna"),
    listedModel("openai/gpt-6.1-terra", "GPT-6.1 Terra"),
    listedModel("google/gemini-4-neon", "Gemini 4 Neon", { featured: true }),
    listedModel("google/gemini-4-hydrogen", "Gemini 4 Hydrogen"),
    listedModel("google/gemini-4-carbon", "Gemini 4 Carbon"),
    listedModel("cursor/composer-2.5", "Composer 2.5", { featured: true, efforts: [NO_EFFORT] }),
    listedModel("cursor/auto", "Auto", { featured: true, efforts: [NO_EFFORT] }),
    listedModel("cursor/grok-4.7", "Grok 4.7", { featured: true }),
    listedModel("cursor/muse-spark-1.3", "Muse Spark 1.3"),
    listedModel("cursor/muse-ember-1.1", "Muse Ember 1.1"),
    listedModel("cursor/muse-wonder", "Muse Wonder"),
    listedModel("cursor/amazon-ergo", "Amazon Ergo"),
    listedModel("cursor/gemini-helium", "Gemini Helium"),
  ],
};

const INTEGRATIONS: IntegrationStatusesAnswer = {
  // SAFETY: every provider is listed, each standing disconnected but the four named after.
  integrations: {
    ...Object.fromEntries(
      INTEGRATION_PROVIDER_LIST.map((provider) => [provider, INTEGRATION_STATUS.DISCONNECTED]),
    ),
    [INTEGRATION_PROVIDER.GITHUB]: INTEGRATION_STATUS.CONNECTED,
    [INTEGRATION_PROVIDER.LINEAR]: INTEGRATION_STATUS.CONNECTED,
    [INTEGRATION_PROVIDER.NOTION]: INTEGRATION_STATUS.CONNECTED,
    [INTEGRATION_PROVIDER.SENTRY]: INTEGRATION_STATUS.EXPIRED,
  } as IntegrationStatusesAnswer["integrations"],
  accounts: [
    {
      provider: INTEGRATION_PROVIDER.GITHUB,
      connection: "github",
      label: DEAN_LOGIN,
      status: INTEGRATION_STATUS.CONNECTED,
    },
    {
      provider: INTEGRATION_PROVIDER.LINEAR,
      connection: "linear",
      status: INTEGRATION_STATUS.CONNECTED,
    },
    {
      provider: INTEGRATION_PROVIDER.NOTION,
      connection: "notion",
      label: "Relay",
      status: INTEGRATION_STATUS.CONNECTED,
    },
    {
      provider: INTEGRATION_PROVIDER.NOTION,
      connection: "notion-2",
      label: "Personal",
      status: INTEGRATION_STATUS.CONNECTED,
    },
    {
      provider: INTEGRATION_PROVIDER.SENTRY,
      connection: "sentry",
      status: INTEGRATION_STATUS.EXPIRED,
    },
  ],
  addable: [INTEGRATION_PROVIDER.LINEAR, INTEGRATION_PROVIDER.NOTION],
};

const WORKSPACE_INTEGRATION_TOOLS = {
  github: {
    rows: { tools: [{ name: "search_code", description: "Search code across repositories" }] },
  },
  linear: { rows: { tools: [{ name: "list_issues", description: "List the team's issues" }] } },
  notion: { rows: { tools: [{ name: "search", description: "Search the workspace's pages" }] } },
  "notion-2": { failed: true },
} as const;

const WORKSPACE_INTEGRATIONS: AppStateSnapshot[typeof LIVE_READ.WORKSPACE_INTEGRATIONS] = {
  [FIXTURE_WORKSPACE.id]: {
    rows: {
      linear: {
        configured: true,
        organizations: [{ organizationId: "fixture-linear", name: "Stage" }],
      },
      sentry: {
        configured: true,
        installations: [{ installationId: "fixture-sentry", account: "stage" }],
      },
      slack: { configured: true, team: { id: "T0STAGE", name: "Stage" } },
    },
  },
  [TEAM_WORKSPACE.id]: {
    rows: {
      linear: { configured: false, organizations: [] },
      sentry: { configured: true, installations: [{ installationId: "fixture-sentry" }] },
      slack: { configured: true, team: { id: "T0RELAY", name: "Relay" } },
    },
  },
  [BRAMBLE_WORKSPACE.id]: {
    rows: {
      linear: { configured: true, organizations: [] },
      sentry: { configured: true, installations: [] },
      slack: { configured: true },
    },
  },
};

const slackConfigTokensSaved = new Set<string>();

const slackManagersAdded = new Set<string>();

let slackMemberConnected = false;

function inFixtureWorkspaces<Held>(held: Held): Readonly<Record<string, Held>> {
  return Object.fromEntries(
    [FIXTURE_WORKSPACE, TEAM_WORKSPACE, ATLAS_WORKSPACE, BRAMBLE_WORKSPACE].map((workspace) => [
      workspace.id,
      held,
    ]),
  );
}

const INVITES_TREE = {
  path: "",
  repository: "stageinc/vespin",
  branch: "main",
  entries: [
    { name: "README.md", kind: TASK_TREE_ENTRY.FILE },
    { name: "src", kind: TASK_TREE_ENTRY.FOLDER },
    { name: "src/invites", kind: TASK_TREE_ENTRY.FOLDER },
    { name: "src/invites/expiry.ts", kind: TASK_TREE_ENTRY.FILE },
    { name: "src/invites/resend-link.ts", kind: TASK_TREE_ENTRY.FILE },
  ],
  truncated: false,
} as const;

const SKILLS = {
  repository: "stageinc/vespin",
  branch: "main",
  skills: [
    {
      name: "release-notes",
      description: "Write the release's notes from the merged pull requests",
      source: TASK_SKILL_SOURCE.REPOSITORY,
      path: ".agents/skills/release-notes/SKILL.md",
    },
    {
      name: "migrate",
      description: "Add a Drizzle migration and its test",
      source: TASK_SKILL_SOURCE.REPOSITORY,
      path: ".agents/skills/migrate/SKILL.md",
    },
    {
      name: "review",
      description: "Review the branch's changes before a pull request",
      source: TASK_SKILL_SOURCE.REPOSITORY,
      path: ".agents/skills/review/SKILL.md",
    },
  ],
};

function listedRepository(fullName: string, name: string, owner: string = LIVED_IN_ORG) {
  return {
    owner,
    name,
    fullName,
    defaultBranch: "main",
    private: true,
    updatedAt: LANDED - DAY,
  };
}

const REPOSITORIES: GitHubRepositoriesAnswer = {
  installed: true,
  repositories: [
    listedRepository("stageinc/vespin", "relay"),
    listedRepository("stageinc/ledger", "ledger"),
  ],
  unchecked: [listedRepository("stageinc/handbook", "handbook")],
  addable: [
    listedRepository("charleslpan/dotfiles", "dotfiles", "charleslpan"),
    listedRepository("dastratakos/recipes", "recipes", "dastratakos"),
  ],
  installationUrl: "https://github.com/apps/vespin/installations/new",
};

const TEAM_REPOSITORIES: GitHubRepositoriesAnswer = {
  installed: true,
  repositories: [
    listedRepository("relay-dev/mobile-app", "mobile-app", "relay-dev"),
    listedRepository("relay-dev/website", "website", "relay-dev"),
  ],
  addable: [listedRepository("dastratakos/recipes", "recipes", "dastratakos")],
  installationUrl: "https://github.com/apps/vespin/installations/new",
};

const TOKEN_REPOSITORIES: readonly WorkspaceTokenRepository[] = [
  {
    fullName: "charleslpan/stage-scripts",
    addedBy: LIVED_IN_PEOPLE.CHARLES.name,
    addedAt: LANDED - 6 * DAY,
    removable: true,
  },
  {
    fullName: "charleslpan/release-notes",
    addedBy: LIVED_IN_PEOPLE.CHARLES.name,
    addedAt: LANDED - 4 * DAY,
    removable: false,
  },
];

export function inboxAppState(
  state: AppStateSnapshot,
  workspaceIds: readonly string[],
): AppStateSnapshot {
  if (!STAGED_PROFILES.has(state.run.profile)) return state;
  const laid = stagedChatsAppState(stagedInboxAppState(state, workspaceIds));

  return state.run.profile === RUN_PROFILE.INBOX_DEVICE_MESSAGES
    ? deviceMessagesAppState(laid, DEVICE_ITEMS, DEVICE_MARKS)
    : laid;
}

function releaseManagerChat(profile: string): AppManagerChat {
  switch (profile) {
    case RUN_PROFILE.INBOX_MANAGER_APART:
      return APART_MANAGER?.chat ?? LONG_MANAGER_CHAT;
    case RUN_PROFILE.INBOX_MANAGER_LONG:
      return LONG_MANAGER_CHAT;
    case RUN_PROFILE.INBOX_MANAGER_HELD:
      return HELD_MANAGER_CHAT;
    case RUN_PROFILE.INBOX_MANAGER_TOP:
      return TOP_RELEASE_MANAGER.chat;
    case RUN_PROFILE.INBOX_MANAGER_ASKED:
      return askedLastManagerChat(reactedManagerChat());
    case RUN_PROFILE.INBOX_DEVICE_MESSAGES:
      return {
        messages: reactedManagerChat().messages.filter(({ id }) => !DEVICE_UNTWINNED.has(id)),
      };
    default:
      return reactedManagerChat();
  }
}

function releaseManagerTranscript(profile: string): AppTranscript {
  if (profile === RUN_PROFILE.INBOX_MANAGER_WORKING) return WORKING_MANAGER_TRANSCRIPT;

  return LONG_MANAGER_PROFILES.has(profile) ? LONG_MANAGER_TRANSCRIPT : MANAGER_TRANSCRIPT;
}

function releaseManagerThreads(profile: string): ManagerThreadsPageView {
  switch (profile) {
    case RUN_PROFILE.INBOX_LARGE:
      return LARGE_MANAGER_THREADS_PAGE;
    case RUN_PROFILE.INBOX_ASKS:
      return { threads: [...reactedManagerThreads().threads, digestSenderThread()] };
    default:
      return reactedManagerThreads();
  }
}

function stagedChatsAppState(state: AppStateSnapshot): AppStateSnapshot {
  const { profile } = state.run;
  const asks = profile === RUN_PROFILE.INBOX_ASKS;

  const items =
    profile === RUN_PROFILE.INBOX_DEVICE_MESSAGES
      ? DEVICE_ITEMS
      : Object.values(asks ? ASKS_AGENT_INBOXES : AGENT_INBOXES).flat();

  const chatted = withStagedChats(
    state,
    {
      [AGENT.MANAGER]: { rows: releaseManagerChat(profile) },
      [AGENT.CHIEF_OF_STAFF]: {
        rows: asks
          ? fixtureSetupChat(CHIEF_OF_STAFF_CHAT, DEAN, SETUP_STARTED)
          : CHIEF_OF_STAFF_CHAT,
      },
      [AGENT.DOCS_MANAGER]: { rows: DOCS_MANAGER_CHAT },
      [AGENT.ALERTS_MANAGER]: { rows: UNTOUCHED_MANAGER_CHAT },
      [FIXTURE_LIMITED_MANAGER_ID]: { rows: LIMITED_MANAGER_CHAT },
    },
    items,
  );

  const quoted = {
    ...chatted,
    [LIVE_READ.POOL_ROWS]: {
      ...chatted[LIVE_READ.POOL_ROWS],
      [POOL_KIND.MESSAGE_QUOTES]: { [POOL_INDEX.HOLDER]: stagedMessageQuotes() },
    },
  };

  return withStagedReaderThreads(
    quoted,
    DEAN.userId,
    { rows: releaseManagerThreads(profile) },
    items,
  );
}

const FIXTURE_COMPOSER_DRAFTS: readonly FixtureComposerDraft[] = [
  {
    place: {
      kind: COMPOSER_DRAFT_PLACE.AGENT,
      taskId: null,
      agentId: AGENT.DOCS_MANAGER,
    },
    text: "Update the onboarding guide with the new workspace invite flow before Friday. [Picture 1]",
    attachments: [
      {
        name: "Picture 1",
        mediaType: AGENT_ATTACHMENT_TYPE.PNG,
        data: FIXTURE_PICTURE_PNG,
      },
    ],
    updatedAt: LANDED - 5 * MINUTE,
  },
  {
    place: {
      kind: COMPOSER_DRAFT_PLACE.AGENT,
      taskId: null,
      agentId: AGENT.TRIAGE_MANAGER,
    },
    text: "Group the iOS crash reports by build number and flag any regressions.",
    attachments: [],
    updatedAt: LANDED - 18 * MINUTE,
  },
];

export function inboxFixtureDrafts(state: AppStateSnapshot): readonly FixtureComposerDraft[] {
  if (state.run.profile === RUN_PROFILE.LIVED_IN || !STAGED_PROFILES.has(state.run.profile)) {
    return [];
  }

  return FIXTURE_COMPOSER_DRAFTS;
}

const FIXTURE_SENT_MESSAGES: readonly SentRow[] = [
  {
    id: "7d9f0d64-1d34-4a4e-9a3c-0f3b7b2c1a01",
    place: SENT_PLACE.TRANSCRIPT,
    text: "Run the rounding test a hundred times with the seed printed, then tell me which seeds fail.",
    sentAt: LANDED - 4 * MINUTE,
    agentId: AGENT.ROUNDING,
    agentTitle: "Fix ledger rounding",
    taskId: TASK.ROUNDING,
    taskName: "Fix ledger rounding",
    itemId: null,
    itemTitle: null,
    chatId: null,
    threadRoot: null,
  },
  {
    id: "7d9f0d64-1d34-4a4e-9a3c-0f3b7b2c1a02",
    place: SENT_PLACE.CHAT,
    text: "Which pull request is it?",
    sentAt: LANDED - 22 * MINUTE,
    agentId: AGENT.MANAGER,
    agentTitle: "Release Manager",
    taskId: null,
    taskName: null,
    itemId: null,
    itemTitle: null,
    chatId: MANAGER_DUE_REPLY,
    threadRoot: MANAGER_THREAD_ROOT,
  },
];

const FIXTURE_SUGGESTIONS: AppStateSnapshot[typeof LIVE_READ.AGENT_SUGGESTION] = {
  [AGENT.MANAGER]: {
    rows: [
      {
        threadRoot: MANAGER_THREAD_ROOT,
        text: "Go ahead and cut the release once the invitations pull request merges.",
      },
    ],
  },
};

function stagedInboxAppState(
  state: AppStateSnapshot,
  workspaceIds: readonly string[],
): AppStateSnapshot {
  const inboxes =
    state.run.profile === RUN_PROFILE.INBOX_LARGE
      ? LARGE_INBOXES
      : state.run.profile === RUN_PROFILE.INBOX_DEVICE_MESSAGES
        ? DEVICE_INBOXES
        : INBOXES;

  const fed = Object.fromEntries([...inboxes].filter(([, items]) => items.length > 0));

  return {
    ...state,
    account: ACCOUNT,
    access: { admin: true },
    inbox: stagedInbox(state.inbox),
    [LIVE_READ.INBOX_ITEMS]: {
      rows: {
        [INBOX_SCOPE_KIND.TASK]: fed,
        agents: state.run.profile === RUN_PROFILE.INBOX_ASKS ? ASKS_AGENT_INBOXES : AGENT_INBOXES,
      },
    },
    ...(olderPagesRead === 0 ? undefined : { [LIVE_READ.INBOX_OLDER]: { rows: olderItemsRead() } }),
    [LIVE_READ.INBOX_FOUND]: Object.fromEntries(
      [...foundAt].map(([place, found]) => [place, { rows: found }]),
    ),
    [LIVE_READ.HELD_TASK]: stagedDocuments(state),
    [LIVE_READ.PAGES]: stagedPages(state),
    [LIVE_READ.DESCRIPTION_COMMENTS]: stagedComments(state),
    [LIVE_READ.AUTOMATIONS]: noneHeldIn(workspaceIds),
    [LIVE_READ.AUTOMATION_WORKSPACE_RUNS]: noneHeldIn(workspaceIds),
    [LIVE_READ.TRANSCRIPT]: stagedTranscripts(state[LIVE_READ.TRANSCRIPT], state.run.profile),
    [LIVE_READ.AGENT_SUGGESTION]: { ...state[LIVE_READ.AGENT_SUGGESTION], ...FIXTURE_SUGGESTIONS },
    [LIVE_READ.LATER]: { ...state[LIVE_READ.LATER], [DEAN.userId]: { rows: laterRows } },
    [LIVE_READ.MODELS]: {
      [DEAN.userId]: Object.fromEntries(
        LISTED_WORKSPACE_IDS.map((workspaceId) => [workspaceId, { rows: MODELS }]),
      ),
    },
    [LIVE_READ.ACCOUNT_PREFERENCES]: {
      ...state[LIVE_READ.ACCOUNT_PREFERENCES],
      [DEAN.userId]: {
        ...Object.fromEntries(
          LISTED_WORKSPACE_IDS.map((workspaceId) => [
            workspaceId,
            { rows: accountPreferencesOfLiveRows([], accountSoundsOfLiveRows([], [])) },
          ]),
        ),
        ...state[LIVE_READ.ACCOUNT_PREFERENCES][DEAN.userId],
      },
    },
    [LIVE_READ.SHOWN_AGENTS]: Object.fromEntries(
      stagedAgents().map((agent) => [agent.id, { rows: stagedAgentPage(agent) }]),
    ),
    [LIVE_READ.INTEGRATIONS]: inFixtureWorkspaces({
      rows:
        state.run.profile === RUN_PROFILE.INBOX_ASKS
          ? fixtureSetupIntegrations(INTEGRATIONS)
          : INTEGRATIONS,
    }),
    [LIVE_READ.WORKSPACE_INTEGRATIONS]: WORKSPACE_INTEGRATIONS,
    [LIVE_READ.INTEGRATION_TOOLS]: inFixtureWorkspaces(WORKSPACE_INTEGRATION_TOOLS),
    [LIVE_READ.WORKSPACE_MEMBERS]: {
      [FIXTURE_IDS.WORKSPACE]: { rows: MEMBERS },
      [BRAMBLE_WORKSPACE.id]: { rows: BRAMBLE_MEMBERS },
    },
    [LIVE_READ.PERSON_MACHINES]: {
      [FIXTURE_IDS.WORKSPACE]: {
        [DEAN.userId]: { rows: workspaceMachinesOf(DEAN.userId) },
        [CHARLES.userId]: { rows: workspaceMachinesOf(CHARLES.userId) },
      },
    },
    [LIVE_READ.MEMORIES]: {
      [FIXTURE_IDS.WORKSPACE]: {
        [WORKSPACE_OWN_MEMORIES]: { rows: MEMORIES },
        [AGENT.MANAGER]: { rows: MANAGER_MEMORIES },
      },
      [TEAM_WORKSPACE.id]: { [WORKSPACE_OWN_MEMORIES]: { rows: [] } },
    },
    [LIVE_READ.MCP_CLIENTS]: {
      [DEAN.userId]: { rows: { serverUrl: "https://vespin.dev/api/mcp", clients: MCP_CLIENTS } },
    },
    [LIVE_READ.INSTALLED_SKILLS]: {
      [FIXTURE_IDS.WORKSPACE]: { rows: INSTALLED_SKILLS },
      [TEAM_WORKSPACE.id]: { rows: INSTALLED_SKILLS },
    },
    [LIVE_READ.INSTALLED_SKILL_CONTENT]: {
      [FIXTURE_IDS.WORKSPACE]: INSTALLED_SKILL_CONTENTS,
      [TEAM_WORKSPACE.id]: INSTALLED_SKILL_CONTENTS,
    },
    [LIVE_READ.HOSTS]: {
      [DEAN.userId]: {
        rows: { hosts: HOSTS, installScriptUrl: INSTALL_SCRIPT_URL },
      },
    },
    [LIVE_READ.MACHINES]: { [DEAN.userId]: { rows: MACHINES } },
    [LIVE_READ.HISTORY]: { ...state[LIVE_READ.HISTORY], [TASK.INVITES]: { rows: INVITES_HISTORY } },
    [LIVE_READ.WORKSPACE_PHOTOS]: {
      ...state[LIVE_READ.WORKSPACE_PHOTOS],
      [FIXTURE_IDS.WORKSPACE]: { rows: VESPIN_PHOTO },
      [TEAM_WORKSPACE.id]: { rows: TEAM_PHOTO },
      [ATLAS_WORKSPACE.id]: { rows: ATLAS_PHOTO },
      [BRAMBLE_WORKSPACE.id]: { rows: BRAMBLE_PHOTO },
    },
    [LIVE_READ.WORKSPACE_INVITATIONS]: {
      [FIXTURE_IDS.WORKSPACE]: { rows: INVITATIONS },
      [BRAMBLE_WORKSPACE.id]: { rows: [] },
    },
    [LIVE_READ.WORKSPACE_SANDBOX_SIZE]: {
      [FIXTURE_IDS.WORKSPACE]: { rows: CLOUD_ENVIRONMENT.SIZE },
    },
    [LIVE_READ.WORKSPACE_SANDBOX_SETUP]: {
      [FIXTURE_IDS.WORKSPACE]: { rows: CLOUD_ENVIRONMENT.SETUP },
    },
    [LIVE_READ.WORKSPACE_ENVIRONMENT]: {
      [FIXTURE_IDS.WORKSPACE]: { rows: CLOUD_ENVIRONMENT.VARIABLES.variables },
    },
    [LIVE_READ.AGENT_FOLLOWERS]: {
      [FIXTURE_IDS.WORKSPACE]: {
        ...Object.fromEntries(
          [...followersOfManager].map(([agentId, rows]) => [agentId, { rows }]),
        ),
      },
    },
    [LIVE_READ.REPOSITORY_LISTS]: {
      [TEAM_WORKSPACE.id]: { rows: TEAM_REPOSITORIES },
      ...Object.fromEntries(workspaceIds.map((id) => [id, { rows: REPOSITORIES }])),
    },
    [LIVE_READ.TOKEN_REPOSITORIES]: {
      ...noneHeldIn(LISTED_WORKSPACE_IDS),
      [FIXTURE_IDS.WORKSPACE]: { rows: TOKEN_REPOSITORIES },
    },
  };
}

export type InboxReminders = ReadonlyMap<string, number | null>;

function feedItemsChanged(
  state: AppStateSnapshot,
  change: (item: InboxItem) => InboxItem,
): AppStateSnapshot {
  const read = state[LIVE_READ.INBOX_ITEMS];
  const { rows } = read;

  if (rows === undefined) return state;

  const changed = (held: Readonly<Record<string, readonly InboxItem[]>>) =>
    Object.fromEntries(Object.entries(held).map(([id, items]) => [id, items.map(change)]));

  return {
    ...state,
    [LIVE_READ.INBOX_ITEMS]: {
      ...read,
      rows: {
        [INBOX_SCOPE_KIND.TASK]: changed(rows[INBOX_SCOPE_KIND.TASK]),
        ...(rows.agents === undefined ? undefined : { agents: changed(rows.agents) }),
      },
    },
  };
}

const PULL_REQUEST_CHIPS_MESSAGE = agentSaid(
  118,
  23 * MINUTE + MINUTE / 2,
  [
    "[@relay#128 Invite a teammate by email](https://github.com/stageinc/vespin/pull/128) is up for your review.",
    "",
    "[@relay#131 Let an owner resend an expired invite](https://github.com/stageinc/vespin/pull/131) follows it once it merges.",
  ].join("\n"),
);

const CATCH_UP_PULL_REQUEST_CHIP_MESSAGE = agentSaid(
  100,
  12 * MINUTE + MINUTE / 2,
  [
    "[@relay#128 Invite a teammate by email](https://github.com/stageinc/vespin/pull/128) sends the invite; withdrawing one is next.",
    "",
    "[@#126](https://github.com/stageinc/vespin/pull/126)",
    "",
    "[@#132](https://github.com/stageinc/vespin/pull/132)",
    "",
    "[@#119](https://github.com/stageinc/vespin/issues/119)",
  ].join("\n"),
);

const PULL_REQUEST_CHIPS_LAID = [
  { before: fixtureId(117), message: PULL_REQUEST_CHIPS_MESSAGE },
  { before: fixtureId(101), message: CATCH_UP_PULL_REQUEST_CHIP_MESSAGE },
] as const;

const PULL_REQUEST_CHIPS_ASKED = fixtureId(610);

function pullRequestChipsAsked(message: InboxMessage): InboxMessage {
  return {
    ...message,
    text: `[@#126](${ROLES_LINK_STANDING.pullRequest.url}) landed and [@#128](${INVITES_PULL_REQUEST.url}) is ready. ${message.text}`,
  };
}

function messagesLaid(
  item: InboxItem,
  messages: readonly { readonly before: string; readonly message: InboxMessage }[],
): InboxItem {
  const thread = item.thread ?? [];

  const laid = thread.flatMap((each) => {
    const placed = messages.find(({ before }) => before === each.id);

    return placed === undefined || thread.some(({ id }) => id === placed.message.id)
      ? [each]
      : [placed.message, each];
  });

  return laid.length === thread.length ? item : { ...item, thread: laid };
}

function pullRequestChipsLaid(item: InboxItem): InboxItem {
  const thread = item.thread ?? [];

  if (thread.some(({ id }) => id === PULL_REQUEST_CHIPS_ASKED)) {
    return {
      ...item,
      thread: thread.map((each) =>
        each.id === PULL_REQUEST_CHIPS_ASKED ? pullRequestChipsAsked(each) : each,
      ),
    };
  }

  return messagesLaid(item, PULL_REQUEST_CHIPS_LAID);
}

const MACHINE_CHIPS_LAID = [
  {
    before: fixtureId(117),
    message: agentSaid(
      119,
      23 * MINUTE + MINUTE / 2,
      [
        `[@${CHARLES_MACHINE.name}](mention://machine/${CHARLES_MACHINE.id}) builds the invite screens.`,
        ...DEAN_MACHINES.map(
          ({ id, name, online }) =>
            `[@${name}](mention://machine/${id}) ${online ? "signs them" : "is away until Monday"}.`,
        ),
        "[@Nov 24, 2026](mention://date/2026-11-24) is the next build.",
      ].join("\n\n"),
    ),
  },
];

export function machineChipsAppState(state: AppStateSnapshot, on: boolean): AppStateSnapshot {
  return on ? feedItemsChanged(state, (item) => messagesLaid(item, MACHINE_CHIPS_LAID)) : state;
}

const PULL_REQUEST_CHIPS_REPLY: ManagerChatLiveMessage = {
  id: "f7a1c3e5",
  clientKey: "fixture-manager-chat-f7a1c3e5",
  seq: 14,
  authorKind: MANAGER_CHAT_AUTHOR.AGENT,
  authorUserId: null,
  authorName: "Release manager",
  text: `[@#126](${ROLES_LINK_STANDING.pullRequest.url}) landed first. [@#128](${INVITES_PULL_REQUEST.url}) waits on your review.`,
  attachments: [],
  threadRoot: MANAGER_THREAD_ROOT,
  broadcast: false,
  turnId: null,
  lineId: null,
  createdAt: MANAGER_STARTED + 24 * MINUTE,
  editedAt: null,
};

export function pullRequestChipsAppState(state: AppStateSnapshot, on: boolean): AppStateSnapshot {
  if (!on) return state;

  const laid = withChatMessages(feedItemsChanged(state, pullRequestChipsLaid), AGENT.MANAGER, [
    PULL_REQUEST_CHIPS_REPLY,
  ]);

  return {
    ...laid,
    [LIVE_READ.LINK_STANDINGS]: {
      ...laid[LIVE_READ.LINK_STANDINGS],
      [FIXTURE_IDS.WORKSPACE]: {
        ...laid[LIVE_READ.LINK_STANDINGS][FIXTURE_IDS.WORKSPACE],
        [INVITES_PULL_REQUEST.url]: { rows: INVITES_LINK_STANDING },
        [ROLES_LINK_STANDING.pullRequest.url]: { rows: ROLES_LINK_STANDING },
        [RESEND_LINK_STANDING.pullRequest.url]: { rows: RESEND_LINK_STANDING },
        [WITHDRAW_LINK_STANDING.issue.url]: { rows: WITHDRAW_LINK_STANDING },
      },
    },
  };
}

function remindedItem(item: InboxItem, reminders: InboxReminders): InboxItem {
  const until = reminders.get(item.id);

  if (until === undefined) return item;
  const { remindAt: _held, ...rest } = item;

  return until === null ? rest : { ...rest, remindAt: until };
}

export type KeptViewChoices = readonly ViewChoiceLiveRow[];

export function viewChoicesKept(kept: KeptViewChoices, write: ViewChoiceWrite): KeptViewChoices {
  const { id, key, workspaceId, value } = write;
  const standing = kept.find((row) => row.key === key && row.workspaceId === workspaceId);
  const others = kept.filter((row) => row !== standing);

  return value === null ? others : [...others, { id: standing?.id ?? id, key, workspaceId, value }];
}

export function viewChoicesAppState(
  state: AppStateSnapshot,
  kept: KeptViewChoices,
): AppStateSnapshot {
  const accountId = signedInAccountId(state.account);
  const held = state[LIVE_READ.VIEW_CHOICES];

  if (accountId === undefined || held[accountId]?.rows === kept) return state;

  return { ...state, [LIVE_READ.VIEW_CHOICES]: { ...held, [accountId]: { rows: kept } } };
}

export function agentDefaultAppState(
  state: AppStateSnapshot,
  agent: ModelChoice | undefined,
): AppStateSnapshot {
  const accountId = signedInAccountId(state.account);

  if (accountId === undefined || agent === undefined) return state;
  const held = state[LIVE_READ.ACCOUNT_PREFERENCES];

  return {
    ...state,
    [LIVE_READ.ACCOUNT_PREFERENCES]: {
      ...held,
      [accountId]: Object.fromEntries(
        Object.entries(held[accountId] ?? {}).map(([workspaceId, read]) => [
          workspaceId,
          read.rows === undefined ? read : { ...read, rows: { ...read.rows, agent } },
        ]),
      ),
    },
  };
}

export type KeptLater = readonly LaterLiveRow[];

const LATER_AGENT_NAME = "Build teammate invitations";

const RELEASE_MANAGER_NAME = "Release manager";

const CHIEF_OF_STAFF_NAME = "Chief of Staff";

const PREVIEWED_CHATS: ReadonlyMap<
  string,
  { readonly chat: AppManagerChat; readonly name: string }
> = new Map([
  [AGENT.MANAGER, { chat: MANAGER_CHAT, name: RELEASE_MANAGER_NAME }],
  [AGENT.DOCS_MANAGER, { chat: DOCS_MANAGER_CHAT, name: DOCS_MANAGER_NAME }],
]);

function fixtureQuotesOf(linked: LinkedMessageKey): PooledMessageQuotes["quotes"] {
  const held = PREVIEWED_CHATS.get(linked.agentId);
  const message = held?.chat.messages.find(({ id }) => id === linked.messageId);

  if (held === undefined || message === undefined) return [];

  return [
    {
      ...linked,
      preview: {
        authorKind: message.authorKind,
        ...(message.authorUserId === null ? undefined : { authorUserId: message.authorUserId }),
        authorName: message.authorName,
        at: message.createdAt,
        sourceKind: MESSAGE_PREVIEW_SOURCE.CHAT,
        sourceName: held.name,
        agentName: held.name,
        text: message.text,
      },
    },
  ];
}

function stagedMessageQuotes(): Readonly<
  Record<string, AppHostRead<readonly PooledMessageQuotes[]>>
> {
  return Object.fromEntries(
    DOCS_MANAGER_CHAT.messages.map(({ id, text }) => [
      messageQuotesKeyOf({ agentId: AGENT.DOCS_MANAGER, messageId: id }).value,
      {
        rows: [{ id, holderMessageId: id, quotes: messageLinksIn(text).flatMap(fixtureQuotesOf) }],
      },
    ]),
  );
}

const LATER_CHATS: ReadonlyMap<string, { readonly chat: AppManagerChat; readonly name: string }> =
  new Map([
    [AGENT.MANAGER, { chat: MANAGER_CHAT, name: RELEASE_MANAGER_NAME }],
    [AGENT.CHIEF_OF_STAFF, { chat: CHIEF_OF_STAFF_CHAT, name: CHIEF_OF_STAFF_NAME }],
  ]);

type KeptChatSends = ReadonlyMap<string, readonly ManagerChatLiveMessage[]>;

const NO_CHAT_SENDS: KeptChatSends = new Map();

function laterChatSubject(
  chatId: string,
  agentId: string = AGENT.MANAGER,
  sent: KeptChatSends = NO_CHAT_SENDS,
): LaterLiveRow["subject"] {
  const held = LATER_CHATS.get(agentId);

  const message =
    held?.chat.messages.find((each) => each.id === chatId) ??
    sent.get(agentId)?.find((each) => each.id === chatId);

  const title = held?.name ?? RELEASE_MANAGER_NAME;

  return {
    kind: LATER_SUBJECT.MESSAGE,
    messageId: message?.inboxMessageId ?? fixtureId(chatId.length + 9800),
    agentId,
    chatId,
    threadRoot: message?.threadRoot ?? null,
    itemId: null,
    taskId: null,
    title,
    authorUserId: message?.authorUserId ?? null,
    authorName: message?.authorName ?? title,
    preview: message?.text ?? "",
    sentAt: message?.createdAt ?? LANDED,
  };
}

function laterItemSubject(itemId: string, messageId: string): LaterLiveRow["subject"] {
  const held = [...INVITES_ITEMS, ...DIGEST_ITEMS, ...ROUNDING_ITEMS, ...ASKS_MANAGER_ITEMS].find(
    (each) => each.id === itemId,
  );

  const message = held?.thread?.find((each) => each.id === messageId);
  const member = message?.author === INBOX_MESSAGE_AUTHOR.MEMBER ? message.member : undefined;

  return {
    kind: LATER_SUBJECT.MESSAGE,
    messageId,
    agentId: held?.agentId ?? null,
    chatId: null,
    threadRoot: null,
    itemId,
    taskId: null,
    title: held?.title ?? null,
    authorUserId: member?.userId ?? null,
    authorName: member?.name ?? LATER_AGENT_NAME,
    preview: message?.text ?? "",
    sentAt: message?.createdAt ?? LANDED,
  };
}

function laterSubjectRow(subject: LaterSubject, sent: KeptChatSends): LaterLiveRow["subject"] {
  return "chatId" in subject
    ? laterChatSubject(subject.chatId, subject.agentId, sent)
    : laterItemSubject(subject.itemId, subject.messageId);
}

export const FIXTURE_LATER: KeptLater = [
  {
    id: "6a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c01",
    subject: laterChatSubject(MANAGER_THREAD_ROOT),
    savedAt: LANDED - 3 * HOUR,
    remindAt: LANDED - 20 * MINUTE,
    completedAt: null,
  },
  {
    id: "6a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c02",
    subject: laterItemSubject(fixtureId(2), fixtureId(102)),
    savedAt: LANDED - 2 * HOUR,
    remindAt: LANDED + DAY,
    completedAt: null,
  },
  {
    id: "6a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c03",
    subject: laterChatSubject("e0f5a612"),
    savedAt: LANDED - HOUR,
    remindAt: null,
    completedAt: null,
  },
  {
    id: "6a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c04",
    subject: laterItemSubject(fixtureId(1), fixtureId(101)),
    savedAt: LANDED - DAY,
    remindAt: LANDED - 4 * HOUR,
    completedAt: LANDED - 3 * HOUR,
  },
];

export function dueLaterKept(kept: KeptLater): KeptLater {
  const on = { kind: LATER_SUBJECT.MESSAGE, agentId: AGENT.MANAGER, chatId: MANAGER_DUE_REPLY };

  if (laterRowOn(kept, on) !== undefined) return kept;

  return [
    ...kept,
    {
      id: "6a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c05",
      subject: laterChatSubject(MANAGER_DUE_REPLY),
      savedAt: LANDED - 2 * HOUR,
      remindAt: LANDED - 10 * MINUTE,
      completedAt: null,
    },
  ];
}

export function laterPutKept(
  kept: KeptLater,
  { subject, remindAt }: LaterPutParams,
  id: string,
  now: number,
  sent: KeptChatSends,
): KeptLater {
  const standing = laterRowOn(kept, subject);

  if (standing !== undefined)
    return kept.map((row) => (row === standing ? { ...row, remindAt, completedAt: null } : row));

  return [
    { id, subject: laterSubjectRow(subject, sent), savedAt: now, remindAt, completedAt: null },
    ...kept,
  ];
}

export function laterChangeKept(
  kept: KeptLater,
  { id, remindAt, completed }: LaterChangeParams,
  now: number,
): KeptLater {
  return kept.map((row) =>
    row.id !== id
      ? row
      : {
          ...row,
          ...(remindAt === undefined ? undefined : { remindAt }),
          ...(completed === undefined ? undefined : { completedAt: completed ? now : null }),
        },
  );
}

export function laterRemoveKept(kept: KeptLater, id: string): KeptLater {
  return kept.filter((row) => row.id !== id);
}

export function laterAppState(state: AppStateSnapshot, kept: KeptLater): AppStateSnapshot {
  const accountId = signedInAccountId(state.account);
  const held = state[LIVE_READ.LATER];

  if (accountId === undefined || held[accountId]?.rows === kept) return state;

  return { ...state, [LIVE_READ.LATER]: { ...held, [accountId]: { rows: kept } } };
}

export interface ThreadReminder {
  readonly until: number | null;
  readonly messageId: string | undefined;
}

export type ThreadReminders = ReadonlyMap<string, ThreadReminder>;

export function dueThreadReminders(): ThreadReminders {
  const [thread] = MANAGER_THREADS.threads;

  if (thread === undefined) return new Map();

  return new Map([[thread.rootId, { until: thread.lastActivityAt, messageId: MANAGER_DUE_REPLY }]]);
}

export function threadRemindersAppState(
  state: AppStateSnapshot,
  reminders: ThreadReminders,
): AppStateSnapshot {
  if (reminders.size === 0) return state;

  return {
    ...state,
    [LIVE_READ.POOL_ROWS]: withReaderThreadsMapped(state, (thread) => {
      const reminder = reminders.get(thread.rootId);

      return reminder === undefined
        ? thread
        : threadReminded(thread, {
            agentId: thread.agentId,
            thread: thread.rootId,
            until: reminder.until,
            messageId: reminder.messageId,
          });
    }),
  };
}

export function inboxRemindersAppState(
  state: AppStateSnapshot,
  reminders: InboxReminders,
): AppStateSnapshot {
  if (reminders.size === 0) return state;

  return feedItemsChanged(state, (item) => remindedItem(item, reminders));
}

export interface InboxSentReply {
  readonly itemId: string;
  readonly message: InboxMessage;
  readonly files: ReadonlyMap<string, PortActResult<typeof ACT_KIND.AGENTS_INBOX_ATTACHMENT>>;
}

export type InboxSentReplies = ReadonlyMap<string, readonly InboxSentReply[]>;

export function inboxSentReply(
  payload: PortActPayload<typeof ACT_KIND.AGENTS_INBOX_MESSAGE>,
  at: number,
): InboxSentReply | undefined {
  const { itemId, clientKey, text, attachments = [], answers } = payload;

  if (clientKey === undefined || attachments.length === 0 || answers !== undefined)
    return undefined;

  const kept = attachments.map((attachment, place) => ({
    attachmentId: `${clientKey.slice(0, 24)}${place.toString(16).padStart(12, "0")}`,
    attachment,
  }));

  return {
    itemId,
    message: {
      id: clientKey,
      author: INBOX_MESSAGE_AUTHOR.MEMBER,
      member: DEAN,
      text,
      files: kept.map(({ attachmentId, attachment }) => ({
        attachmentId,
        name: attachment.name,
        mediaType: attachment.mediaType,
      })),
      clientKey,
      createdAt: at,
    },
    files: new Map(
      kept.map(({ attachmentId, attachment }) => [
        attachmentId,
        { contentType: attachment.mediaType, base64: attachment.data },
      ]),
    ),
  };
}

export function inboxSentRepliesAppState(
  state: AppStateSnapshot,
  sent: InboxSentReplies,
): AppStateSnapshot {
  if (sent.size === 0) return state;

  return feedItemsChanged(state, (item) => {
    const replies = sent.get(item.id);

    if (replies === undefined) return item;

    const thread = [...(item.thread ?? []), ...replies.map(({ message }) => message)];

    return { ...item, thread, updatedAt: replies.at(-1)?.message.createdAt ?? item.updatedAt };
  });
}

export function inboxSentFile(
  sent: InboxSentReplies,
  attachmentId: string,
): PortActResult<typeof ACT_KIND.AGENTS_INBOX_ATTACHMENT> | undefined {
  for (const replies of sent.values()) {
    for (const reply of replies) {
      const file = reply.files.get(attachmentId);

      if (file !== undefined) return file;
    }
  }

  return undefined;
}

export type InboxReadMarks = ReadonlyMap<string, boolean>;

export function inboxReadMarksAppState(
  state: AppStateSnapshot,
  marks: InboxReadMarks,
): AppStateSnapshot {
  if (marks.size === 0) return state;

  return feedItemsChanged(state, (item) => {
    const unread = marks.get(item.id);

    return unread === undefined || (item.unread === true) === unread ? item : { ...item, unread };
  });
}

export interface StagedThreadMark {
  readonly press: PortActPayload<typeof ACT_KIND.AGENTS_MARK_READ>;
  readonly at: number;
}

export type ThreadMarks = ReadonlyMap<string, ReadonlyMap<string, StagedThreadMark>>;

export function threadMarksAppState(state: AppStateSnapshot, marks: ThreadMarks): AppStateSnapshot {
  if (marks.size === 0) return state;

  return {
    ...state,
    [LIVE_READ.POOL_ROWS]: withReaderThreadsMapped(state, (thread) => {
      const staged = marks.get(thread.agentId)?.get(thread.rootId);

      if (staged === undefined) return thread;
      const { readMark, unreadFrom } = staged.press;

      return threadMarked(
        thread,
        { agentId: thread.agentId, thread: thread.rootId, readMark, unreadFrom },
        staged.at,
      );
    }),
  };
}

interface SavedMemoryWrite {
  readonly text: string;
  readonly pinned?: boolean | undefined;
}

export type SavedMemories = ReadonlyMap<string, SavedMemoryWrite>;

function machineChanged(machine: MachineLine, change: MachineChangeParams): MachineLine {
  const isDefault = change.makeDefault === true ? machine.id === change.id : machine.isDefault;

  if (machine.id !== change.id) return { ...machine, isDefault };
  const { agentsPaused, settings, ...rest } = machine;
  const paused = change.runsAgents === undefined ? agentsPaused === true : !change.runsAgents;
  const computerUse = change.computerUse ?? settings?.computerUse;

  return {
    ...rest,
    isDefault,
    ...(paused ? { agentsPaused: true as const } : undefined),
    ...(settings === undefined
      ? undefined
      : {
          settings: {
            commandMode: change.commandMode ?? settings.commandMode,
            ...(computerUse === undefined ? undefined : { computerUse }),
            alwaysAllowedApps: settings.alwaysAllowedApps.filter((app) => app !== change.removeApp),
          },
        }),
  };
}

export function changedMachinesAppState(
  state: AppStateSnapshot,
  changes: readonly MachineChangeParams[],
): AppStateSnapshot {
  const rows = MACHINES.map((machine) => changes.reduce(machineChanged, machine));

  return { ...state, [LIVE_READ.MACHINES]: { [DEAN.userId]: { rows } } };
}

export function pairedHostAppState(state: AppStateSnapshot): AppStateSnapshot {
  const rows = { hosts: [...HOSTS, PAIRED_HOST], installScriptUrl: INSTALL_SCRIPT_URL };

  return { ...state, [LIVE_READ.HOSTS]: { [DEAN.userId]: { rows } } };
}

export function machineAskAppState(
  state: AppStateSnapshot,
  answered: ReadonlySet<string>,
): AppStateSnapshot {
  return {
    ...state,
    [LIVE_READ.MACHINE_ASKS]: {
      ...state[LIVE_READ.MACHINE_ASKS],
      [DEAN.userId]: { rows: MACHINE_ASKS.filter((ask) => !answered.has(ask.id)) },
    },
  };
}

export function savedMemoriesAppState(
  state: AppStateSnapshot,
  writes: SavedMemories,
): AppStateSnapshot {
  const workspace = state[LIVE_READ.MEMORIES][FIXTURE_IDS.WORKSPACE];
  const held = workspace?.[WORKSPACE_OWN_MEMORIES];
  const rows = held?.rows;

  if (writes.size === 0 || held === undefined || rows === undefined) return state;

  const corrected = rows.map((memory) => {
    const write = writes.get(memory.id);

    if (write === undefined) return memory;
    const pinned = write.pinned ?? memory.pinned === true;

    return write.text === memory.text
      ? { ...memory, pinned }
      : savedMemory(write.text, memory, pinned);
  });

  const added = writes.get(NEW_MEMORY_ID);

  const saved =
    added === undefined || rows.some((memory) => memory.id === NEW_MEMORY_ID)
      ? corrected
      : [savedMemory(added.text, undefined, added.pinned), ...corrected];

  return {
    ...state,
    [LIVE_READ.MEMORIES]: {
      ...state[LIVE_READ.MEMORIES],
      [FIXTURE_IDS.WORKSPACE]: { ...workspace, [WORKSPACE_OWN_MEMORIES]: { ...held, rows: saved } },
    },
  };
}

export interface AgentChange {
  readonly model?: string;
  readonly effort?: string;
  readonly permissionMode?: AgentPermissionMode;
  readonly credentialSource?: AgentCredentialSource;
  readonly personalName?: string | null;
  readonly background?: ManagerBackground | null;
  readonly disabledServers?: readonly string[];
  readonly title?: string;
  readonly pinned?: boolean;
  readonly face?: ManagerFace;
  readonly archived?: boolean;
  readonly status?: AgentStatus;
  readonly isPrivate?: boolean;
}

function managerChangeOf(change: AgentChange): AgentChange {
  return change.personalName === "" ? { personalName: null } : change;
}

export type AgentChoices = ReadonlyMap<string, AgentChange>;

export function agentChangeOf(
  act: PortActCall,
): { readonly agentId: string; readonly change: AgentChange } | undefined {
  switch (act.kind) {
    case ACT_KIND.AGENTS_CHOOSE: {
      const { agentId, model, effort } = act.payload;

      return { agentId, change: { model, effort } };
    }

    case ACT_KIND.AGENTS_PERMISSION_MODE: {
      const { agentId, permissionMode } = act.payload;

      return { agentId, change: { permissionMode } };
    }

    case ACT_KIND.AGENTS_MANAGER_CHANGE: {
      const { agentId, ...change } = act.payload;

      return "instructions" in change ? undefined : { agentId, change: managerChangeOf(change) };
    }

    case ACT_KIND.AGENTS_FACE: {
      const { agentId, face } = act.payload;

      return { agentId, change: { face } };
    }

    case ACT_KIND.AGENTS_SERVERS: {
      const { agentId, disabledServers } = act.payload;

      return { agentId, change: { disabledServers } };
    }

    case ACT_KIND.AGENTS_RENAME: {
      const { agentId, title } = act.payload;

      return { agentId, change: { title } };
    }

    case ACT_KIND.AGENTS_PIN: {
      const { agentId, pinned } = act.payload;

      return { agentId, change: { pinned } };
    }

    case ACT_KIND.AGENTS_ARCHIVE: {
      const { agentId, archived } = act.payload;

      return { agentId, change: { archived } };
    }

    case ACT_KIND.AGENTS_MAKE_PRIVATE:
      return { agentId: act.payload.agentId, change: { isPrivate: true } };

    case ACT_KIND.AGENTS_MAKE_PUBLIC:
      return { agentId: act.payload.agentId, change: { isPrivate: false } };

    default:
      return undefined;
  }
}

function changedAgent<A extends AgentSummary>(agent: A, change: AgentChange): A {
  const { pinned: _pinned, archived, ...fields } = change;
  const changed = { ...agent, ...fields };

  if (archived === undefined) return changed;

  if (archived) return { ...changed, archivedAt: agent.archivedAt ?? LANDED };
  const { archivedAt: _archivedAt, ...back } = changed;

  // SAFETY: the agent less its archive mark is the agent brought back, every other field as it was.
  return back as A;
}

const CHANGED_FIELDS = [
  "model",
  "effort",
  "permissionMode",
  "credentialSource",
  "personalName",
  "disabledServers",
  "title",
  "status",
  "isPrivate",
] as const satisfies readonly Exclude<
  keyof AgentChange,
  "pinned" | "face" | "background" | "archived"
>[];

function standsOn(agent: AgentSummary, change: AgentChange): boolean {
  const { face, background, archived } = change;

  if (archived !== undefined && archived !== (agent.archivedAt !== undefined)) return false;

  if (face !== undefined && !sameManagerFace(face, agent.face)) return false;

  if (background !== undefined && background?.kind !== agent.background?.kind) return false;

  return CHANGED_FIELDS.every((key) => {
    const value = change[key];
    const held = agent[key];

    if (value === undefined) return true;

    return Arr.isArray(value) && Arr.isArray(held)
      ? value.length === held.length && value.every((each, at) => each === held[at])
      : (held ?? null) === value;
  });
}

function pinnedAgents(
  pins: NonNullable<TasksView["taskAgentPins"]>,
  agents: NonNullable<TaskListParts["taskAgents"]>,
  choices: AgentChoices,
): NonNullable<TasksView["taskAgentPins"]> {
  const kept = pins.filter(({ agentId }) => choices.get(agentId)?.pinned !== false);

  const added = agents
    .filter(({ id }) => choices.get(id)?.pinned === true && !kept.some((pin) => pin.agentId === id))
    .map(({ id, taskId }) => ({ agentId: id, taskId, pinnedAt: LANDED }));

  return [...kept, ...added];
}

function pinsStand(pins: NonNullable<TasksView["taskAgentPins"]>, choices: AgentChoices): boolean {
  return [...choices].every(
    ([agentId, change]) =>
      change.pinned === undefined || pins.some((pin) => pin.agentId === agentId) === change.pinned,
  );
}

export function chosenTasksView(list: ListedTasksView, choices: AgentChoices): ListedTasksView {
  const agents = list.taskAgents ?? [];
  const pins = list.taskAgentPins ?? [];

  const agentsStand = agents.every((agent) => {
    const change = choices.get(agent.id);

    return change === undefined || standsOn(agent, change);
  });

  if (agentsStand && pinsStand(pins, choices)) return list;

  return {
    ...list,
    taskAgents: agents.map((agent) => {
      const change = choices.get(agent.id);

      return change === undefined ? agent : changedAgent(agent, change);
    }),
    taskAgentPins: pinnedAgents(pins, agents, choices),
  };
}

function stagedItem(itemId: string): InboxItem | undefined {
  return [...INBOXES.values(), ...Object.values(ASKS_AGENT_INBOXES)]
    .flat()
    .find((each) => each.id === itemId);
}

function stagedAgent(agentId: string): AgentSummary | undefined {
  return stagedAgents().find((each) => each.id === agentId);
}

function stagedAgents(): readonly AgentSummary[] {
  return [
    ...AGENTS.values(),
    MANAGER,
    CHIEF_OF_STAFF,
    RELAY_CHIEF_OF_STAFF,
    ...PLACED_MANAGERS,
    DESCRIPTION_AGENT,
    STEERED_AGENT,
    NOTICES_AGENT,
    USAGE_LIMIT_AGENT,
    LIMITED_MANAGER,
    THINKING_AGENT,
    TODOS_AGENT,
    ORCHESTRATOR,
    WORKER_AGENT,
    ...ENDED_AGENTS,
    FALLBACKS_AGENT,
    FAILED_ALERTS_AGENT,
    FLAKE_CHECK_AGENT,
    ...SWEEP_AGENTS,
  ];
}

const privateManagers = new Set<string>([
  AGENT.DOCS_MANAGER,
  AGENT.CHIEF_OF_STAFF,
  AGENT.RELAY_CHIEF_OF_STAFF,
]);

function stagedAgentPage(held: AgentSummary): AgentPage {
  const task = [...OWN_TASKS, ...LISTED_TASKS, INVITES_TASK].find(
    (each) => each.id === held.taskId,
  );

  const repositories: readonly string[] =
    held.id === AGENT.MANAGER
      ? MANAGER_REPOSITORIES
      : task?.repository == null
        ? []
        : [task.repository];

  const { isPrivate: _, ...rest } = held;

  return {
    ...rest,
    automationId: null,
    workspaceId: FIXTURE_IDS.WORKSPACE,
    repository: repositories[0] ?? null,
    repositories,
    ...(privateManagers.has(held.id) ? { isPrivate: true } : undefined),
  };
}

const AUTOMATION = {
  DIGEST: "9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c01",
  CHECKS: "9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c02",
  DEPLOY: "9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c03",
  ROUNDING: "9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c04",
} as const;

const ROUNDING_DUE = Math.floor((LANDED - 4 * DAY) / HOUR) * HOUR;
const ROUNDING_AT = new Date(ROUNDING_DUE).toISOString().slice(0, 16);

const DIGEST_SCHEDULE = { cron: "0 9 * * 1", timezone: "UTC" } as const;

function digestDue(after: number): number {
  return nextScheduledRun(DIGEST_SCHEDULE, new Date(after))?.getTime() ?? after;
}

const DIGEST_DUE = {
  NEXT: digestDue(LANDED),
  LAST: digestDue(LANDED - 7 * DAY),
  BEFORE: digestDue(LANDED - 14 * DAY),
} as const;

function automationRun(
  n: number,
  ago: number,
  firing: AutomationRunSummary["firing"],
  agent: AutomationRunSummary["agent"],
  patch: Partial<AutomationRunSummary> = {},
): AutomationRunSummary {
  const firedAt = LANDED - ago;

  return {
    id: fixtureId(0x7000 + n),
    firing,
    status: AUTOMATION_RUN_STATUS.STARTED,
    reason: null,
    agent,
    firedAt,
    settledAt: firedAt + 4 * MINUTE,
    ...patch,
  };
}

const AUTOMATION_RUNS: ReadonlyMap<string, readonly AutomationRunSummary[]> = new Map([
  [
    AUTOMATION.DIGEST,
    [
      automationRun(
        1,
        LANDED - DIGEST_DUE.LAST,
        { kind: AUTOMATION_FIRING.SCHEDULE, dueAt: DIGEST_DUE.LAST },
        { id: AGENT.DIGEST, title: "Send the weekly digest", status: AGENT_STATUS.RUNNING },
      ),
      automationRun(
        2,
        LANDED - DIGEST_DUE.BEFORE,
        { kind: AUTOMATION_FIRING.SCHEDULE, dueAt: DIGEST_DUE.BEFORE },
        null,
        { status: AUTOMATION_RUN_STATUS.SKIPPED, reason: AUTOMATION_RUN_REASON.CONCURRENCY },
      ),
    ],
  ],
  [
    AUTOMATION.CHECKS,
    [
      automationRun(
        3,
        20 * MINUTE,
        { kind: AUTOMATION_FIRING.MANUAL, userId: DEAN.userId },
        { id: AGENT.INVITES, title: "Build teammate invitations", status: AGENT_STATUS.RUNNING },
        { settledAt: null },
      ),
      automationRun(
        4,
        DAY,
        {
          kind: AUTOMATION_FIRING.GITHUB,
          event: GITHUB_TRIGGER_EVENT.CHECK_FAILED,
          repository: "stageinc/ledger",
          branch: "rounding",
        },
        { id: AGENT.ROUNDING, title: "Fix ledger rounding", status: AGENT_STATUS.COMPLETED },
      ),
    ],
  ],
  [
    AUTOMATION.ROUNDING,
    [
      automationRun(
        6,
        LANDED - ROUNDING_DUE,
        { kind: AUTOMATION_FIRING.SCHEDULE, dueAt: ROUNDING_DUE },
        { id: AGENT.ROUNDING, title: "Fix ledger rounding", status: AGENT_STATUS.COMPLETED },
      ),
    ],
  ],
  [
    AUTOMATION.DEPLOY,
    [
      automationRun(5, 3 * HOUR, { kind: AUTOMATION_FIRING.WEBHOOK, bytes: 1824 }, null, {
        status: AUTOMATION_RUN_STATUS.FAILED,
        reason: AUTOMATION_RUN_REASON.CREDENTIAL_MISSING,
      }),
    ],
  ],
]);

function newestRun(automationId: string): AutomationRunSummary | null {
  return AUTOMATION_RUNS.get(automationId)?.[0] ?? null;
}

const AUTOMATION_COMMON = {
  taskId: null,
  taskName: null,
  workspaceId: FIXTURE_IDS.WORKSPACE,
  pausedReason: null,
  target: { kind: AUTOMATION_TARGET.NEW_AGENT },
  creatorId: DEAN.userId,
  mine: true,
} as const;

const AUTOMATIONS: readonly AutomationSummary[] = [
  {
    ...AUTOMATION_COMMON,
    id: AUTOMATION.DEPLOY,
    name: "Check each deploy",
    enabled: false,
    trigger: { kind: AUTOMATION_TRIGGER.WEBHOOK },
    action: {
      kind: AUTOMATION_ACTION.AGENT,
      prompt:
        "Open the release the webhook names, read its error rate for an hour, and roll it back if it doubled.",
    },
    nextRunAt: null,
    lastRun: newestRun(AUTOMATION.DEPLOY),
    createdAt: LANDED - 9 * DAY,
    scope: AUTOMATION_SCOPE.PERSONAL,
    repositories: ["stageinc/vespin"],
    webhookUrl: `https://vespin.dev/api/automations/webhook?id=${AUTOMATION.DEPLOY}`,
  },
  {
    ...AUTOMATION_COMMON,
    id: AUTOMATION.CHECKS,
    name: "Fix failing checks",
    enabled: true,
    trigger: { kind: AUTOMATION_TRIGGER.GITHUB, event: GITHUB_TRIGGER_EVENT.CHECK_FAILED },
    action: {
      kind: AUTOMATION_ACTION.AGENT,
      prompt:
        "Read the failed check's log, fix what broke on the branch, and push the fix to its pull request.",
    },
    nextRunAt: null,
    lastRun: newestRun(AUTOMATION.CHECKS),
    createdAt: LANDED - 16 * DAY,
    scope: AUTOMATION_SCOPE.WORKSPACE,
    repositories: ["stageinc/vespin", "stageinc/ledger"],
  },
  {
    ...AUTOMATION_COMMON,
    id: AUTOMATION.DIGEST,
    name: "Weekly digest",
    enabled: true,
    trigger: { kind: AUTOMATION_TRIGGER.SCHEDULE, ...DIGEST_SCHEDULE },
    action: {
      kind: AUTOMATION_ACTION.AGENT,
      prompt:
        "Summarize what merged and what is still open this week, and post it to the team's digest.",
    },
    nextRunAt: DIGEST_DUE.NEXT,
    lastRun: newestRun(AUTOMATION.DIGEST),
    target: { kind: AUTOMATION_TARGET.SAME_AGENT, agentId: AGENT.MANAGER },
    createdAt: LANDED - 30 * DAY,
    scope: AUTOMATION_SCOPE.WORKSPACE,
    repositories: ["stageinc/vespin"],
  },
  {
    ...AUTOMATION_COMMON,
    id: AUTOMATION.ROUNDING,
    name: "Fix ledger rounding before the close",
    enabled: false,
    trigger: { kind: AUTOMATION_TRIGGER.SCHEDULE, at: ROUNDING_AT, timezone: "UTC" },
    action: {
      kind: AUTOMATION_ACTION.AGENT,
      prompt: "Fix the ledger's rounding of split invoices before the month closes.",
    },
    nextRunAt: null,
    lastRun: newestRun(AUTOMATION.ROUNDING),
    createdAt: LANDED - 6 * DAY,
    scope: AUTOMATION_SCOPE.WORKSPACE,
    repositories: ["stageinc/ledger"],
  },
];

export type AutomationSwitches = ReadonlyMap<string, boolean>;

const SWITCHED = new WeakMap<AutomationSwitches, AppStateSnapshot[typeof LIVE_READ.AUTOMATIONS]>();

const HELD_RUNS: AppStateSnapshot[typeof LIVE_READ.AUTOMATION_RUNS] = Object.fromEntries(
  [...AUTOMATION_RUNS].map(([id, runs]) => [id, { rows: runs }]),
);

const HELD_WORKSPACE_RUNS: AppStateSnapshot[typeof LIVE_READ.AUTOMATION_WORKSPACE_RUNS] = {
  [FIXTURE_IDS.WORKSPACE]: {
    rows: AUTOMATIONS.flatMap((automation) =>
      (AUTOMATION_RUNS.get(automation.id) ?? []).map((run) => ({
        ...run,
        automation: { id: automation.id, name: automation.name },
      })),
    ).toSorted((a, b) => b.firedAt - a.firedAt),
  },
};

export function inboxAutomationsAppState(
  state: AppStateSnapshot,
  switches: AutomationSwitches,
): AppStateSnapshot {
  if (!STAGED_PROFILES.has(state.run.profile)) return state;
  let held = SWITCHED.get(switches);

  if (held === undefined) {
    const rows = AUTOMATIONS.map((automation) => {
      const enabled = switches.get(automation.id);

      return enabled === undefined ? automation : { ...automation, enabled };
    });

    held = { [FIXTURE_IDS.WORKSPACE]: { rows } };
    SWITCHED.set(switches, held);
  }

  return {
    ...state,
    [LIVE_READ.AUTOMATIONS]: { ...state[LIVE_READ.AUTOMATIONS], ...held },
    [LIVE_READ.AUTOMATION_RUNS]: { ...state[LIVE_READ.AUTOMATION_RUNS], ...HELD_RUNS },
    [LIVE_READ.AUTOMATION_WORKSPACE_RUNS]: {
      ...state[LIVE_READ.AUTOMATION_WORKSPACE_RUNS],
      ...HELD_WORKSPACE_RUNS,
    },
  };
}

export function automationSwitchOf(
  act: PortActCall,
): { readonly automationId: string; readonly enabled: boolean } | undefined {
  if (act.kind !== ACT_KIND.AUTOMATIONS_CHANGE) return undefined;
  const { automationId, change } = act.payload;

  return change.enabled === undefined ? undefined : { automationId, enabled: change.enabled };
}

const followersOfManager = new Map<string, readonly AgentFollowerWire[]>([
  ...[AGENT.MANAGER, AGENT.DOCS_MANAGER, AGENT.TRIAGE_MANAGER].map(
    (agentId): [string, readonly AgentFollowerWire[]] => [
      agentId,
      [
        { userId: DEAN.userId, owner: true, machines: true },
        { userId: CHARLES.userId, owner: false, machines: true },
      ],
    ],
  ),
  [AGENT.ALERTS_MANAGER, [{ userId: CHARLES.userId, owner: true, machines: true }]],
]);

function followersMoved(
  agentId: string,
  move: (followers: readonly AgentFollowerWire[]) => readonly AgentFollowerWire[],
): AgentFollowersAnswerView {
  const held = followersOfManager.get(agentId);

  if (held === undefined) return { failure: AGENT_FOLLOWER_FAILURE.NOT_FOUND };
  const followers = move(held);
  followersOfManager.set(agentId, followers);

  return { agentId, followers };
}

const managerVariables: WorkspaceEnvironmentAnswer["variables"] = [
  {
    name: "CMS_API_TOKEN",
    secret: true,
    createdAt: LANDED - 6 * DAY,
    updatedAt: LANDED - 2 * HOUR,
    createdBy: CHARLES,
    updatedBy: DEAN,
  },
  {
    name: "DOCS_REGION",
    secret: false,
    value: "us-east-1",
    createdAt: LANDED - 6 * DAY,
    updatedAt: LANDED - 6 * DAY,
    createdBy: DEAN,
  },
];

const variablesOfManager = new Map<string, typeof managerVariables>([
  [AGENT.MANAGER, []],
  [AGENT.DOCS_MANAGER, managerVariables],
]);

function variablesMoved(
  agentId: string,
  move: (variables: typeof managerVariables) => typeof managerVariables,
): AgentEnvironmentAnswerView {
  const held = variablesOfManager.get(agentId);

  if (held === undefined) return { failure: AGENT_ENVIRONMENT_FAILURE.NOT_FOUND };
  const variables = move(held);
  variablesOfManager.set(agentId, variables);

  return { variables };
}

function managerVariablesAnswer(agentId: string): AgentEnvironmentAnswerView {
  return variablesMoved(agentId, (variables) => variables);
}

function managerVariablesSaved({
  agentId,
  secret,
  variables,
}: PortActPayload<typeof ACT_KIND.AGENTS_ENVIRONMENT_SAVE>): AgentEnvironmentAnswerView {
  return variablesMoved(agentId, (held) => {
    const saved = variables.map(({ name, value }) => {
      const standing = held.find((each) => each.name === name);

      return { name, value, standing, hidden: secret || standing?.secret === true };
    });

    const names = new Set(saved.map(({ name }) => name));

    return [
      ...held.filter((each) => !names.has(each.name)),
      ...saved.map(({ name, value, standing, hidden }) => ({
        name,
        secret: hidden,
        ...(hidden ? undefined : { value }),
        createdAt: standing?.createdAt ?? LANDED,
        updatedAt: LANDED,
        createdBy: standing?.createdBy ?? DEAN,
        ...(standing === undefined ? undefined : { updatedBy: DEAN }),
      })),
    ];
  });
}

function managerVariableDeleted(agentId: string, name: string): AgentEnvironmentAnswerView {
  return variablesMoved(agentId, (variables) => variables.filter((each) => each.name !== name));
}

let managerSlackHandle = "Release manager";

const SLACK_CHANNEL_NAMES = ["general", "releases"] as const;

function managerSlackRenamed({
  agentId,
  handle,
}: PortActPayload<typeof ACT_KIND.SLACK_MANAGER_APP_RENAME>): PortActResult<
  typeof ACT_KIND.SLACK_MANAGER_APP_RENAME
> {
  if (agentId !== AGENT.MANAGER) return { failure: AGENT_CALL_FAILURE.NOT_FOUND };
  const clashingChannel = slackHandleClashingChannel(handle, SLACK_CHANNEL_NAMES);

  if (clashingChannel !== undefined) return { handle: null, clashingChannel };
  managerSlackHandle = handle;

  return { handle };
}

const managerPeople = new Map<string, readonly ManagerMemberWire[]>(
  [
    { agentId: AGENT.MANAGER, ownerId: DEAN.userId },
    { agentId: AGENT.DOCS_MANAGER, ownerId: DEAN.userId },
    { agentId: AGENT.TRIAGE_MANAGER, ownerId: DEAN.userId },
    { agentId: AGENT.ALERTS_MANAGER, ownerId: CHARLES.userId },
  ].map(({ agentId, ownerId }) => [
    agentId,
    [DEAN, CHARLES].map(({ userId }) => ({ userId, owner: userId === ownerId })),
  ]),
);

function membersMoved(
  agentId: string,
  move: (members: readonly ManagerMemberWire[]) => readonly ManagerMemberWire[],
): ManagerMembersAnswerView {
  const held = managerPeople.get(agentId);

  if (held === undefined) return { failure: MANAGER_MEMBER_FAILURE.NOT_FOUND };
  const members = move(held);
  managerPeople.set(agentId, members);

  const taskCount = [...OWN_TASKS, ...LISTED_TASKS].filter(
    (task) => task.manager?.agentId === agentId,
  ).length;

  return { agentId, members, taskCount };
}

const serversOfManager = new Map<string, readonly string[]>([
  [
    AGENT.MANAGER,
    [...(INTEGRATIONS.accounts ?? []).map((each) => each.connection), "docs-search", "team-wiki"],
  ],
  [AGENT.DOCS_MANAGER, [INTEGRATION_PROVIDER.GITHUB, INTEGRATION_PROVIDER.LINEAR]],
  [AGENT.TRIAGE_MANAGER, [INTEGRATION_PROVIDER.GITHUB, INTEGRATION_PROVIDER.LINEAR]],
  [
    AGENT.ALERTS_MANAGER,
    [
      INTEGRATION_PROVIDER.GITHUB,
      INTEGRATION_PROVIDER.LINEAR,
      INTEGRATION_PROVIDER.SENTRY,
      INTEGRATION_PROVIDER.SLACK,
      INTEGRATION_PROVIDER.POSTHOG,
    ],
  ],
]);

function serversAllowed(
  agentId: string,
  allowedServers = serversOfManager.get(agentId),
): ManagerServersAnswerView {
  if (allowedServers === undefined) return { failure: MANAGER_MEMBER_FAILURE.NOT_FOUND };
  serversOfManager.set(agentId, allowedServers);

  return { allowedServers };
}

function followerAdded(userId: string) {
  return (followers: readonly AgentFollowerWire[]) =>
    followers.some((each) => each.userId === userId)
      ? followers
      : [...followers, { userId, owner: false, machines: false }];
}

function followerRemoved(userId: string) {
  return (followers: readonly AgentFollowerWire[]) =>
    followers.filter((each) => each.owner || each.userId !== userId);
}

type StagedAnswer<Kind extends PortActKind> = (
  payload: PortActPayload<Kind>,
) => PortActResult<Kind>;

type StagedAnswers = { readonly [Kind in PortActKind]?: StagedAnswer<Kind> };

const DICTATED_WORDS = "Run the invite tests again.";

function fixturePictureRead(picture: PictureSourceParams) {
  switch (picture.owner) {
    case PICTURE_OWNER.AGENT:
      return fixtureAgentPicture(picture.pictureId, MP4_TYPE);
    case PICTURE_OWNER.INBOX:
      return ANSWERS[ACT_KIND.AGENTS_INBOX_ATTACHMENT]?.({
        itemId: picture.itemId,
        attachmentId: picture.attachmentId,
        playable: MP4_TYPE,
      });
    case PICTURE_OWNER.TASK:
      return ANSWERS[ACT_KIND.TASKS_PICTURE_READ]?.({
        taskId: picture.taskId,
        attachmentId: picture.attachmentId,
      });
  }
}

function fixturePictureSource(picture: PictureSourceParams): PictureSourceView {
  const read = fixturePictureRead(picture);

  if (read === undefined || !("base64" in read)) {
    return { failure: PICTURE_SOURCE_FAILURE.UNOFFERED };
  }

  return { uri: `data:${read.contentType};base64,${read.base64}` };
}

const LINK_PREVIEWS: ReadonlyMap<string, LinkPreviewView> = new Map([
  [
    LINKED.ISSUE,
    {
      preview: {
        url: LINKED.ISSUE,
        title: "Invite a teammate by email",
        description:
          "Members wait on an admin to add a teammate. Let any member send an invite that expires after a week.",
        facts: ["REL-42", "In Progress", "Charles Pan"],
        at: LANDED - 2 * HOUR,
        connected: true,
      },
    },
  ],
  [
    LINKED.PAGE,
    {
      preview: {
        url: LINKED.PAGE,
        title: "Launch plan",
        description:
          "Goal: ship invites on Thursday with the digest. Post on X, update the changelog, and record a walkthrough.",
        facts: ["Relay › Launches"],
        at: LANDED - 5 * HOUR,
        connected: true,
      },
    },
  ],
]);

type FixtureMessageHit = Omit<MessageSearchHit, "rank" | "marks">;

function fixtureContextLine(text: string | undefined): string | null {
  const line = text
    ?.split("\n")
    .map((each) => each.replace(/\s+/gu, " ").trim())
    .find((each) => each !== "");

  if (line === undefined) return null;
  const characters = Array.from(line);

  return characters.length <= MESSAGE_SEARCH_LIMITS.CONTEXT_CHARS
    ? line
    : `${characters
        .slice(0, MESSAGE_SEARCH_LIMITS.CONTEXT_CHARS - 1)
        .join("")
        .trimEnd()}…`;
}

function fixtureContext<Said extends { readonly id: string; readonly text: string }>(
  stream: readonly Said[],
  id: string,
): MessageSearchContext {
  const said = stream.filter((each) => each.id === id || each.text.trim() !== "");
  const at = said.findIndex((each) => each.id === id);

  return {
    before: fixtureContextLine(said[at - 1]?.text),
    after: fixtureContextLine(said[at + 1]?.text),
  };
}

function chatHit(chatId: string, n: number): FixtureMessageHit {
  const messages = MANAGER_CHAT.messages.toSorted((first, second) => first.seq - second.seq);
  const message = messages.find((each) => each.id === chatId);

  if (message === undefined) throw new Error(`No fixture chat message ${chatId}`);

  const root = message.threadRoot;

  const stream = messages.filter((each) =>
    root === null ? each.threadRoot === null : each.threadRoot === root || each.id === root,
  );

  return {
    kind: root === null ? MESSAGE_SEARCH_KIND.MANAGER_CHAT : MESSAGE_SEARCH_KIND.MANAGER_THREAD,
    field: MESSAGE_SEARCH_FIELD.MESSAGE,
    id: fixtureId(n),
    placeId: AGENT.MANAGER,
    placeName: RELEASE_MANAGER_NAME,
    workspaceId: FIXTURE_IDS.WORKSPACE,
    agentId: AGENT.MANAGER,
    chatId,
    threadRoot: root,
    itemId: null,
    taskId: null,
    taskNumber: null,
    authorKind: message.authorKind,
    authorUserId: message.authorUserId,
    authorName: message.authorName,
    at: message.createdAt,
    snippet: message.text,
    context: fixtureContext(stream, chatId),
    agentModel: MANAGER.model,
    agentFace: MANAGER.face ?? null,
    taskStatus: null,
    itemKind: null,
  };
}

interface FixtureHitPlace {
  readonly items: readonly InboxItem[];
  readonly itemId: string;
  readonly agentName: string;
  readonly agent?: AgentSummary | undefined;
  readonly task: { readonly id: string; readonly number: number } | null;
}

function itemHits(place: FixtureHitPlace, ...ns: readonly number[]): readonly FixtureMessageHit[] {
  const item = place.items.find((each) => each.id === place.itemId);

  if (item === undefined) throw new Error(`No fixture Inbox item ${place.itemId}`);

  const thread = (item.thread ?? []).toSorted(
    (first, second) => first.createdAt - second.createdAt,
  );

  return ns.map((n) => {
    const message = thread.find((each) => each.id === fixtureId(n));

    if (message === undefined) throw new Error(`No fixture Inbox message ${n}`);

    const member = message.author === INBOX_MESSAGE_AUTHOR.MEMBER ? message.member : undefined;

    return {
      kind: MESSAGE_SEARCH_KIND.INBOX_THREAD,
      field: MESSAGE_SEARCH_FIELD.MESSAGE,
      id: message.id,
      placeId: item.id,
      placeName: item.title,
      workspaceId: FIXTURE_IDS.WORKSPACE,
      agentId: item.agentId,
      chatId: null,
      threadRoot: null,
      itemId: item.id,
      taskId: place.task?.id ?? null,
      taskNumber: place.task?.number ?? null,
      authorKind: member === undefined ? MANAGER_CHAT_AUTHOR.AGENT : MANAGER_CHAT_AUTHOR.PERSON,
      authorUserId: member?.userId ?? null,
      authorName: member?.name ?? place.agentName,
      at: message.createdAt,
      snippet: message.text,
      context: fixtureContext(thread, message.id),
      agentModel: place.agent?.model ?? null,
      agentFace: place.agent?.face ?? null,
      taskStatus: null,
      itemKind: inboxLineKind(inboxRowOf(item)),
    };
  });
}

function taskHit(taskId: string): FixtureMessageHit {
  const task = OWN_TASKS.find((each) => each.id === taskId);

  if (task === undefined) throw new Error(`No fixture task ${taskId}`);

  return {
    kind: MESSAGE_SEARCH_KIND.TASK,
    field: MESSAGE_SEARCH_FIELD.TITLE,
    id: task.id,
    placeId: task.id,
    placeName: task.name,
    workspaceId: task.workspaceId,
    agentId: null,
    chatId: null,
    threadRoot: null,
    itemId: null,
    taskId: task.id,
    taskNumber: task.number ?? null,
    authorKind: MANAGER_CHAT_AUTHOR.PERSON,
    authorUserId: task.createdBy?.userId ?? null,
    authorName: task.createdBy?.name ?? null,
    at: task.updatedAt,
    snippet: task.name,
    agentModel: null,
    agentFace: null,
    taskStatus: task.status ?? null,
    itemKind: null,
  };
}

const ROUNDING_TASK = { id: TASK.ROUNDING, number: 41 } as const;

const ROUNDING_AGENT = "Fix ledger rounding";

const FIXTURE_MESSAGE_HITS: readonly FixtureMessageHit[] = [
  chatHit(MANAGER_ASKED.SWEEP, 9101),
  chatHit(MANAGER_ASKED.FLAKE, 9103),
  chatHit("c81f0b37", 9102),
  chatHit("f2b8d415", 9104),
  ...itemHits(
    {
      items: ROUNDING_ITEMS,
      itemId: fixtureId(22),
      agentName: ROUNDING_AGENT,
      agent: AGENTS.get(TASK.ROUNDING),
      task: ROUNDING_TASK,
    },
    320,
    321,
  ),
  ...itemHits(
    {
      items: ROUNDING_ITEMS,
      itemId: fixtureId(23),
      agentName: ROUNDING_AGENT,
      agent: AGENTS.get(TASK.ROUNDING),
      task: ROUNDING_TASK,
    },
    330,
    331,
  ),
  ...itemHits(
    {
      items: AGENT_INBOXES[AGENT.MANAGER],
      itemId: fixtureId(60),
      agentName: RELEASE_MANAGER_NAME,
      agent: MANAGER,
      task: null,
    },
    600,
  ),
  ...itemHits(
    {
      items: AGENT_INBOXES[AGENT.MANAGER],
      itemId: fixtureId(62),
      agentName: RELEASE_MANAGER_NAME,
      agent: MANAGER,
      task: null,
    },
    620,
    621,
  ),
  taskHit(TASK.ROUNDING),
  taskHit(TASK.DIGEST),
];

function fixtureWordsOf(text: string): readonly (readonly [number, number])[] {
  return [...text.matchAll(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu)].map(
    (match) => [match.index, match.index + match[0].length] as const,
  );
}

function fixtureMarks(snippet: string, words: readonly string[]): MessageSearchHit["marks"] {
  const lower = snippet.toLowerCase();

  return fixtureWordsOf(snippet).filter(([start, end]) =>
    words.some((word) => lower.slice(start, end).startsWith(word)),
  );
}

function fixtureFinds(snippet: string, words: readonly string[]): boolean {
  const lower = snippet.toLowerCase();
  const said = fixtureWordsOf(snippet).map(([start, end]) => lower.slice(start, end));

  return words.every((word) => said.some((each) => each.startsWith(word)));
}

function byPlace(hits: readonly FixtureMessageHit[]): readonly FixtureMessageHit[] {
  const places = new Map<string, FixtureMessageHit[]>();

  for (const hit of hits) places.set(hit.placeId, [...(places.get(hit.placeId) ?? []), hit]);

  return [...places.values()].flatMap((placed) =>
    placed.slice(0, MESSAGE_SEARCH_LIMITS.HITS_A_PLACE),
  );
}

const decodeFixtureFilters = Schema.decodeUnknownOption(
  Schema.fromJsonString(messageSearchFiltersSchema),
);

function namedLike(name: string | null, wanted: string): boolean {
  return name?.toLowerCase().includes(wanted.toLowerCase()) === true;
}

function fixtureFromMatches(
  hit: FixtureMessageHit,
  from: NonNullable<MessageSearchWireFilters["from"]>[number],
): boolean {
  switch (from.kind) {
    case MESSAGE_SEARCH_FROM.AGENTS:
      return hit.authorKind === MANAGER_CHAT_AUTHOR.AGENT;
    case MESSAGE_SEARCH_FROM.AGENT:
      return hit.authorKind === MANAGER_CHAT_AUTHOR.AGENT && namedLike(hit.authorName, from.name);
    case MESSAGE_SEARCH_FROM.MEMBER:
      return hit.authorKind === MANAGER_CHAT_AUTHOR.PERSON && namedLike(hit.authorName, from.name);
  }
}

function fixtureInMatches(
  hit: FixtureMessageHit,
  place: NonNullable<MessageSearchWireFilters["in"]>[number],
): boolean {
  switch (place.kind) {
    case MESSAGE_SEARCH_IN.INBOX:
      return hit.kind === MESSAGE_SEARCH_KIND.INBOX_THREAD;
    case MESSAGE_SEARCH_IN.MANAGER:
      return (
        (hit.kind === MESSAGE_SEARCH_KIND.MANAGER_CHAT ||
          hit.kind === MESSAGE_SEARCH_KIND.MANAGER_THREAD) &&
        namedLike(hit.placeName, place.name)
      );
    case MESSAGE_SEARCH_IN.TASK:
      return hit.taskNumber !== null && place.key.endsWith(`-${hit.taskNumber}`);
  }
}

function fixtureFiltersMatch(hit: FixtureMessageHit, filters: MessageSearchWireFilters): boolean {
  const { from = [], in: places = [], after, before } = filters;

  return (
    (from.length === 0 || from.some((each) => fixtureFromMatches(hit, each))) &&
    (places.length === 0 || places.some((each) => fixtureInMatches(hit, each))) &&
    (after === undefined || hit.at >= after) &&
    (before === undefined || hit.at < before)
  );
}

function fixtureMessageSearch({
  query,
  filters,
  sort,
  workspaceId,
}: MessageSearchParams): MessageSearchActAnswer {
  const words = fixtureWordsOf(query).map(([start, end]) => query.slice(start, end).toLowerCase());

  if (words.length === 0 && filters === undefined) return { hits: [] };

  const wanted =
    filters === undefined ? {} : Option.getOrElse(decodeFixtureFilters(filters), () => ({}));

  const found = FIXTURE_MESSAGE_HITS.filter(
    (hit) =>
      (workspaceId === undefined || hit.workspaceId === workspaceId) &&
      fixtureFinds(hit.snippet, words) &&
      fixtureFiltersMatch(hit, wanted),
  );

  const ordered =
    words.length === 0 || sort === MESSAGE_SEARCH_SORT.NEWEST
      ? byPlace(found.toSorted((first, second) => second.at - first.at))
      : byPlace(found);

  return {
    hits: ordered.map((hit, rank) => ({ ...hit, rank, marks: fixtureMarks(hit.snippet, words) })),
  };
}

const ANSWERS: StagedAnswers = {
  [ACT_KIND.TASKS_LINK_PREVIEW]: ({ url }) =>
    LINK_PREVIEWS.get(url) ?? { refused: LINK_PREVIEW_REFUSAL.UNREAD },
  [ACT_KIND.AUTOMATIONS_CHANGE]: ({ automationId, change }) => {
    const automation = AUTOMATIONS.find((each) => each.id === automationId);

    if (automation === undefined) return { failure: AUTOMATION_CALL_FAILURE.NOT_FOUND };

    return { automation: { ...automation, enabled: change.enabled ?? automation.enabled } };
  },
  [ACT_KIND.AUTOMATIONS_RUN]: ({ automationId, payload, replayRunId }) =>
    AUTOMATIONS.some((each) => each.id === automationId)
      ? {
          run: automationRun(
            0,
            0,
            payload !== undefined
              ? {
                  kind: AUTOMATION_FIRING.WEBHOOK,
                  bytes: new TextEncoder().encode(payload).byteLength,
                }
              : replayRunId !== undefined
                ? { kind: AUTOMATION_FIRING.WEBHOOK, bytes: 1420 }
                : { kind: AUTOMATION_FIRING.MANUAL, userId: DEAN.userId },
            null,
            {
              status: AUTOMATION_RUN_STATUS.QUEUED,
              settledAt: null,
            },
          ),
        }
      : { failure: AUTOMATION_CALL_FAILURE.NOT_FOUND },
  [ACT_KIND.DICTATION_TRANSCRIBE]: () => ({ text: DICTATED_WORDS }),
  [ACT_KIND.WORKSPACE_SANDBOX_SIZE_READ]: () => CLOUD_ENVIRONMENT.SIZE,
  [ACT_KIND.WORKSPACE_SANDBOX_SIZE_PUT]: ({ vcpus }) => ({ vcpus }),
  [ACT_KIND.WORKSPACE_SANDBOX_SETUP_READ]: () => CLOUD_ENVIRONMENT.SETUP,
  [ACT_KIND.MACHINE_ASK_ANSWER]: ({ decision, note }) =>
    note === undefined ? { decision } : { decision, note },
  [ACT_KIND.MACHINES_CHANGE]: () => ({ done: true as const }),
  [ACT_KIND.HOSTS_PAIRING_READ]: ({ code }) => pairingAnswer(code, PENDING_PAIRING),
  [ACT_KIND.HOSTS_PAIRING_APPROVE]: ({ code }) => pairingAnswer(code, { deviceId: PAIRED_HOST.id }),
  [ACT_KIND.HOSTS_PAIRING_DENY]: ({ code }) => pairingAnswer(code, { done: true as const }),
  [ACT_KIND.GEMINI_PLAN_START]: () => ({
    loginId: "gemini-login",
    intervalSeconds: 3,
    expiresAt: LANDED + 10 * MINUTE,
    loginUrl: "https://accounts.google.com/",
  }),
  [ACT_KIND.GEMINI_PLAN_CODE]: () => ({ outcome: GEMINI_PLAN_LOGIN.CONNECTED }),
  [ACT_KIND.GEMINI_PLAN_CANCEL]: () => ({ outcome: GEMINI_PLAN_LOGIN.CANCELED }),
  [ACT_KIND.INTEGRATIONS_RENAME]: ({ provider, connection, label }) => ({
    account: { provider, connection, label, status: INTEGRATION_STATUS.CONNECTED },
  }),
  [ACT_KIND.INSTALLED_SKILLS_PREVIEW]: ({ text }) => skillPreviewOf(text),
  [ACT_KIND.INSTALLED_SKILLS_DRAFT]: ({ text, skill }) => skillDraftOf(text, skill),
  [ACT_KIND.INSTALLED_SKILLS_CREATE]: ({ form, scope, workspaceId }) => ({
    skill: {
      ...installedSkill(form.name, form.description),
      scope,
      ...(scope === INSTALLED_SKILL_SCOPE.WORKSPACE ? { workspaceId } : undefined),
    },
  }),
  [ACT_KIND.INSTALLED_SKILLS_UPDATE]: ({ skillId, form }) => ({
    skill: { ...installedSkill(form.name, form.description), id: skillId },
  }),
  [ACT_KIND.INSTALLED_SKILLS_INSTALL]: (request) => ({
    skills:
      request.skills === undefined
        ? [installedSkill(request.name ?? "", request.description ?? "")]
        : request.skills.map((name) =>
            installedSkill(
              name,
              SOURCE_SKILLS.find((each) => each.name === name)?.description ?? "",
            ),
          ),
  }),
  [ACT_KIND.INSTALLED_SKILLS_READ]: ({ skillId }) => {
    const read = INSTALLED_SKILL_FILES.get(skillId);

    return read === undefined
      ? { failure: INSTALLED_SKILL_CALL_FAILURE.NOT_FOUND }
      : { id: skillId, skillFile: read.skillFile, files: [...read.files] };
  },
  [ACT_KIND.AGENTS_LIST]: ({ taskId }) => {
    const agent = AGENTS.get(taskId);

    return { agents: agent === undefined ? [] : [agent] };
  },
  [ACT_KIND.AGENTS_INBOX_READ_STATE]: ({ itemId, unread }) => ({ id: itemId, unread }),
  [ACT_KIND.AGENTS_REMIND_THREAD]: ({ thread, until }) => ({ thread, remindAt: until }),
  [ACT_KIND.LATER_PUT]: ({ subject, remindAt }) => ({ item: laterPut(subject, remindAt) }),
  [ACT_KIND.LATER_CHANGE]: ({ id, remindAt, completed }) => {
    const item = laterChange(id, remindAt, completed);

    return item === undefined ? { failure: AGENT_CALL_FAILURE.NOT_FOUND } : { item };
  },
  [ACT_KIND.LATER_REMOVE]: ({ id }) => {
    laterRows = laterRows.filter((row) => row.id !== id);

    return { id };
  },
  [ACT_KIND.SENT_LIST]: ({ workspaceId }) => ({
    messages: workspaceId === FIXTURE_IDS.WORKSPACE ? FIXTURE_SENT_MESSAGES : [],
  }),
  [ACT_KIND.AGENTS_INBOX_REMIND]: ({ itemId }) => {
    const held = stagedItem(itemId);

    if (held === undefined) return { failure: AGENT_CALL_FAILURE.NOT_FOUND };

    return { id: itemId, unread: held.unread === true };
  },
  [ACT_KIND.AGENTS_INBOX_ATTACHMENT]: ({ itemId, attachmentId, playable }) => {
    if (itemId === TURN_END.ITEM) return turnEndFile(attachmentId, playable);

    if (itemId === fixtureId(13) && attachmentId === DIGEST_PICTURE) {
      return { contentType: AGENT_ATTACHMENT_TYPE.PNG, base64: FIXTURE_PICTURE_PNG };
    }

    if (itemId !== RECORDED.ITEM) return { failure: AGENT_CALL_FAILURE.NOT_FOUND };

    if (attachmentId === RECORDED.PICTURE) {
      return { contentType: AGENT_ATTACHMENT_TYPE.PNG, base64: FIXTURE_PICTURE_PNG };
    }

    if (attachmentId === RECORDED.SCREENSHOT) {
      return { contentType: AGENT_ATTACHMENT_TYPE.PNG, base64: FIXTURE_SCREENSHOT_PNG };
    }

    if (attachmentId === RECORDED.PLAN) {
      return { contentType: AGENT_ATTACHMENT_TYPE.PDF, base64: FIXTURE_PLAN_PDF };
    }

    if (
      attachmentId === RECORDED.VIDEO ||
      attachmentId === RECORDED.VIDEO_BEFORE ||
      attachmentId === RECORDED.VIDEO_AFTER
    ) {
      return playable === MP4_TYPE
        ? { contentType: MP4_TYPE, base64: FIXTURE_VIDEO_MP4 }
        : { contentType: CONVERSATION_MEDIA_TYPE.WEBM, base64: FIXTURE_VIDEO_WEBM };
    }

    return { failure: AGENT_CALL_FAILURE.NOT_FOUND };
  },
  [ACT_KIND.TASKS_PICTURE_READ]: ({ taskId, attachmentId }) => {
    if (taskId !== TASK.INVITES) return { failure: TASK_CALL_FAILURE.NOT_FOUND };

    if (attachmentId === COMMENT_FILES.PICTURE) {
      return { contentType: AGENT_ATTACHMENT_TYPE.PNG, base64: FIXTURE_PICTURE_PNG };
    }

    return attachmentId === COMMENT_FILES.PLAN || attachmentId === DESCRIPTION_PDF
      ? { contentType: AGENT_ATTACHMENT_TYPE.PDF, base64: FIXTURE_PLAN_PDF }
      : { failure: TASK_CALL_FAILURE.NOT_FOUND };
  },
  [ACT_KIND.TASKS_SET_STANDING]: () => true,
  [ACT_KIND.TASKS_WRITE_SECTION]: () => true,
  [ACT_KIND.TASKS_REVISION]: ({ seq }) => ({
    revision: {
      seq,
      description: { body: invitesVersionBody(seq), assumptions: [] },
      previous: seq > 1 ? { body: invitesVersionBody(seq - 1), assumptions: [] } : null,
    },
  }),
  [ACT_KIND.TASKS_RESTORE]: () => ({
    restored: true,
    replaced: Math.max(...INVITES_HISTORY.revisions.map((revision) => revision.seq)),
  }),
  [ACT_KIND.FEEDBACK_SEND]: () => ({ delivered: true }),
  [ACT_KIND.MEMORIES_SAVE]: ({ text, replaces, pinned }) => {
    const corrected = MEMORIES.find((memory) => memory.id === replaces);

    return {
      outcome: corrected === undefined ? MEMORY_SAVED.KEPT : MEMORY_SAVED.CORRECTED,
      memory: savedMemory(text, corrected, pinned),
    };
  },
  [ACT_KIND.AGENTS_PICTURE]: ({ pictureId, playable }) => fixtureAgentPicture(pictureId, playable),
  [ACT_KIND.AGENTS_PART]: ({ agentId, messageId, index }) =>
    fixtureThinkingPart(agentId, messageId, index),
  [ACT_KIND.AGENTS_CHAT_VERSIONS]: ({ messageId }) => ({
    versions:
      messageId === MANAGER_ASKED.INVITES
        ? [{ text: "Get the invitations work ready to ship.", writtenAt: MANAGER_STARTED }]
        : [],
  }),
  [ACT_KIND.AGENTS_CHAT_SENT]: ({ agentId, messageId, author }) =>
    author === MANAGER_CHAT_AUTHOR.AGENT
      ? fixtureCreatingCall(agentId, messageId)
      : fixtureSentTurn(messageId),
  [ACT_KIND.ACCOUNT_PICTURE_SOURCE]: (picture) => fixturePictureSource(picture),
  [ACT_KIND.ACCOUNT_PICTURE_HEADER]: () => ({ failure: PICTURE_SOURCE_FAILURE.UNOFFERED }),
  [ACT_KIND.AGENTS_TRANSCRIPT_OLDER]: () => ({ failure: AGENT_CALL_FAILURE.NOT_FOUND }),
  [ACT_KIND.AGENTS_ANSWER_APPROVAL]: ({ approvalId, answer }) => ({
    approval: { id: approvalId, status: APPROVAL_STATUS_OF_ANSWER[answer] },
  }),
  [ACT_KIND.AGENTS_INBOX_MESSAGE]: ({ itemId, clientKey, text, answers }) => {
    const held = stagedItem(itemId);

    if (held === undefined) return { failure: AGENT_CALL_FAILURE.NOT_FOUND };

    if (itemId === REFUSED_ITEM) return { failure: AGENT_CALL_FAILURE.UNANSWERED };
    const sent = { kind: INBOX_SENDING.REPLY, key: clientKey, text, answers, at: Date.now() };

    return { item: inboxSendingDrawn(held, [sent], DEAN) };
  },
  [ACT_KIND.AGENTS_INBOX_CLOSE]: ({ itemId }) => {
    const held = stagedItem(itemId);

    if (held === undefined) return { failure: AGENT_CALL_FAILURE.NOT_FOUND };

    return { item: closedNow(held, DEAN, Date.now()), taken: true };
  },
  [ACT_KIND.AGENTS_INBOX_HAND_OFF]: ({ itemId }) => {
    const held = stagedItem(itemId);

    if (held === undefined) return { failure: AGENT_CALL_FAILURE.NOT_FOUND };

    return { item: handedOffNow(held, DEAN, Date.now()), taken: true };
  },
  [ACT_KIND.AGENTS_INBOX_ANSWER]: ({ itemId }) => {
    const held = stagedItem(itemId);

    if (held === undefined) return { failure: AGENT_CALL_FAILURE.NOT_FOUND };

    return { item: acknowledgedNow(held, DEAN, Date.now()), taken: true };
  },
  [ACT_KIND.AGENTS_INBOX_TAKE_BACK]: ({ itemId }) => {
    const held = stagedItem(itemId);

    if (held === undefined) return { failure: AGENT_CALL_FAILURE.NOT_FOUND };

    return { item: takenBackNow(held, Date.now()), outcome: INBOX_TAKE_BACK.TAKEN };
  },
  [ACT_KIND.PULL_REQUESTS_ACTION]: () => ({ outcome: PULL_REQUEST_WRITE_OUTCOME.DONE }),
  [ACT_KIND.PULL_REQUESTS_GITHUB_IMAGE]: () => ({
    contentType: GITHUB_IMAGE_TYPE.PNG,
    base64: FIXTURE_PICTURE_PNG,
  }),
  [ACT_KIND.PULL_REQUESTS_CHANGES]: ({ number }) => fixtureChanges(number),
  [ACT_KIND.CHAPTERS_REPOSITORY_GENERATE]: ({ number }) => fixtureGeneratedChapters(number),
  [ACT_KIND.AGENTS_PORTS]: () => ({
    running: true,
    ports: [3000, 5173],
    labels: [{ port: 5173, label: "vite" }],
  }),
  [ACT_KIND.AGENTS_PORT_SHARED]: ({ agentId }) => ({ shared: sharedPorts.get(agentId) ?? null }),
  [ACT_KIND.AGENTS_PORT_SHARE]: ({ agentId, port }) => {
    const url = fixtureShareLink(port);
    sharedPorts.set(agentId, { port, url });

    return { url };
  },
  [ACT_KIND.AGENTS_PORT_UNSHARE]: ({ agentId }) => {
    sharedPorts.delete(agentId);

    return { shared: null };
  },
  [ACT_KIND.AGENTS_MEMBERS]: ({ agentId }) => membersMoved(agentId, (members) => members),
  [ACT_KIND.AGENTS_ADD_MEMBER]: ({ agentId, userId }) =>
    membersMoved(agentId, (members) => [...members, { userId, owner: false }]),
  [ACT_KIND.AGENTS_MAKE_PRIVATE]: ({ agentId }) => {
    privateManagers.add(agentId);

    return membersMoved(agentId, (members) => members);
  },
  [ACT_KIND.AGENTS_MAKE_PUBLIC]: ({ agentId }) => {
    privateManagers.delete(agentId);

    return membersMoved(agentId, (members) => members);
  },
  [ACT_KIND.AGENTS_HAND_OVER]: ({ agentId, userId }) => {
    followersMoved(agentId, (followers) =>
      followerAdded(userId)(followers).map((each) =>
        each.userId === userId
          ? { ...each, owner: true, machines: true }
          : { ...each, owner: false },
      ),
    );

    return membersMoved(agentId, (members) =>
      members.map((each) => ({ ...each, owner: each.userId === userId })),
    );
  },
  [ACT_KIND.AGENTS_REMOVE_MEMBER]: ({ agentId, userId }) =>
    membersMoved(agentId, (members) => members.filter((each) => each.userId !== userId)),
  [ACT_KIND.AGENTS_ALLOWED_SERVERS]: ({ agentId }) => serversAllowed(agentId),
  [ACT_KIND.AGENTS_ALLOW_SERVERS]: ({ agentId, allowedServers }) =>
    serversAllowed(agentId, allowedServers),
  [ACT_KIND.AGENTS_ENVIRONMENT]: ({ agentId }) => managerVariablesAnswer(agentId),
  [ACT_KIND.AGENTS_ENVIRONMENT_SAVE]: managerVariablesSaved,
  [ACT_KIND.AGENTS_ENVIRONMENT_DELETE]: ({ agentId, name }) =>
    managerVariableDeleted(agentId, name),
  [ACT_KIND.SLACK_MANAGER_APP_LIST]: () => ({
    managers: [
      {
        agentId: AGENT.MANAGER,
        title: "Release manager",
        state: SLACK_MANAGER_APP_ROW_STATE.INSTALLED,
        handle: managerSlackHandle,
        slackUrl: "https://slack.com/app_redirect?app=A0FIXTURE1&team=T0STAGE",
      },
      {
        agentId: AGENT.TRIAGE_MANAGER,
        title: "Triage manager",
        state: SLACK_MANAGER_APP_ROW_STATE.CREATED,
        handle: "Triage manager",
      },
      {
        agentId: AGENT.DOCS_MANAGER,
        title: "Docs manager",
        state: slackManagersAdded.has(AGENT.DOCS_MANAGER)
          ? SLACK_MANAGER_APP_ROW_STATE.INSTALLED
          : SLACK_MANAGER_APP_ROW_STATE.NONE,
      },
    ],
    channelNames: SLACK_CHANNEL_NAMES,
  }),
  [ACT_KIND.SLACK_MANAGER_APP_INSTALL_URL]: ({ agentId }) => {
    slackManagersAdded.add(agentId);

    return {};
  },
  [ACT_KIND.SLACK_MANAGER_APP_RENAME]: managerSlackRenamed,
  [ACT_KIND.SLACK_CONFIG_TOKEN_READ]: ({ workspaceId }) => ({
    saved: slackConfigTokensSaved.has(workspaceId),
  }),
  [ACT_KIND.SLACK_CONFIG_TOKEN_SAVE]: ({ workspaceId }) => {
    slackConfigTokensSaved.add(workspaceId);

    return { saved: true };
  },
  [ACT_KIND.SLACK_CONFIG_TOKEN_REMOVE]: ({ workspaceId }) => {
    slackConfigTokensSaved.delete(workspaceId);

    return { saved: false };
  },
  [ACT_KIND.SLACK_MEMBER_TOKEN_READ]: ({ workspaceId }) =>
    workspaceId === TEAM_WORKSPACE.id
      ? { connected: true, throughAgents: true }
      : { connected: slackMemberConnected },
  [ACT_KIND.SLACK_MEMBER_TOKEN_CONNECT]: () => {
    slackMemberConnected = true;
  },
  [ACT_KIND.SLACK_MEMBER_TOKEN_DISCONNECT]: () => {
    slackMemberConnected = false;

    return { connected: false };
  },
  [ACT_KIND.AGENTS_FOLLOW]: ({ agentId }) => followersMoved(agentId, followerAdded(DEAN.userId)),
  [ACT_KIND.AGENTS_UNFOLLOW]: ({ agentId }) =>
    followersMoved(agentId, followerRemoved(DEAN.userId)),
  [ACT_KIND.AGENTS_SET_FOLLOWER_MACHINES]: ({ agentId, machines }) =>
    followersMoved(agentId, (followers) =>
      followers.map((each) =>
        each.userId === DEAN.userId && !each.owner ? { ...each, machines } : each,
      ),
    ),
  [ACT_KIND.AGENTS_ADD_FOLLOWER]: ({ agentId, userId }) =>
    followersMoved(agentId, followerAdded(userId)),
  [ACT_KIND.AGENTS_REMOVE_FOLLOWER]: ({ agentId, userId }) =>
    followersMoved(agentId, followerRemoved(userId)),
  [ACT_KIND.AGENTS_MESSAGE]: ({ agentId }) => {
    const held = stagedAgent(agentId);

    if (held === undefined) return { failure: AGENT_CALL_FAILURE.NOT_FOUND };

    return { agent: { ...held, status: AGENT_STATUS.RUNNING } };
  },
  [ACT_KIND.AGENTS_CHAT_SEND]: ({ agentId, clientKey }) => {
    const held = stagedAgent(agentId);

    if (held === undefined) return { failure: AGENT_CALL_FAILURE.NOT_FOUND };

    return { agent: held, messageId: clientKey };
  },
  [ACT_KIND.AGENTS_INBOX_OLDER_PAGE]: ({ before }) => {
    const page = before === undefined ? 1 : Number(before.replace("older-", "")) + 1;
    olderPagesRead = Math.max(olderPagesRead, Math.min(page, OLDER_PAGES));

    return page < OLDER_PAGES ? { next: olderCursor(page) } : {};
  },
  [ACT_KIND.AGENTS_MESSAGE_SEARCH]: fixtureMessageSearch,
  [ACT_KIND.AGENTS_INBOX_SEARCH]: ({ place, query }) => {
    if (query === undefined) foundAt.delete(place);
    else foundAt.set(place, { query, items: stagedFound(query) });

    return {};
  },
  [ACT_KIND.AGENTS_CHAT_REACT]: ({ agentId, messageId, kind, reacted, emoji }) => {
    if (agentId !== AGENT.MANAGER) return { failure: AGENT_CALL_FAILURE.NOT_FOUND };
    const message = reactedManagerChat().messages.find((each) => each.id === messageId);
    const mine = message?.reactions?.find((each) => each.kind === kind)?.reacted ?? false;

    const others = managerChatPresses.filter(
      (each) => each.messageId !== messageId || each.kind !== kind,
    );

    managerChatPresses = [...others, { messageId, kind, reacted, emoji }];

    return { changed: message !== undefined && mine !== reacted };
  },
  [ACT_KIND.AGENTS_CHAT_PIN]: ({ agentId, messageId, pinned, pinnedByName }) => {
    if (agentId !== AGENT.MANAGER) return { failure: AGENT_CALL_FAILURE.NOT_FOUND };

    const message = reactedManagerChat().messages.find((each) => each.id === messageId);
    const was = message !== undefined && isChatPinned(message);

    const press = {
      messageId,
      pinned,
      pinnedAt: MANAGER_STARTED + HOUR,
      pinnedByName: pinnedByName ?? DEAN.name,
    };

    managerChatPins = [...managerChatPins.filter((each) => each.messageId !== messageId), press];

    return { changed: message !== undefined && was !== pinned };
  },
  [ACT_KIND.AGENTS_CHAT_EDIT]: ({ agentId, messageId, text, answers }) => {
    if (agentId !== AGENT.MANAGER) return { failure: AGENT_CALL_FAILURE.NOT_FOUND };
    const message = reactedManagerChat().messages.find((each) => each.id === messageId);

    if (message === undefined || message.authorUserId !== DEAN.userId) {
      return { failure: AGENT_CALL_FAILURE.NOT_FOUND };
    }

    const press = { messageId, text, answers, editedAt: MANAGER_STARTED + HOUR };

    if (Object.keys(chatEditPressed(message, press, press.editedAt)).length === 0) {
      return { changed: false };
    }

    managerChatEdits = [...managerChatEdits, press];

    return { changed: true };
  },
  [ACT_KIND.AGENTS_QUEUE]: ({ agentId }) => {
    if (stagedAgent(agentId) === undefined) return { failure: AGENT_CALL_FAILURE.NOT_FOUND };

    return { queue: { messages: [], revision: 2 } };
  },
  [ACT_KIND.AGENTS_PAGE]: ({ agentId }) => {
    const held = stagedAgent(agentId);

    return held === undefined
      ? { failure: AGENT_CALL_FAILURE.NOT_FOUND }
      : { agent: { ...stagedAgentPage(held), ...instructionsOf(agentId) } };
  },
  [ACT_KIND.AGENTS_STOP]: ({ agentId }) => {
    const held = stagedAgent(agentId);

    if (held === undefined) return { failure: AGENT_CALL_FAILURE.NOT_FOUND };

    return { agent: { ...held, status: AGENT_STATUS.CANCELED } };
  },
  [ACT_KIND.AGENTS_DEFAULT_WRITE]: (choice) => ({ choice }),
  [ACT_KIND.AGENTS_CHOOSE]: ({ agentId, model, effort }) => {
    const held = stagedAgent(agentId);

    if (held === undefined) return { failure: AGENT_CALL_FAILURE.NOT_FOUND };

    return { agent: { ...held, model, effort } };
  },
  [ACT_KIND.AGENTS_PERMISSION_MODE]: ({ agentId, permissionMode }) => {
    const held = stagedAgent(agentId);

    if (held === undefined) return { failure: AGENT_CALL_FAILURE.NOT_FOUND };

    return { agent: { ...held, permissionMode } };
  },
  [ACT_KIND.AGENTS_FACE]: ({ agentId, face }) => {
    const held = stagedAgent(agentId);

    if (held === undefined) return { failure: AGENT_CALL_FAILURE.NOT_FOUND };

    return { agent: { ...held, face } };
  },
  [ACT_KIND.AGENTS_MANAGER_CHANGE]: ({ agentId, ...change }) => {
    const held = stagedAgent(agentId);

    if (held === undefined) return { failure: AGENT_CALL_FAILURE.NOT_FOUND };

    if (!("instructions" in change)) return { agent: { ...held, ...managerChangeOf(change) } };
    managerInstructions.set(agentId, change.instructions);

    return { agent: held };
  },
  [ACT_KIND.AGENTS_SERVERS]: ({ agentId, disabledServers }) => {
    const held = stagedAgent(agentId);

    if (held === undefined) return { failure: AGENT_CALL_FAILURE.NOT_FOUND };

    return { agent: { ...held, disabledServers } };
  },
  [ACT_KIND.AGENTS_RENAME]: ({ agentId, title }) => {
    const held = stagedAgent(agentId);

    if (held === undefined) return { failure: AGENT_CALL_FAILURE.NOT_FOUND };

    return { agent: { ...held, title } };
  },
  [ACT_KIND.AGENTS_PIN]: ({ agentId }) => {
    const held = stagedAgent(agentId);

    if (held === undefined) return { failure: AGENT_CALL_FAILURE.NOT_FOUND };

    return { agent: held };
  },
  [ACT_KIND.AGENTS_ARCHIVE]: ({ agentId, archived }) => {
    const held = stagedAgent(agentId);

    if (held === undefined) return { failure: AGENT_CALL_FAILURE.NOT_FOUND };

    if (!archived) {
      const { archivedAt: _archivedAt, ...back } = held;

      return { agent: back };
    }

    return { agent: { ...held, archivedAt: LANDED } };
  },
  [ACT_KIND.TASKS_SKILLS]: () => ({ skills: SKILLS }),
  [ACT_KIND.TASKS_TREE]: (asked) =>
    asked.recursive === true &&
    asked.path === "" &&
    ("taskId" in asked
      ? asked.taskId === TASK.INVITES
      : asked.repository === INVITES_TREE.repository)
      ? { folder: INVITES_TREE }
      : { failure: TASK_CALL_FAILURE.UNANSWERED },
  [ACT_KIND.WORKSPACE_MACHINES_READ]: ({ workspaceId, userId }) => ({
    machines: workspaceId === FIXTURE_IDS.WORKSPACE ? workspaceMachinesOf(userId) : [],
  }),
  [ACT_KIND.HOSTS_ALLOWED_APPS]: () => ({
    machines: HOSTS.slice(0, 1).map((host) => ({
      deviceId: host.id,
      name: host.name,
      apps: ALLOWED_LOOKS.map((look) => look.app),
      looks: ALLOWED_LOOKS,
    })),
  }),
  [ACT_KIND.HOSTS_APP_ICON]: ({ app }) =>
    app === "com.apple.Notes" ? { iconPng: FIXTURE_NOTES_ICON_PNG } : {},
  [ACT_KIND.AGENTS_BOOT]: ({ agentId }) => {
    const held = stagedAgent(agentId);

    if (held === undefined) return { failure: AGENT_CALL_FAILURE.NOT_FOUND };

    return { agent: { ...held, status: AGENT_STATUS.STARTING } };
  },
  [ACT_KIND.AGENTS_RESET_SANDBOX]: ({ agentId }) => {
    const held = stagedAgent(agentId);

    if (held === undefined) return { failure: AGENT_CALL_FAILURE.NOT_FOUND };

    return { agent: held };
  },
  [ACT_KIND.AGENTS_CREATE_MANAGER]: ({ name, model, effort }) => ({
    agent: {
      ...MANAGER,
      id: fixtureId(97),
      title: name,
      model,
      effort,
      createdAt: LANDED,
      status: AGENT_STATUS.STARTING,
    },
  }),
  [ACT_KIND.AGENTS_MARK_READ]: ({ agentId }) => {
    const held = stagedAgent(agentId);

    if (held === undefined) return { failure: AGENT_CALL_FAILURE.NOT_FOUND };

    return { agent: held };
  },
  [ACT_KIND.AGENTS_START]: ({ taskId, prompt }) => ({
    agent: agentOn(fixtureId(91), taskId ?? TASK.INVITES, prompt ?? "", AGENT_STATUS.STARTING, 0),
  }),
  [ACT_KIND.TASKS_START]: ({ agent }) =>
    agent === undefined
      ? { taskId: fixtureId(92) }
      : {
          taskId: fixtureId(92),
          agentStart: {
            agent: agentOn(
              fixtureId(93),
              fixtureId(92),
              agent.prompt ?? "",
              AGENT_STATUS.STARTING,
              0,
            ),
          },
        },
  [ACT_KIND.TASKS_RENAME]: () => true,
  [ACT_KIND.TASKS_EDIT]: () => ({ saved: true }),
  [ACT_KIND.TASKS_DELETE]: () => true,
  [ACT_KIND.TASKS_COMMENT_VERSIONS]: ({ entryId }) => ({
    versions:
      entryId === fixtureId(321)
        ? [
            {
              text: "Should the email field say who already has an invite?",
              writtenAt: LANDED - HOUR,
              replacedAt: LANDED - HOUR / 2,
            },
          ]
        : [],
  }),
  [ACT_KIND.TASKS_MEDIA_COMMENT_COUNTS]: ({ ids }) => ({
    counts: Object.fromEntries(
      ids.map((id) => {
        const threads = mediaThreadsNow().filter((thread) => thread.media?.id === id);

        return [
          id,
          {
            open: threads.filter((thread) => thread.status === DESCRIPTION_COMMENT_STATUS.OPEN)
              .length,
            total: threads.length,
          },
        ];
      }),
    ),
  }),
  [ACT_KIND.TASKS_COMMENT_START]: ({ taskId, start }) => {
    if (taskId === undefined ? !("media" in start || "page" in start) : taskId !== TASK.INVITES) {
      return { failure: DESCRIPTION_COMMENT_CALL_FAILURE.NOT_FOUND };
    }

    const at = Date.now();

    const first = {
      id: start.clientKey,
      kind: DESCRIPTION_COMMENT_ENTRY.COMMENT,
      writer: { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, by: DEAN },
      words: start.words,
      at,
    };

    if ("media" in start) {
      return {
        thread: keepRunThread({
          id: start.id ?? fixtureId(312),
          scope: DESCRIPTION_COMMENT_SCOPE.MEDIA,
          quote: start.quote ?? "",
          media: start.media,
          section: "",
          status: DESCRIPTION_COMMENT_STATUS.OPEN,
          entries: [first],
          createdAt: at,
          updatedAt: at,
          revision: 1,
        }),
      };
    }

    if ("page" in start) {
      const shown = taskId === undefined ? FIXTURE_MANAGER_PAGE : FIXTURE_PAGE;

      if (start.page.id !== shown.id) {
        return { failure: DESCRIPTION_COMMENT_CALL_FAILURE.NOT_FOUND };
      }

      const { element } = start;
      const page = { id: start.page.id, version: start.page.version };

      return {
        thread: keepRunThread({
          id: start.id ?? fixtureId(312),
          scope:
            element === undefined
              ? DESCRIPTION_COMMENT_SCOPE.PAGE
              : element.words === true
                ? DESCRIPTION_COMMENT_SCOPE.WORDS
                : DESCRIPTION_COMMENT_SCOPE.ELEMENT,
          quote: element?.quote ?? shown.title,
          page: element === undefined ? page : { ...page, element: element.path },
          section: element?.section ?? "",
          status: DESCRIPTION_COMMENT_STATUS.OPEN,
          entries: [first],
          createdAt: at,
          updatedAt: at,
          revision: 1,
        }),
      };
    }

    const thread: DescriptionCommentThread = {
      id: start.id ?? fixtureId(307),
      scope: start.scope,
      quote: start.quote,
      anchor: start.anchor,
      section: "Goal",
      status: DESCRIPTION_COMMENT_STATUS.OPEN,
      entries: [first],
      createdAt: at,
      updatedAt: at,
      revision: 1,
    };

    return { thread: keepRunThread(thread) };
  },
  [ACT_KIND.TASKS_COMMENT_ACT]: ({ taskId, threadId, action, emoji }) => {
    const thread =
      RUN_THREADS.get(threadId) ??
      [...INVITES_THREADS, ...PAGE_THREADS, ...MANAGER_PAGE_THREADS, ...MEDIA_THREADS].find(
        (each) => each.id === threadId,
      );

    if (
      thread === undefined ||
      (taskId === undefined
        ? thread.media === undefined && thread.page?.id !== FIXTURE_MANAGER_PAGE.id
        : taskId !== TASK.INVITES)
    ) {
      return { failure: DESCRIPTION_COMMENT_CALL_FAILURE.NOT_FOUND };
    }

    if (
      action.action === DESCRIPTION_COMMENT_ACTION.RESOLVE ||
      action.action === DESCRIPTION_COMMENT_ACTION.REOPEN
    ) {
      const resolving = action.action === DESCRIPTION_COMMENT_ACTION.RESOLVE;

      const line = {
        id: fixtureId(nextReplyId++),
        kind: resolving ? DESCRIPTION_COMMENT_ENTRY.RESOLVED : DESCRIPTION_COMMENT_ENTRY.REOPENED,
        writer: { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, by: DEAN },
        at: Date.now(),
      };

      const settled = {
        ...thread,
        status: resolving ? DESCRIPTION_COMMENT_STATUS.RESOLVED : DESCRIPTION_COMMENT_STATUS.OPEN,
        entries: [...thread.entries, line],
      };

      return { thread: keepChanged(settled) };
    }

    if (action.action === DESCRIPTION_COMMENT_ACTION.REACT) {
      const reaction = { kind: action.kind, emoji: emoji ?? "", by: DEAN };

      return {
        thread: keepChanged({
          ...thread,
          entries: thread.entries.map((entry) =>
            entry.id === action.entry ? reactionPressed(entry, reaction, action.reacted) : entry,
          ),
        }),
      };
    }

    if (action.action !== DESCRIPTION_COMMENT_ACTION.REPLY) return { thread };

    const reply = {
      id: fixtureId(nextReplyId++),
      kind: DESCRIPTION_COMMENT_ENTRY.COMMENT,
      writer: { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, by: DEAN },
      words: action.words,
      at: Date.now(),
    };

    const replied = { ...thread, entries: [...thread.entries, reply] };

    return { thread: keepChanged(replied) };
  },
  [ACT_KIND.AGENTS_INBOX_READ_ALL]: () => ({
    marked: [...INBOXES.values()].flat().filter(({ unread }) => unread === true).length,
  }),
  [ACT_KIND.PUSH_DEVICE_REGISTER]: () => ({ done: true }),
  [ACT_KIND.PUSH_DEVICE_UNREGISTER]: () => ({ done: true }),
  [ACT_KIND.PUSH_DEVICE_STATUS]: () => ({
    notify: PUSH_NOTIFY.AWAY,
    lastDeliveredAt: LANDED - 4 * MINUTE,
    failingSince: null,
    failureReason: null,
  }),
  [ACT_KIND.PUSH_DEVICE_NOTIFY]: () => ({ done: true }),
  [ACT_KIND.LIVE_ACTIVITY_START_TOKEN]: () => ({ done: true }),
  [ACT_KIND.LIVE_ACTIVITY_TOKEN]: () => ({ done: true }),
  [ACT_KIND.LIVE_ACTIVITY_ENDED]: () => ({ done: true }),
};

function deviceAnswer(
  kind: PortActKind,
  payload: PortActPayload<PortActKind>,
): PortActResult<PortActKind> | undefined {
  if (kind === ACT_KIND.AGENTS_CHAT_REACT) {
    // SAFETY: the act port pairs each kind with its own payload, and the kind is a reaction's.
    const press = payload as PortActPayload<typeof ACT_KIND.AGENTS_CHAT_REACT>;
    const { agentId, messageId, kind: reaction, reacted, emoji } = press;

    const pressed = {
      messageId,
      kind: reaction,
      reacted,
      ...(emoji === undefined ? undefined : { emoji }),
    };

    return deviceReactionPressed(DEVICE_ITEMS, agentId, pressed) ? { changed: true } : undefined;
  }

  if (kind !== ACT_KIND.AGENTS_CHAT_PIN) return undefined;

  // SAFETY: as above, the kind is a pin's.
  const { agentId, messageId, pinned, pinnedByName } = payload as PortActPayload<
    typeof ACT_KIND.AGENTS_CHAT_PIN
  >;

  const pressed = {
    messageId,
    pinned,
    pinnedAt: LANDED,
    pinnedByName: pinnedByName ?? DEAN.name,
    pinnedById: DEAN.userId,
  };

  return devicePinPressed(DEVICE_ITEMS, agentId, pressed) ? { changed: true } : undefined;
}

export function inboxActAnswer(
  profile: string,
  kind: PortActKind,
  payload: PortActPayload<PortActKind>,
): { readonly answer: PortActResult<PortActKind> } | undefined {
  if (!STAGED_PROFILES.has(profile)) return undefined;

  const device =
    profile === RUN_PROFILE.INBOX_DEVICE_MESSAGES ? deviceAnswer(kind, payload) : undefined;

  if (device !== undefined) return { answer: device };

  if (profile === RUN_PROFILE.INBOX_MANAGER_ASKED && kind === ACT_KIND.AGENTS_INBOX_MESSAGE) {
    return { answer: { failure: AGENT_CALL_FAILURE.UNANSWERED } };
  }

  // SAFETY: the table is keyed by kind, each answer taking that kind's payload and answering its result.
  const answer = ANSWERS[kind] as StagedAnswer<PortActKind> | undefined;

  if (answer === undefined) return customMcpActAnswer(kind, payload);

  return { answer: answer(payload) };
}

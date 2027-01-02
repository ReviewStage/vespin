import { RUNNER_HARNESS } from "@repo/agent-runner/protocol";
import { Schema } from "effect";

export const CONVERSATION_KIND = {
  MAIN: "main",
  OBSERVED: "observed",
  CHILD: "child",
  AGENT: "agent",
} as const;

export type ConversationKind = (typeof CONVERSATION_KIND)[keyof typeof CONVERSATION_KIND];

export const CONVERSATION_RUNTIME = {
  RETIRED: "eve",
  ...RUNNER_HARNESS,
} as const;

export type ConversationRuntime = (typeof CONVERSATION_RUNTIME)[keyof typeof CONVERSATION_RUNTIME];

export const ConversationDelegationSchema = Schema.Struct({
  callId: Schema.NullOr(Schema.String),
  model: Schema.String,
  effort: Schema.String,
});

export type ConversationDelegation = typeof ConversationDelegationSchema.Type;

export const NATIVE_RUNTIMES = Object.values(CONVERSATION_RUNTIME).filter(
  (runtime): runtime is Exclude<ConversationRuntime, typeof CONVERSATION_RUNTIME.RETIRED> =>
    runtime !== CONVERSATION_RUNTIME.RETIRED,
);

export {
  MESSAGE_SENDER,
  type MessageSender,
  messageSenderSchema,
} from "@repo/features/agent-wire";

export const INVITATION_STATUS = {
  PENDING: "pending",
  ACCEPTED: "accepted",
  CANCELED: "canceled",
} as const;

export const MANAGER_MEMBER_ROLE = {
  OWNER: "owner",
  MEMBER: "member",
} as const;

export type ManagerMemberRole = (typeof MANAGER_MEMBER_ROLE)[keyof typeof MANAGER_MEMBER_ROLE];

export const SLACK_THREAD_ORIGIN = {
  START: "start",
  AGENT_POST: "agent_post",
  MANAGER_APP: "manager_app",
} as const;

export type SlackThreadOrigin = (typeof SLACK_THREAD_ORIGIN)[keyof typeof SLACK_THREAD_ORIGIN];

export const SLACK_MANAGER_APP_STATE = {
  CREATED: "created",
  INSTALLED: "installed",
} as const;

export type SlackManagerAppState =
  (typeof SLACK_MANAGER_APP_STATE)[keyof typeof SLACK_MANAGER_APP_STATE];

export const CLOSE_NOTICE = {
  HELD: "held",
  TELLING: "telling",
  TOLD: "told",
} as const;

export type CloseNotice = (typeof CLOSE_NOTICE)[keyof typeof CLOSE_NOTICE];

export const INBOX_ATTACHMENT_KIND = {
  IMAGE: "image",
  ANSWER: "answer",
  MESSAGE: "message",
} as const;

export type InboxAttachmentKind =
  (typeof INBOX_ATTACHMENT_KIND)[keyof typeof INBOX_ATTACHMENT_KIND];

export const SECTION_ENTRY_TARGET = {
  TASK: "task",
  AGENT: "agent",
} as const;

export type SectionEntryTargetKind =
  (typeof SECTION_ENTRY_TARGET)[keyof typeof SECTION_ENTRY_TARGET];

export const FOLLOWER_TARGET = {
  TASK: "task",
  AGENT: "agent",
} as const;

export type FollowerTargetKind = (typeof FOLLOWER_TARGET)[keyof typeof FOLLOWER_TARGET];

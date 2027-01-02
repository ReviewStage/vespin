import { arrayReadingKnown } from "@repo/wire";
import { Schema } from "effect";

export const SYNC_CHANNEL = "app_sync";

export const SYNC_PAYLOAD_BYTES = 8000;

export const TOPIC = {
  ACCOUNT: "account",
  ACCOUNT_ACCESS: "account-access",
  ACCOUNT_INTEGRATIONS: "account-integrations",
  ACCOUNT_SKILLS: "account-skills",
  ACCOUNT_INBOX: "account-inbox",
  ACCOUNT_TASK_READ: "account-task-read",
  ACCOUNT_THREAD_READ: "account-thread-read",
  ACCOUNT_COMMENT_READ: "account-comment-read",
  WORKSPACE: "workspace",
  WORKSPACE_PEOPLE: "workspace-people",
  WORKSPACE_AUTOMATIONS: "workspace-automations",
  WORKSPACE_MANAGER_CHATS: "workspace-manager-chats",
  MEMORY: "memory",
  WORKSPACE_INTEGRATIONS: "workspace-integrations",
  WORKSPACE_SKILLS: "workspace-skills",
  WORKSPACE_ENVIRONMENT: "workspace-environment",
  GITHUB_REPOSITORY: "github-repository",
  TASK: "task",
  TASK_PARENT: "task-parent",
  AGENT: "agent",
  CONVERSATION: "conversation",
  DEVICE: "device",
  REACH: "reach",
  ATTACHMENT: "attachment",
  PAGE: "page",
} as const;

export type TopicKind = (typeof TOPIC)[keyof typeof TOPIC];

const TopicKindSchema = Schema.Literals(Object.values(TOPIC));

const SyncTopicSchema = Schema.Tuple([TopicKindSchema, Schema.String]);

export type SyncTopic = typeof SyncTopicSchema.Type;

const SyncChangeSchema = Schema.Struct({
  t: arrayReadingKnown(SyncTopicSchema),
  x: Schema.String,
});

export type SyncChange = typeof SyncChangeSchema.Type;

const SyncHeartbeatSchema = Schema.Struct({ h: Schema.String });

export const SyncNotificationSchema = Schema.fromJsonString(
  Schema.Union([SyncChangeSchema, SyncHeartbeatSchema]),
);

export type SyncNotification = typeof SyncNotificationSchema.Type;

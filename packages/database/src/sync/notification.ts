/**
 * notification.ts -- the topics a write touches, and what a notification on Sync's channel carries.
 *
 * A synced table's triggers (`render.ts`) send each write's topics on one
 * channel, and the listener (`listener.ts`) hands what arrives to whoever
 * waits on them. A topic is a `(kind, id)` pair: the kind of thing a view
 * follows and that thing's id, kept apart and never joined into one string.
 * A change carries the topics a transaction's write touched and that
 * transaction's id (`pg_current_xact_id()`, 64 bits, so text), which is the
 * id a write already answers its caller with. A heartbeat is a listener's
 * own notification, sent to learn that its connection still hears the
 * channel; it carries only the beating listener's nonce.
 */
import { Schema } from "effect";

/** The channel every synced table notifies and every listener listens on. */
export const SYNC_CHANNEL = "app_sync";

/**
 * Postgres refuses a payload of 8000 bytes or more (`NOTIFY`'s default
 * limit), so a write's topics are split across as many notifications as
 * keep each under it.
 */
export const SYNC_PAYLOAD_BYTES = 8000;

/** The kinds of thing a view follows, each named by its own id. */
export const TOPIC = {
  /** A user's account, by user id. */
  ACCOUNT: "account",
  /**
   * A user's integrations, by user id: narrower than the account's own
   * topic, so a sign-in begun, settled, or ended wakes the account's open
   * integration reads and never its task list or its inbox.
   */
  ACCOUNT_INTEGRATIONS: "account-integrations",
  /**
   * A user's personal skills, by user id: narrower than the account's own
   * topic, which every session read is woken on all session, so a toggle
   * wakes only the account's open skills reads.
   */
  ACCOUNT_SKILLS: "account-skills",
  /**
   * What waits on a user across their workspaces, by user id: narrower than
   * the account's own topic, which their Macs' beats, commands, and lines,
   * their sections, pins, read marks, and preferences all name, so an inbox
   * item, a read mark of one, an automation or its run, or what admits the
   * account to a workspace or a repository wakes their open account inbox
   * reads and nothing else of the account's does.
   */
  ACCOUNT_INBOX: "account-inbox",
  /** A workspace, by organization id. */
  WORKSPACE: "workspace",
  /**
   * A workspace's pull request chapters, by organization id: narrower than
   * the workspace's own topic, so a Generate's claim and finish wake the open
   * chapter reads of that workspace and never its members' task lists.
   */
  WORKSPACE_CHAPTERS: "workspace-chapters",
  /**
   * A workspace's people, by organization id: narrower than the workspace's
   * own topic, which every task, agent, turn, and sandbox write names, so a
   * membership or a member's account moving wakes the open people reads of
   * that workspace and no write of its work does.
   */
  WORKSPACE_PEOPLE: "workspace-people",
  /**
   * A workspace's automations, by organization id: narrower than the
   * workspace's own topic, which every task, agent, turn, and sandbox write
   * names, so an automation, its run, or a membership moving wakes the open
   * automation reads of that workspace and no other write of its work does.
   */
  WORKSPACE_AUTOMATIONS: "workspace-automations",
  /**
   * A workspace's Manager chats, by organization id: narrower than the
   * workspace's own topic, which every task, agent, turn, and sandbox write
   * names, so a message written to any Manager's chat in it, a new
   * Manager's first among them, wakes the open Manager thread reads of
   * that workspace and no write of its work does.
   */
  WORKSPACE_MANAGER_CHATS: "workspace-manager-chats",
  /**
   * A workspace's memories, by organization id: narrower than the
   * workspace's own topic, so an agent's `save_memory` wakes the open memory
   * reads of that workspace and never its members' task lists.
   */
  MEMORY: "memory",
  /**
   * A workspace's own integrations, its Sentry installations and its Slack
   * bot, by organization id: narrower than the workspace's own topic, so an
   * install finished in the browser wakes the open integration reads of that
   * workspace and never its members' task lists, and a plan saved never
   * wakes them.
   */
  WORKSPACE_INTEGRATIONS: "workspace-integrations",
  /**
   * A workspace's skills, by organization id: narrower than the workspace's
   * own topic, so a skill installed or toggled wakes the open skills reads of
   * that workspace and never its members' task lists.
   */
  WORKSPACE_SKILLS: "workspace-skills",
  /**
   * A workspace's environment variables, by organization id: narrower than
   * the workspace's own topic, so a variable added, changed, or deleted wakes
   * the open environment reads of that workspace and never its members' task
   * lists.
   */
  WORKSPACE_ENVIRONMENT: "workspace-environment",
  /**
   * A GitHub repository, by GitHub's own id for it, which a rename or a
   * transfer keeps: what GitHub's deliveries say moved of its pull requests,
   * which no account owns, so a Pull request tab follows them by the
   * repository and selects its own number.
   */
  GITHUB_REPOSITORY: "github-repository",
  TASK: "task",
  /**
   * A task's parent, by the parent's id, named by each write to a child of
   * it, before and after, so a reparented child names the parent it left
   * too: narrower than the task's own topic, so no read is woken on it and
   * the parent's open reads never wake for a child's write, and the task
   * list's delta read finds in the log the parents whose sub-task counts
   * moved.
   */
  TASK_PARENT: "task-parent",
  AGENT: "agent",
  CONVERSATION: "conversation",
  /**
   * A host's device, by device id: the lines and requests queued for it,
   * which its held reads are woken on, so a Mac or a box wakes on its own
   * writes alone rather than on every write to its account's.
   */
  DEVICE: "device",
} as const;

export type TopicKind = (typeof TOPIC)[keyof typeof TOPIC];

const TopicKindSchema = Schema.Literals(Object.values(TOPIC));

/** One topic: its kind, then its id as text. */
const SyncTopicSchema = Schema.Tuple([TopicKindSchema, Schema.String]);

export type SyncTopic = typeof SyncTopicSchema.Type;

/** A committed write's topics, `t`, and its transaction's id, `x`. */
const SyncChangeSchema = Schema.Struct({
  t: Schema.Array(SyncTopicSchema),
  x: Schema.String,
});

export type SyncChange = typeof SyncChangeSchema.Type;

/** A listener's heartbeat: the nonce, `h`, it listens for to know it still hears the channel. */
const SyncHeartbeatSchema = Schema.Struct({ h: Schema.String });

/** Whatever arrives on the channel, as its payload's JSON text. */
export const SyncNotificationSchema = Schema.fromJsonString(
  Schema.Union([SyncChangeSchema, SyncHeartbeatSchema]),
);

export type SyncNotification = typeof SyncNotificationSchema.Type;

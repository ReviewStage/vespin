import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import type { Agent } from "@repo/database/models/agent-store";
import type { KeyRing } from "@repo/database/models/provider-key-seal";
import { failureKind } from "@repo/runtime/effect";
import type { WireRecord } from "@repo/wire";
import { Context, Data, type Effect, type Option, type Redacted, type Scope } from "effect";
import type { SlackMethod } from "./slack-web-api.js";

export const SLACK_REACTION_ERROR = {
  ALREADY_REACTED: "already_reacted",
  NO_REACTION: "no_reaction",
  MISSING_SCOPE: "missing_scope",
} as const;

export const SLACK_MEMBER_REFUSAL = {
  REVOKED: "revoked",
  REFUSED: "refused",
  UNANSWERED: "unanswered",
} as const;

type SlackMemberRefusalReason = (typeof SLACK_MEMBER_REFUSAL)[keyof typeof SLACK_MEMBER_REFUSAL];

export class SlackMemberRefusal extends Data.TaggedError("SlackMemberRefusal")<{
  readonly reason: SlackMemberRefusalReason;
  readonly code?: string;
}> {
  override get message(): string {
    return `Slack did not take a member's own words: ${this.reason}${this.code === undefined ? "" : ` (${this.code})`}`;
  }
}

export type SlackBlock = WireRecord;

export interface SlackMessageContent {
  readonly text: string;
  readonly blocks: readonly SlackBlock[];
  readonly files?: readonly SlackUpload[];
  readonly withUnsent?: (
    unsent: readonly SlackUpload[],
  ) => Pick<SlackMessageContent, "text" | "blocks">;
}

export type SlackOwnFace = { readonly icon_emoji: string } | { readonly icon_url: string };

export interface SlackMessage {
  readonly channel: string;
  readonly ts: string;
}

interface SlackMessageReaction {
  readonly name: string;
  readonly count: number;
  readonly users: readonly string[];
}

export interface SlackThreadMessage {
  readonly ts: string;
  readonly user?: string;
  readonly bot: boolean;
  readonly text: string;
  readonly reactions?: readonly SlackMessageReaction[];
}

export interface SlackThreadedMessage extends SlackThreadMessage {
  readonly threadTs: string;
}

export interface SlackChannel {
  readonly id: string;
  readonly name: string;
  readonly private: boolean;
  readonly member: boolean;
  readonly topic: string;
}

interface SlackStoredFile {
  readonly blobKey: string;
  readonly byteCount: number;
}

export type SlackUpload = { readonly name: string; readonly title?: string } & (
  | { readonly bytes: Uint8Array }
  | { readonly stored: SlackStoredFile }
);

export interface SlackSentFile {
  readonly id: string;
  readonly title: string;
}

export interface SlackUploadedFiles {
  readonly sent: readonly SlackSentFile[];
  readonly unsent: readonly SlackUpload[];
}

export interface SlackFileBody {
  readonly stream: ReadableStream<Uint8Array>;
  readonly byteCount: number;
}

export interface SlackTeam {
  readonly id: string;
  readonly name: string;
  readonly botUserId?: string;
}

export class SlackBotFailure extends Data.TaggedError("SlackBotFailure")<{
  readonly method: SlackMethod;
  readonly code?: string;
}> {
  override get message(): string {
    return this.code === undefined
      ? `Slack could not be asked ${this.method}`
      : `Slack answered ${this.method} with ${this.code}`;
  }
}

export class SlackFileFailure extends Data.TaggedError("SlackFileFailure") {
  override get message(): string {
    return "A Slack file's bytes could not be moved";
  }
}

export type SlackSendFailure = SlackBotFailure | SlackShareUnread | SlackFileFailure;

export class SlackShareUnread extends Data.TaggedError("SlackShareUnread") {
  override get message(): string {
    return "Slack has not shown where a file was shared yet";
  }
}

export function slackFailureWords(failure: SlackSendFailure | StoreFailure): string {
  return failure instanceof SlackBotFailure ||
    failure instanceof SlackShareUnread ||
    failure instanceof SlackFileFailure
    ? failure.message
    : failureKind(failure);
}

export interface SlackFileTransfer {
  readonly send: (url: string, body: SlackFileBody) => Effect.Effect<void, SlackFileFailure>;
  readonly read: (url: string, maxBytes: number) => Effect.Effect<Uint8Array, SlackFileFailure>;
  readonly open: (
    url: string,
    maxBytes: number,
  ) => Effect.Effect<SlackFileBody, SlackFileFailure, Scope.Scope>;
}

export type SlackFileSender = Pick<SlackFileTransfer, "send">;

export type SlackWebApi = (
  method: SlackMethod,
  args: Readonly<Record<string, string>>,
  memberSubject?: string,
) => Effect.Effect<unknown, SlackBotFailure>;

export interface SlackWorkspaceBot {
  readonly connected: boolean;
  readonly team: Effect.Effect<SlackTeam, SlackBotFailure>;
  readonly dm: (
    userId: string,
    content: SlackMessageContent,
    threadTs?: string,
  ) => Effect.Effect<
    Option.Option<SlackMessage>,
    SlackSendFailure | StoreFailure,
    DatabaseServices
  >;
  readonly memberOf: (
    teamId: string,
    slackUserId: string,
  ) => Effect.Effect<Option.Option<string>, StoreFailure, DatabaseServices>;
  readonly update: (
    channel: string,
    ts: string,
    content: SlackMessageContent,
  ) => Effect.Effect<boolean>;
  readonly post: (
    channel: string,
    content: SlackMessageContent,
  ) => Effect.Effect<Option.Option<SlackMessage>, SlackSendFailure>;
  readonly reply: (
    channel: string,
    threadTs: string,
    content: SlackMessageContent,
  ) => Effect.Effect<Option.Option<SlackMessage>, SlackSendFailure>;
  readonly threadMessages: (
    channel: string,
    threadTs: string,
  ) => Effect.Effect<readonly SlackThreadMessage[]>;
  readonly readThread: (
    channel: string,
    threadTs: string,
    limit: number,
  ) => Effect.Effect<readonly SlackThreadMessage[], SlackBotFailure>;
  readonly history: (
    channel: string,
    limit: number,
  ) => Effect.Effect<readonly SlackThreadMessage[], SlackBotFailure>;
  readonly memberSlackId: (
    userId: string,
  ) => Effect.Effect<Option.Option<string>, SlackBotFailure | StoreFailure, DatabaseServices>;
  readonly userName: (slackUserId: string) => Effect.Effect<Option.Option<string>, SlackBotFailure>;
  readonly userCard: (
    slackUserId: string,
  ) => Effect.Effect<Option.Option<SlackTeammate>, SlackBotFailure>;
  readonly message: (
    channel: string,
    ts: string,
  ) => Effect.Effect<Option.Option<SlackThreadedMessage>, SlackBotFailure>;
  readonly permalink: (channel: string, ts: string) => Effect.Effect<Option.Option<string>>;
  readonly userEmail: (
    slackUserId: string,
  ) => Effect.Effect<Option.Option<string>, SlackBotFailure>;
  readonly teammate: (
    slackUserId: string,
    teamId: string,
  ) => Effect.Effect<Option.Option<SlackTeammate>, SlackBotFailure>;
  readonly channelName: (channel: string) => Effect.Effect<Option.Option<string>, SlackBotFailure>;
  readonly usergroupHandles: Effect.Effect<ReadonlyMap<string, string>, SlackBotFailure>;
  readonly channels: Effect.Effect<Option.Option<readonly SlackChannel[]>, SlackBotFailure>;
  readonly join: (channel: string) => Effect.Effect<boolean>;
  readonly leave: (channel: string) => Effect.Effect<boolean>;
  readonly react: (channel: string, ts: string, emoji: string) => Effect.Effect<boolean>;
  readonly unreact: (channel: string, ts: string, emoji: string) => Effect.Effect<boolean>;
  readonly whisper: (
    channel: string,
    user: string,
    threadTs: string | undefined,
    text: string,
  ) => Effect.Effect<boolean>;
  readonly download: (
    url: string,
    maxBytes: number,
  ) => Effect.Effect<Option.Option<Uint8Array>, SlackFileFailure>;
  readonly downloadInto: <A, E>(
    url: string,
    maxBytes: number,
    into: (body: SlackFileBody) => Effect.Effect<A, E>,
  ) => Effect.Effect<Option.Option<A>, E | SlackFileFailure>;
}

export interface SlackTeammate {
  readonly name: string;
  readonly avatar?: string;
}

export interface SlackSpeaker extends SlackTeammate {
  readonly colleagueId?: string;
}

export interface SlackMemberVoice {
  readonly grant: string | undefined;
  readonly slackUserId: string;
  readonly upload: (files: readonly SlackUpload[]) => Effect.Effect<SlackUploadedFiles>;
  readonly reply: (
    channel: string,
    threadTs: string,
    content: SlackMessageContent,
    uploaded: SlackUploadedFiles,
  ) => Effect.Effect<SlackMessage, SlackMemberRefusal>;
  readonly update: (
    channel: string,
    ts: string,
    content: SlackMessageContent,
  ) => Effect.Effect<void, SlackMemberRefusal>;
  readonly react: (
    channel: string,
    ts: string,
    emoji: string,
    reacted: boolean,
  ) => Effect.Effect<void, SlackMemberRefusal>;
}

export interface SlackMemberCalls {
  readonly ring: KeyRing;
  readonly api: (token: Redacted.Redacted<string>) => SlackWebApi;
}

export interface SlackBotService {
  readonly configured: boolean;
  readonly memberVoice: (
    organizationId: string,
    userId: string,
  ) => Effect.Effect<Option.Option<SlackMemberVoice>, StoreFailure, DatabaseServices>;
  readonly voiceBorrowable: (
    organizationId: string,
    userId: string,
  ) => Effect.Effect<boolean, StoreFailure, DatabaseServices>;
  readonly forWorkspace: (
    organizationId: string,
  ) => Effect.Effect<SlackWorkspaceBot, never, DatabaseServices>;
  readonly forAgent: (agent: Agent) => Effect.Effect<SlackWorkspaceBot, never, DatabaseServices>;
}

export class SlackBot extends Context.Service<SlackBot, SlackBotService>()("SlackBot") {}

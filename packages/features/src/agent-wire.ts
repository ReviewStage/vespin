import { RUNNER_HARNESS } from "@repo/agent-runner/protocol";
import {
  arrayReadingKnown,
  COMMENT_LINE_BOUNDS,
  itemKind,
  keepIdentity,
  LEGACY_APP_WORD,
  literalsReadingLegacy,
  literalsReadingUnknown,
  MESSAGE_CHANNEL,
  MESSAGE_ROLE,
  optionalReadingUnknown,
  readingUnknownAs,
  TURN_ORIGIN,
  TURN_STATUS,
  type TurnStatus,
  WireValueSchema,
} from "@repo/wire";
import { readEither, verbatimJsonSchema, wireKeys } from "@repo/wire/effect";
import { Schema as EffectSchema, Result, SchemaTransformation } from "effect";
import {
  agentPendingApprovalSchema,
  agentPermissionModeReadSchema,
  agentPermissionModeSchema,
  permissionModeAppliesSchema,
} from "./agent-approval-wire.js";
import { agentBootSchema } from "./agent-boot.js";
import { AGENT_QUEUE_BOUNDS, agentQueueSchema } from "./agent-queue-wire.js";
import { agentSandboxSchema } from "./agent-sandbox-wire.js";
import { AUDIO_TYPE } from "./audio-signature.js";
import { composerDraftClearSchema } from "./composer-draft-clear.js";
import {
  DEVICE_LAUNCH_STEP,
  DEVICE_LAUNCH_UNSTARTED,
  deviceVmsUnavailableSchema,
} from "./device-agent-wire.js";
import { isStillGif } from "./gif-frames.js";
import { agentServerNamed, agentServerNameSchema } from "./integration-wire.js";
import { commitShaSchema } from "./link-grammar.js";
import { managerFacePickSchema, managerFaceSchema } from "./manager-face.js";
import { pinPositionSchema } from "./pin-order.js";
import {
  mergeMethodSchema,
  PULL_REQUEST_WRITE_BOUNDS,
  REACTION,
} from "./pull-request-write-wire.js";
import { readMarkSchema } from "./read-mark.js";
import { MAX_REQUEST_FILES_BYTES } from "./request-body-limit.js";
import { chosenIdSchema, countedNumber, memberRefSchema, wireUuidSchema } from "./service-wire.js";
import { trimmedText } from "./text-schema.js";
import { TRIGGER_PROVIDER } from "./trigger-catalog.js";
import { TurnFilesSummarySchema } from "./turn-files-wire.js";
import { MAX_MEDIA_FILE_BYTES, MP4_TYPE, WEBM_TYPE } from "./video-signature.js";
import { writeViaSchema } from "./write-via.js";

export const AGENT_BOUNDS = {
  MAX_KEY_CHARS: 128,
  MAX_CHOICE_CHARS: 200,
  MAX_BRANCH_CHARS: 255,
  MAX_MESSAGE_CHARS: 16_000,
  MAX_START_WORDS_CHARS: 64_000,
  MAX_CALL_ID_CHARS: 128,
  MAX_LINE_ID_CHARS: 128,
  MAX_TITLE_CHARS: 80,
  MAX_INSTRUCTIONS_CHARS: 20_000,
  MAX_ARCHIVE_REASON_CHARS: 500,
  MAX_SEARCH_CHARS: 200,
  MAX_WORKSPACE_AGENTS: 50,
  MAX_PULL_REQUEST_NUMBER: 2_147_483_647,
  MAX_SERVERS: 32,
  MAX_SERVER_CHARS: 64,
  MESSAGES_PAGE: 200,
  NEWEST_PAGE: 50,
  MAX_PART_CHARS: 4_096,
  MAX_TODOS: 40,
  MAX_TODO_CHARS: 300,
  MAX_ATTACHMENTS: 10,
  MAX_ATTACHMENT_NAME_CHARS: 255,
  MAX_IMAGE_BYTES: 1_500_000,
  MAX_PDF_BYTES: MAX_REQUEST_FILES_BYTES,
  MAX_TEXT_BYTES: MAX_REQUEST_FILES_BYTES,
  MAX_INLINED_TEXT_BYTES: 100_000,
  MAX_FILE_BYTES: MAX_REQUEST_FILES_BYTES,
  MAX_ATTACHMENTS_BYTES: MAX_REQUEST_FILES_BYTES,
} as const;

export const CONTEXT_WINDOW = {
  STANDARD: "standard",
  LONG: "long",
} as const;

export type ContextWindow = (typeof CONTEXT_WINDOW)[keyof typeof CONTEXT_WINDOW];

export const contextWindowSchema = EffectSchema.Literals(Object.values(CONTEXT_WINDOW));

export const AGENT_AUTHOR = {
  DEVELOPER: "developer",
  APP_UNLINKED: "app-unlinked",
  APP_NO_PUSH: "app-no-push",
  APP_AUTOMATION: "app-automation",
  APP_UNREAD: "app-unread",
  TOKEN: "token",
  APP_CHOSEN: "app-chosen",
} as const;

export type AgentAuthor = (typeof AGENT_AUTHOR)[keyof typeof AGENT_AUTHOR];

export const AGENT_PAYER = {
  CLAUDE_SUBSCRIPTION: "claude_plan",
  CHATGPT_SUBSCRIPTION: "chatgpt_plan",
  GEMINI_SUBSCRIPTION: "gemini_plan",
  API_KEY: "api_key",
  APP: "app",
  MAC_SIGN_IN: "mac_sign_in",
} as const;

export type AgentPayer = (typeof AGENT_PAYER)[keyof typeof AGENT_PAYER];

export const agentPayerSchema = literalsReadingLegacy(
  Object.values(AGENT_PAYER),
  LEGACY_APP_WORD,
  AGENT_PAYER.APP,
);

export const AGENT_RUNTIME = {
  RETIRED: "eve",
  ...RUNNER_HARNESS,
} as const;

export type AgentRuntime = (typeof AGENT_RUNTIME)[keyof typeof AGENT_RUNTIME];

export const NATIVE_AGENT_RUNTIMES = [
  AGENT_RUNTIME.CLAUDE_CODE,
  AGENT_RUNTIME.CODEX,
  AGENT_RUNTIME.CURSOR,
  AGENT_RUNTIME.GEMINI,
] as const;

export type NativeAgentRuntime = (typeof NATIVE_AGENT_RUNTIMES)[number];

export const AGENT_KIND = {
  CODER: "coder",
  MANAGER: "manager",
  PILOT: "pilot",
} as const;

export type AgentKind = (typeof AGENT_KIND)[keyof typeof AGENT_KIND];

export const MANAGER_ROLE = {
  CHIEF_OF_STAFF: "chief_of_staff",
} as const;

export type ManagerRole = (typeof MANAGER_ROLE)[keyof typeof MANAGER_ROLE];

export const AGENT_SOURCE = {
  SLACK: "slack",
} as const;

const AGENT_SOURCE_URL_CHARS = 2_048;

export const agentSourceSchema = EffectSchema.Struct({
  kind: itemKind(EffectSchema.Literals(Object.values(AGENT_SOURCE))),
  url: EffectSchema.optionalKey(
    EffectSchema.String.check(EffectSchema.isMaxLength(AGENT_SOURCE_URL_CHARS)),
  ),
});

export type AgentSource = typeof agentSourceSchema.Type;

export const FROM_MESSAGE_HOW = {
  NAMED: "named",
  ONLY: "only",
  INFERRED: "inferred",
} as const;

export const fromMessageSlackAuthorSchema = EffectSchema.Struct({
  name: EffectSchema.String,
  picture: optionalReadingUnknown(EffectSchema.String),
});

export type FromMessageSlackAuthor = typeof fromMessageSlackAuthorSchema.Type;

export const fromMessageSchema = EffectSchema.Struct({
  agentId: EffectSchema.String,
  chatId: EffectSchema.String,
  how: literalsReadingUnknown(Object.values(FROM_MESSAGE_HOW), FROM_MESSAGE_HOW.INFERRED),
  threadRoot: EffectSchema.optionalKey(EffectSchema.String),
  requesterUserId: optionalReadingUnknown(EffectSchema.String),
  slackAuthor: optionalReadingUnknown(fromMessageSlackAuthorSchema),
});

export type FromMessage = typeof fromMessageSchema.Type;

export const AGENT_MACHINE = {
  VERCEL: "vercel",
  DEVICE: "device",
} as const;

export type AgentMachineKind = (typeof AGENT_MACHINE)[keyof typeof AGENT_MACHINE];

export const LOCAL_AGENT_REFUSAL = {
  MAC_AWAY: "mac-away",
  CODEX: "codex",
  NO_HARNESS: "no-harness",
  CURSOR: "cursor",
  PREPARING: "preparing",
  SETUP_FAILED: "setup-failed",
  NOT_OWNER: "not-owner",
  GITHUB_SIGN_IN: "github-sign-in",
  PERMISSION_MODES: "permission-modes",
  PAUSED: "paused",
  VMS_UNAVAILABLE: "vms-unavailable",
  VMS_UNREPORTED: "vms-unreported",
} as const;

export type LocalAgentRefusal = (typeof LOCAL_AGENT_REFUSAL)[keyof typeof LOCAL_AGENT_REFUSAL];

export const localAgentRefusalSchema = EffectSchema.Literals(Object.values(LOCAL_AGENT_REFUSAL));

export const refusedDeviceSchema = EffectSchema.Struct({
  name: EffectSchema.String,
  owner: EffectSchema.optionalKey(EffectSchema.String),
  vmsUnavailable: optionalReadingUnknown(deviceVmsUnavailableSchema),
});

export type RefusedDevice = typeof refusedDeviceSchema.Type;

export const DEVICE_BEAT = {
  EVERY_MS: 15_000,
  MISSED_BEATS: 4,
} as const;

export const MAC_PRESENCE = {
  FRESH_MS: DEVICE_BEAT.EVERY_MS * DEVICE_BEAT.MISSED_BEATS,
  POLL_MS: (DEVICE_BEAT.EVERY_MS * 4) / 3,
  READ_TIMEOUT_MS: 12_000,
} as const;

export const DEVICE_LEASE = {
  MS: 5 * 60 * 1_000,
} as const;

export const DEVICE_STANDING = {
  ONLINE: "online",
  OFFLINE: "offline",
  UNKNOWN: "unknown",
  CHECKING: "checking",
  SETTING_UP: "setting_up",
  SETUP_INTERRUPTED: "setup_interrupted",
  FAILED: "failed",
} as const;

export type DeviceStanding = (typeof DEVICE_STANDING)[keyof typeof DEVICE_STANDING];

export const AGENT_BRIEF = {
  DESCRIPTION: "plan",
  PROMPT: "task",
  BLANK: "blank",
} as const;

export type AgentBrief = (typeof AGENT_BRIEF)[keyof typeof AGENT_BRIEF];

export const AGENT_STATUS = {
  STARTING: "starting",
  RUNNING: "running",
  COMPLETED: "completed",
  FAILED: "failed",
  CANCELED: "cancelled",
} as const;

export type AgentStatus = (typeof AGENT_STATUS)[keyof typeof AGENT_STATUS];

export const agentStatusSchema = literalsReadingUnknown(
  Object.values(AGENT_STATUS),
  AGENT_STATUS.RUNNING,
);

export const AGENT_FAILURE = {
  MODEL: "model",
  SANDBOX: "sandbox",
  GITHUB: "github",
  ABANDONED: "abandoned",
  PROVIDER_KEY: "provider_key",
  MACHINE_SIGN_IN: "machine_sign_in",
  NOT_STARTED: "not_started",
  FAST_ON_OWN_KEY: "fast_own_key",
  FAST_NOT_ENABLED: "fast_not_enabled",
  CONTEXT_OVERFLOW: "context_overflow",
  SESSION_ENDED: "session_ended",
  RUNNER_LOST: "runner_lost",
  NO_PROGRESS: "no_progress",
  LINE_UNTAKEN: "line_untaken",
  PLAN_LIMIT: "plan_limit",
  REFUSAL: "refusal",
  CONNECTION_LOST: "connection_lost",
  PLAN_MISSING: "plan_missing",
  PLAN_SIGNED_OUT: "plan_signed_out",
  PLAN_UNREADABLE: "plan_unreadable",
  PLAN_UNREACHABLE: "plan_unreachable",
  PLAN_INELIGIBLE: "plan_ineligible",
  MODEL_NOT_IN_PLAN: "model_not_in_plan",
  CREDENTIAL_MISSING: "credential_missing",
  MACHINE_REMOVED: "machine_removed",
  MACHINE_AWAY: "machine_away",
  NOT_REACHED_HERE: "not_reached_here",
  MODES_UNSUPPORTED: "modes_unsupported",
  MODE_REFUSED: "mode_refused",
  DISK_FULL: "disk_full",
  OTHER: "other",
} as const;

export type AgentFailure = (typeof AGENT_FAILURE)[keyof typeof AGENT_FAILURE];

export const agentFailureSchema = literalsReadingUnknown(
  Object.values(AGENT_FAILURE),
  AGENT_FAILURE.OTHER,
);

const TURN_STATUS_WORDS: ReadonlySet<string> = new Set(Object.values(TURN_STATUS));

function isTurnStatus(word: string): word is TurnStatus {
  return TURN_STATUS_WORDS.has(word);
}

export function turnStatusOfWord(word: string): TurnStatus {
  return isTurnStatus(word) ? word : TURN_STATUS.RUNNING;
}

const agentTurnSchema = EffectSchema.Struct({
  id: wireUuidSchema,
  queuedAt: countedNumber,
  status: literalsReadingUnknown(Object.values(TURN_STATUS), TURN_STATUS.RUNNING),
  stopAsked: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  failure: EffectSchema.optionalKey(agentFailureSchema),
  waitsUntil: EffectSchema.optionalKey(countedNumber),
  waitsOnCap: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  waitsOnDevice: EffectSchema.optionalKey(EffectSchema.Literal(true)),
});

export type AgentTurn = typeof agentTurnSchema.Type;

export const AGENT_ATTACHMENT_TYPE = {
  PNG: "image/png",
  JPEG: "image/jpeg",
  WEBP: "image/webp",
  GIF: "image/gif",
  PDF: "application/pdf",
  TEXT: "text/plain",
  WEBM: WEBM_TYPE,
  MP4: MP4_TYPE,
  ...AUDIO_TYPE,
  OTHER: "application/octet-stream",
} as const;

export type AgentAttachmentType =
  (typeof AGENT_ATTACHMENT_TYPE)[keyof typeof AGENT_ATTACHMENT_TYPE];

const AGENT_ATTACHMENT_TYPES: ReadonlySet<string> = new Set(Object.values(AGENT_ATTACHMENT_TYPE));

const PLAYED_ATTACHMENT_TYPES: ReadonlySet<string> = new Set([
  AGENT_ATTACHMENT_TYPE.WEBM,
  AGENT_ATTACHMENT_TYPE.MP4,
  ...Object.values(AUDIO_TYPE),
]);

function isAgentAttachmentType(type: string): type is AgentAttachmentType {
  return AGENT_ATTACHMENT_TYPES.has(type);
}

export function agentAttachmentTypeOf(type: string): AgentAttachmentType {
  return isAgentAttachmentType(type) ? type : AGENT_ATTACHMENT_TYPE.OTHER;
}

const AGENT_ATTACHMENT_BYTES = {
  [AGENT_ATTACHMENT_TYPE.PNG]: AGENT_BOUNDS.MAX_IMAGE_BYTES,
  [AGENT_ATTACHMENT_TYPE.JPEG]: AGENT_BOUNDS.MAX_IMAGE_BYTES,
  [AGENT_ATTACHMENT_TYPE.WEBP]: AGENT_BOUNDS.MAX_IMAGE_BYTES,
  [AGENT_ATTACHMENT_TYPE.GIF]: AGENT_BOUNDS.MAX_IMAGE_BYTES,
  [AGENT_ATTACHMENT_TYPE.PDF]: AGENT_BOUNDS.MAX_PDF_BYTES,
  [AGENT_ATTACHMENT_TYPE.TEXT]: AGENT_BOUNDS.MAX_TEXT_BYTES,
  [AGENT_ATTACHMENT_TYPE.WEBM]: AGENT_BOUNDS.MAX_FILE_BYTES,
  [AGENT_ATTACHMENT_TYPE.MP4]: AGENT_BOUNDS.MAX_FILE_BYTES,
  [AGENT_ATTACHMENT_TYPE.WAV]: AGENT_BOUNDS.MAX_FILE_BYTES,
  [AGENT_ATTACHMENT_TYPE.MP3]: AGENT_BOUNDS.MAX_FILE_BYTES,
  [AGENT_ATTACHMENT_TYPE.M4A]: AGENT_BOUNDS.MAX_FILE_BYTES,
  [AGENT_ATTACHMENT_TYPE.AAC]: AGENT_BOUNDS.MAX_FILE_BYTES,
  [AGENT_ATTACHMENT_TYPE.OGG]: AGENT_BOUNDS.MAX_FILE_BYTES,
  [AGENT_ATTACHMENT_TYPE.OTHER]: AGENT_BOUNDS.MAX_FILE_BYTES,
} as const satisfies Record<AgentAttachmentType, number>;

export function base64Chars(bytes: number): number {
  return 4 * Math.ceil(bytes / 3);
}

export const MAXIMUM_ATTACHMENTS_BODY_BYTES =
  base64Chars(AGENT_BOUNDS.MAX_ATTACHMENTS_BYTES) +
  AGENT_BOUNDS.MAX_ATTACHMENTS * (6 * AGENT_BOUNDS.MAX_ATTACHMENT_NAME_CHARS + 128);

export const MAXIMUM_START_BODY_BYTES =
  6 * AGENT_BOUNDS.MAX_MESSAGE_CHARS + MAXIMUM_ATTACHMENTS_BODY_BYTES + 4_096;

export function base64Bytes(base64: string): number {
  const padding = base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0;

  return Math.floor((base64.length * 3) / 4) - padding;
}

export function isInlinedText(file: {
  readonly mediaType: string;
  readonly data: string;
}): boolean {
  return (
    file.mediaType === AGENT_ATTACHMENT_TYPE.TEXT &&
    base64Bytes(file.data) <= AGENT_BOUNDS.MAX_INLINED_TEXT_BYTES
  );
}

const ONE_LINE_PATTERN = /^[^\r\n]*$/u;

const BASE64_PATTERN = /^[A-Za-z0-9+/]*={0,2}$/u;

function bytesOf(base64: string): Uint8Array {
  return Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
}

export function spellsText(bytes: Uint8Array): boolean {
  if (bytes.includes(0)) return false;

  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);

    return true;
  } catch {
    return false;
  }
}

function spellsUtf8(base64: string): boolean {
  try {
    const bytes = bytesOf(base64);
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);

    return true;
  } catch {
    return false;
  }
}

function spellsStillGif(base64: string): boolean {
  try {
    return isStillGif(bytesOf(base64));
  } catch {
    return false;
  }
}

function attachmentIsReadable(attachment: {
  readonly mediaType: AgentAttachmentType;
  readonly data: string;
}): boolean {
  if (attachment.data.length > base64Chars(AGENT_ATTACHMENT_BYTES[attachment.mediaType])) {
    return false;
  }

  if (attachment.mediaType === AGENT_ATTACHMENT_TYPE.GIF) return spellsStillGif(attachment.data);

  if (PLAYED_ATTACHMENT_TYPES.has(attachment.mediaType)) return attachment.data.length % 4 === 0;

  return attachment.mediaType !== AGENT_ATTACHMENT_TYPE.TEXT || spellsUtf8(attachment.data);
}

const attachmentNameSchema = EffectSchema.Trim.check(
  EffectSchema.isNonEmpty(),
  EffectSchema.isMaxLength(AGENT_BOUNDS.MAX_ATTACHMENT_NAME_CHARS),
  EffectSchema.isPattern(ONE_LINE_PATTERN),
);

export const agentAttachmentSchema = EffectSchema.Struct({
  name: attachmentNameSchema,
  mediaType: EffectSchema.Literals(Object.values(AGENT_ATTACHMENT_TYPE)),
  data: EffectSchema.String.check(
    EffectSchema.isNonEmpty(),
    EffectSchema.isPattern(BASE64_PATTERN),
  ),
}).check(EffectSchema.makeFilter(attachmentIsReadable));

export type AgentAttachment = typeof agentAttachmentSchema.Type;

export const UPLOADED_ATTACHMENT_TYPES = [
  AGENT_ATTACHMENT_TYPE.PNG,
  AGENT_ATTACHMENT_TYPE.JPEG,
  AGENT_ATTACHMENT_TYPE.WEBP,
  AGENT_ATTACHMENT_TYPE.GIF,
  AGENT_ATTACHMENT_TYPE.WEBM,
  AGENT_ATTACHMENT_TYPE.MP4,
  ...Object.values(AUDIO_TYPE),
] as const;

export type UploadedAttachmentType = (typeof UPLOADED_ATTACHMENT_TYPES)[number];

const UPLOADED_IMAGE_TYPES: ReadonlySet<string> = new Set([
  AGENT_ATTACHMENT_TYPE.PNG,
  AGENT_ATTACHMENT_TYPE.JPEG,
  AGENT_ATTACHMENT_TYPE.WEBP,
  AGENT_ATTACHMENT_TYPE.GIF,
]);

export function isUploadedImageType(mediaType: string): mediaType is UploadedAttachmentType {
  return UPLOADED_IMAGE_TYPES.has(mediaType);
}

export function uploadedMaxBytes(mediaType: UploadedAttachmentType): number {
  return isUploadedImageType(mediaType) ? AGENT_BOUNDS.MAX_IMAGE_BYTES : MAX_MEDIA_FILE_BYTES;
}

const UPLOAD_TOKEN_CHARS = 2_048;

const uploadedAttachmentTypeSchema = EffectSchema.Literals(UPLOADED_ATTACHMENT_TYPES);

const uploadedByteCountSchema = EffectSchema.Int.check(
  EffectSchema.isBetween({ minimum: 1, maximum: MAX_MEDIA_FILE_BYTES }),
);

const withinUploadedTypeBytes = EffectSchema.makeFilter(
  (file: { readonly mediaType: UploadedAttachmentType; readonly byteCount: number }) =>
    file.byteCount <= uploadedMaxBytes(file.mediaType),
);

const uploadedAttachmentSchema: EffectSchema.Codec<UploadedAttachment> = EffectSchema.Struct({
  name: attachmentNameSchema,
  mediaType: uploadedAttachmentTypeSchema,
  upload: EffectSchema.String.check(
    EffectSchema.isNonEmpty(),
    EffectSchema.isMaxLength(UPLOAD_TOKEN_CHARS),
  ),
  byteCount: uploadedByteCountSchema,
}).check(withinUploadedTypeBytes);

export type UploadedAttachment = {
  readonly name: string;
  readonly mediaType: UploadedAttachmentType;
  readonly upload: string;
  readonly byteCount: number;
};

export type MessageAttachment = AgentAttachment | UploadedAttachment;

export function isUploadedAttachment(file: MessageAttachment): file is UploadedAttachment {
  return "upload" in file;
}

export function inlineAttachmentsOf(
  files: readonly MessageAttachment[],
): readonly AgentAttachment[] {
  return files.filter((file): file is AgentAttachment => !isUploadedAttachment(file));
}

export const attachmentUploadRequestSchema = EffectSchema.Struct({
  mediaType: uploadedAttachmentTypeSchema,
  byteCount: uploadedByteCountSchema,
}).check(withinUploadedTypeBytes);

export type AttachmentUploadRequest = typeof attachmentUploadRequestSchema.Type;

export const attachmentUploadAnswerSchema = EffectSchema.Struct({
  upload: EffectSchema.String,
  url: EffectSchema.String,
  headers: EffectSchema.Record(EffectSchema.String, EffectSchema.String),
});

export type AttachmentUploadAnswer = typeof attachmentUploadAnswerSchema.Type;

function inlineBytesOf(attachments: readonly MessageAttachment[]): number {
  return inlineAttachmentsOf(attachments).reduce(
    (sum, attachment) => sum + base64Bytes(attachment.data),
    0,
  );
}

const withinAttachmentBounds = [
  EffectSchema.isMaxLength(AGENT_BOUNDS.MAX_ATTACHMENTS),
  EffectSchema.makeFilter(
    (attachments: readonly MessageAttachment[]) =>
      inlineBytesOf(attachments) <= AGENT_BOUNDS.MAX_ATTACHMENTS_BYTES,
  ),
] as const;

export const agentAttachmentsSchema = EffectSchema.Array(agentAttachmentSchema).check(
  ...withinAttachmentBounds,
);

export const messageAttachmentsSchema: EffectSchema.Codec<readonly MessageAttachment[]> =
  EffectSchema.Array(EffectSchema.Union([agentAttachmentSchema, uploadedAttachmentSchema])).check(
    ...withinAttachmentBounds,
  );

const messageWordsSchema = EffectSchema.Trim.check(
  EffectSchema.isMaxLength(AGENT_BOUNDS.MAX_MESSAGE_CHARS),
);

export function hasWordsOrFiles(
  words: string,
  attachments: readonly MessageAttachment[] | undefined,
): boolean {
  return words !== "" || (attachments ?? []).length > 0;
}

export const disabledServersSchema = EffectSchema.Array(
  EffectSchema.String.check(EffectSchema.isMaxLength(AGENT_BOUNDS.MAX_SERVER_CHARS)),
).pipe(
  EffectSchema.check(EffectSchema.isMaxLength(AGENT_BOUNDS.MAX_SERVERS)),
  EffectSchema.decodeTo(
    EffectSchema.Array(agentServerNameSchema),
    SchemaTransformation.transform({
      decode: (named): readonly string[] => named.filter(agentServerNamed),
      encode: (servers): readonly string[] => servers,
    }),
  ),
);

const agentStartFromSchema = EffectSchema.Struct({
  agentId: wireUuidSchema,
  messageId: EffectSchema.optionalKey(wireUuidSchema),
  messageSteps: EffectSchema.optionalKey(EffectSchema.Number),
  messageStepParts: EffectSchema.optionalKey(EffectSchema.Number),
});

export type AgentStartFrom = typeof agentStartFromSchema.Type;

export const agentRunsOnRequestSchema = EffectSchema.Union([
  EffectSchema.Struct({ machine: EffectSchema.Literal(AGENT_MACHINE.VERCEL) }),
  EffectSchema.Struct({
    machine: EffectSchema.Literal(AGENT_MACHINE.DEVICE),
    deviceId: wireUuidSchema,
  }),
]);

export type AgentRunsOnRequest = typeof agentRunsOnRequestSchema.Type;

export const startBranchSchema = EffectSchema.String.check(
  EffectSchema.isNonEmpty(),
  EffectSchema.isMaxLength(AGENT_BOUNDS.MAX_BRANCH_CHARS),
  EffectSchema.isPattern(/^[^\s~^:?*[\\]+$/u),
);

export const agentStartRequestFields = {
  id: EffectSchema.optionalKey(chosenIdSchema),
  idempotencyKey: trimmedText(AGENT_BOUNDS.MAX_KEY_CHARS),
  model: EffectSchema.optionalKey(trimmedText(AGENT_BOUNDS.MAX_CHOICE_CHARS)),
  effort: EffectSchema.optionalKey(trimmedText(AGENT_BOUNDS.MAX_CHOICE_CHARS)),
  contextWindow: EffectSchema.optionalKey(contextWindowSchema),
  prompt: EffectSchema.optionalKey(messageWordsSchema),
  attachments: EffectSchema.optionalKey(messageAttachmentsSchema),
  disabledServers: EffectSchema.optionalKey(disabledServersSchema),
  from: EffectSchema.optionalKey(agentStartFromSchema),
  note: EffectSchema.optionalKey(messageWordsSchema),
  blank: EffectSchema.optionalKey(EffectSchema.Boolean),
  call: EffectSchema.optionalKey(EffectSchema.Boolean),
  runsOn: EffectSchema.optionalKey(agentRunsOnRequestSchema),
  branch: EffectSchema.optionalKey(startBranchSchema),
  title: EffectSchema.optionalKey(trimmedText(AGENT_BOUNDS.MAX_TITLE_CHARS)),
  permissionMode: EffectSchema.optionalKey(agentPermissionModeSchema),
};

function carriesFiles(
  words: string | undefined,
  attachments: readonly MessageAttachment[] | undefined,
): boolean {
  return words === undefined ? attachments === undefined : hasWordsOrFiles(words, attachments);
}

export const startBrief = EffectSchema.makeFilter(
  ({
    prompt,
    attachments,
    from,
    note,
    blank,
  }: {
    readonly prompt?: string;
    readonly attachments?: readonly MessageAttachment[];
    readonly from?: AgentStartFrom;
    readonly note?: string;
    readonly blank?: boolean;
  }) => {
    if (blank === true) {
      return [prompt, attachments, from, note].every((each) => each === undefined);
    }

    return from === undefined
      ? note === undefined && carriesFiles(prompt, attachments)
      : prompt === undefined && carriesFiles(note, attachments);
  },
);

const startBranchAfresh = EffectSchema.makeFilter(
  ({ from, branch }: { readonly from?: AgentStartFrom; readonly branch?: string }) =>
    from === undefined || branch === undefined,
);

const agentStartRequestValueSchema = EffectSchema.Struct(agentStartRequestFields).check(
  startBrief,
  startBranchAfresh,
);

export const agentStartRequestSchema = EffectSchema.Struct(agentStartRequestFields)
  .pipe(wireKeys({ prompt: "task" }))
  .check(startBrief, startBranchAfresh);

export type AgentStartRequest = typeof agentStartRequestSchema.Type;

export const agentStartRequestOnWire = (request: AgentStartRequest) =>
  Result.flatMap(
    readEither(agentStartRequestValueSchema)(request),
    EffectSchema.encodeUnknownResult(agentStartRequestSchema),
  );

export const VOICE_SPEAKER = {
  CALLER: "caller",
  VOICE: "voice",
} as const;

export type VoiceSpeaker = (typeof VOICE_SPEAKER)[keyof typeof VOICE_SPEAKER];

export const VOICE_LINE_BOUNDS = {
  TEXT_CHARS: 8_000,
  LINES: 200,
} as const;

const spokenFields = {
  channel: EffectSchema.optionalKey(EffectSchema.Literal(MESSAGE_CHANNEL.VOICE)),
  delegationId: EffectSchema.optionalKey(trimmedText(AGENT_BOUNDS.MAX_KEY_CHARS)),
  lines: EffectSchema.optionalKey(
    EffectSchema.Array(wireUuidSchema).check(
      EffectSchema.isMinLength(1),
      EffectSchema.isMaxLength(VOICE_LINE_BOUNDS.LINES),
    ),
  ),
};

const spokenFilter = EffectSchema.makeFilter(
  ({
    channel,
    delegationId,
    lines,
  }: {
    channel?: unknown;
    delegationId?: unknown;
    lines?: unknown;
  }) =>
    (delegationId === undefined || channel === MESSAGE_CHANNEL.VOICE) &&
    (lines === undefined || delegationId !== undefined),
);

export const agentVoiceLineRequestSchema = EffectSchema.Struct({
  id: wireUuidSchema,
  callId: wireUuidSchema,
  speaker: EffectSchema.Literals(Object.values(VOICE_SPEAKER)),
  text: trimmedText(VOICE_LINE_BOUNDS.TEXT_CHARS),
});

export const agentVoiceLineAnswerSchema = EffectSchema.Struct({
  txid: EffectSchema.optionalKey(EffectSchema.String),
});

export const messageCommentSchema = EffectSchema.Struct({
  title: EffectSchema.String.check(EffectSchema.isMaxLength(COMMENT_LINE_BOUNDS.TITLE_CHARS)),
  words: trimmedText(COMMENT_LINE_BOUNDS.WORDS_CHARS),
});

export type MessageComment = typeof messageCommentSchema.Type;

export const agentMessageRequestSchema = EffectSchema.Struct({
  text: messageWordsSchema,
  clientKey: trimmedText(AGENT_BOUNDS.MAX_KEY_CHARS),
  attachments: EffectSchema.optionalKey(messageAttachmentsSchema),
  retry: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  comment: EffectSchema.optionalKey(messageCommentSchema),
  clearsDraft: EffectSchema.optionalKey(composerDraftClearSchema),
  ...spokenFields,
}).check(
  EffectSchema.makeFilter(({ text, attachments }) => hasWordsOrFiles(text, attachments)),
  spokenFilter,
);

export type AgentMessageRequest = typeof agentMessageRequestSchema.Type;

export const agentChatSendRequestSchema = EffectSchema.Struct({
  id: EffectSchema.optionalKey(chosenIdSchema),
  text: messageWordsSchema,
  clientKey: trimmedText(AGENT_BOUNDS.MAX_KEY_CHARS),
  attachments: EffectSchema.optionalKey(messageAttachmentsSchema),
  retry: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  threadRoot: EffectSchema.optionalKey(trimmedText(AGENT_BOUNDS.MAX_KEY_CHARS)),
  broadcast: EffectSchema.optionalKey(EffectSchema.Boolean),
  showLinked: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  clearsDraft: EffectSchema.optionalKey(composerDraftClearSchema),
}).check(
  EffectSchema.makeFilter(
    ({ id, text, clientKey, attachments }) =>
      hasWordsOrFiles(text, attachments) && (id === undefined || id === clientKey),
  ),
);

export type AgentChatSendRequest = typeof agentChatSendRequestSchema.Type;

export const QUEUE_CHANGE = {
  ADD: "add",
  EDIT: "edit",
  HOLD: "hold",
  DELETE: "delete",
  STEER: "steer",
  REORDER: "reorder",
  RESUME: "resume",
} as const;

const queuedMessageIdSchema = wireUuidSchema;

export const agentQueueChangeSchema = EffectSchema.Union([
  EffectSchema.Struct({
    change: EffectSchema.Literal(QUEUE_CHANGE.ADD),
    id: queuedMessageIdSchema,
    text: messageWordsSchema,
    attachments: EffectSchema.optionalKey(messageAttachmentsSchema),
    clearsDraft: EffectSchema.optionalKey(composerDraftClearSchema),
    ...spokenFields,
  }).check(
    EffectSchema.makeFilter(({ text, attachments }) => hasWordsOrFiles(text, attachments)),
    spokenFilter,
  ),
  EffectSchema.Struct({
    change: EffectSchema.Literal(QUEUE_CHANGE.EDIT),
    messageId: queuedMessageIdSchema,
    text: messageWordsSchema,
    attachments: EffectSchema.optionalKey(messageAttachmentsSchema),
  }).check(EffectSchema.makeFilter(({ text, attachments }) => hasWordsOrFiles(text, attachments))),
  EffectSchema.Struct({
    change: EffectSchema.Literal(QUEUE_CHANGE.DELETE),
    messageId: queuedMessageIdSchema,
  }),
  EffectSchema.Struct({
    change: EffectSchema.Literal(QUEUE_CHANGE.STEER),
    messageId: queuedMessageIdSchema,
    text: EffectSchema.optionalKey(messageWordsSchema),
    attachments: EffectSchema.optionalKey(messageAttachmentsSchema),
  }).check(
    EffectSchema.makeFilter(({ text, attachments }) =>
      text === undefined ? attachments === undefined : hasWordsOrFiles(text, attachments),
    ),
  ),
  EffectSchema.Struct({
    change: EffectSchema.Literal(QUEUE_CHANGE.HOLD),
    messageId: queuedMessageIdSchema,
    held: EffectSchema.Boolean,
  }),
  EffectSchema.Struct({
    change: EffectSchema.Literal(QUEUE_CHANGE.REORDER),
    order: EffectSchema.Array(queuedMessageIdSchema).check(
      EffectSchema.isMaxLength(AGENT_QUEUE_BOUNDS.MAX_MESSAGES),
    ),
  }),
  EffectSchema.Struct({ change: EffectSchema.Literal(QUEUE_CHANGE.RESUME) }),
]);

export type AgentQueueChange = typeof agentQueueChangeSchema.Type;

export const agentQueueAnswerSchema = EffectSchema.Struct({ queue: agentQueueSchema });

export const agentRewindRequestSchema = EffectSchema.Struct({
  messageId: trimmedText(AGENT_BOUNDS.MAX_KEY_CHARS),
  restoreFiles: EffectSchema.optionalKey(EffectSchema.Boolean),
});

export const agentRenameRequestSchema = EffectSchema.Struct({
  title: EffectSchema.Trim.check(EffectSchema.isMaxLength(AGENT_BOUNDS.MAX_TITLE_CHARS)),
});

export type AgentRenameRequest = typeof agentRenameRequestSchema.Type;

export const managerInstructionsSchema = EffectSchema.Trim.check(
  EffectSchema.isMaxLength(AGENT_BOUNDS.MAX_INSTRUCTIONS_CHARS),
);

export const agentInstructionsRequestSchema = EffectSchema.Struct({
  instructions: managerInstructionsSchema,
});

export type AgentInstructionsRequest = typeof agentInstructionsRequestSchema.Type;

export const agentFaceRequestSchema = EffectSchema.Struct({ face: managerFacePickSchema });

export type AgentFaceRequest = typeof agentFaceRequestSchema.Type;

export const agentArchiveRequestSchema = EffectSchema.Struct({
  archived: EffectSchema.Boolean,
  reason: EffectSchema.optionalKey(trimmedText(AGENT_BOUNDS.MAX_ARCHIVE_REASON_CHARS)),
}).check(EffectSchema.makeFilter(({ archived, reason }) => archived || reason === undefined));

export type AgentArchiveRequest = typeof agentArchiveRequestSchema.Type;

export const agentPinRequestSchema = EffectSchema.Struct({
  pinned: EffectSchema.Boolean,
  position: EffectSchema.optionalKey(pinPositionSchema),
}).check(
  EffectSchema.makeFilter(
    (request: { pinned: boolean; position?: string }) =>
      request.position === undefined || request.pinned,
  ),
);

export type AgentPinRequest = typeof agentPinRequestSchema.Type;

export const agentReadRequestSchema = EffectSchema.Struct({
  readMark: readMarkSchema,
  unreadFrom: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
  thread: EffectSchema.optionalKey(EffectSchema.NonEmptyString),
});

export type AgentReadRequest = typeof agentReadRequestSchema.Type;

export const agentServersRequestSchema = EffectSchema.Struct({
  disabledServers: disabledServersSchema,
});

export type AgentServersRequest = typeof agentServersRequestSchema.Type;

export const AGENT_LIST_QUERY = {
  ARCHIVED: "archived",
} as const;

export const AGENT_WORKSPACE_QUERY = {
  WORKSPACE_ID: "workspaceId",
  REPOSITORY: "repository",
  WORDS: "words",
  ARCHIVED: AGENT_LIST_QUERY.ARCHIVED,
  KIND: "kind",
  STARTED_BY: "startedBy",
  TASK_STATUS: "taskStatus",
  PULL_REQUEST_REPOSITORY: "pullRequestRepository",
  PULL_REQUEST_NUMBER: "pullRequestNumber",
  OFFSET: "offset",
} as const;

export const AGENT_LIST_KIND = {
  MANAGER: "manager",
  CODER: "coder",
} as const;

export type AgentListKind = (typeof AGENT_LIST_KIND)[keyof typeof AGENT_LIST_KIND];

export const AGENT_LIST_ARCHIVED = {
  INCLUDE: "include",
} as const;

export const AGENT_ARCHIVER = {
  MEMBER: "member",
  APP: "app",
  AGENT: "agent",
} as const;

export type AgentArchiver = (typeof AGENT_ARCHIVER)[keyof typeof AGENT_ARCHIVER];

export const agentArchiverSchema = literalsReadingLegacy(
  Object.values(AGENT_ARCHIVER),
  LEGACY_APP_WORD,
  AGENT_ARCHIVER.APP,
);

const agentArchivedBySchema = EffectSchema.Struct({
  by: itemKind(agentArchiverSchema),
  member: EffectSchema.optionalKey(memberRefSchema),
  agent: EffectSchema.optionalKey(
    EffectSchema.Struct({ id: wireUuidSchema, name: EffectSchema.String }),
  ),
  reason: EffectSchema.optionalKey(EffectSchema.String),
  withTask: EffectSchema.optionalKey(EffectSchema.Boolean),
});

export type AgentArchivedBy = typeof agentArchivedBySchema.Type;

export const AGENT_OWNER = {
  TASK: "task",
  RUN: "run",
} as const;

const agentOwnerSchema = EffectSchema.Union([
  EffectSchema.Struct({ kind: EffectSchema.Literal(AGENT_OWNER.TASK), taskId: wireUuidSchema }),
  EffectSchema.Struct({
    kind: EffectSchema.Literal(AGENT_OWNER.RUN),
    automationId: wireUuidSchema,
    runId: wireUuidSchema,
  }),
]);

export type AgentOwner = typeof agentOwnerSchema.Type;

export interface AgentOwnerRead {
  readonly taskId: string | null;
  readonly runId: string | null;
  readonly runAutomationId: string | null;
}

export function agentOwnerOf(read: AgentOwnerRead): AgentOwner | undefined {
  if (read.taskId !== null) return { kind: AGENT_OWNER.TASK, taskId: read.taskId };

  if (read.runId !== null && read.runAutomationId !== null) {
    return { kind: AGENT_OWNER.RUN, automationId: read.runAutomationId, runId: read.runId };
  }

  return undefined;
}

export const managerNoticeSchema = EffectSchema.Struct({
  messageId: EffectSchema.String,
  to: EffectSchema.String,
  text: EffectSchema.String,
  at: countedNumber,
  needsYou: EffectSchema.Boolean,
});

export type ManagerNotice = typeof managerNoticeSchema.Type;

export const agentSummarySchema = EffectSchema.Struct({
  id: wireUuidSchema,
  taskId: EffectSchema.NullOr(wireUuidSchema),
  model: EffectSchema.String,
  effort: EffectSchema.String,
  contextWindow: optionalReadingUnknown(contextWindowSchema),
  runtime: optionalReadingUnknown(EffectSchema.Literals(NATIVE_AGENT_RUNTIMES)),
  title: EffectSchema.NullOr(EffectSchema.String),
  kind: optionalReadingUnknown(EffectSchema.Literal(AGENT_KIND.MANAGER)),
  face: EffectSchema.optionalKey(managerFaceSchema),
  managerRole: optionalReadingUnknown(EffectSchema.Literals(Object.values(MANAGER_ROLE))),
  isPrivate: EffectSchema.optionalKey(EffectSchema.Boolean),
  readThrough: EffectSchema.optionalKey(countedNumber),
  markedUnread: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  saidAt: EffectSchema.optionalKey(countedNumber),
  notice: optionalReadingUnknown(managerNoticeSchema),
  machine: optionalReadingUnknown(EffectSchema.Literal(AGENT_MACHINE.DEVICE)),
  sandboxVcpus: EffectSchema.optionalKey(countedNumber),
  mac: EffectSchema.optionalKey(
    EffectSchema.Struct({
      name: EffectSchema.String,
      seenAt: EffectSchema.optionalKey(countedNumber),
      deviceId: EffectSchema.optionalKey(wireUuidSchema),
    }),
  ),
  portsUnavailable: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  interactiveUnavailable: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  takeoverUnavailable: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  createdAt: countedNumber,
  status: agentStatusSchema,
  turnId: EffectSchema.NullOr(wireUuidSchema),
  turn: EffectSchema.optionalKey(agentTurnSchema),
  runStartedAt: EffectSchema.optionalKey(countedNumber),
  stoppable: EffectSchema.optionalKey(EffectSchema.Literal(false)),
  sandboxOpen: EffectSchema.optionalKey(EffectSchema.Boolean),
  sandbox: EffectSchema.optionalKey(agentSandboxSchema),
  brief: EffectSchema.optionalKey(
    literalsReadingUnknown(Object.values(AGENT_BRIEF), AGENT_BRIEF.BLANK),
  ),
  archivedAt: EffectSchema.optionalKey(countedNumber),
  archivedBy: optionalReadingUnknown(agentArchivedBySchema),
  disabledServers: EffectSchema.optionalKey(disabledServersSchema),
  permissionMode: EffectSchema.optionalKey(agentPermissionModeReadSchema),
  pendingApprovals: EffectSchema.optionalKey(EffectSchema.Array(agentPendingApprovalSchema)),
  startedBy: EffectSchema.optionalKey(memberRefSchema),
  worksFor: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.String)),
  startedByAgentId: EffectSchema.optionalKey(wireUuidSchema),
  automationId: EffectSchema.optionalKey(wireUuidSchema),
  automationName: EffectSchema.optionalKey(EffectSchema.String),
  source: optionalReadingUnknown(agentSourceSchema),
  fromMessage: optionalReadingUnknown(fromMessageSchema),
  owner: optionalReadingUnknown(agentOwnerSchema),
  from: EffectSchema.optionalKey(
    EffectSchema.Struct({
      agentId: wireUuidSchema,
      messageId: EffectSchema.optionalKey(wireUuidSchema),
      steps: countedNumber,
      totalSteps: countedNumber,
      branch: EffectSchema.optionalKey(EffectSchema.String),
    }),
  ),
  continuedBy: EffectSchema.optionalKey(
    EffectSchema.Array(
      EffectSchema.Struct({
        agentId: wireUuidSchema,
        title: EffectSchema.NullOr(EffectSchema.String),
        forked: EffectSchema.Boolean,
        messageId: EffectSchema.optionalKey(wireUuidSchema),
      }),
    ),
  ),
});

export type AgentSummary = typeof agentSummarySchema.Type;

const agentTxidSchema = EffectSchema.String.check(EffectSchema.isPattern(/^[0-9]+$/u));

export const agentThreadRemindAnswerSchema = EffectSchema.Struct({
  thread: EffectSchema.NonEmptyString,
  remindAt: EffectSchema.NullOr(countedNumber),
  txid: EffectSchema.optionalKey(agentTxidSchema),
});

export type AgentThreadRemindAnswer = typeof agentThreadRemindAnswerSchema.Type;

export const agentThreadDoneRequestSchema = EffectSchema.Struct({ done: EffectSchema.Boolean });

export type AgentThreadDoneRequest = typeof agentThreadDoneRequestSchema.Type;

export const agentThreadDoneAnswerSchema = EffectSchema.Struct({
  thread: EffectSchema.NonEmptyString,
  doneThrough: EffectSchema.NullOr(countedNumber),
  txid: EffectSchema.optionalKey(agentTxidSchema),
});

export type AgentThreadDoneAnswer = typeof agentThreadDoneAnswerSchema.Type;

export const agentAnswerSchema = EffectSchema.Struct({
  agent: agentSummarySchema,
  txid: EffectSchema.optionalKey(agentTxidSchema),
  permissionModeApplies: optionalReadingUnknown(permissionModeAppliesSchema),
});

export const agentMessageAnswerSchema = EffectSchema.Struct({
  agent: agentSummarySchema,
  txid: EffectSchema.optionalKey(EffectSchema.String),
  queued: EffectSchema.optionalKey(agentQueueSchema),
});

export const agentChatSendAnswerSchema = EffectSchema.Struct({
  ...agentMessageAnswerSchema.fields,
  messageId: EffectSchema.String,
});

export const AGENT_CHAT = {
  SHOWN: "shown",
  HIDDEN: "hidden",
} as const;

export type AgentChat = (typeof AGENT_CHAT)[keyof typeof AGENT_CHAT];

const AGENT_CHAT_HOLDER_MAX_CHARS = 64;

export const agentChatHoldSchema = EffectSchema.Struct({
  chat: EffectSchema.Literals(Object.values(AGENT_CHAT)),
  holder: EffectSchema.NonEmptyString.check(EffectSchema.isMaxLength(AGENT_CHAT_HOLDER_MAX_CHARS)),
});

export type AgentChatHold = typeof agentChatHoldSchema.Type;

export const agentWarmAnswerSchema = EffectSchema.Struct({
  warm: EffectSchema.Literal(true),
});

export const agentDeleteAnswerSchema = EffectSchema.Struct({
  deleted: EffectSchema.Literal(true),
  txid: EffectSchema.optionalKey(agentTxidSchema),
});

export const agentOriginSchema = EffectSchema.Struct({
  prompt: EffectSchema.String,
  subject: EffectSchema.optionalKey(
    EffectSchema.Struct({
      number: countedNumber,
      title: EffectSchema.optionalKey(EffectSchema.String),
      url: EffectSchema.optionalKey(EffectSchema.String),
    }),
  ),
  issue: optionalReadingUnknown(
    EffectSchema.Struct({
      provider: itemKind(EffectSchema.Literals(Object.values(TRIGGER_PROVIDER))),
      title: EffectSchema.optionalKey(EffectSchema.String),
      url: EffectSchema.optionalKey(EffectSchema.String),
    }),
  ),
  body: EffectSchema.optionalKey(EffectSchema.String),
  runBy: EffectSchema.optionalKey(memberRefSchema),
});

export type AgentOrigin = typeof agentOriginSchema.Type;

const agentPageSchema = EffectSchema.Struct({
  ...agentSummarySchema.fields,
  automationId: EffectSchema.NullOr(wireUuidSchema),
  origin: EffectSchema.optionalKey(agentOriginSchema),
  workspaceId: EffectSchema.String,
  repository: EffectSchema.NullOr(EffectSchema.String),
  repositories: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.String)),
  instructions: EffectSchema.optionalKey(EffectSchema.String),
  branch: EffectSchema.optionalKey(EffectSchema.String),
});

export type AgentPage = typeof agentPageSchema.Type;

export const agentPageAnswerSchema = EffectSchema.Struct({ agent: agentPageSchema });

export const agentListAnswerSchema = EffectSchema.Struct({
  agents: EffectSchema.Array(agentSummarySchema),
});

export const agentListedSchema = EffectSchema.Struct({
  ...agentSummarySchema.fields,
  owns: EffectSchema.optionalKey(EffectSchema.String),
});

export type AgentListed = typeof agentListedSchema.Type;

export const agentWorkspaceListAnswerSchema = EffectSchema.Struct({
  agents: EffectSchema.Array(agentListedSchema),
  nextOffset: EffectSchema.optionalKey(EffectSchema.Int),
});

export const PULL_REQUEST_STATE = {
  OPEN: "open",
  DRAFT: "draft",
  MERGED: "merged",
  CLOSED: "closed",
} as const;

export type PullRequestState = (typeof PULL_REQUEST_STATE)[keyof typeof PULL_REQUEST_STATE];

const pullRequestStateReadSchema = literalsReadingUnknown(
  Object.values(PULL_REQUEST_STATE),
  PULL_REQUEST_STATE.OPEN,
);

export const CHECK_SUMMARY = {
  PENDING: "pending",
  PASSING: "passing",
  FAILING: "failing",
  NONE: "none",
} as const;

export type CheckSummary = (typeof CHECK_SUMMARY)[keyof typeof CHECK_SUMMARY];

const checkSummaryReadSchema = literalsReadingUnknown(
  Object.values(CHECK_SUMMARY),
  CHECK_SUMMARY.NONE,
);

export const agentPullRequestSchema = EffectSchema.Struct({
  number: countedNumber,
  title: EffectSchema.String,
  url: EffectSchema.String,
  state: pullRequestStateReadSchema,
  checks: checkSummaryReadSchema,
  additions: countedNumber,
  deletions: countedNumber,
  changedFiles: countedNumber,
  queued: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  headSha: EffectSchema.optionalKey(
    EffectSchema.String.check(EffectSchema.isMaxLength(PULL_REQUEST_WRITE_BOUNDS.MAX_COMMIT_CHARS)),
  ),
  author: EffectSchema.optionalKey(EffectSchema.String),
  authorAvatarUrl: EffectSchema.optionalKey(EffectSchema.String),
  authorBot: EffectSchema.optionalKey(EffectSchema.Boolean),
});

export type AgentPullRequest = typeof agentPullRequestSchema.Type;

type PullRequestAuthor = Pick<AgentPullRequest, "author" | "authorAvatarUrl" | "authorBot">;

export function pullRequestAuthorOf(pullRequest: PullRequestAuthor): PullRequestAuthor {
  const { author, authorAvatarUrl, authorBot } = pullRequest;

  return {
    ...(author === undefined ? undefined : { author }),
    ...(authorAvatarUrl === undefined ? undefined : { authorAvatarUrl }),
    ...(authorBot === undefined ? undefined : { authorBot }),
  };
}

export const agentPullRequestAnswerSchema = EffectSchema.Struct({
  repository: EffectSchema.NullOr(EffectSchema.String),
  branch: EffectSchema.NullOr(EffectSchema.String),
  pullRequest: EffectSchema.NullOr(agentPullRequestSchema),
});

export type AgentPullRequestAnswer = typeof agentPullRequestAnswerSchema.Type;

export const AGENT_MILESTONE = {
  STARTED: "started",
  FAILED: "failed",
  CONTINUED: "continued",
  PULL_REQUEST_OPENED: "pull-request-opened",
  CHECKS_FAILED: "checks-failed",
  CHECKS_RERUN: "checks-rerun",
  CHECKS_PASSED: "checks-passed",
  REVIEWED: "reviewed",
  QUEUED: "queued",
  DEQUEUED: "dequeued",
  MERGED: "merged",
  CLOSED: "closed",
} as const;

export type AgentMilestoneKind = (typeof AGENT_MILESTONE)[keyof typeof AGENT_MILESTONE];

export const REVIEW_STATE = {
  APPROVED: "approved",
  CHANGES_REQUESTED: "changes-requested",
  DISMISSED: "dismissed",
  COMMENTED: "commented",
  REQUESTED: "requested",
} as const;

export type ReviewState = (typeof REVIEW_STATE)[keyof typeof REVIEW_STATE];

export const agentMilestoneSchema = EffectSchema.Struct({
  kind: itemKind(EffectSchema.Literals(Object.values(AGENT_MILESTONE))),
  at: countedNumber,
  number: EffectSchema.optionalKey(countedNumber),
  failedChecks: EffectSchema.optionalKey(EffectSchema.Array(EffectSchema.String)),
  by: EffectSchema.optionalKey(EffectSchema.String),
  review: optionalReadingUnknown(EffectSchema.Literals(Object.values(REVIEW_STATE))),
});

export type AgentMilestone = typeof agentMilestoneSchema.Type;

export const listedAgentSchema = EffectSchema.Struct({
  ...agentSummarySchema.fields,
  workspaceId: agentPageSchema.fields.workspaceId,
  repository: agentPageSchema.fields.repository,
  settledAt: EffectSchema.optionalKey(countedNumber),
  messagedAt: EffectSchema.optionalKey(countedNumber),
  milestones: EffectSchema.optionalKey(arrayReadingKnown(agentMilestoneSchema)),
});

export type ListedAgent = typeof listedAgentSchema.Type;

export function agentWorksForPerson(
  agent: Pick<ListedAgent, "worksFor" | "startedBy">,
  userId: string,
): boolean {
  return agent.worksFor === undefined
    ? agent.startedBy?.userId === userId
    : agent.worksFor.includes(userId);
}

export function listedAgentOfPage(page: AgentPage): ListedAgent {
  const {
    automationId,
    origin: _origin,
    branch: _branch,
    repositories: _repositories,
    instructions: _instructions,
    ...agent
  } = page;

  return automationId === null ? agent : { ...agent, automationId };
}

export const CHANGED_FILE_STATUS = {
  ADDED: "added",
  MODIFIED: "modified",
  DELETED: "deleted",
  RENAMED: "renamed",
} as const;

export type ChangedFileStatus = (typeof CHANGED_FILE_STATUS)[keyof typeof CHANGED_FILE_STATUS];

export const PATCH_OMITTED = {
  BINARY: "binary",
  TOO_LARGE: "too-large",
  SECRET: "secret",
} as const;

export const CHANGES_BOUNDS = {
  MAX_FILES: 300,
  MAX_PATCH_CHARS: 100_000,
  MAX_PEOPLE: 50,
  MAX_EXCERPT_CHARS: 280,
} as const;

const changedFileSchema = EffectSchema.Struct({
  path: EffectSchema.String,
  previousPath: EffectSchema.NullOr(EffectSchema.String),
  status: literalsReadingUnknown(Object.values(CHANGED_FILE_STATUS), CHANGED_FILE_STATUS.MODIFIED),
  additions: countedNumber,
  deletions: countedNumber,
  patch: EffectSchema.NullOr(EffectSchema.String),
  omitted: EffectSchema.NullOr(
    literalsReadingUnknown(Object.values(PATCH_OMITTED), PATCH_OMITTED.TOO_LARGE),
  ),
  blobSha: EffectSchema.optionalKey(commitShaSchema),
});

export type AgentChangedFile = typeof changedFileSchema.Type;

const githubPersonSchema = EffectSchema.Struct({
  login: EffectSchema.String,
  avatarUrl: EffectSchema.optionalKey(EffectSchema.String),
  bot: EffectSchema.Boolean,
  userId: EffectSchema.optionalKey(EffectSchema.String),
});

export type GitHubPerson = typeof githubPersonSchema.Type;

const reviewStateSchema = literalsReadingUnknown(
  Object.values(REVIEW_STATE),
  REVIEW_STATE.COMMENTED,
);

const pullRequestReviewerSchema = EffectSchema.Struct({
  by: githubPersonSchema,
  state: reviewStateSchema,
});

const reviewCommentSchema = EffectSchema.Struct({
  by: githubPersonSchema,
  state: reviewStateSchema,
  excerpt: EffectSchema.String.check(EffectSchema.isMaxLength(CHANGES_BOUNDS.MAX_EXCERPT_CHARS)),
  at: countedNumber,
});

export const agentChangesAnswerSchema = EffectSchema.Struct({
  pullRequest: EffectSchema.NullOr(
    EffectSchema.Struct({
      url: EffectSchema.String,
      headSha: EffectSchema.optionalKey(commitShaSchema),
      baseSha: EffectSchema.optionalKey(commitShaSchema),
      files: EffectSchema.Array(changedFileSchema).check(
        EffectSchema.isMaxLength(CHANGES_BOUNDS.MAX_FILES),
      ),
      truncated: EffectSchema.Boolean,
      author: EffectSchema.optionalKey(githubPersonSchema),
      writtenAs: optionalReadingUnknown(EffectSchema.Literals(Object.values(AGENT_AUTHOR))),
      reviewers: EffectSchema.optionalKey(
        EffectSchema.Array(pullRequestReviewerSchema).check(
          EffectSchema.isMaxLength(CHANGES_BOUNDS.MAX_PEOPLE),
        ),
      ),
      comments: EffectSchema.optionalKey(
        EffectSchema.Array(reviewCommentSchema).check(
          EffectSchema.isMaxLength(CHANGES_BOUNDS.MAX_PEOPLE),
        ),
      ),
    }),
  ),
});

type AgentChanges = NonNullable<(typeof agentChangesAnswerSchema.Type)["pullRequest"]>;

export const agentTurnChangesAnswerSchema = EffectSchema.Struct({
  files: EffectSchema.Array(changedFileSchema).check(
    EffectSchema.isMaxLength(CHANGES_BOUNDS.MAX_FILES),
  ),
  truncated: EffectSchema.Boolean,
});

export type AgentTurnChangesAnswer = typeof agentTurnChangesAnswerSchema.Type;

export type AgentChangesPeople = Pick<
  AgentChanges,
  "author" | "writtenAs" | "reviewers" | "comments"
>;

export const MERGE_STATE = {
  CLEAN: "clean",
  UNSTABLE: "unstable",
  BLOCKED: "blocked",
  BEHIND: "behind",
  CONFLICTS: "conflicts",
  DRAFT: "draft",
  UNKNOWN: "unknown",
} as const;

export type MergeState = (typeof MERGE_STATE)[keyof typeof MERGE_STATE];

export const REVIEW_DECISION = {
  APPROVED: "approved",
  CHANGES_REQUESTED: "changes-requested",
  REVIEW_REQUIRED: "review-required",
} as const;

export type ReviewDecision = (typeof REVIEW_DECISION)[keyof typeof REVIEW_DECISION];

const pullRequestMergingSchema = EffectSchema.Struct({
  methods: arrayReadingKnown(mergeMethodSchema),
  autoMergeAllowed: EffectSchema.Boolean,
  queue: EffectSchema.Boolean,
  queued: EffectSchema.NullOr(EffectSchema.Struct({ position: countedNumber })),
  autoMerge: EffectSchema.NullOr(
    readingUnknownAs(
      EffectSchema.Struct({ method: itemKind(EffectSchema.NullOr(mergeMethodSchema)) }),
      { method: null },
    ),
  ),
  headSha: EffectSchema.String.check(
    EffectSchema.isMaxLength(PULL_REQUEST_WRITE_BOUNDS.MAX_COMMIT_CHARS),
  ),
  review: EffectSchema.NullOr(
    literalsReadingUnknown(Object.values(REVIEW_DECISION), REVIEW_DECISION.REVIEW_REQUIRED),
  ),
  checks: checkSummaryReadSchema,
});

export type PullRequestMerging = typeof pullRequestMergingSchema.Type;

export const CHECK_STATE = {
  PENDING: "pending",
  PASSED: "passed",
  FAILED: "failed",
  SKIPPED: "skipped",
} as const;

export type CheckState = (typeof CHECK_STATE)[keyof typeof CHECK_STATE];

export const DEPLOYMENT_STATE = {
  READY: "ready",
  PENDING: "pending",
  FAILED: "failed",
  INACTIVE: "inactive",
} as const;

export type DeploymentState = (typeof DEPLOYMENT_STATE)[keyof typeof DEPLOYMENT_STATE];

export const CONVERSATION_ENTRY = {
  COMMENT: "comment",
  REVIEW: "review",
} as const;

export const OVERVIEW_BOUNDS = {
  MAX_CHECKS: 100,
  MAX_DEPLOYMENTS: 10,
  MAX_ENTRIES: 100,
  MAX_NAME_CHARS: 255,
  MAX_THREADS: 100,
  MAX_THREAD_COMMENTS: 50,
  MAX_LABELS: 100,
  MAX_STACK: 30,
  MAX_REACTORS: 10,
  MAX_OPTIONS: 300,
  MAX_PENDING_COMMENTS: 100,
} as const;

export const DIFF_SIDE = {
  LEFT: "left",
  RIGHT: "right",
} as const;

export type DiffSide = (typeof DIFF_SIDE)[keyof typeof DIFF_SIDE];

const overviewName = EffectSchema.String.check(
  EffectSchema.isMaxLength(OVERVIEW_BOUNDS.MAX_NAME_CHARS),
);

const pullRequestCheckSchema = EffectSchema.Struct({
  name: overviewName,
  app: EffectSchema.NullOr(overviewName),
  state: literalsReadingUnknown(Object.values(CHECK_STATE), CHECK_STATE.SKIPPED),
  url: EffectSchema.NullOr(EffectSchema.String),
  startedAt: EffectSchema.NullOr(countedNumber),
  completedAt: EffectSchema.NullOr(countedNumber),
  avatarUrl: EffectSchema.optionalKey(EffectSchema.String),
});

export type PullRequestCheck = typeof pullRequestCheckSchema.Type;

const pullRequestDeploymentSchema = EffectSchema.Struct({
  environment: overviewName,
  state: literalsReadingUnknown(Object.values(DEPLOYMENT_STATE), DEPLOYMENT_STATE.PENDING),
  url: EffectSchema.NullOr(EffectSchema.String),
  avatarUrl: EffectSchema.optionalKey(EffectSchema.String),
});

export type PullRequestDeployment = typeof pullRequestDeploymentSchema.Type;

const reactionGroupSchema = EffectSchema.Struct({
  content: itemKind(EffectSchema.Literals(Object.values(REACTION))),
  count: countedNumber,
  by: EffectSchema.optionalKey(
    EffectSchema.Array(githubPersonSchema).check(
      EffectSchema.isMaxLength(OVERVIEW_BOUNDS.MAX_REACTORS),
    ),
  ),
  mine: EffectSchema.optionalKey(EffectSchema.Boolean),
});

const reactionSubjectSchema = EffectSchema.optionalKey(
  EffectSchema.String.check(EffectSchema.isMaxLength(OVERVIEW_BOUNDS.MAX_NAME_CHARS)),
);

export type ReactionGroup = typeof reactionGroupSchema.Type;

const editableSchema = EffectSchema.optionalKey(EffectSchema.Boolean);

const editedAtSchema = EffectSchema.optionalKey(countedNumber);

const reactionsSchema = arrayReadingKnown(reactionGroupSchema).check(
  EffectSchema.isMaxLength(Object.values(REACTION).length),
);

const reviewThreadCommentSchema = EffectSchema.Struct({
  by: githubPersonSchema,
  html: EffectSchema.NullOr(EffectSchema.String),
  body: EffectSchema.String,
  markdown: EffectSchema.optionalKey(EffectSchema.String),
  at: countedNumber,
  url: EffectSchema.String,
  reactions: EffectSchema.optionalKey(reactionsSchema),
  subject: reactionSubjectSchema,
  editable: editableSchema,
  editedAt: editedAtSchema,
});

const diffSideSchema = literalsReadingUnknown(Object.values(DIFF_SIDE), DIFF_SIDE.RIGHT);

const reviewThreadSchema = EffectSchema.Struct({
  path: EffectSchema.String,
  line: EffectSchema.NullOr(countedNumber),
  startLine: EffectSchema.NullOr(countedNumber),
  originalLine: EffectSchema.NullOr(countedNumber),
  originalStartLine: EffectSchema.NullOr(countedNumber),
  side: diffSideSchema,
  startSide: EffectSchema.NullOr(diffSideSchema),
  diffHunk: EffectSchema.String,
  resolved: EffectSchema.Boolean,
  outdated: EffectSchema.Boolean,
  comments: EffectSchema.Array(reviewThreadCommentSchema).check(
    EffectSchema.isMaxLength(OVERVIEW_BOUNDS.MAX_THREAD_COMMENTS),
  ),
  more: countedNumber,
  id: EffectSchema.optionalKey(EffectSchema.String),
});

export type ReviewThread = typeof reviewThreadSchema.Type;

const pendingReviewCommentSchema = EffectSchema.Struct({
  id: EffectSchema.String,
  threadId: EffectSchema.optionalKey(EffectSchema.String),
  by: githubPersonSchema,
  path: EffectSchema.String,
  line: EffectSchema.NullOr(countedNumber),
  startLine: EffectSchema.NullOr(countedNumber),
  side: diffSideSchema,
  startSide: EffectSchema.NullOr(diffSideSchema),
  html: EffectSchema.NullOr(EffectSchema.String),
  body: EffectSchema.String,
  at: countedNumber,
});

export type PendingReviewComment = typeof pendingReviewCommentSchema.Type;

export const CONVERSATION_PAGE = {
  NEWEST: "newest",
  OLDER: "older",
} as const;

export type ConversationPage = (typeof CONVERSATION_PAGE)[keyof typeof CONVERSATION_PAGE];

export interface ConversationPaging {
  readonly page: ConversationPage;
  readonly cursor?: string | undefined;
}

export const CONVERSATION_CURSOR_MAX_CHARS = 1024;

const conversationEntrySchema = EffectSchema.Struct({
  id: EffectSchema.optionalKey(
    EffectSchema.String.check(EffectSchema.isMaxLength(OVERVIEW_BOUNDS.MAX_NAME_CHARS)),
  ),
  kind: itemKind(EffectSchema.Literals(Object.values(CONVERSATION_ENTRY))),
  by: githubPersonSchema,
  state: EffectSchema.optionalKey(reviewStateSchema),
  html: EffectSchema.NullOr(EffectSchema.String),
  body: EffectSchema.String,
  markdown: EffectSchema.optionalKey(EffectSchema.String),
  at: countedNumber,
  url: EffectSchema.String,
  threads: EffectSchema.optionalKey(
    EffectSchema.Array(reviewThreadSchema).check(
      EffectSchema.isMaxLength(OVERVIEW_BOUNDS.MAX_THREADS),
    ),
  ),
  reactions: EffectSchema.optionalKey(reactionsSchema),
  subject: reactionSubjectSchema,
  editable: editableSchema,
  editedAt: editedAtSchema,
});

export type ConversationEntry = typeof conversationEntrySchema.Type;

const pullRequestLabelSchema = EffectSchema.Struct({
  name: overviewName,
  color: EffectSchema.String,
});

export type PullRequestLabel = typeof pullRequestLabelSchema.Type;

const reviewTeamSchema = EffectSchema.Struct({
  slug: overviewName,
  name: EffectSchema.String,
});

export type PullRequestReviewTeam = typeof reviewTeamSchema.Type;

const stackAgentSchema = EffectSchema.Struct({
  id: wireUuidSchema,
  taskId: EffectSchema.NullOr(wireUuidSchema),
});

const stackEntrySchema = EffectSchema.Struct({
  number: countedNumber,
  title: EffectSchema.String,
  url: EffectSchema.String,
  draft: EffectSchema.Boolean,
  queued: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  agent: EffectSchema.optionalKey(stackAgentSchema),
});

export type PullRequestStackEntry = typeof stackEntrySchema.Type;

export const agentOverviewPullRequestAnswerSchema = EffectSchema.Struct({
  pullRequest: EffectSchema.NullOr(
    EffectSchema.Struct({
      number: countedNumber,
      title: EffectSchema.String,
      url: EffectSchema.String,
      state: pullRequestStateReadSchema,
      body: EffectSchema.optionalKey(EffectSchema.String),
      html: EffectSchema.String,
      canEditDescription: EffectSchema.optionalKey(EffectSchema.Boolean),
      canBypassRules: EffectSchema.optionalKey(EffectSchema.Boolean),
      base: overviewName,
      head: overviewName,
      headOwner: EffectSchema.optionalKey(overviewName),
      createdAt: countedNumber,
      mergedAt: EffectSchema.NullOr(countedNumber),
      merge: literalsReadingUnknown(Object.values(MERGE_STATE), MERGE_STATE.UNKNOWN),
      author: EffectSchema.optionalKey(githubPersonSchema),
      writtenAs: optionalReadingUnknown(EffectSchema.Literals(Object.values(AGENT_AUTHOR))),
      requested: EffectSchema.Array(githubPersonSchema).check(
        EffectSchema.isMaxLength(CHANGES_BOUNDS.MAX_PEOPLE),
      ),
      merging: EffectSchema.optionalKey(pullRequestMergingSchema),
      requestedTeams: EffectSchema.optionalKey(
        EffectSchema.Array(reviewTeamSchema).check(
          EffectSchema.isMaxLength(CHANGES_BOUNDS.MAX_PEOPLE),
        ),
      ),
      labels: EffectSchema.optionalKey(
        EffectSchema.Array(pullRequestLabelSchema).check(
          EffectSchema.isMaxLength(OVERVIEW_BOUNDS.MAX_LABELS),
        ),
      ),
      stack: EffectSchema.optionalKey(
        EffectSchema.Array(stackEntrySchema).check(
          EffectSchema.isMaxLength(OVERVIEW_BOUNDS.MAX_STACK),
        ),
      ),
    }),
  ),
});

export const agentReviewOptionsAnswerSchema = EffectSchema.Struct({
  labels: EffectSchema.Array(pullRequestLabelSchema).check(
    EffectSchema.isMaxLength(OVERVIEW_BOUNDS.MAX_OPTIONS),
  ),
  users: EffectSchema.Array(githubPersonSchema).check(
    EffectSchema.isMaxLength(OVERVIEW_BOUNDS.MAX_OPTIONS),
  ),
  teams: EffectSchema.Array(reviewTeamSchema).check(
    EffectSchema.isMaxLength(OVERVIEW_BOUNDS.MAX_OPTIONS),
  ),
});

export type AgentReviewOptions = typeof agentReviewOptionsAnswerSchema.Type;

export type AgentOverviewPullRequest = NonNullable<
  (typeof agentOverviewPullRequestAnswerSchema.Type)["pullRequest"]
>;

export const agentOverviewChecksAnswerSchema = EffectSchema.Struct({
  pullRequest: EffectSchema.NullOr(
    EffectSchema.Struct({
      checks: EffectSchema.Array(pullRequestCheckSchema).check(
        EffectSchema.isMaxLength(OVERVIEW_BOUNDS.MAX_CHECKS),
      ),
      deployments: EffectSchema.optionalKey(
        EffectSchema.Array(pullRequestDeploymentSchema).check(
          EffectSchema.isMaxLength(OVERVIEW_BOUNDS.MAX_DEPLOYMENTS),
        ),
      ),
    }),
  ),
});

export type AgentOverviewChecks = NonNullable<
  (typeof agentOverviewChecksAnswerSchema.Type)["pullRequest"]
>;

export const agentOverviewConversationAnswerSchema = EffectSchema.Struct({
  pullRequest: EffectSchema.NullOr(
    EffectSchema.Struct({
      reviewers: EffectSchema.Array(pullRequestReviewerSchema).check(
        EffectSchema.isMaxLength(CHANGES_BOUNDS.MAX_PEOPLE),
      ),
      conversation: arrayReadingKnown(conversationEntrySchema).check(
        EffectSchema.isMaxLength(OVERVIEW_BOUNDS.MAX_ENTRIES),
      ),
      earlier: countedNumber,
      cursor: EffectSchema.optionalKey(
        EffectSchema.String.check(EffectSchema.isMaxLength(CONVERSATION_CURSOR_MAX_CHARS)),
      ),
      after: EffectSchema.optionalKey(
        EffectSchema.String.check(EffectSchema.isMaxLength(OVERVIEW_BOUNDS.MAX_NAME_CHARS)),
      ),
      descriptionReactions: EffectSchema.optionalKey(reactionsSchema),
      descriptionSubject: reactionSubjectSchema,
      descriptionEditedAt: editedAtSchema,
      pendingReview: EffectSchema.optionalKey(
        EffectSchema.NullOr(
          EffectSchema.Struct({
            comments: countedNumber,
            drafts: EffectSchema.optionalKey(
              EffectSchema.Array(pendingReviewCommentSchema).check(
                EffectSchema.isMaxLength(OVERVIEW_BOUNDS.MAX_PENDING_COMMENTS),
              ),
            ),
          }),
        ),
      ),
    }),
  ),
});

export const EDIT_HISTORY_BOUNDS = {
  MAX_EDITS: 50,
  MAX_TEXT_CHARS: 262_144,
} as const;

const contentEditSchema = EffectSchema.Struct({
  text: EffectSchema.NullOr(
    EffectSchema.String.check(EffectSchema.isMaxLength(EDIT_HISTORY_BOUNDS.MAX_TEXT_CHARS)),
  ),
  at: countedNumber,
  by: EffectSchema.optionalKey(overviewName),
  deletedBy: EffectSchema.optionalKey(overviewName),
});

export type ContentEdit = typeof contentEditSchema.Type;

export const pullRequestEditHistoryAnswerSchema = EffectSchema.Struct({
  edits: EffectSchema.Array(contentEditSchema).check(
    EffectSchema.isMaxLength(EDIT_HISTORY_BOUNDS.MAX_EDITS),
  ),
});

export type PullRequestEditHistory = typeof pullRequestEditHistoryAnswerSchema.Type;

export type AgentOverviewConversation = NonNullable<
  (typeof agentOverviewConversationAnswerSchema.Type)["pullRequest"]
>;

export type PullRequestReviewer = typeof pullRequestReviewerSchema.Type;

export const AGENT_DELEGATE_TOOL = "delegate";

export const AGENT_MESSAGE_TOOL = "message_agent";

export const AGENT_MESSAGE_LEAD = "Message";

export function agentMessageReplyLine(agentId: string): string {
  return `Reply with ${AGENT_MESSAGE_TOOL}({ agentId: "${agentId}", text }).`;
}

const AGENT_MESSAGE_HEAD = new RegExp(`^${AGENT_MESSAGE_LEAD} · .+ to you:$`, "u");

const AGENT_MESSAGE_REPLY = new RegExp(
  `^Reply with ${AGENT_MESSAGE_TOOL}\\(\\{ agentId: "[0-9a-f-]+", text \\}\\)\\.$`,
  "u",
);

export function agentMessageWords(text: string): string | undefined {
  const [head, ...rest] = text.split("\n\n");

  if (head === undefined || !AGENT_MESSAGE_HEAD.test(head)) return undefined;
  const last = rest.at(-1);
  const words = last !== undefined && AGENT_MESSAGE_REPLY.test(last) ? rest.slice(0, -1) : rest;

  return words.join("\n\n").trim();
}

export const agentCallIdSchema = trimmedText(AGENT_BOUNDS.MAX_CALL_ID_CHARS);

export const AGENT_TODOS_TOOL = "write_todos";

export const AGENT_TODO_STATUS = {
  PENDING: "pending",
  IN_PROGRESS: "in_progress",
  DONE: "done",
} as const;

export type AgentTodoStatus = (typeof AGENT_TODO_STATUS)[keyof typeof AGENT_TODO_STATUS];

export const agentTodosInputSchema = EffectSchema.Struct({
  todos: EffectSchema.Array(
    EffectSchema.Struct({
      content: EffectSchema.String.check(
        EffectSchema.isNonEmpty(),
        EffectSchema.isMaxLength(AGENT_BOUNDS.MAX_TODO_CHARS),
      ),
      status: EffectSchema.Literals(Object.values(AGENT_TODO_STATUS)),
    }),
  ).check(EffectSchema.isMaxLength(AGENT_BOUNDS.MAX_TODOS)),
});

export type AgentTodos = typeof agentTodosInputSchema.Type;

export const storedObjectSchema = verbatimJsonSchema(WireValueSchema, {
  type: "object",
  additionalProperties: true,
});

export const TURN_ENDING = {
  STOPPED: "stopped",
  FAILED: "failed",
  ABANDONED: "abandoned",
} as const;

export type TurnEnding = (typeof TURN_ENDING)[keyof typeof TURN_ENDING];

const turnTokensSchema = EffectSchema.Struct({
  inputTokens: countedNumber,
  outputTokens: countedNumber,
  cachedInputTokens: countedNumber,
  cacheWriteTokens: EffectSchema.optionalKey(countedNumber),
});

export type TurnTokens = typeof turnTokensSchema.Type;

const recordedChoice = EffectSchema.String.check(
  EffectSchema.isMaxLength(AGENT_BOUNDS.MAX_CHOICE_CHARS),
);

const turnRecordFields = {
  model: EffectSchema.optionalKey(recordedChoice),
  effort: EffectSchema.optionalKey(recordedChoice),
  tokens: EffectSchema.optionalKey(turnTokensSchema),
  ending: optionalReadingUnknown(EffectSchema.Literals(Object.values(TURN_ENDING))),
  fastRefused: EffectSchema.optionalKey(EffectSchema.Boolean),
  changedFiles: EffectSchema.optionalKey(TurnFilesSummarySchema),
};

const turnRecordSchema = EffectSchema.Struct(turnRecordFields);

export type TurnRecord = typeof turnRecordSchema.Type;

export const MESSAGE_SENDER = {
  MEMBER: "member",
  APP: "app",
  AUTOMATION: "automation",
  GITHUB: "github",
  SLACK: "slack",
  AGENT: "agent",
} as const;

export type MessageSender = (typeof MESSAGE_SENDER)[keyof typeof MESSAGE_SENDER];

export const messageSenderSchema = literalsReadingLegacy(
  Object.values(MESSAGE_SENDER),
  LEGACY_APP_WORD,
  MESSAGE_SENDER.APP,
);

export const AGENT_SENDER = {
  MEMBER: "member",
  FORMER: "former",
  APP: "app",
  AUTOMATION: "automation",
  GITHUB: "github",
  SLACK: "slack",
} as const;

const agentSenderSchema = EffectSchema.Struct({
  name: EffectSchema.String,
  userId: EffectSchema.optionalKey(EffectSchema.String),
  kind: optionalReadingUnknown(EffectSchema.Literals(Object.values(AGENT_SENDER))),
  agent: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  model: EffectSchema.optionalKey(recordedChoice),
  agentId: EffectSchema.optionalKey(wireUuidSchema),
  automationId: EffectSchema.optionalKey(wireUuidSchema),
  via: EffectSchema.optionalKey(writeViaSchema),
});

export type AgentSender = typeof agentSenderSchema.Type;

export const PART_CUT_FIELD = {
  OUTPUT: "output",
  TEXT: "text",
} as const;

export type PartCutField = (typeof PART_CUT_FIELD)[keyof typeof PART_CUT_FIELD];

export const TRANSCRIPT_PARTS_QUERY = { PARTS: "parts", CUT: "cut" } as const;

const partCutSchema = EffectSchema.Struct({
  index: countedNumber,
  field: itemKind(EffectSchema.Literals(Object.values(PART_CUT_FIELD))),
  bytes: countedNumber,
  head: EffectSchema.String,
  tail: EffectSchema.String,
});

export type PartCut = typeof partCutSchema.Type;

export const agentPartAnswerSchema = EffectSchema.Struct({
  part: storedObjectSchema,
});

export type AgentPartAnswer = typeof agentPartAnswerSchema.Type;

export const agentTranscriptMessageSchema = EffectSchema.Struct({
  id: EffectSchema.String,
  seq: EffectSchema.optionalKey(countedNumber),
  origin: optionalReadingUnknown(EffectSchema.Literals(Object.values(TURN_ORIGIN))),
  earlierOmitted: EffectSchema.optionalKey(EffectSchema.Boolean),
  role: itemKind(EffectSchema.Literals(Object.values(MESSAGE_ROLE))),
  parts: EffectSchema.Array(storedObjectSchema),
  cutParts: EffectSchema.optionalKey(arrayReadingKnown(partCutSchema)),
  metadata: EffectSchema.optionalKey(storedObjectSchema),
  sentBy: EffectSchema.optionalKey(agentSenderSchema),
  clientId: EffectSchema.optionalKey(
    EffectSchema.String.check(EffectSchema.isMaxLength(AGENT_BOUNDS.MAX_LINE_ID_CHARS)),
  ),
  sentAt: EffectSchema.optionalKey(countedNumber),
  arrivedIn: EffectSchema.optionalKey(
    EffectSchema.Struct({ journalId: EffectSchema.String, afterStep: countedNumber }),
  ),
  filesRestorable: EffectSchema.optionalKey(EffectSchema.Literal(true)),
  startedAt: EffectSchema.optionalKey(countedNumber),
  finishedAt: EffectSchema.optionalKey(countedNumber),
  ...turnRecordFields,
});

export type AgentTranscriptMessage = typeof agentTranscriptMessageSchema.Type;

const CURSOR_PATTERN = /^\d+:\d+$/u;

export const agentCursorSchema = EffectSchema.String.check(EffectSchema.isPattern(CURSOR_PATTERN));

export const AGENT_CURSOR_START = "0:0";

const agentUsageSchema = EffectSchema.Struct({
  inputTokens: countedNumber,
  outputTokens: countedNumber,
  cachedInputTokens: EffectSchema.optionalKey(countedNumber),
  costUsd: EffectSchema.optionalKey(countedNumber),
  payer: optionalReadingUnknown(agentPayerSchema),
});

export type AgentUsage = typeof agentUsageSchema.Type;

const agentSwitchReachSchema = EffectSchema.Struct({
  paidProviders: arrayReadingKnown(EffectSchema.String),
  macProviders: EffectSchema.optionalKey(arrayReadingKnown(EffectSchema.String)),
});

export type AgentSwitchReach = typeof agentSwitchReachSchema.Type;

const agentContextSchema = EffectSchema.Struct({
  windowTokens: countedNumber,
  compactionThresholdTokens: countedNumber,
  inputTokens: countedNumber,
  outputTokens: countedNumber,
  cachedInputTokens: EffectSchema.optionalKey(countedNumber),
  cacheWriteTokens: EffectSchema.optionalKey(countedNumber),
  estimated: EffectSchema.Struct({
    systemPromptTokens: countedNumber,
    toolDefinitionTokens: countedNumber,
    briefTokens: EffectSchema.optionalKey(countedNumber),
  }),
  measuredAt: countedNumber,
  compactedAt: EffectSchema.optionalKey(countedNumber),
});

export type AgentContext = typeof agentContextSchema.Type;

const agentDelegationStartSchema = EffectSchema.Struct({
  callId: agentCallIdSchema,
  startedAt: countedNumber,
});

export type AgentDelegationStart = typeof agentDelegationStartSchema.Type;

const agentSubagentStandingSchema = EffectSchema.Struct({
  callId: agentCallIdSchema,
  status: agentStatusSchema,
  model: EffectSchema.String,
  effort: EffectSchema.String,
  startedAt: countedNumber,
});

export type AgentSubagentStanding = typeof agentSubagentStandingSchema.Type;

const agentSubagentTitleSchema = EffectSchema.Struct({
  callId: agentCallIdSchema,
  title: EffectSchema.String,
});

export type AgentSubagentTitle = typeof agentSubagentTitleSchema.Type;

const agentMessageReactionSchema = EffectSchema.Struct({
  messageId: EffectSchema.String,
  kind: EffectSchema.String,
  emoji: EffectSchema.String,
  agentId: EffectSchema.String,
  name: EffectSchema.String,
  model: EffectSchema.optionalKey(EffectSchema.String),
  face: EffectSchema.optionalKey(managerFaceSchema),
});

export type AgentMessageReaction = typeof agentMessageReactionSchema.Type;

const agentStandingCallSchema = EffectSchema.Struct({
  callId: EffectSchema.String,
  callerId: EffectSchema.String,
  startedAt: countedNumber,
});

export type AgentStandingCall = typeof agentStandingCallSchema.Type;

export const AGENT_LAUNCH = {
  WAITING: "waiting",
  ...DEVICE_LAUNCH_STEP,
} as const;

export type AgentLaunch = (typeof AGENT_LAUNCH)[keyof typeof AGENT_LAUNCH];

const hostAsleepSchema = EffectSchema.Struct({
  host: EffectSchema.optionalKey(EffectSchema.String),
});

export type HostAsleep = typeof hostAsleepSchema.Type;

export const agentMessagesAnswerSchema = EffectSchema.Struct({
  messages: arrayReadingKnown(agentTranscriptMessageSchema),
  cursor: agentCursorSchema,
  queue: EffectSchema.optionalKey(agentQueueSchema),
  boot: EffectSchema.optionalKey(agentBootSchema),
  earlier: EffectSchema.optionalKey(EffectSchema.String),
  status: agentStatusSchema,
  runStartedAt: EffectSchema.optionalKey(countedNumber),
  launch: optionalReadingUnknown(EffectSchema.Literals(Object.values(AGENT_LAUNCH))),
  launchUnstarted: optionalReadingUnknown(
    EffectSchema.Literals(Object.values(DEVICE_LAUNCH_UNSTARTED)),
  ),
  delegations: EffectSchema.optionalKey(EffectSchema.Array(agentDelegationStartSchema)),
  subagentTitles: EffectSchema.optionalKey(EffectSchema.Array(agentSubagentTitleSchema)),
  subagents: EffectSchema.optionalKey(EffectSchema.Array(agentSubagentStandingSchema)),
  calls: EffectSchema.optionalKey(EffectSchema.Array(agentStandingCallSchema)),
  reactions: EffectSchema.optionalKey(EffectSchema.Array(agentMessageReactionSchema)),
  title: EffectSchema.NullOr(EffectSchema.String),
  failureReason: EffectSchema.optionalKey(agentFailureSchema),
  hostLost: EffectSchema.optionalKey(EffectSchema.Struct({ host: EffectSchema.String })),
  hostAsleep: EffectSchema.optionalKey(hostAsleepSchema),
  usage: EffectSchema.optionalKey(agentUsageSchema),
  payer: optionalReadingUnknown(agentPayerSchema),
  payerSubscriptionId: EffectSchema.optionalKey(EffectSchema.String),
  context: EffectSchema.optionalKey(agentContextSchema),
  rewound: EffectSchema.optionalKey(countedNumber),
  switchReach: EffectSchema.optionalKey(agentSwitchReachSchema),
});

export type AgentMessagesAnswer = typeof agentMessagesAnswerSchema.Type;

export const agentBeforeSchema = EffectSchema.String.check(EffectSchema.isPattern(/^\d+$/u));

export const agentNewestAnswerSchema = EffectSchema.Struct({
  ...agentMessagesAnswerSchema.fields,
  before: EffectSchema.optionalKey(agentBeforeSchema),
});

export type AgentNewestAnswer = typeof agentNewestAnswerSchema.Type;

export const agentOlderAnswerSchema = EffectSchema.Struct({
  messages: arrayReadingKnown(agentTranscriptMessageSchema),
  before: EffectSchema.optionalKey(agentBeforeSchema),
});

export type AgentOlderAnswer = typeof agentOlderAnswerSchema.Type;

export function movedLater(held: AgentTranscriptMessage, again: AgentTranscriptMessage): boolean {
  return held.seq !== undefined && again.seq !== undefined && again.seq > held.seq;
}

export function applyMessagesPage(
  held: readonly AgentTranscriptMessage[],
  page: readonly AgentTranscriptMessage[],
): readonly AgentTranscriptMessage[] {
  if (page.length === 0) return held;
  const heard = new Map(page.map((message) => [message.id, message]));

  const stayed = held.filter((message) => {
    const again = heard.get(message.id);

    return again === undefined || !movedLater(message, again);
  });

  const joined = stayed.map((message) => {
    const again = heard.get(message.id);

    return again === undefined ? message : keepIdentity(message, again);
  });

  const known = new Set(stayed.map((message) => message.id));
  const appended = page.filter((message) => !known.has(message.id));

  const unchanged =
    appended.length === 0 && joined.every((message, index) => message === held[index]);

  return unchanged ? held : [...joined, ...appended];
}

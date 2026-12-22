import { posix } from "node:path";
import type { DatabaseServices, StoreFailure } from "@repo/database/core/query";
import { readAgent, readVisibleAgent } from "@repo/database/models/agent-store";
import { readPageById } from "@repo/database/models/task-pages";
import { askAddressee } from "@repo/database/models/turn-asker";
import { isManagerMember } from "@repo/database/models/workspace-store";
import { AGENT_TOOL } from "@repo/features/agent-tools";
import { AGENT_BOUNDS, MANAGER_ROLE, type ManagerRole } from "@repo/features/agent-wire";
import {
  conversationMediaTypeSchema,
  isPlayedType,
} from "@repo/features/conversation-picture-wire";
import { descriptionAttachmentOf } from "@repo/features/description-attachment-link";
import {
  inboxAttachmentOf,
  inboxSandboxPicturePaths,
  unclosedPictureEmbeds,
  withoutSandboxPictures,
} from "@repo/features/inbox-attachment-link";
import {
  INBOX_ASK,
  INBOX_ASK_STATUS,
  INBOX_BOUNDS,
  INBOX_CLOSE_LEAD,
  INBOX_FIELD,
  INBOX_FILE_TYPE,
  INBOX_MESSAGE_AUTHOR,
  INBOX_OPTION_MEDIA,
  INBOX_STATUS,
  INBOX_TOOL,
  type InboxAnswers,
  type InboxAskInput,
  type InboxAskPosted,
  type InboxItem,
  type InboxMessage,
  type InboxOptionMedia,
  type InboxPostOptionMedia,
  type InboxReadAsk,
  type InboxThreadPostInput,
  inboxListInputSchema,
  inboxReadThreadInputSchema,
  inboxThreadPostInputSchema,
  inboxWaitsOn,
  inboxWithdrawInputSchema,
  keptInboxAsk,
  NONE_OF_THESE,
  openAskOf,
  recommendedLabels,
} from "@repo/features/inbox-wire";
import { CHAT_MESSAGE_ID } from "@repo/features/manager-chat-ask";
import {
  decodeMention,
  MENTION_KIND,
  mentionLinksIn,
  placeholderLinksIn,
} from "@repo/features/mention-link";
import { textLinksPage } from "@repo/features/page-ask";
import { PAGE_OWNER } from "@repo/features/page-wire";
import { cutLine } from "@repo/features/plain-words";
import { PRODUCT_NAME } from "@repo/features/product-name";
import { MAX_MEDIA_FILE_BYTES } from "@repo/features/video-signature";
import { isWireArray } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { Effect, Option, Result, Schema } from "effect";
import {
  ACTION_RESULT_STATUS,
  EXCESS_KEYS,
  isWireString,
  type UnparsedWireValue,
  type WireRecord,
  wireRecord,
} from "../../core.js";
import { afterResponse } from "../../http/after-response.js";
import { logStoreFailure } from "../../http/store-failure.js";
import { inboxRerankArmed } from "../../inbox/inbox-rerank.js";
import {
  agentInboxItemOfKey,
  agentInboxItems,
  agentReachedInboxItems,
  closeInboxItem,
  INBOX_POST_REFUSAL,
  type InboxAgent,
  type InboxBodyPicture,
  type InboxPostRefusal,
  type InboxStoreEffect,
  type InboxThreadPage,
  inboxThreadPage,
  type OpenAskInThread,
  openAsksInThread,
  type PostPicture,
  postInboxThreadWithReplaced,
  readInboxItem,
  readInboxItemHome,
  storedOf,
} from "../../inbox/inbox-store.js";
import { pushThreadPost, pushThreadSettled } from "../../push/inbox-pushes.js";
import { refreshLiveActivitiesAfterResponse } from "../../push/live-activities.js";
import { redrawChatAskInSlack } from "../../slack/slack-chat-mirror.js";
import { type AttachmentUploads, withAttachmentUploads } from "../../storage/attachment-uploads.js";
import type { BlobStoreFailure } from "../../storage/blob-store.js";
import { type AnswerReach, agentAnswerReach, answerableAgents } from "../answer-reach.js";
import { placeholderLinksWords } from "../link-rule.js";
import { taskIdOfInput } from "../task-ref.js";
import type { WorkCause } from "./from-message.js";
import {
  type InboxSandboxDoor,
  type SandboxImageRefusals,
  storeSandboxBodyFile,
  storeSandboxMedia,
} from "./inbox-image.js";
import {
  isCutShortId,
  KEPT_PICTURE_REFUSAL,
  keptAddressesIn,
  readNamedPicture,
} from "./inbox-kept-picture.js";
import { withdrawChatOf } from "./manager-chat-line.js";

const MAX_PICTURE_MB = (INBOX_BOUNDS.MAX_IMAGE_BYTES / 1_000_000).toFixed(1);

const MAX_VIDEO_MB = MAX_MEDIA_FILE_BYTES / 1_000_000;

const MAX_PDF_MB = (AGENT_BOUNDS.MAX_PDF_BYTES / 1_000_000).toFixed(1);

function threadReachWords(slackOn: boolean): string {
  const reach = "A thread reaches the member in the app alone, never in Slack";

  if (!slackOn) return `${reach}. `;

  return (
    `${reach}: where a Slack ping is worth it, such as an ask that blocks your work, ` +
    `DM them yourself with ${AGENT_TOOL.SEND_SLACK_MESSAGE}, in your own words. `
  );
}

export function askWords(words: string): string {
  return (
    "ask types: " +
    `decide (2–${INBOX_BOUNDS.MAX_OPTIONS} options with short label and optional detail; always set recommended to the label you would pick, so the reader can accept it in one tap; multiple allows multi-pick with recommended as a list; ` +
    `for designs/variants give each option its own media, max ${INBOX_BOUNDS.MAX_POSTED_OPTION_MEDIA}/option and ${INBOX_BOUNDS.MAX_ASK_MEDIA} total with ${words}'s pictures, ` +
    `as {path, caption} (sandbox path, or a picture id as in embeds), {page, version} (show_page; a page on no task also needs its link in ${words}), or {url, label} (https preview); ` +
    `never duplicate option media in ${words} — link a comparison page by mention instead; ` +
    `media options auto-add "${NONE_OF_THESE}" (never add it; arrives as "Chose ${NONE_OF_THESE.toLowerCase()}."); ` +
    "for a single-step go-ahead use two options like Approve / Request changes), " +
    "do (manual action only they can take, e.g. GitHub setting, adding a secret, manual test; steps give exact instructions with fenced commands after stating where to run them), " +
    "or answer (typed fields by label with required if mandatory — text for one exact value like an ID/name/price, never an opinion/pick; number; " +
    "select with concrete action options like Count it / Set it aside, not Yes/No, plus recommended; " +
    "boolean for true yes/no only, never named alternatives which belong in select, with recommended Yes/No — " +
    `or omit fields for free text; every ask already has a reply box, and >${INBOX_BOUNDS.MAX_OPTIONS} choices use free-text answer). ` +
    "Never request credentials/secrets in a form (answers enter your transcript); use do. " +
    'Any reply from the addressee closes the ask (free text arrives as "Answered in their own words."; if they asked a question instead, answer and re-ask). ' +
    "One open ask per thread: another is refused with the open ask's text, so combine all remaining questions into one ask with replaces set to the open ask's key. "
  );
}

export function pictureWords(kept: { readonly pdf: boolean }): string {
  return (
    `Embed media as ![alt](<path> "caption") using a sandbox path (relative to checkout or absolute), a ${AGENT_TOOL.SHOW_MEDIA} id (the whole 36-character id, never a prefix), the attachment id of a picture in your own conversation (such as one handed to you with ${AGENT_TOOL.MESSAGE_AGENT} images), or a ${AGENT_TOOL.READ_TASK} picture address (copied in; never an Inbox thread's file address): ` +
    `PNG/JPEG/WebP ≤${MAX_PICTURE_MB} MB, ${kept.pdf ? "" : "or "}WebM/MP4 video or WAV/MP3/M4A/AAC/Ogg audio ≤${MAX_VIDEO_MB} MB` +
    (kept.pdf ? `, or PDF ≤${MAX_PDF_MB} MB` : "") +
    `; max ${INBOX_BOUNDS.MAX_MESSAGE_PICTURES} per message (adjacent items show side by side). ` +
    "An embed that does not resolve refuses the whole call, naming each and why. "
  );
}

export interface PostThreadStanding {
  readonly slackOn: boolean;
}

const postThreadWords = ({ slackOn }: PostThreadStanding) =>
  "Post a message to the developer's inbox, which is where they look for anything that needs them. " +
  "Use it whenever you need something from them or have something ready for them to look at, and when someone writes to you on a thread, reply on that same thread. " +
  "key is your own short lowercase slug, such as branch-protection: the first post under a key opens its thread and must name its title, " +
  "and a later one adds a message to that thread, a title it names renaming it. " +
  `to is the member the thread waits on, by their [@Name](link) mention as ${AGENT_TOOL.LIST_WORKSPACE_MEMBERS} answers it: the first post under a key must name it, and a later one without it keeps the thread's. ` +
  `body is Markdown, at most ${INBOX_BOUNDS.MAX_MESSAGE_CHARS} characters. ` +
  `Write a file, a pull request, or an issue in it as a mention, such as [@store.ts](https://github.com/<owner>/<name>/blob/HEAD/<path>) or [@#42 Fix the refresh](https://github.com/<owner>/<name>/pull/42), so ${PRODUCT_NAME} draws it as a chip, ` +
  "never a bare #42 or one in backticks (`#42`), " +
  "and put a link alone on its own line to show it as a card, its mention never followed by its bare address. " +
  "A card shows code from a blob link at the full 40-character commit you read it at, one already on GitHub, " +
  `ending #L<start>-L<end>, at most ${INBOX_BOUNDS.MAX_CODE_LINES} lines. ` +
  pictureWords({ pdf: true }) +
  "Draw the picture a message is about in it, since the thread's reader never sees a transcript. " +
  askWords("body") +
  "A post without ask asks nothing: a note, or your reply on the thread. " +
  "A post on a settled thread opens it again, as a note waiting on them where it asks nothing. " +
  "Every answer reaches you as a message. " +
  threadReachWords(slackOn) +
  "The call answers with the thread and one line for each other thread of yours still open.";

export function postThreadToolOf(standing: PostThreadStanding) {
  return {
    name: INBOX_TOOL.POST,
    description: postThreadWords(standing),
    inputSchema: inboxThreadPostInputSchema,
  };
}

function withdrawnWhose(manager: boolean): string {
  return manager
    ? `Withdraw the open ask of one of your chat messages, by its key: the id of the message whose ${AGENT_TOOL.SEND_TO_USER} asked it, or the key of an older Inbox thread of yours. Give why: `
    : "Withdraw the open ask of one of your threads, by its key, with why: ";
}

export function withdrawToolOf(manager: boolean) {
  return {
    name: INBOX_TOOL.WITHDRAW,
    description:
      withdrawnWhose(manager) +
      "you no longer need it, you found the answer yourself, " +
      "or you checked that the to-do is done. Write why to the member, in second person: it shows " +
      "under the withdrawn ask, so send no other message repeating it. That closes the thread, and its messages stay; a thread " +
      "already answered, closed, or withdrawn answers how it was.",
    inputSchema: inboxWithdrawInputSchema,
  };
}

export const INBOX_TOOLS = {
  POST: postThreadToolOf({ slackOn: true }),
  WITHDRAW: withdrawToolOf(false),
  LIST: {
    name: INBOX_TOOL.LIST,
    description:
      `List threads one line each: every one still open, then the latest ${INBOX_BOUNDS.MAX_SETTLED_TOLD} settled, each the latest changed first, with its id, which ${INBOX_TOOL.READ} takes, where it stands, and an open ask or an answer. ` +
      `of names whose threads: an agent of your workspace as {agentId}, your own agentId for your own threads, or a task as {taskId}, by its id or its key, such as ACME-42; status lists only those standing there. ` +
      `You only read another agent's threads: ${INBOX_TOOL.POST} and ${INBOX_TOOL.WITHDRAW} keep to your own, and a member's answer there reaches that agent, never you. ` +
      "List them to learn what the developer already decided or is still asked, rather than asking again.",
    inputSchema: inboxListInputSchema,
  },
  READ: {
    name: INBOX_TOOL.READ,
    description:
      `Read one thread whole by its id, as ${INBOX_TOOL.LIST} answered it: your own, or another agent's or a task's of your workspace. ` +
      `It answers where the thread stands and its latest ${INBOX_BOUNDS.MAX_MESSAGES_READ} messages oldest first, each with who wrote it, its words, its ask and where that stands, and a member's answer; ` +
      "older, where earlier messages stand, is the before that reads the page before it, and openAsk is the message whose ask stands open where it is older than the page. " +
      `A picture stands in the words as ![alt](address "caption"), which ${AGENT_TOOL.LOOK_AT_PICTURE} shows, and a page as its link or, on an option, its pageId and version, which ${AGENT_TOOL.READ_PAGE} reads. ` +
      "A member may close a thread without answering, which withdraws its ask with no reason; " +
      `where it held an ask open of yours, that reaches you as a developer's message whose first line starts "${INBOX_CLOSE_LEAD}" and names the key: ` +
      "take it as their not wanting what the ask asked.",
    inputSchema: inboxReadThreadInputSchema,
  },
} as const;

type AgentAskLine =
  | InboxReadAsk
  | (Pick<InboxReadAsk, "type" | "status" | "withdrawnReason"> & {
      readonly steps?: readonly string[];
    });

export type AgentThreadLine = {
  readonly from: string;
  readonly fromUserId?: string;
  readonly text: string;
  readonly files?: readonly string[];
  readonly ask?: AgentAskLine;
  readonly answers?: Omit<InboxAnswers, "ask">;
};

interface AgentInboxLine {
  readonly key: string;
  readonly id: string;
  readonly agentId?: string;
  readonly title: string;
  readonly status: InboxItem["status"];
  readonly earlier?: number;
  readonly thread: readonly AgentThreadLine[];
  readonly closedBy?: string;
  readonly closedByUserId?: string;
  readonly closedReason?: string;
}

export interface ThreadPoster extends InboxAgent {
  readonly organizationId: string;
  readonly conversationId: string;
  readonly managerRole?: ManagerRole;
}

interface AgentThreadRow {
  readonly id: string;
  readonly key: string;
  readonly agentId?: string;
  readonly title: string;
  readonly status: InboxItem["status"];
  readonly updatedAt: string;
  readonly lastFrom?: string;
  readonly waitsOn?: string;
  readonly waitsOnUserId?: string;
  readonly ask?: { readonly type: string; readonly text: string };
  readonly answer?: Omit<InboxAnswers, "ask"> & { readonly text?: string };
  readonly closedBy?: string;
  readonly closedReason?: string;
}

type AgentThreadMessage = Omit<AgentThreadLine, "ask"> & {
  readonly at: string;
  readonly ask?: InboxReadAsk;
};

interface AgentThreadRead {
  readonly id: string;
  readonly key: string;
  readonly agentId?: string;
  readonly title: string;
  readonly status: InboxItem["status"];
  readonly postedAt: string;
  readonly updatedAt: string;
  readonly settledAt?: string;
  readonly waitsOn?: string;
  readonly waitsOnUserId?: string;
  readonly answeredBy?: string;
  readonly answeredByUserId?: string;
  readonly closedBy?: string;
  readonly closedByUserId?: string;
  readonly closedReason?: string;
  readonly openAsk?: AgentThreadMessage;
  readonly messages: readonly AgentThreadMessage[];
  readonly older?: string;
}

interface InboxRefused {
  readonly status: typeof ACTION_RESULT_STATUS.REJECTED;
  readonly reason: string;
}

export type InboxWriteResult =
  | {
      readonly status: typeof ACTION_RESULT_STATUS.ACCEPTED;
      readonly thread: AgentInboxLine;
      readonly open: readonly AgentThreadRow[];
      readonly note?: string;
    }
  | InboxRefused;

export type InboxListResult =
  | {
      readonly status: typeof ACTION_RESULT_STATUS.ACCEPTED;
      readonly threads: readonly AgentThreadRow[];
    }
  | InboxRefused;

export type InboxReadResult =
  | { readonly status: typeof ACTION_RESULT_STATUS.ACCEPTED; readonly thread: AgentThreadRead }
  | InboxRefused;

export type InboxToolResult = InboxWriteResult | InboxListResult | InboxReadResult;

export const INBOX_REFUSAL = {
  UNREADABLE_POST:
    "Not posted: the post does not read. key is a lowercase slug of letters, digits, dots, dashes, and underscores; " +
    `body is Markdown of at most ${INBOX_BOUNDS.MAX_MESSAGE_CHARS} characters; title is one line of at most ${INBOX_BOUNDS.MAX_TITLE_CHARS}; ` +
    `ask is decide with two to ${INBOX_BOUNDS.MAX_OPTIONS} options, do with at most ${INBOX_BOUNDS.MAX_STEPS} steps, ` +
    `or answer with one to ${INBOX_BOUNDS.MAX_FIELDS} fields or none, each {type, label, required} with type text, number, select, or boolean, ` +
    `a select also naming two to ${INBOX_BOUNDS.MAX_OPTIONS} options and perhaps the one it recommends, a boolean perhaps recommending Yes or No, and no other type taking options or recommended; ` +
    "an option's media is {path, caption}, {page, version} with the version show_page answered, or {url, label}.",
  NO_TITLE:
    "Not posted: you have no thread under that key, and the first post under a key names its title.",
  NO_OPTIONS: "Not posted: a decide's options each stand under a label of their own.",
  NONE_OFFERED: `Not posted: an option carrying media may not be labeled "${NONE_OF_THESE}", which the reader is offered beside your options already.`,
  TOO_MUCH_MEDIA: `Not posted: a decide's option media and the message's own pictures total at most ${INBOX_BOUNDS.MAX_ASK_MEDIA} pieces.`,
  NO_PAGE:
    "Not posted: an option names a page or a version your workspace has none of; name a page by the id and version show_page answered.",
  TASKLESS_PAGE:
    "Not posted: an option names a page shown on no task; write that page's link in the body too, which earlier apps show in place of its card.",
  UNKNOWN_RECOMMENDATION: "Not posted: recommended names a label no option has.",
  SEVERAL_RECOMMENDED:
    "Not posted: recommended names each label once, and several only where multiple lets them pick several.",
  FIELD_LABELS: "Not posted: an answer names each field by a label of its own.",
  SELECT_OPTIONS: "Not posted: a select field names each of its options once.",
  SELECT_RECOMMENDATION: "Not posted: a select field's recommended names one of its options.",
  NOT_SELECT: (label: string, type: string) =>
    `Not posted: field "${label}" is ${type}, yet names options or recommended, which only a select takes; make it a select, or leave both out.`,
  UNREADABLE_WITHDRAW: "Not withdrawn: name the thread's key and why you withdraw its ask.",
  UNREADABLE_LIST:
    'Not listed: name whose threads as of, either {"agentId": "<id>"} for one agent of your workspace, your own agentId (in your instructions\' own values) for your own, or {"taskId": "<id or key>"} for one task of it, never both, and status, where you name one, as open, answered, or closed.',
  UNREADABLE_READ:
    "Not read: name the thread by threadId as inbox_list_threads answered it, and before only as a page's older answered it.",
  NO_THREAD:
    "Not read: no thread of your workspace that the developer may see has that id; inbox_list_threads lists them.",
  CHAT_THREAD: `Not read: that id names a message of a Manager's chat, not an Inbox thread; a Manager reads its chat's thread with ${AGENT_TOOL.READ_CHAT_THREAD} and that message_id.`,
  NO_OPEN_ASK:
    "Not withdrawn: your thread under that key is a notice, which asks nothing; a member settles it.",
  NO_KEYED_THREAD:
    "Not withdrawn: you have no thread under that key; inbox_list_threads lists them.",
  NO_MEMBER:
    "Not posted: to names no member; write a member of your workspace by their mention link, [@Name](link), as a person's chip is written.",
  NO_ADDRESSEE_NAMED:
    "Not posted: you have no thread under that key, and the first post under a key names to, the member it waits on, " +
    `by their mention link, [@Name](link), as ${AGENT_TOOL.LIST_WORKSPACE_MEMBERS} answers it.`,
  NO_ADDRESSEE: "Not posted: the member you addressed is not in your workspace.",
  ADDRESSEE_CANNOT_SEE: `Not posted: the member you addressed cannot see your task, so they would never see the thread; address someone who can, by a mention ${AGENT_TOOL.LIST_WORKSPACE_MEMBERS} answers.`,
  NOT_YOUR_MEMBER:
    "Not posted: you are your member's Chief of Staff, which no one else sees, so you ask only them; " +
    `leave to out, or name them. Work that needs someone else, hand to a shared Manager with ${AGENT_TOOL.MESSAGE_AGENT}, which asks them.`,
  NOT_MANAGER_MEMBER:
    "Not posted: only your private Manager's members can see what you post, and the member you addressed is none of them; name one who is.",
  NO_AGENT: "Not done: this conversation is no agent's.",
  UNAVAILABLE: "Not done: the service could not reach its store.",
} as const;

const ALREADY_SETTLED = {
  ANSWERED: (by: string) =>
    `Nothing withdrawn: ${by} already answered the ask; their answer is on the thread.`,
  CLOSED: (by: string) =>
    `Nothing withdrawn: ${by} already closed the thread without answering it.`,
  WITHDRAWN: (reason: string) => `Nothing withdrawn: the ask was already withdrawn: ${reason}`,
} as const;

const OPEN_ASK_WORDS_CHARS = 600;

function openAskWords(open: OpenAskInThread): string {
  return `key ${open.key}, "${open.title}": ${cutLine(open.text.trim(), OPEN_ASK_WORDS_CHARS)}`;
}

function openAskRefusal(opens: readonly OpenAskInThread[]): string {
  return (
    `Not posted: your ask on ${opens.map(openAskWords).join("; and on ")} still stands open in this thread, and a thread holds one open ask. ` +
    "Ask again with one ask carrying every question still needed, that ask's and the new, and replaces naming its key" +
    (opens.length > 1 ? `, once you withdraw the others with ${INBOX_TOOL.WITHDRAW}.` : ".")
  );
}

export function openAskStanding(
  agent: ThreadPoster,
  key: string,
  replaces: string | undefined,
): Effect.Effect<string | undefined, StoreFailure, DatabaseServices> {
  return Effect.map(openAsksInThread(agent, key), (opens) =>
    opens.every((open) => open.key === replaces) ? undefined : openAskRefusal(opens),
  );
}

function replacedNote(keys: readonly string[]): string {
  const messages = keys.length === 1 ? "message" : "messages";

  return `Replaced your open ask on ${messages} ${keys.join(", ")}: a thread holds one open ask.`;
}

const SETTLED_MESSAGES_TOLD = 3;

const readPost = readEither(inboxThreadPostInputSchema, { excess: EXCESS_KEYS.DROP });
const readWithdraw = readEither(inboxWithdrawInputSchema, { excess: EXCESS_KEYS.DROP });

const readList = readEither(inboxListInputSchema);
const readThreadAsked = readEither(inboxReadThreadInputSchema);

const readChatMessageNamed = readEither(
  Schema.Struct({ threadId: Schema.String.check(Schema.isPattern(CHAT_MESSAGE_ID)) }),
  { excess: EXCESS_KEYS.DROP },
);

function namesChatMessage(input: UnparsedWireValue): boolean {
  return Result.isSuccess(readChatMessageNamed(input));
}

const PICTURE_REFUSALS: SandboxImageRefusals = {
  NO_FILE: "names no file in your sandbox:",
  NOT_IMAGE:
    "names a file that is not a PNG, JPEG, or WebP image, a WebM or H.264 MP4 video that states its size, a WAV, MP3, M4A, AAC, or Ogg sound clip, or a PDF:",
  TOO_LARGE: `names a file larger than ${MAX_PICTURE_MB} MB, a video or a sound clip larger than ${MAX_VIDEO_MB} MB, or a PDF larger than ${MAX_PDF_MB} MB; render it smaller, or record a shorter flow or clip:`,
  UNREADABLE: "names a file that could not be read from your sandbox:",
};

const KEPT_TOO_LARGE = `names a picture by id larger than ${MAX_PDF_MB} MB, or a video or a sound clip larger than ${MAX_VIDEO_MB} MB, the most a post holds; render it smaller, or record a shorter flow or clip:`;

const MAX_UNCLOSED_NAMED = 3;

const UNCLOSED_EMBED = String.raw`embed does not close, so readers would see its raw text; inside a caption, write a double quote as \" or use single quotes, such as "Typing \"merge\"" or "Typing 'merge'"`;

export function unclosedEmbedRefusal(lead: string, body: string): string | undefined {
  const embeds = unclosedPictureEmbeds(body, MAX_UNCLOSED_NAMED);
  const [only] = embeds;

  if (only === undefined) return undefined;

  if (embeds.length === 1) {
    return `${lead} a picture ${UNCLOSED_EMBED}: ${only}`;
  }

  return `${lead} a picture ${UNCLOSED_EMBED}; fix each such embed and call again:${embeds.map((embed) => `\n- ${embed}`).join("")}`;
}

const UNDRAWN_PDF =
  "names a PDF, which a chat message does not draw; draw a picture of it instead:";

const OPTION_MEDIA_REFUSED = "Not posted: an option's media";

export interface EmbedTerms {
  readonly lead: string;
  readonly pdf: boolean;
}

const POST_EMBEDS: EmbedTerms = { lead: "Not posted:", pdf: true };

function cutShortOr(
  failure: string,
  refusals: SandboxImageRefusals,
  lead: string,
  path: string,
): string {
  return failure.startsWith(refusals.NO_FILE) && isCutShortId(path)
    ? `${lead}${KEPT_PICTURE_REFUSAL.CUT_SHORT} ${path}`
    : failure;
}

function embedsRefusal(lead: string, failures: readonly string[]): string {
  const [only] = failures;

  if (failures.length === 1 && only !== undefined) return `${lead} a picture ${only}`;
  const each = failures.map((failure) => `\n- a picture ${failure}`).join("");

  return `${lead} ${failures.length} of the message's pictures do not resolve; fix each and call again:${each}`;
}

const OPTION_FILE_REFUSALS: SandboxImageRefusals = {
  NO_FILE: "Not posted: an option's media names no file in your sandbox:",
  NOT_IMAGE:
    "Not posted: an option's media names a file that is not a PNG, JPEG, or WebP image, a WebM or H.264 MP4 video that states its size, or a WAV, MP3, M4A, AAC, or Ogg sound clip:",
  TOO_LARGE: `Not posted: an option's media names a file larger than ${MAX_PICTURE_MB} MB, or a video or a sound clip larger than ${MAX_VIDEO_MB} MB; render it smaller, or record a shorter flow or clip:`,
  UNREADABLE: "Not posted: an option's media file could not be read from your sandbox:",
};

export const UNNAMED_WRITER = "someone";

function writerOf(message: InboxMessage, own: boolean): string {
  if (message.author === INBOX_MESSAGE_AUTHOR.AGENT) return own ? "you" : "agent";

  return message.member?.name ?? UNNAMED_WRITER;
}

function askLineOf(ask: InboxReadAsk): AgentAskLine {
  if (ask.status === INBOX_ASK_STATUS.OPEN) return ask;

  return {
    type: ask.type,
    status: ask.status,
    ...(ask.withdrawnReason === undefined ? undefined : { withdrawnReason: ask.withdrawnReason }),
    ...(ask.status === INBOX_ASK_STATUS.ANSWERED && ask.type === INBOX_ASK.DO && "steps" in ask
      ? { steps: ask.steps }
      : undefined),
  };
}

function answersLineOf(answers: InboxAnswers): Omit<InboxAnswers, "ask"> {
  const { ask: _ask, ...answered } = answers;

  return answered;
}

export function threadLineOf(message: InboxMessage, from: string): AgentThreadLine {
  return {
    from,
    ...(message.member === undefined ? undefined : { fromUserId: message.member.userId }),
    text: message.text,
    ...(message.files === undefined
      ? undefined
      : { files: message.files.map((file) => file.name) }),
    ...(message.ask === undefined ? undefined : { ask: askLineOf(message.ask) }),
    ...(message.answers === undefined ? undefined : { answers: answersLineOf(message.answers) }),
  };
}

function closerOf(item: InboxItem): Pick<AgentInboxLine, "closedBy" | "closedByUserId"> {
  if (item.status !== INBOX_STATUS.CLOSED) return {};

  if (item.closedBy !== undefined) {
    return { closedBy: item.closedBy.name, closedByUserId: item.closedBy.userId };
  }

  return item.closedReason === undefined ? { closedBy: "a former member" } : {};
}

function settlementOf(item: InboxItem, messages: readonly InboxMessage[]): Partial<AgentInboxLine> {
  if (messages.some((message) => message.ask !== undefined || message.answers !== undefined)) {
    return {};
  }

  return item.closedReason === undefined ? {} : { closedReason: item.closedReason };
}

export function settledMessages(messages: readonly InboxMessage[]): readonly InboxMessage[] {
  const latest = (has: (message: InboxMessage) => boolean) => messages.findLast(has);

  const kept = new Set<InboxMessage | undefined>([
    latest((message) => message.ask !== undefined),
    latest((message) => message.answers !== undefined),
    ...messages.slice(-SETTLED_MESSAGES_TOLD),
  ]);

  return messages.filter((message) => kept.has(message));
}

function lineOf(item: InboxItem, readerId: string): AgentInboxLine {
  const messages = item.thread ?? [];
  const open = item.status === INBOX_STATUS.OPEN;
  const told = open ? messages : settledMessages(messages);
  const earlier = messages.length - told.length;
  const own = item.agentId === readerId;

  return {
    key: item.key,
    id: item.id,
    ...(own ? undefined : { agentId: item.agentId }),
    title: item.title,
    status: item.status,
    ...(earlier > 0 ? { earlier } : undefined),
    thread: told.map((message) => threadLineOf(message, writerOf(message, own))),
    ...closerOf(item),
    ...settlementOf(item, messages),
  };
}

const OPENING_CHARS = 160;

function openingOf(text: string): string {
  const [first = ""] = text.trim().split("\n");

  return first.length <= OPENING_CHARS ? first : `${first.slice(0, OPENING_CHARS - 1)}…`;
}

function isoOf(at: number): string {
  return new Date(at).toISOString();
}

function waiterOf(item: InboxItem): Pick<AgentThreadRow, "waitsOn" | "waitsOnUserId"> {
  if (item.status !== INBOX_STATUS.OPEN) return {};
  const waits = inboxWaitsOn(item);

  return waits === undefined ? {} : { waitsOn: waits.name, waitsOnUserId: waits.userId };
}

function answerOf(messages: readonly InboxMessage[]): Pick<AgentThreadRow, "answer"> {
  const answered = messages.findLast((message) => message.answers !== undefined);

  if (answered?.answers === undefined) return {};
  const text = openingOf(answered.text);

  return {
    answer: { ...answersLineOf(answered.answers), ...(text === "" ? undefined : { text }) },
  };
}

function rowOf(item: InboxItem, readerId: string): AgentThreadRow {
  const messages = item.thread ?? [];
  const own = item.agentId === readerId;
  const last = messages.at(-1);
  const asking = item.status === INBOX_STATUS.OPEN ? openAskOf(messages) : undefined;
  const closed = closerOf(item);

  return {
    id: item.id,
    key: item.key,
    ...(own ? undefined : { agentId: item.agentId }),
    title: item.title,
    status: item.status,
    updatedAt: isoOf(item.updatedAt),
    ...(last === undefined ? undefined : { lastFrom: writerOf(last, own) }),
    ...waiterOf(item),
    ...(asking === undefined
      ? undefined
      : { ask: { type: asking.ask.type, text: openingOf(asking.message.text) } }),
    ...(item.status === INBOX_STATUS.ANSWERED ? answerOf(messages) : undefined),
    ...(closed.closedBy === undefined ? undefined : { closedBy: closed.closedBy }),
    ...(item.status === INBOX_STATUS.CLOSED && item.closedReason !== undefined
      ? { closedReason: item.closedReason }
      : undefined),
  };
}

function rowsOf(items: readonly InboxItem[], readerId: string): readonly AgentThreadRow[] {
  const order = [INBOX_STATUS.OPEN, INBOX_STATUS.ANSWERED, INBOX_STATUS.CLOSED];

  return order.flatMap((status) =>
    items.flatMap((item) => (item.status === status ? [rowOf(item, readerId)] : [])),
  );
}

function written(
  agent: InboxAgent,
  item: InboxItem,
  note?: string,
): InboxStoreEffect<InboxWriteResult> {
  return Effect.map(agentInboxItems(agent), (items) => ({
    status: ACTION_RESULT_STATUS.ACCEPTED,
    thread: lineOf(item, agent.agentId),
    open: rowsOf(
      items.filter((each) => each.status === INBOX_STATUS.OPEN && each.id !== item.id),
      agent.agentId,
    ),
    ...(note === undefined ? undefined : { note }),
  }));
}

function readMessageOf(message: InboxMessage, own: boolean): AgentThreadMessage {
  const { ask: _folded, ...line } = threadLineOf(message, writerOf(message, own));

  return {
    ...line,
    at: isoOf(message.createdAt),
    ...(message.ask === undefined ? undefined : { ask: message.ask }),
  };
}

function threadReadOf(
  item: InboxItem,
  page: InboxThreadPage,
  readerId: string,
  first: boolean,
): AgentThreadRead {
  const own = item.agentId === readerId;
  const asking = item.status === INBOX_STATUS.OPEN ? openAskOf(item.thread ?? []) : undefined;
  const paged = page.messages.some((message) => message.id === asking?.message.id);
  const oldest = page.messages[0];

  return {
    id: item.id,
    key: item.key,
    ...(own ? undefined : { agentId: item.agentId }),
    title: item.title,
    status: item.status,
    postedAt: isoOf(item.postedAt),
    updatedAt: isoOf(item.updatedAt),
    ...(item.settledAt === undefined ? undefined : { settledAt: isoOf(item.settledAt) }),
    ...waiterOf(item),
    ...(item.answeredBy === undefined
      ? undefined
      : { answeredBy: item.answeredBy.name, answeredByUserId: item.answeredBy.userId }),
    ...closerOf(item),
    ...(item.closedReason === undefined ? undefined : { closedReason: item.closedReason }),
    ...(first && asking !== undefined && !paged
      ? { openAsk: readMessageOf(asking.message, own) }
      : undefined),
    messages: page.messages.map((message) => readMessageOf(message, own)),
    ...(page.older && oldest !== undefined ? { older: oldest.id } : undefined),
  };
}

export function inboxRejected(reason: string): InboxRefused {
  return { status: ACTION_RESULT_STATUS.REJECTED, reason };
}

function distinct(labels: readonly string[]): boolean {
  return new Set(labels).size === labels.length;
}

type PostedFields = NonNullable<
  Extract<InboxAskInput, { type: typeof INBOX_ASK.ANSWER }>["fields"]
>;

function fieldsRefusal(fields: PostedFields): string | undefined {
  if (!distinct(fields.map((field) => field.label))) return INBOX_REFUSAL.FIELD_LABELS;

  for (const field of fields) {
    if (field.type !== INBOX_FIELD.SELECT) continue;

    if (!distinct(field.options)) return INBOX_REFUSAL.SELECT_OPTIONS;

    if (field.recommended !== undefined && !field.options.includes(field.recommended)) {
      return INBOX_REFUSAL.SELECT_RECOMMENDATION;
    }
  }

  return undefined;
}

function strayChoiceField(input: UnparsedWireValue): WireRecord | undefined {
  const ask = wireRecord(wireRecord(input)?.ask);
  const fields = ask?.type === INBOX_ASK.ANSWER ? ask.fields : undefined;

  if (!isWireArray(fields)) return undefined;

  return fields
    .map(wireRecord)
    .find(
      (field) =>
        field !== undefined &&
        field.type !== INBOX_FIELD.SELECT &&
        ("options" in field || "recommended" in field),
    );
}

function askRefusal(ask: InboxAskPosted | undefined): string | undefined {
  switch (ask?.type) {
    case INBOX_ASK.DECIDE: {
      const labels = ask.options.map((option) => option.label);

      if (!distinct(labels)) return INBOX_REFUSAL.NO_OPTIONS;
      const media = ask.options.flatMap((option) => option.media ?? []);

      if (media.length > 0 && labels.includes(NONE_OF_THESE)) return INBOX_REFUSAL.NONE_OFFERED;
      const recommended = recommendedLabels(ask);

      if (!recommended.every((label) => labels.includes(label))) {
        return INBOX_REFUSAL.UNKNOWN_RECOMMENDATION;
      }

      if (!distinct(recommended) || (recommended.length > 1 && ask.multiple !== true)) {
        return INBOX_REFUSAL.SEVERAL_RECOMMENDED;
      }

      return undefined;
    }

    case INBOX_ASK.ANSWER:
      return ask.fields === undefined ? undefined : fieldsRefusal(ask.fields);
    default:
      return undefined;
  }
}

function storeRefusal(refusal: InboxPostRefusal): string {
  switch (refusal) {
    case INBOX_POST_REFUSAL.NO_TITLE:
      return INBOX_REFUSAL.NO_TITLE;
    case INBOX_POST_REFUSAL.NO_AGENT:
      return INBOX_REFUSAL.NO_AGENT;
    case INBOX_POST_REFUSAL.NO_ADDRESSEE:
      return INBOX_REFUSAL.NO_ADDRESSEE;
    case INBOX_POST_REFUSAL.ADDRESSEE_CANNOT_SEE:
      return INBOX_REFUSAL.ADDRESSEE_CANNOT_SEE;
  }
}

export interface BodyFiles {
  readonly body: string;
  readonly files: readonly InboxBodyPicture[];
}

function overPostedBytes(file: InboxBodyPicture): boolean {
  if ("landed" in file) return false;
  const max = isPlayedType(file.contentType) ? MAX_MEDIA_FILE_BYTES : AGENT_BOUNDS.MAX_PDF_BYTES;

  return file.bytes.byteLength > max;
}

function bodyFile(
  poster: ThreadPoster,
  path: string,
  sandbox: InboxSandboxDoor,
): Effect.Effect<
  Result.Result<InboxBodyPicture, string>,
  StoreFailure | BlobStoreFailure,
  DatabaseServices | AttachmentUploads
> {
  return Effect.flatMap(
    readNamedPicture(poster, path),
    (
      kept,
    ): Effect.Effect<
      Result.Result<InboxBodyPicture, string>,
      BlobStoreFailure,
      AttachmentUploads
    > =>
      kept !== undefined
        ? Effect.succeed(kept)
        : Effect.map(
            storeSandboxBodyFile(sandbox, path, PICTURE_REFUSALS),
            (read): Result.Result<InboxBodyPicture, string> =>
              Result.isFailure(read)
                ? Result.fail(cutShortOr(read.failure, PICTURE_REFUSALS, "", path))
                : Result.succeed({ ...read.success, path, name: posix.basename(path) || path }),
          ),
  );
}

export function bodyFiles(
  poster: ThreadPoster,
  body: string,
  sandbox: InboxSandboxDoor,
  terms: EmbedTerms,
): Effect.Effect<
  Result.Result<BodyFiles, string>,
  StoreFailure | BlobStoreFailure,
  DatabaseServices | AttachmentUploads
> {
  const paths = [...inboxSandboxPicturePaths(body), ...keptAddressesIn(body)];

  if (paths.length > INBOX_BOUNDS.MAX_MESSAGE_PICTURES) {
    return Effect.succeed(
      Result.fail(
        `${terms.lead} a message draws at most ${INBOX_BOUNDS.MAX_MESSAGE_PICTURES} pictures.`,
      ),
    );
  }

  const unclosed = unclosedEmbedRefusal(terms.lead, body);

  if (unclosed !== undefined) return Effect.succeed(Result.fail(unclosed));

  return Effect.gen(function* () {
    const read: InboxBodyPicture[] = [];
    const failures: string[] = [];

    for (const path of paths) {
      const file = yield* bodyFile(poster, path, sandbox);

      if (Result.isFailure(file)) {
        failures.push(file.failure);
      } else if (overPostedBytes(file.success)) {
        failures.push(`${KEPT_TOO_LARGE} ${path}`);
      } else if (!terms.pdf && file.success.contentType === INBOX_FILE_TYPE.PDF) {
        failures.push(`${UNDRAWN_PDF} ${path}`);
      } else {
        read.push(file.success);
      }
    }

    if (failures.length > 0) return Result.fail(embedsRefusal(terms.lead, failures));

    const pdfs = new Set(
      read.flatMap((file) => (file.contentType === INBOX_FILE_TYPE.PDF ? [file.path] : [])),
    );

    const words = pdfs.size === 0 ? body : withoutSandboxPictures(body, (path) => pdfs.has(path));

    return Result.succeed({ body: words, files: read });
  });
}

interface KeptOptionMedia {
  readonly media: readonly (readonly InboxOptionMedia[] | undefined)[];
  readonly files: readonly PostPicture[];
}

type KeptOptionPiece = Result.Result<
  { readonly media: InboxOptionMedia; readonly file?: PostPicture },
  string
>;

const isConversationMediaType = Schema.is(conversationMediaTypeSchema);

function keptOptionUrl(
  agent: ThreadPoster,
  url: string,
  label: string | undefined,
): Effect.Effect<
  KeptOptionPiece,
  StoreFailure | BlobStoreFailure,
  DatabaseServices | AttachmentUploads
> {
  const words = label === undefined ? {} : { label };
  const link = Result.succeed({ media: { type: INBOX_OPTION_MEDIA.LINK, url, ...words } });

  if (inboxAttachmentOf(url) !== undefined) {
    return Effect.succeed(
      Result.fail(`${OPTION_MEDIA_REFUSED} ${KEPT_PICTURE_REFUSAL.NOT_A_PICTURE} ${url}`),
    );
  }

  if (descriptionAttachmentOf(url) === undefined) return Effect.succeed(link);

  return Effect.gen(function* () {
    const read = yield* readNamedPicture(agent, url);

    if (read === undefined) return link;

    if (Result.isFailure(read)) {
      return read.failure.startsWith(KEPT_PICTURE_REFUSAL.PDF)
        ? link
        : Result.fail(`${OPTION_MEDIA_REFUSED} ${read.failure}`);
    }

    return (yield* pictureOption(read.success, label)) ?? link;
  });
}

function pictureOption(
  picture: InboxBodyPicture,
  caption: string | undefined,
): Effect.Effect<KeptOptionPiece | undefined, BlobStoreFailure, AttachmentUploads> {
  const { contentType } = picture;

  if (!isConversationMediaType(contentType)) return Effect.succeed(undefined);

  return Effect.map(storedOf(picture), (stored) => {
    const file: PostPicture = { ...picture, contentType, stored };

    const media = {
      type: INBOX_OPTION_MEDIA.FILE,
      attachmentId: stored.id,
      mediaType: contentType,
      ...(caption === undefined ? undefined : { caption }),
    };

    return Result.succeed({ media, file });
  });
}

function namedOptionPicture(
  agent: ThreadPoster,
  path: string,
  caption: string | undefined,
): Effect.Effect<
  KeptOptionPiece | undefined,
  StoreFailure | BlobStoreFailure,
  DatabaseServices | AttachmentUploads
> {
  return Effect.gen(function* () {
    const read = yield* readNamedPicture(agent, path);

    if (read === undefined) return undefined;

    if (Result.isFailure(read)) return Result.fail(read.failure);

    if (overPostedBytes(read.success)) return Result.fail(`${KEPT_TOO_LARGE} ${path}`);

    return (
      (yield* pictureOption(read.success, caption)) ??
      Result.fail(`${KEPT_PICTURE_REFUSAL.PDF} ${path}`)
    );
  });
}

function keptOptionMedia(
  agent: ThreadPoster,
  posted: InboxPostOptionMedia,
  sandbox: InboxSandboxDoor,
  body: string,
): Effect.Effect<
  KeptOptionPiece,
  StoreFailure | BlobStoreFailure,
  DatabaseServices | AttachmentUploads
> {
  if ("url" in posted) return keptOptionUrl(agent, posted.url, posted.label);

  if ("page" in posted) return keptOptionPage(agent, posted.page, posted.version, body);
  const { path } = posted;

  const fromSandbox: Effect.Effect<KeptOptionPiece, BlobStoreFailure, AttachmentUploads> =
    Effect.map(storeSandboxMedia(sandbox, path, OPTION_FILE_REFUSALS), (read) => {
      if (Result.isFailure(read)) {
        return Result.fail(
          cutShortOr(read.failure, OPTION_FILE_REFUSALS, `${OPTION_MEDIA_REFUSED} `, path),
        );
      }

      const file = { ...read.success, name: posix.basename(path) || path };
      const caption = posted.caption === undefined ? {} : { caption: posted.caption };

      const media = {
        type: INBOX_OPTION_MEDIA.FILE,
        attachmentId: file.stored.id,
        mediaType: file.contentType,
        ...caption,
      };

      return Result.succeed({ media, file });
    });

  return Effect.flatMap(namedOptionPicture(agent, path, posted.caption), (named) => {
    if (named === undefined) return fromSandbox;

    if (Result.isSuccess(named)) return Effect.succeed(named);
    const refused: KeptOptionPiece = Result.fail(`${OPTION_MEDIA_REFUSED} ${named.failure}`);

    if (!named.failure.startsWith(KEPT_PICTURE_REFUSAL.UNREACHED)) return Effect.succeed(refused);

    return Effect.map(
      fromSandbox,
      (read): KeptOptionPiece =>
        Result.isFailure(read) && read.failure.startsWith(OPTION_FILE_REFUSALS.NO_FILE)
          ? refused
          : read,
    );
  });
}

function keptOptionPage(
  agent: ThreadPoster,
  pageId: string,
  version: number,
  body: string,
): Effect.Effect<
  Result.Result<{ readonly media: InboxOptionMedia }, string>,
  never,
  DatabaseServices
> {
  return readPageById(agent.userId, pageId, version).pipe(
    Effect.map((found) => {
      if (Option.isNone(found)) return Result.fail(INBOX_REFUSAL.NO_PAGE);
      const { workspaceId, home, page } = found.value;

      if (workspaceId !== agent.organizationId || home === null) {
        return Result.fail(INBOX_REFUSAL.NO_PAGE);
      }

      const shown = { pageId: page.id, version: page.version, title: page.title };

      if (home.kind === PAGE_OWNER.TASK) {
        return Result.succeed({
          media: { type: INBOX_OPTION_MEDIA.PAGE, ...shown, place: { taskId: home.taskId } },
        });
      }

      const place = { agentId: home.agentId };

      if (!textLinksPage(body, page.id, place)) return Result.fail(INBOX_REFUSAL.TASKLESS_PAGE);

      return Result.succeed({ media: { type: INBOX_OPTION_MEDIA.AGENT_PAGE, ...shown, place } });
    }),
    Effect.tapError(logStoreFailure),
    Effect.catch(() => Effect.succeed(Result.fail(INBOX_REFUSAL.UNAVAILABLE))),
  );
}

function optionMedia(
  agent: ThreadPoster,
  ask: InboxAskPosted | undefined,
  body: string,
  bodyPictures: number,
  sandbox: InboxSandboxDoor,
): Effect.Effect<
  Result.Result<KeptOptionMedia, string>,
  StoreFailure | BlobStoreFailure,
  DatabaseServices | AttachmentUploads
> {
  if (ask?.type !== INBOX_ASK.DECIDE)
    return Effect.succeed(Result.succeed({ media: [], files: [] }));
  const posted = ask.options.map((option) => option.media ?? []);

  if (bodyPictures + posted.flat().length > INBOX_BOUNDS.MAX_ASK_MEDIA) {
    return Effect.succeed(Result.fail(INBOX_REFUSAL.TOO_MUCH_MEDIA));
  }

  return Effect.gen(function* () {
    const media: (readonly InboxOptionMedia[] | undefined)[] = [];
    const kept: PostPicture[] = [];

    for (const pieces of posted) {
      const own: InboxOptionMedia[] = [];

      for (const piece of pieces) {
        const read = yield* keptOptionMedia(agent, piece, sandbox, body);

        if (Result.isFailure(read)) return Result.fail(read.failure);
        own.push(read.success.media);

        if (read.success.file !== undefined) kept.push(read.success.file);
      }

      media.push(own.length === 0 ? undefined : own);
    }

    return Result.succeed({ media, files: kept });
  });
}

export interface ThreadPlace {
  readonly addresseeId?: string;
}

function threadPost(
  post: UnkeyedPost & Pick<InboxThreadPostInput, "key">,
  place: ThreadPlace,
  options: KeptOptionMedia,
) {
  const { ask, to: _to, replaces: _replaces, ...written } = post;

  if (ask === undefined) return { ...written, ...place };

  return { ...written, ...place, ask: keptInboxAsk(ask, options.media), needsReply: true };
}

function addresseeOf(to: string): string | undefined {
  const [link] = mentionLinksIn(to);
  const whole = link !== undefined && link.start === 0 && link.end === to.length;
  const mention = decodeMention(whole ? link.target : to, null);

  return mention?.kind === MENTION_KIND.PERSON ? mention.userId : undefined;
}

function servedPlace(
  agent: ThreadPoster,
  place: Result.Result<ThreadPlace, string>,
): Result.Result<ThreadPlace, string> {
  if (agent.managerRole !== MANAGER_ROLE.CHIEF_OF_STAFF || Result.isFailure(place)) return place;
  const { addresseeId } = place.success;

  return addresseeId === undefined || addresseeId === agent.userId
    ? place
    : Result.fail(INBOX_REFUSAL.NOT_YOUR_MEMBER);
}

function placeOf(
  agent: ThreadPoster,
  post: UnkeyedPost,
  key: string | undefined,
): InboxStoreEffect<Result.Result<ThreadPlace, string>> {
  return Effect.flatMap(placeNamed(agent, post, key), (place) =>
    membersPlace(agent, servedPlace(agent, place)),
  );
}

function membersPlace(
  agent: ThreadPoster,
  place: Result.Result<ThreadPlace, string>,
): InboxStoreEffect<Result.Result<ThreadPlace, string>> {
  const addresseeId = Result.isSuccess(place) ? place.success.addresseeId : undefined;

  if (addresseeId === undefined) return Effect.succeed(place);

  return Effect.gen(function* () {
    const reach = yield* selfReach(agent);

    if (Option.isNone(reach) || !reach.value.onPrivateSide) return place;
    const { privateManagerId } = reach.value;

    return privateManagerId !== null && (yield* isManagerMember(addresseeId, privateManagerId))
      ? place
      : Result.fail(INBOX_REFUSAL.NOT_MANAGER_MEMBER);
  });
}

function placeNamed(
  agent: ThreadPoster,
  post: UnkeyedPost,
  key: string | undefined,
): InboxStoreEffect<Result.Result<ThreadPlace, string>> {
  if (post.to !== undefined) {
    const addresseeId = addresseeOf(post.to.trim());

    return Effect.succeed(
      addresseeId === undefined
        ? Result.fail(INBOX_REFUSAL.NO_MEMBER)
        : Result.succeed({ addresseeId }),
    );
  }

  if (agent.managerRole === MANAGER_ROLE.CHIEF_OF_STAFF) {
    return Effect.succeed(Result.succeed({ addresseeId: agent.userId }));
  }

  const standingOf = key === undefined ? Effect.succeedNone : agentInboxItemOfKey(agent, key);

  return Effect.flatMap(
    standingOf,
    (standing): InboxStoreEffect<Result.Result<ThreadPlace, string>> => {
      if (Option.isSome(standing)) {
        const { addressed, waitsOn } = standing.value;

        return Effect.succeed(
          Result.succeed(
            addressed === true && waitsOn !== undefined ? { addresseeId: waitsOn.userId } : {},
          ),
        );
      }

      if (agent.taskId !== null)
        return Effect.succeed(Result.fail(INBOX_REFUSAL.NO_ADDRESSEE_NAMED));

      const target = { userId: agent.userId, conversationId: agent.conversationId };

      return Effect.map(askAddressee(target), (addresseeId) => Result.succeed({ addresseeId }));
    },
  );
}

type UnkeyedPost = Omit<InboxThreadPostInput, "key" | "ask"> & {
  readonly ask?: InboxAskPosted | undefined;
};

function postRefusal(input: UnparsedWireValue, post: UnkeyedPost): string | undefined {
  if (post.body.trim() === "") return INBOX_REFUSAL.UNREADABLE_POST;
  const stray = strayChoiceField(input);

  if (stray !== undefined) {
    const label = isWireString(stray.label) ? stray.label : "";
    const type = isWireString(stray.type) ? stray.type : "untyped";

    return INBOX_REFUSAL.NOT_SELECT(label, type);
  }

  const refused = askRefusal(post.ask);

  if (refused !== undefined) return refused;
  const unread = placeholderLinksIn(post.body);

  return unread.length > 0 ? `Not posted: ${placeholderLinksWords(unread)}` : undefined;
}

export interface ReadyPost {
  readonly post: UnkeyedPost;
  readonly place: ThreadPlace;
  readonly files: readonly InboxBodyPicture[];
  readonly options: KeptOptionMedia;
}

function placedPost(
  agent: ThreadPoster,
  input: UnparsedWireValue,
  post: UnkeyedPost,
  key: string | undefined,
): InboxStoreEffect<Result.Result<ThreadPlace, string>> {
  const refused = postRefusal(input, post);

  if (refused !== undefined) return Effect.succeed(Result.fail(refused));

  return placeOf(agent, post, key);
}

function readiedPost(
  agent: ThreadPoster,
  post: UnkeyedPost,
  place: ThreadPlace,
  named: BodyFiles,
  sandbox: InboxSandboxDoor,
): Effect.Effect<
  Result.Result<ReadyPost, string>,
  StoreFailure | BlobStoreFailure,
  DatabaseServices | AttachmentUploads
> {
  const { body, files } = named;

  return Effect.map(optionMedia(agent, post.ask, body, files.length, sandbox), (options) =>
    Result.map(options, (kept) => ({ post: { ...post, body }, place, files, options: kept })),
  );
}

function readyPost(
  agent: ThreadPoster,
  input: UnparsedWireValue,
  post: UnkeyedPost,
  key: string | undefined,
  sandbox: InboxSandboxDoor,
): Effect.Effect<
  Result.Result<ReadyPost, string>,
  StoreFailure | BlobStoreFailure,
  DatabaseServices | AttachmentUploads
> {
  return Effect.gen(function* () {
    const place = yield* placedPost(agent, input, post, key);

    if (Result.isFailure(place)) return Result.fail(place.failure);
    const named = yield* bodyFiles(agent, post.body, sandbox, POST_EMBEDS);

    if (Result.isFailure(named)) return Result.fail(named.failure);

    return yield* readiedPost(agent, post, place.success, named.success, sandbox);
  });
}

function postReady(
  agent: ThreadPoster,
  key: string,
  ready: ReadyPost,
  onChatRow = false,
  cause?: WorkCause,
): Effect.Effect<InboxWriteResult, StoreFailure | BlobStoreFailure, DatabaseServices> {
  return Effect.gen(function* () {
    const thread = {
      ...threadPost({ ...ready.post, key }, ready.place, ready.options),
      onChatRow,
      ...(cause === undefined ? undefined : { cause }),
    };

    const posted = yield* postInboxThreadWithReplaced(
      agent,
      thread,
      ready.files,
      ready.options.files,
    );

    if (Result.isFailure(posted)) return inboxRejected(storeRefusal(posted.failure));
    const { item, replaced, waitedOn } = posted.success;
    const { taskId } = agent;

    if (waitedOn !== null && waitedOn !== item.waitsOn?.userId) {
      yield* refreshLiveActivitiesAfterResponse([waitedOn]);
    }

    yield* afterResponse(
      "a thread's push",
      pushThreadPost({
        item,
        asked: ready.post.ask !== undefined,
        taskId,
        workspaceId: agent.organizationId,
      }),
    );

    const waitsOn = item.waitsOn?.userId;

    if (waitsOn !== undefined && item.status === INBOX_STATUS.OPEN) {
      yield* afterResponse(
        "a member's Inbox re-rank",
        inboxRerankArmed({ userId: waitsOn, workspaceId: agent.organizationId }),
      );
    }

    yield* Effect.forEach(
      replaced,
      (settled) =>
        Effect.andThen(
          afterResponse("a replaced thread's push", pushThreadSettled(settled.id)),
          afterResponse("a replaced ask's Slack post", redrawChatAskInSlack(settled.id)),
        ),
      { discard: true },
    );

    const keys = replaced.map((settled) => settled.key);

    return yield* written(agent, item, keys.length === 0 ? undefined : replacedNote(keys));
  });
}

export function postToInbox(
  agent: ThreadPoster,
  input: UnparsedWireValue,
  sandbox: InboxSandboxDoor,
): Effect.Effect<InboxWriteResult, never, DatabaseServices> {
  const read = readPost(input);

  if (Result.isFailure(read)) return Effect.succeed(inboxRejected(INBOX_REFUSAL.UNREADABLE_POST));
  const { key, ...post } = read.success;

  return Effect.gen(function* () {
    const standing =
      post.ask === undefined ? undefined : yield* openAskStanding(agent, key, post.replaces);

    if (standing !== undefined) return inboxRejected(standing);
    const ready = yield* readyPost(agent, input, post, key, sandbox);

    if (Result.isFailure(ready)) return inboxRejected(ready.failure);

    return yield* postReady(agent, key, ready.success);
  }).pipe(
    withAttachmentUploads,
    Effect.tapError(logStoreFailure),
    Effect.catch(() => Effect.succeed(inboxRejected(INBOX_REFUSAL.UNAVAILABLE))),
  );
}

export function placeChatAsk(agent: ThreadPoster, input: UnparsedWireValue, post: UnkeyedPost) {
  return placedPost(agent, input, post, undefined);
}

export function readyChatAsk(
  agent: ThreadPoster,
  post: UnkeyedPost,
  place: ThreadPlace,
  named: BodyFiles,
  sandbox: InboxSandboxDoor,
) {
  return readiedPost(agent, post, place, named, sandbox);
}

export function postChatAsk(
  agent: ThreadPoster,
  messageId: string,
  ready: ReadyPost,
  cause?: WorkCause,
) {
  return Effect.flatMap(agentInboxItemOfKey(agent, messageId), (standing) =>
    Option.isSome(standing)
      ? written(agent, standing.value)
      : postReady(agent, messageId, ready, true, cause),
  );
}

function settledNote(item: InboxItem): string {
  if (item.status === INBOX_STATUS.ANSWERED) {
    return ALREADY_SETTLED.ANSWERED(item.answeredBy?.name ?? "a former member");
  }

  const { closedBy } = closerOf(item);

  if (closedBy !== undefined) return ALREADY_SETTLED.CLOSED(closedBy);

  return ALREADY_SETTLED.WITHDRAWN(item.closedReason ?? "");
}

function notWithdrawn(agent: InboxAgent, key: string): InboxStoreEffect<InboxWriteResult> {
  return Effect.gen(function* () {
    const standing = yield* agentInboxItemOfKey(agent, key);

    if (Option.isNone(standing)) return inboxRejected(INBOX_REFUSAL.NO_KEYED_THREAD);
    const item = standing.value;

    if (item.status === INBOX_STATUS.OPEN) return inboxRejected(INBOX_REFUSAL.NO_OPEN_ASK);

    return yield* written(agent, item, settledNote(item));
  });
}

export function withdrawAsk(
  agent: InboxAgent,
  input: UnparsedWireValue,
): Effect.Effect<InboxWriteResult, never, DatabaseServices> {
  const read = readWithdraw(input);

  if (Result.isFailure(read)) {
    return Effect.succeed(inboxRejected(INBOX_REFUSAL.UNREADABLE_WITHDRAW));
  }

  const { key, reason } = read.success;

  return Effect.gen(function* () {
    const chat = yield* withdrawChatOf(agent, key);
    const withdrawn = yield* closeInboxItem(agent, key, reason, chat);

    if (Option.isNone(withdrawn)) return yield* notWithdrawn(agent, key);
    yield* afterResponse("a withdrawn thread's push", pushThreadSettled(withdrawn.value.id));
    yield* afterResponse("a withdrawn ask's Slack post", redrawChatAskInSlack(withdrawn.value.id));

    return yield* written(agent, withdrawn.value);
  }).pipe(
    Effect.tapError(logStoreFailure),
    Effect.catch(() => Effect.succeed(inboxRejected(INBOX_REFUSAL.UNAVAILABLE))),
  );
}

function orUnavailable<A>(
  read: InboxStoreEffect<A | InboxRefused>,
): Effect.Effect<A | InboxRefused, never, DatabaseServices> {
  return read.pipe(
    Effect.tapError(logStoreFailure),
    Effect.catch(() => Effect.succeed(inboxRejected(INBOX_REFUSAL.UNAVAILABLE))),
  );
}

const selfReach = (agent: ThreadPoster) =>
  Effect.map(readAgent(agent.userId, agent.agentId), Option.map(agentAnswerReach));

const answersAgent = (agent: ThreadPoster, reach: AnswerReach, agentId: string) =>
  Effect.gen(function* () {
    if (agentId === agent.agentId) return true;
    const other = yield* readVisibleAgent(agent.userId, agentId);

    if (Option.isNone(other)) return false;

    return (yield* answerableAgents(reach, agent.userId, [other.value])).length > 0;
  });

function listedOf(read: readonly InboxItem[], agent: ThreadPoster): InboxListResult {
  return { status: ACTION_RESULT_STATUS.ACCEPTED, threads: rowsOf(read, agent.agentId) };
}

export function listThreads(
  agent: ThreadPoster,
  input: UnparsedWireValue,
): Effect.Effect<InboxListResult, never, DatabaseServices> {
  const asked = readList(input);

  if (Result.isFailure(asked)) return Effect.succeed(inboxRejected(INBOX_REFUSAL.UNREADABLE_LIST));
  const { of, status } = asked.success;
  const reader = { userId: agent.userId, workspaceId: agent.organizationId };

  return orUnavailable(
    Effect.gen(function* () {
      if ("agentId" in of && of.agentId === agent.agentId) {
        return listedOf(yield* agentInboxItems(agent, status), agent);
      }

      const reach = yield* selfReach(agent);

      if (Option.isNone(reach)) return listedOf([], agent);
      const reached = { ...reader, posters: reach.value };

      if ("agentId" in of)
        return listedOf(yield* agentReachedInboxItems(reached, of, status), agent);

      const task = yield* taskIdOfInput(
        agent.userId,
        agent.organizationId,
        { opening: "Not listed", field: "of.taskId" },
        of.taskId,
      );

      if (Result.isFailure(task)) return inboxRejected(task.failure);

      return listedOf(
        yield* agentReachedInboxItems(reached, { taskId: task.success }, status),
        agent,
      );
    }),
  );
}

export function readThread(
  agent: ThreadPoster,
  input: UnparsedWireValue,
): Effect.Effect<InboxReadResult, never, DatabaseServices> {
  const asked = readThreadAsked(input);

  if (Result.isFailure(asked)) {
    return Effect.succeed(
      inboxRejected(
        namesChatMessage(input) ? INBOX_REFUSAL.CHAT_THREAD : INBOX_REFUSAL.UNREADABLE_READ,
      ),
    );
  }

  const { threadId, before } = asked.success;

  return orUnavailable(
    Effect.gen(function* () {
      const home = yield* readInboxItemHome(agent.userId, threadId);

      if (Option.isNone(home) || home.value.workspaceId !== agent.organizationId) {
        return inboxRejected(INBOX_REFUSAL.NO_THREAD);
      }

      const [stored, page] = yield* Effect.all(
        [readInboxItem(agent.userId, threadId), inboxThreadPage(agent.userId, threadId, before)],
        { concurrency: 2 },
      );

      if (Option.isNone(stored) || Option.isNone(page))
        return inboxRejected(INBOX_REFUSAL.NO_THREAD);

      const reach = yield* selfReach(agent);

      if (
        Option.isNone(reach) ||
        !(yield* answersAgent(agent, reach.value, stored.value.item.agentId))
      ) {
        return inboxRejected(INBOX_REFUSAL.NO_THREAD);
      }

      return {
        status: ACTION_RESULT_STATUS.ACCEPTED,
        thread: threadReadOf(stored.value.item, page.value, agent.agentId, before === undefined),
      };
    }),
  );
}

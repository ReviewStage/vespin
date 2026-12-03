/**
 * transcript-model.ts -- an agent's transcript as the iPhone's one lazy list draws it: each row an item of its own, read from the panel's own parts and folds.
 *
 * What a message's parts are, how a turn folds, and how each call is named
 * are the panel's (`@repo/features/agent-parts`, `turn-rows`,
 * `tool-call-model`), read here as they are read there; this only lays the
 * rows out flat, one item each, so the list draws each lazily. A group of
 * calls stands as one line, and the rows it holds follow it as items of
 * their own while it stands open, set in a step. A call is one line that
 * opens in place to its body. What the agent thought stands folded under
 * one line that previews it, as the panel's does. A finished turn ends on how long it worked, and
 * the transcript on Working… while its agent works. The pictures and the
 * recordings it showed, and those a call answered and the service kept (a
 * browser's screenshots, an integration's pictures), stand under the call
 * that showed them, but a computer call's window, which stands in its body
 * once it is opened, as the panel's does; a page it
 * showed as a card under its line, which opens it whole, and a pull request
 * it opened as the pull request's card, as it stands now where the task list
 * holds it. A call whose answer its page carried cut is read whole as it
 * opens, as the panel's is (`AGENTS_PART`): its body says so while the read
 * is under way, draws the call read whole once it lands, and its two ends
 * where it could not be read. The quiet notices a harness keeps between
 * stretches of work stand in place in the panel's words
 * (`@repo/features/agent-notice-words`): a compaction, a new session, a
 * move, a lost connection, and each move of the goal as the panel draws it
 * (`goalNoticeShown`).
 */

import type { EndLinePress } from "@repo/features/agent-end-line";
import {
  GOAL_NOTICE_LOOK,
  type GoalNoticeShown,
  goalConditions,
  goalNoticeShown,
} from "@repo/features/agent-goal-model";
import {
  compactedWords,
  connectionLostCaption,
  connectionLostWords,
  movedTo,
  movedWords,
  NEW_SESSION_WORDS,
} from "@repo/features/agent-notice-words";
import {
  AGENT_PART,
  type AgentPart,
  type AgentPartCut,
  agentPart,
  agentParts,
  agentRows,
  type ComputerApps,
  CUT_PART_WORDS,
  callUsageLimit,
  computerAppsOf,
  cutPartText,
  isDelegation,
  isTodos,
  messageWords,
  nativeSubagent,
  type PlacedMessage,
  placedMessages,
  thoughtPreview,
  thoughtWords,
  turnStretches,
  WHOLE_PART,
  type WholePartRead,
  wholeCallOf,
  workerToolState,
  workRows,
} from "@repo/features/agent-parts";
import {
  calledPicturesOf,
  recordedVideosOf,
  shownPicturesOf,
} from "@repo/features/agent-pictures-model";
import { newestTodos, taskTodos, todosOfPart } from "@repo/features/agent-todos";
import { AGENT_TOOL, isShowMediaTool } from "@repo/features/agent-tools";
import type { ManagerChatSending, SendingMessage } from "@repo/features/agent-view";
import {
  AGENT_ATTACHMENT_TYPE,
  AGENT_BRIEF,
  AGENT_SENDER,
  AGENT_STATUS,
  type AgentAttachment,
  type AgentBrief,
  type AgentOrigin,
  type AgentPullRequest,
  type AgentSender,
  type AgentStandingCall,
  type AgentSubagentStanding,
  type AgentTodos,
  type AgentTranscriptMessage,
  agentMessageWords,
  PULL_REQUEST_STATE,
} from "@repo/features/agent-wire";
import {
  ATTACHMENT_VIEW,
  attachmentText,
  attachmentView,
  chipBase64,
  type FileChip,
  linesLabel,
  sizeLabel,
} from "@repo/features/attachment-model";
import { carryOnLineWords } from "@repo/features/carry-on-words";
import { fileName } from "@repo/features/code-ref-words";
import { isAudioType, isVideoType } from "@repo/features/conversation-picture-wire";
import {
  fileMarkers,
  isPictureName,
  type MarkedPicturesOf,
  markedPictures,
} from "@repo/features/file-marker";
import { githubAccountPage, isBotLogin } from "@repo/features/github-login";
import type { ThreadReason } from "@repo/features/inbox-feed-model";
import {
  INBOX_MESSAGE_AUTHOR,
  type InboxItem,
  type InboxMessage,
  threadLineTitle,
  threadLineWords,
} from "@repo/features/inbox-wire";
import { INTEGRATION_NAME, type IntegrationProvider } from "@repo/features/integration-wire";
import { LINK_DESTINATION, type LinkDestination } from "@repo/features/link-grammar";
import {
  CHAT_THREAD_LINE,
  type ChatAskResolve,
  type ChatThreadAsk,
  type ChatThreadReplier,
  chatAskMessage,
  chatResolveShown,
  chatThreadLines,
} from "@repo/features/manager-chat-ask";
import {
  MANAGER_CHAT_AUTHOR,
  type ManagerChatAttachment,
  type ManagerChatLiveMessage,
  type ManagerChatReactionCount,
  type ManagerChatThreadSummary,
  sendingChatAttachments,
} from "@repo/features/manager-chat-live";
import {
  chatRowThreadReplies,
  fresherThreadSummary,
  newestChatPage,
  newestReaderThread,
} from "@repo/features/manager-chat-thread-summary";
import {
  CHAT_NEW_WORDS,
  CHAT_RUN_ALONE,
  CHAT_THREAD_WORDS,
  type ChatRunPlace,
  type ManagerChatLine,
  type ManagerChatView,
  managerWorkingLine,
  repliesWords,
} from "@repo/features/manager-chat-view";
import type { ManagerThreadView } from "@repo/features/manager-threads-live";
import { type MessageFileChip, messageFileChips } from "@repo/features/message-files";
import { effortLabel } from "@repo/features/model-effort";
import { modelLabel, providerOf } from "@repo/features/model-label";
import { type ModelChoice, type ModelProvider, NO_EFFORT } from "@repo/features/models-wire";
import { PICTURE_TYPE } from "@repo/features/picture-wire";
import { cardTitle } from "@repo/features/plain-words";
import { type PullRequestMarkState, pullRequestMarkState } from "@repo/features/pull-request-model";
import { SUGGESTION_LEAD, suggestionWords } from "@repo/features/reply-button-wire";
import {
  callHeading,
  repliedText,
  sinceText,
  WORKING_LINE,
  workedForText,
} from "@repo/features/time-format";
import {
  BLOCK_TITLE,
  COMMAND_PROMPT,
  NO_OUTPUT,
  readableBlock,
  shownOutput,
  TOOL_BLOCK,
  TOOL_STATE,
  type ToolBlock,
  type ToolState,
} from "@repo/features/tool-call-block";
import {
  calledAgent,
  callRefused,
  type DelegationView,
  delegationView,
  type SentWords,
  sentWords,
  shownPageVersion,
  TOOL_TARGET,
  type ToolCallView,
  todosSummary,
  toolCallView,
  toolTarget,
} from "@repo/features/tool-call-model";
import {
  agentMessageOf,
  COMMENT_LINE_LEAD,
  carryOnLineOf,
  commentLineOf,
  commentLineSubject,
  commentLineWords,
  type GitHubLineFold,
  githubLineFold,
  githubLineOf,
  githubLineWords,
  isWakeupLine,
  type LineLead,
  SLACK_LINE_LEAD,
  SLACK_LINE_SUBJECT,
  slackLineOf,
  suggestedByOf,
  suggestionStartOf,
  THREAD_LINE_DID,
  threadLineOf,
  WAKEUP_LINE_LEAD,
  wakeupDelayOf,
  wakeupLineSubject,
  workerLines,
} from "@repo/features/transcript-lines";
import {
  agentCallLine,
  CALL_KIND,
  CALL_MARK,
  CALL_WORDS,
  type CallKind,
  type CallLine,
  calledFile,
  callLine,
  callPlace,
  isAgentCallKind,
  isMadeCallKind,
  madeCallLine,
  moreFiles,
  siteName,
  TURN_ROW,
  type TurnRow,
} from "@repo/features/turn-rows";
import {
  usageLimitNext,
  usageLimitPauseStanding,
  usageLimitTitle,
} from "@repo/features/usage-limit-words";
import {
  CALL_ITEM,
  type CallSpan,
  callMarksOf,
  delegatedTurnsOf,
  isAgentTurn,
  isVoiceLine,
} from "@repo/features/voice-call-lines";
import { CALL_MARK_WORDS, callLengthWords } from "@repo/features/voice-call-words";
import {
  isRecord,
  isWireNumber,
  isWireString,
  MESSAGE_ROLE,
  UNKNOWN_ACTION_STATUS,
  type WireValue,
} from "@repo/wire";
import { GOAL_EVENT, type UsageLimitNotice } from "@repo/wire/ui-messages";

/** The kinds of item the transcript's list draws. */
export const TRANSCRIPT_ITEM = {
  /** A line someone sent the agent: the reader's, a teammate's, or another sender's. */
  SAID: "said",
  /** The agent's own words, in Markdown. */
  WORDS: "words",
  /** What the agent thought, folded under one line that previews it, opening in place. */
  THOUGHT: "thought",
  /** One tool call, its line, and its body where it stands open. */
  CALL: "call",
  /** One delegation to a worker, as the panel's subagent row: its job, the pair it runs on, how long it has worked, and where it stands. */
  WORKER: "worker",
  /** A run of calls, as one line that opens on the rows it holds. */
  FOLD: "fold",
  /** The pictures or recordings a call showed, under its line. */
  MEDIA: "media",
  /** A page a call showed, as a card that opens it whole. */
  PAGE: "page",
  /** A pull request a call opened, as its card. */
  PULL_REQUEST: "pull-request",
  /** What GitHub said on the agent's pull request, as the panel's folding card: its head, opening on what it holds. */
  GITHUB: "github",
  /** A call carrying the agent's to-do list, as one line saying how far it has got that opens on the checklist. */
  TODOS: "todos",
  /** Where a turn was cut off and carried on by itself, as the panel's step: why, opening on what the agent was sent. */
  CARRY_ON: "carry-on",
  /** The quiet line a finished turn ends on: how long it worked and when it ended. */
  FOOT: "foot",
  /** The line the transcript ends on while its agent works. */
  WORKING: "working",
  /** The rule under a Manager chat thread's message that counts the replies after it. */
  RULE: "rule",
  /** A quiet notice kept between stretches of work: the conversation compacted, a new session, a move, a lost connection, a move of the goal, or a usage limit. */
  NOTICE: "notice",
  /** The line the transcript ends on once its turn was stopped or failed, and the press that goes on from it. */
  END: "end",
  /** The rule where a voice call into the agent began or ended, as the panel's call mark: "Call started" and when, or "Call ended" and how long it ran. */
  CALL_MARK: "call-mark",
  /** Where messages not read stand between those held, as the panel's "Earlier messages": read a page at a time as the reader scrolls to it. */
  GAP: "gap",
} as const;

/** Which notice a notice item draws: a quiet line led by its glyph, the card a lost connection stands in, the card a goal's verdict folds its reason in, or a usage limit's card. */
export const TRANSCRIPT_NOTICE = {
  LINE: "line",
  CONNECTION_LOST: "connection-lost",
  GOAL_CARD: "goal-card",
  USAGE_LIMIT: "usage-limit",
} as const;

/** What leads a notice's quiet line, as the panel's glyph for it does. */
export const NOTICE_MARK = {
  COMPACTED: "compacted",
  NEW_SESSION: "new-session",
  MOVED: "moved",
  GOAL: "goal",
  GOAL_MET: "goal-met",
  GOAL_PAUSED: "goal-paused",
  GOAL_RESUMED: "goal-resumed",
  /** A member resolved an ask of a Manager's thread without an answer. */
  RESOLVED: "resolved",
} as const;

export type NoticeMark = (typeof NOTICE_MARK)[keyof typeof NOTICE_MARK];

/** A notice as its item draws it. */
export type TranscriptNotice =
  | {
      readonly kind: typeof TRANSCRIPT_NOTICE.LINE;
      readonly mark: NoticeMark;
      readonly words: string;
    }
  | {
      readonly kind: typeof TRANSCRIPT_NOTICE.CONNECTION_LOST;
      readonly words: string;
      /** That the agent waits, or when it came back. */
      readonly caption: string;
      /** Whether the agent still waits for the connection, which the card says in the working tone. */
      readonly waiting: boolean;
    }
  | {
      readonly kind: typeof TRANSCRIPT_NOTICE.GOAL_CARD;
      readonly words: string;
      /** Why, as the checker or the harness said it, which folds under the head; none where it said nothing. */
      readonly reason: string | undefined;
      /** The turn it came on ("Turn 3"); none where the harness did not count it. */
      readonly turn: string | undefined;
      /** Whether the checker judged the goal can never hold, which leads it with the blocked glyph rather than the goal's. */
      readonly blocked: boolean;
      /** Whether its reason stands open under its head. */
      readonly open: boolean;
    }
  | {
      readonly kind: typeof TRANSCRIPT_NOTICE.USAGE_LIMIT;
      readonly title: string;
      /** What comes next: the payer the turn went on with, when it resumes, or that it waits on the reader; none on a worker's call, which goes on with no one, as the panel's title look says it. */
      readonly next: string | undefined;
      /** Whether it is a Codex pause still standing, which a reset credit on the agent's plan is offered on. */
      readonly pause: boolean;
    };

/** Which piece of a row an item draws: its line, or what stands with it. */
const TRANSCRIPT_PIECE = {
  LINE: "line",
  PAGE: "page",
  PULL_REQUEST: "pull-request",
  MEDIA: "media",
  FOOT: "foot",
  WORKING: "working",
  RULE: "rule",
  NOTICE: "notice",
  END: "end",
  CALL_START: "call-start",
  CALL_END: "call-end",
  GAP: "gap",
} as const;

type TranscriptPiece = (typeof TRANSCRIPT_PIECE)[keyof typeof TRANSCRIPT_PIECE];

/** Which rule a rule item draws: a thread's count of its replies, or New over the first message of a Manager's chat after the reader's mark. */
export const RULE_LOOK = {
  REPLIES: "replies",
  NEW: "new",
} as const;

export type RuleLook = (typeof RULE_LOOK)[keyof typeof RULE_LOOK];

/** Where an item stands among the list's: its turn's message, its row in that turn, the block within a group where it is one, and the piece of it drawn. */
export interface TranscriptPlace {
  readonly message: string;
  readonly row: string;
  readonly member: number | undefined;
  readonly piece: TranscriptPiece;
  /** Which work of a Manager's chat it stands in, opened under a message or below the working line the chat ends on (`managerChatView`); none for a row of the transcript's own. */
  readonly work?: ChatWorkPlace | undefined;
}

/** Which work of a Manager's chat a row stands in: a message's, under its bubble, or the turn under way's, below its working line. */
const CHAT_WORK_PLACE = {
  MESSAGE: "message",
  LIVE: "live",
} as const;

type ChatWorkPlace = (typeof CHAT_WORK_PLACE)[keyof typeof CHAT_WORK_PLACE];

/** Where a row stands in the card its step's calls stand in (`CallGroup`): opening it, inside it, closing it, or the card's one row. */
export const CALL_GROUP_PLACE = {
  FIRST: "first",
  MIDDLE: "middle",
  LAST: "last",
  ALONE: "alone",
} as const;

export type CallGroupPlace = (typeof CALL_GROUP_PLACE)[keyof typeof CALL_GROUP_PLACE];

/** A row's part in its step's card: where it stands in it, and the steps the card itself is held in, which the row stands in past. */
interface CallGroupMark {
  readonly place: CallGroupPlace;
  readonly depth: number;
}

/** Where a call stands, as its line's end mark says it. */
export const CALL_STANDING = {
  RUNNING: "running",
  FAILED: "failed",
  DONE: "done",
} as const;

export type CallStanding = (typeof CALL_STANDING)[keyof typeof CALL_STANDING];

interface CallBodyBlock {
  readonly title: string;
  readonly text: string;
}

/** How a call's shown media is drawn: a picture, a recording in the system's player, or a sound clip in its strip. */
export const SHOWN_MEDIA = {
  PICTURE: "picture",
  VIDEO: "video",
  AUDIO: "audio",
} as const;

type ShownMediaKind = (typeof SHOWN_MEDIA)[keyof typeof SHOWN_MEDIA];

/** How media kept under `mediaType` is drawn. */
function shownKindOf(mediaType: string): ShownMediaKind {
  if (isVideoType(mediaType)) return SHOWN_MEDIA.VIDEO;

  return isAudioType(mediaType) ? SHOWN_MEDIA.AUDIO : SHOWN_MEDIA.PICTURE;
}

/** One picture, recording, or sound clip a call showed, by the id the service kept it under. */
export interface ShownMedia {
  /** What its bytes are read by; none for a picture a set showed that was not kept, which stands as one still on its way, as the panel's set stands it. */
  readonly id: string | undefined;
  /** The words drawn under it; empty for none. */
  readonly caption: string;
  /** What it is heard as: its caption, or where it has none its name among the call's (`screenshot-1`), as the panel's viewer names it. */
  readonly label: string;
  readonly kind: ShownMediaKind;
}

/** One part of the line naming who sent a line: words before it and after it in the muted ink, such as "Suggested by" and who started an agent, where it has any; its words; and the address a press opens, where it has one. */
export interface OriginPart {
  readonly lead?: string | undefined;
  readonly words: string;
  readonly after?: string | undefined;
  readonly address: string | undefined;
}

/**
 * What an automation's agent's transcript opens on, as the panel's card
 * draws it: the automation's prompt alone, in place of the first line's
 * words, which carry the lines we add of the firing; who sent it, the
 * automation, then what its run was about and who asked for it; and a
 * webhook call's body, folded under it.
 */
export interface TranscriptOrigin {
  /** The automation's prompt alone; none until the run is read, when the first line's own words stand. */
  readonly prompt: string | undefined;
  readonly from: readonly OriginPart[];
  readonly body: string | undefined;
}

/** Who sent a message of a Manager's chat, as its row heads it, as a channel's row does: their name, and the face beside it, the Manager's or a person's by their account. */
export interface ChatSender {
  readonly name: string;
  /** Whether the Manager sent it, which its face stands beside; a person otherwise. */
  readonly manager: boolean;
  /** The person's account, which their picture is read by; none for the Manager or a person no account names. */
  readonly userId: string | undefined;
  /** Where a press on their face or name opens: the person's page; none for the Manager, whose chat this is, or a person no account names. */
  readonly address?: string | undefined;
}

/** A member's message on the Inbox thread of an ask a Manager's thread carries, laid among the thread's messages: the ask's item and the message, by id. */
export interface ChatInboxReply {
  readonly itemId: string;
  readonly messageId: string;
}

/** The thread a message of a Manager's chat stands in, as its channel row offers it: the message it hangs on, which Reply in thread opens, and its replies summed under it where anyone answered. */
export interface ChatThreadMark {
  /** The message the thread hangs on, by its id: the message itself, or for a reply also posted to the chat, its root. */
  readonly root: string;
  /** How many replies it holds; none where no one answered it. */
  readonly replies: number;
  /** One sender to each replier, the first to answer first, whose faces stand beside the count. */
  readonly repliers: readonly ChatSender[];
  /** How the replies are counted ("2 replies"), or Reply in thread where no one answered yet a reason stands; empty where neither does. */
  readonly words: string;
  /** Why the thread needs the reader, or where its asks stand, said after the count, as the panel's summary says it; none where it says nothing. */
  readonly reason?: ThreadReason | undefined;
  /** When the last reply came, as Slack's thread bar says it ("Last reply today at 5:05 PM"); none before anyone answered. */
  readonly last?: string | undefined;
}

/**
 * The head a line steered into the agent stands under, in place of the
 * words the agent was handed, as the panel heads it: who sent it, where
 * anyone but the reader did, what they did (`lead`, worded to follow their
 * name or to open the line), and the chip of what they did it on, which
 * opens a page (`address`) or an Inbox thread (`thread`), or says alone.
 */
export interface SaidHead {
  readonly lead: string;
  /** The chip's words; none where the head ends on its lead, as a wakeup whose wait was not kept. */
  readonly subject: string | undefined;
  /** Whether the chip is a wakeup's, which wears the alarm's glyph, as the panel's wakeup pill does. */
  readonly wakeup?: boolean | undefined;
  /** Where a press on the chip opens; none where it opens no page. */
  readonly address?: string | undefined;
  /** The Inbox thread a press on the chip opens, by its id. */
  readonly thread?: string | undefined;
}

/** What a transcript's opening card holds, as the panel's leads name it: an automation's prompt, the task's description the agent was handed, or the task a worker was. */
export const CARD_LEAD = {
  PROMPT: "prompt",
  DESCRIPTION: "description",
  WORKER: "worker",
} as const;

export type CardLead = (typeof CARD_LEAD)[keyof typeof CARD_LEAD];

/** The card a line stands folded in: what it holds, its title, and whether the reader opened it. */
export interface SaidCard {
  readonly lead: CardLead;
  readonly title: string;
  readonly open: boolean;
}

/** The head an agent's turn opens under on its own page, over its first row, as a flat message's writer heads its words: when it began, none where that is not known or for the agent's words picking up again after a line that reached the turn. */
export interface TurnHead {
  readonly stamp: string | undefined;
}

export type TranscriptItem = {
  readonly place: TranscriptPlace;
  readonly depth: number;
  /** Whether it is one of an agent's own rows on its page, which stand under the head its turn opens with, past its seat (`standsUnderWriter`); none for a line sent, a notice, or what the voice said on a call. */
  readonly underWriter?: boolean | undefined;
  /** On the first of an agent's rows that stand under its head, the head its turn opens under; none on every other row. */
  readonly opensTurn?: TurnHead | undefined;
  /** Its part in the card its step's calls stand in (`inCallGroups`); none for a row no card holds. */
  readonly group?: CallGroupMark | undefined;
} & (
  | {
      readonly kind: typeof TRANSCRIPT_ITEM.SAID;
      readonly words: string;
      /** The pictures the line carried that its words name none of, drawn over its words as the panel draws them; none where it carried none. */
      readonly pictures?: readonly SaidPicture[] | undefined;
      /** The pictures its words name by their markers ("[Picture 1]"), by name, each drawn where its marker stands as its chip; none where they name none. */
      readonly wordPictures?: ReadonlyMap<string, SaidPicture> | undefined;
      /** The files the line carried that are no picture, such as a PDF, drawn under its words as their chips; none where it carried none. */
      readonly files?: readonly SaidFile[] | undefined;
      /** The words as drawn where they differ from the words sent, which Copy and Edit take: each picture a person put in that no marker names marked at their start (`markedPictures`); none where they are the words sent. */
      readonly drawn?: string | undefined;
      /** What a Manager's message showed and kept, its pictures, recordings, and sound clips, drawn over its words as the panel's chat draws them; none for any other line. */
      readonly shown?: readonly ShownMedia[] | undefined;
      /** Who sent it, where the reader did not. */
      readonly sender: string | undefined;
      /** Where a press on the sender's name opens, as the panel's sender line opens it; none where it opens nothing. */
      readonly senderAddress?: string | undefined;
      /** Whether anyone but the reader sent it (another agent, a teammate, the app, an automation, GitHub), so it stands at the column's leading edge, as the panel stands a received line at its left; the reader's own alone stand trailing. */
      readonly received: boolean;
      /** Whether the Manager whose chat this is said it, or greeted with it, so it stands among the people's lines as their bubbles do. */
      readonly manager?: boolean | undefined;
      /** Whether it stands in a Manager's chat, where the reader's own bubble stands in copper and runs stand as Messages spaces them. */
      readonly chat?: boolean | undefined;
      /** In a Manager's chat, who sent it, which its row heads with their face, their name and its time where it opens their run, as a channel stands every message at its leading edge; none outside one. */
      readonly channel?: ChatSender | undefined;
      /** In a Manager's chat's channel, the thread it stands in, which Reply in thread opens, its replies summed under it; none in a thread's own page, or outside a chat. */
      readonly thread?: ChatThreadMark | undefined;
      /** In a Manager's thread's own page, the Inbox thread of one of its asks a member wrote it on, an answer or a reply sent there, laid among the chat's messages, whose answer and words the page draws as the classic thread does (`AgentTranscript`'s `inboxReply`); none for every other line. */
      readonly inbox?: ChatInboxReply | undefined;
      /** In a Manager's chat, whether its sender edited its words since it was sent, which a mark after them says; none outside one. */
      readonly edited?: boolean | undefined;
      /** In a Manager's chat, the reactions it was given, in the order its chips stand, where it may be given one: a message the chat's rows hold, in the channel or a thread; none for a line on its way, or outside a chat. */
      readonly reactions?: readonly ManagerChatReactionCount[] | undefined;
      /** Whether the finished turn's work it opens stands open under it, which its long press's Show work turns; none for a message that opens no turn's work. */
      readonly workShown?: boolean | undefined;
      /** Who sent an automation's prompt, or the agent whose suggestion a line was sent from, part by part; it stands over the sender. */
      readonly from?: readonly OriginPart[] | undefined;
      /** A webhook call's body, which rode in with an automation's prompt. */
      readonly body?: string | undefined;
      /** The card an automation's prompt or the description an agent was handed stands folded in, as the panel's Prompt and Description cards stand: titled by its first line, its words drawn only while open; none for every other line. */
      readonly card?: SaidCard | undefined;
      /** What a thread's, a comment's, a Slack message's, or a wakeup's line is headed by, its sender's name inside it; none for every other line. */
      readonly head?: SaidHead | undefined;
      /** The account that sent it, where the reader did not, which a run of lines is told apart by. */
      readonly by: string | undefined;
      /** When it was sent; none where the row kept no time. */
      readonly at: number | undefined;
      /** The day and time beside its sender's name, on the first line of a run that has a time; none on the lines that go on the run. */
      readonly stamp: string | undefined;
      /** Whether it follows a line of the same sender's run closely, so it stands tight under it and names no sender. */
      readonly joinsAbove: boolean;
      /** Whether a line of its run follows it closely, so it stands tight over it. */
      readonly joinsBelow: boolean;
    }
  | { readonly kind: typeof TRANSCRIPT_ITEM.WORDS; readonly words: string }
  | {
      readonly kind: typeof TRANSCRIPT_ITEM.THOUGHT;
      /** Its first line of words, which its closed line says after its word (`thoughtPreview`). */
      readonly preview: string;
      readonly open: boolean;
      /** Its words while it stands open: whole, or its two ends where its page carried it cut and its whole read failed; empty while it is closed or its whole read is under way. */
      readonly words: string;
      /** Where it stands open with words its page carried cut whose whole read has not settled: the part to read whole, its body saying so meanwhile. */
      readonly cut: AgentPartCut | undefined;
    }
  | {
      readonly kind: typeof TRANSCRIPT_ITEM.CALL;
      /** The call's id, which opens and closes it. */
      readonly callId: string;
      readonly callKind: CallKind;
      /** For a call of an integration's tool, the integration, whose mark leads its row in its kind's glyph's place. */
      readonly provider: IntegrationProvider | undefined;
      /** For a call on an app on the reader's Mac, the picture its app's icon was kept as, which leads its row in its kind's glyph's place once read; none where no call on its app kept one. */
      readonly appIcon: string | undefined;
      readonly line: CallLine;
      /** What the call made or is about, named after the line's verb as the panel's chip names it. */
      readonly chip: string | undefined;
      /** The id of the Inbox thread the call posted, withdrew, or read, which its chip opens, as the panel's thread chip does; none for a call about no one thread. */
      readonly thread: string | undefined;
      /** Whether the call is the newest of the transcript's that posted an ask on its thread (`newestAskPosts`) and that ask waits on the reader (`askingThreads`), which the chat draws answerable in the row's place, standing apart from its step's card. */
      readonly postsAsk: boolean;
      /** For a call about one coding agent, that agent's page, which its chip opens, as the panel's agent chip opens its tab; none for any other call, or where the workspace can't be named. */
      readonly agent: string | undefined;
      /** What the call sent another agent, a message's words or a start's prompt and its note, which its open body quotes in the place of its input and answer, as the panel's row folds them open (`SentCall`); none for any other call, or one that failed, whose body is where its error is read. */
      readonly sent: SentWords | undefined;
      /** Whether a press on the row opens the agent it names rather than folding its body open, as the panel's row about an agent opens its tab (`TranscriptOpeningCall`): a read, a stop, an unarchive, or a change answered, or a start that sent no words of its own. */
      readonly opensAgent: boolean;
      /** Where it ran, beside its line, where it ran somewhere the transcript does not say. */
      readonly runOn: string | undefined;
      readonly standing: CallStanding;
      /** Whether its line ends on the check: it ended well, its outcome known, rather than settled with no answer, as a call under way when the turn was stopped, or cut off by the plan's limit. */
      readonly checked: boolean;
      readonly open: boolean;
      /** Its body's blocks while it stands open: what it was given and what it answered, or the error it ended in. */
      readonly body: readonly CallBodyBlock[];
      /** Where it stands open with an answer its page carried cut whose whole read has not settled: the part to read whole. */
      readonly cut: AgentPartCut | undefined;
      /** What its body holds under its answer while it stands open, such as the window a computer call read, as the panel's body holds it; none while it is closed. */
      readonly answered: readonly ShownMedia[];
    }
  | {
      readonly kind: typeof TRANSCRIPT_ITEM.WORKER;
      /** The call that started the worker, which its page is read under and which opens and closes its row. */
      readonly callId: string;
      /** The job it was handed, as the panel's row names it: the few words the agent named it by, or its task's first line. */
      readonly job: string;
      /** The model and effort it runs on, as the panel's row says them ("Opus 5.5 High"); none where no pair is known. */
      readonly pair: string | undefined;
      /** The provider whose harness its model runs in, whose mark leads its row, as the panel's row wears it; none where its model is not known, when the worker's glyph stands in. */
      readonly harness: ModelProvider | undefined;
      /** Where it stands, read from its own session where the page says, since its call may settle the moment it is under way. */
      readonly standing: CallStanding;
      /** Whether its line ends on the check: it completed, rather than stopped, canceled, or cut off by the plan's limit. */
      readonly checked: boolean;
      /** When it began, which its row counts how long it has worked from while it runs; none where the page does not say. */
      readonly startedAt: number | undefined;
      /** Why its call failed, under its line; none where it did not, or where the error only repeats the job. */
      readonly failure: string | undefined;
      /** Whether it is a native harness's subagent, whose work no page keeps, so its row folds open on its task and answer rather than opening the worker. */
      readonly native: boolean;
      /** The task it was handed, whose first line the agent's preview names it by, as the panel's card says a delegation (`latestActivity`). */
      readonly task: string;
      readonly open: boolean;
      /** Its task and its answer while it stands open, for a row that opens no worker's page. */
      readonly body: readonly CallBodyBlock[];
    }
  | {
      readonly kind: typeof TRANSCRIPT_ITEM.FOLD;
      readonly summary: string;
      readonly open: boolean;
      readonly running: boolean;
    }
  | {
      readonly kind: typeof TRANSCRIPT_ITEM.MEDIA;
      readonly media: readonly ShownMedia[];
      /** Whether the finished turn's work its message opens stands open, which each picture's long press offers as Show work too, since a message of pictures alone may draw no row of its own to hold; none for a message that opens no turn's work. */
      readonly workShown?: boolean | undefined;
    }
  | {
      readonly kind: typeof TRANSCRIPT_ITEM.TODOS;
      /** The call's id, which opens and closes it. */
      readonly callId: string;
      /** How far the list has got, after the line's verb: "2 of 5 done" (`todosSummary`). */
      readonly summary: string;
      readonly standing: CallStanding;
      /** Whether its line ends on the check: it ended well, its outcome known, rather than settled with no answer. */
      readonly checked: boolean;
      readonly open: boolean;
      /** The list as it stood after the call, which its open row draws as the checklist. */
      readonly todos: AgentTodos["todos"];
      /** Whether it is the list the agent is at now, its newest while it may still write, whose item in progress wears the working mark. */
      readonly live: boolean;
      /** What its open body holds under the list: the error the call ended in, as a call's body says it; empty where it ended well, or while it is closed. */
      readonly body: readonly CallBodyBlock[];
    }
  | {
      readonly kind: typeof TRANSCRIPT_ITEM.FOOT;
      readonly words: string;
      /** The turn's words, which its row's Copy and Share take, as the panel's turn foot copies them (`messageWords`). */
      readonly copy: string;
      /** Whether it ends a line the voice said on a call, no turn of the agent's, which says when it was said and offers its words alone, as the panel's voice line does (`VoiceLineRow`). */
      readonly spoken?: boolean | undefined;
    }
  | {
      readonly kind: typeof TRANSCRIPT_ITEM.CALL_MARK;
      /** Which end of the call it marks, which its glyph says: where it began, or where it ended. */
      readonly end: typeof CALL_ITEM.START | typeof CALL_ITEM.END;
      /** The teammate whose call it was, named before the words; none for the reader's own. */
      readonly caller: { readonly name: string; readonly address: string | undefined } | undefined;
      /** "Call started" or "Call ended", or after a teammate's name, "started a call" or "ended a call". */
      readonly words: string;
      /** When it began, on a start ("Today, 3:42 PM"), or how long it ran, on an end ("4m 12s"); none where its rows say no time. */
      readonly detail: string | undefined;
      /** When it began on the wall clock, on a start, so the line after it stands under no time of its own; none on an end. */
      readonly at: number | undefined;
    }
  | {
      readonly kind: typeof TRANSCRIPT_ITEM.WORKING;
      readonly words: string;
      /** Whether the agent waits on the reader's answer rather than working, which the line says in the attention ink with no spinner. */
      readonly waiting?: boolean | undefined;
      /** Whether it is a Manager's chat's status line, which stands in its messages' column led by the Manager's face. */
      readonly chat?: boolean | undefined;
      /** Whether the turn under way's work stands open below it, the line a fold over it; none while it has done none, when the line folds nothing. */
      readonly workShown?: boolean | undefined;
    }
  | {
      readonly kind: typeof TRANSCRIPT_ITEM.END;
      /** What ended the turn, as the panel's end line says it: "Stopped", or "Failed: " and why. */
      readonly words: string;
      /** Whether the turn failed, which the line marks as a failure; a stop is quiet words alone. */
      readonly failed: boolean;
      /** The way on from the turn, after its words; none where the line offers none. */
      readonly press: EndPress | undefined;
    }
  | {
      readonly kind: typeof TRANSCRIPT_ITEM.RULE;
      /** How the thread's replies are counted ("2 replies"), or New over the first message after the reader's mark. */
      readonly words: string;
      /** Which rule it is: a thread's count of its replies, or New; a thread's where none is named. */
      readonly look?: RuleLook | undefined;
      /** Why the thread needs the reader, or where its asks stand, said after a thread's count; none where it says nothing. */
      readonly reason?: ThreadReason | undefined;
    }
  | {
      readonly kind: typeof TRANSCRIPT_ITEM.PAGE;
      readonly title: string;
      readonly page: string;
      readonly version: number;
    }
  | {
      readonly kind: typeof TRANSCRIPT_ITEM.GITHUB;
      /** The card as the panel draws it (`githubLineFold`). */
      readonly fold: GitHubLineFold;
      /** Whether it stands open on what it holds; never for a card that folds nothing. */
      readonly open: boolean;
      /** The line as words, as the panel's copy reads it (`githubLineWords`), which its long press copies. */
      readonly copy: string;
    }
  | {
      readonly kind: typeof TRANSCRIPT_ITEM.CARRY_ON;
      /** What cut the turn off and that it went on (`carryOnLineWords`). */
      readonly line: string;
      /** The words the agent was sent to carry on, drawn only while open. */
      readonly sent: string;
      readonly open: boolean;
    }
  | {
      readonly kind: typeof TRANSCRIPT_ITEM.PULL_REQUEST;
      readonly number: number;
      readonly title: string;
      /** Its own page on GitHub. */
      readonly url: string;
      /** Where its mark says it stands: queued where it is open and the merge queue holds it. */
      readonly state: PullRequestMarkState;
      /** The lines it adds and removes, where the task list holds it. */
      readonly additions: number | undefined;
      readonly deletions: number | undefined;
    }
  | { readonly kind: typeof TRANSCRIPT_ITEM.NOTICE; readonly notice: TranscriptNotice }
  | {
      readonly kind: typeof TRANSCRIPT_ITEM.GAP;
      /** Where the gap's next page is read below: a transcript's cursor, or the seq of a chat's oldest message held over it. */
      readonly before: GapCursor;
    }
);

/** Where a gap's next page is read below, which names its read: a transcript's cursor, or a chat message's seq. */
export type GapCursor = string | number;

/** A run of a transcript's messages not read, as the host holds it (`AppTranscriptGap`): newer than the message `below` names and older than those held over it, read below `before`. */
interface TranscriptGap {
  readonly before: string;
  readonly below: string;
}

/** A run of a Manager chat's messages not read, as the host holds it (`ManagerChatGap`): newer than the message of seq `below` and older than `above`, the oldest held over it, which its next page is read before. */
interface ChatGap {
  readonly above: number;
  readonly below: number;
}

/** Which folds the reader turned from how they stand on their own, by their turn and then their row, which calls they opened, by the call, and which thoughts they opened (`OpenedThoughts`). */
export interface TranscriptToggles {
  readonly folds: ReadonlyMap<string, ReadonlySet<string>>;
  readonly calls: ReadonlySet<string>;
  readonly thoughts: OpenedThoughts;
  /** Whether the reader opened the turn under way's work below a Manager's chat's working line, its fold. */
  readonly liveWork: boolean;
}

/**
 * The thoughts a reader opened: by the work of a Manager's chat they stand
 * in (none for a transcript's own), their turn, their row, and their place
 * in a group's rows (none for a thought on a row of its own). Note that the
 * work leads, because a chat's finished work and the turn under way's may
 * stand under one message, whose thoughts would otherwise open together.
 */
type OpenedThoughts = ReadonlyMap<
  ChatWorkPlace | undefined,
  ReadonlyMap<string, ReadonlyMap<string, ReadonlySet<number | undefined>>>
>;

/** Nothing turned. */
export const NO_TOGGLES: TranscriptToggles = {
  folds: new Map(),
  calls: new Set(),
  thoughts: new Map(),
  liveWork: false,
};

/** How a transcript is read for its list. */
interface TranscriptReading {
  /** Whether the agent may still write, so its newest turn moves. */
  readonly writing: boolean;
  /** The reader, whose own lines name no sender. */
  readonly readerId: string | undefined;
  readonly toggles: TranscriptToggles;
  /** What the times count from. */
  readonly now: number;
  /** The pull requests the agent opened as the task list holds them now, which a card opened by a call stands as. */
  readonly pullRequests: readonly AgentPullRequest[];
  /** How the whole read of a part its page carried cut stands, where it was asked; none where it was not yet. */
  readonly wholePart?: ((cut: AgentPartCut) => WholePartRead | undefined) | undefined;
  /** What the transcript opens on where an automation's run started the agent, drawn on its first line; none for any other agent, or while older pages are still unread. */
  readonly origin?: TranscriptOrigin | undefined;
  /** What the agent was handed as its first line, which stands in its Description card where it is the task's description; none for an agent no list holds, or while older pages are still unread. */
  readonly brief?: AgentBrief | undefined;
  /** Whether the transcript is a worker's (`workerLines`), whose first line is the task it was handed, which stands as the panel's Subagent task card; none for an agent's own. */
  readonly worker?: boolean | undefined;
  /** The address of a place of the agent's workspace, such as the agent a line was suggested by or a line's sender, which the line's head opens; none where the workspace can't be named, when the head names them alone. */
  readonly placeAddress?: ((place: LinkDestination) => string | undefined) | undefined;
  /** The calls the agent holds for the reader's answer, by id, whose fold stands open until the reader folds it, so their rows and their answers stay drawn rather than standing in a banner over the composer. */
  readonly waitingCalls?: ReadonlySet<string> | undefined;
  /** The Inbox threads, by id, whose open ask waits on the reader, whose fold stands open where a call in it posted that ask, so the ask the chat draws in its row's place stays drawn. */
  readonly askingThreads?: ReadonlySet<string> | undefined;
  /** Where each of the agent's workers stands as its own session reads, by the call that started it (`subagents`), which its row says over the call's own state; none from a page that says none, as a worker's own. */
  readonly workers?: ReadonlyMap<string, AgentSubagentStanding> | undefined;
  /** When each worker the newest turn still waits on began, by the call that started it (`delegations`), which its row counts from where its standing says nothing. */
  readonly delegations?: ReadonlyMap<string, number> | undefined;
  /** The voice calls standing on the agent (`calls`), each of which marks its start from the moment it opens, before anyone speaks, as the panel's does; none from a page that says none. */
  readonly calls?: readonly AgentStandingCall[] | undefined;
  /** A member's name by their account, which names a teammate whose call no line of theirs has named yet; none where the members are not read. */
  readonly memberName?: ((userId: string) => string | undefined) | undefined;
  /** The runs of messages not read between those held (`AppTranscript.gaps`), each drawn over the message held past it; none while those held run unbroken. */
  readonly gaps?: readonly TranscriptGap[] | undefined;
}

/** How a Manager's chat is read for its list: as a transcript is, and the greeting it opens on. */
interface ChatReading extends Omit<TranscriptReading, "origin" | "brief" | "worker" | "gaps"> {
  /** The runs of messages not read between those held (`AppManagerChat.gaps`), or a thread's replies not read (`AppManagerChatThread.gaps` and the replies under its newest pages), each drawn over the oldest message held past it, which opens a run of its own; none while those held run unbroken. */
  readonly chatGaps?: readonly ChatGap[] | undefined;
  /** The greeting a Manager's chat opens on, drawn as its first bubble (`managerGreeting`); none while older pages are still unread. */
  readonly greeting?: string | undefined;
  /** The replies of a thread drawn opening a run of their own while its screen stands, which keep their heads as replies land under them, as the panel's chat keeps its messages' (`messageRowsOf`); written as each is drawn opening one. */
  readonly heads?: Set<string> | undefined;
  /** The reader's messages on their way to the chat, oldest sent first, as the host draws them until their rows land (`AppManagerChat.sending`). */
  readonly sending?: readonly ManagerChatSending[] | undefined;
  /** The Manager's name, which heads its greeting, as its rows name it. */
  readonly managerName?: string | undefined;
  /** The reader's own name, which heads their messages on their way, as their rows will name them. */
  readonly readerName?: string | undefined;
  /** The instant New stands after, over the first message after it the reader did not send (`useManagerChatLooks`); none where New stands nowhere. */
  readonly newAfter?: number | undefined;
  /** Whether New may stand over the reader's own message too, as where they marked the chat unread from it. */
  readonly newOverOwn?: boolean | undefined;
  /** On a thread's own page, the reply New stands over by its id, as the page holds it while it stands in front (`@repo/features/new-line-model`); none where New stands nowhere. */
  readonly newLine?: string | undefined;
  /** Each thread's mark by its root's id, why it needs the reader or where its asks stand (`managerThreadReason`), which its summary and the rule over its replies say after their count; none for a thread that says nothing. */
  readonly threadReasons?: ReadonlyMap<string, ThreadReason> | undefined;
  /** The Inbox threads of the asks the chat's messages carry, as much of each as the read holds: on a thread's own page, whose members' messages it lays among its own (`chatThreadLines`), as a feed's card does; in the chat, whose answers each thread's summary counts and faces among its replies (`chatThreadReplies`), as the panel's does. */
  readonly asks?: readonly ChatThreadAsk<Pick<InboxItem, "id" | "key">>[] | undefined;
  /** The reader's Manager threads read, which freshens the summary a row past the chat's newest page carries, where the chat is read by its own messages (`freshSummaries`); none where it is not read. */
  readonly readerThreads?: ReaderThreadsReading | undefined;
}

/**
 * The reader's Manager threads read, as a chat's rows freshen their
 * threads' summaries from it: the Manager whose chat is drawn, whether the
 * read answered live this session, and its threads. Note that only a live
 * answer freshens a row, never what a launch kept, which may count fewer
 * than a row read since.
 */
interface ReaderThreadsReading {
  readonly agentId: string;
  readonly live: boolean;
  readonly threads: readonly (Pick<
    ManagerThreadView,
    "agentId" | "rootId" | "latestSeq" | "replyCount" | "lastActivityAt"
  > & {
    readonly replies: readonly { readonly id: string }[];
    readonly askedEarlier: readonly { readonly id: string }[];
  })[];
  /** The thread standing open beside the chat, as an iPad's inspector stands one, by its root, with the summary its own read answered live this session carries of its root (`ThreadFollowing.open`); none while none stands open. */
  readonly open?:
    | {
        readonly root: string;
        readonly summary: Pick<ManagerChatThreadSummary, "count" | "lastAt" | "asked">;
      }
    | undefined;
}

/** Where the transcript's to-do lists stand: the list as it stood after each of Claude Code's task calls, by the call (`taskTodos`), and the call whose list the agent is at, none once it can no longer write, as the panel's `todosPlace` reads them. */
interface TodosReading {
  readonly lists: ReadonlyMap<string, AgentTodos["todos"]>;
  readonly live: string | undefined;
}

/** What a chat's rows read their threads' summaries from: each thread's mark and fresher summary by its root's id, and the asks the chat's messages carry with their Inbox threads (`ChatReading`). */
interface ChatThreadsReading {
  readonly reasons: ReadonlyMap<string, ThreadReason>;
  readonly asks: readonly ChatThreadAsk<Pick<InboxItem, "key">>[];
  readonly summaries: ReadonlyMap<string, ManagerChatThreadSummary>;
}

/** What the items are read with: the page's reading, the apps the transcript's computer calls used, each named once, which a call's row wears the icon of (`computerAppsOf`), the conditions its goals stand under, which a verdict must name to be drawn as a goal's (`goalConditions`), and where its to-do lists stand. */
type ItemsReading = TranscriptReading & {
  readonly computerApps: ComputerApps;
  /** The newest call that posted an ask on each Inbox thread, by the call's id (`newestAskPosts`). */
  readonly askPosts: ReadonlySet<string>;
  readonly goals: ReadonlySet<string>;
  readonly todos: TodosReading;
};

/**
 * The newest call that posted an ask on each Inbox thread, by the call's
 * id, read over every part of `messages` rather than the rows drawn, since a
 * newer ask replaces the one before it on its thread, and a fold the reader
 * closed over the newer one's call must never hand its card to an older
 * call's row.
 */
function newestAskPosts(messages: readonly AgentTranscriptMessage[]): ReadonlySet<string> {
  const byThread = new Map<string, string>();

  for (const message of messages) {
    for (const part of agentParts(message)) {
      if (part.kind !== AGENT_PART.TOOL) continue;
      const thread = askPostThread(part);

      if (thread !== undefined) byThread.set(thread, part.callId);
    }
  }

  return new Set(byThread.values());
}

/** Whether a call is the newest that posted an ask on its thread, and that ask still waits on the reader, so its row stands as the ask's own card. */
function askedOfReader(
  part: Extract<AgentPart, { kind: typeof AGENT_PART.TOOL }>,
  view: ToolCallView,
  reading: ItemsReading,
): boolean {
  const thread = view.kind === CALL_KIND.INBOX_POST ? askPostThread(part) : undefined;

  return (
    thread !== undefined &&
    reading.askPosts.has(part.callId) &&
    reading.askingThreads?.has(thread) === true
  );
}

/** The page's reading with what the transcript's items are read with besides. */
function itemsReading(
  reading: Omit<TranscriptReading, "origin">,
  messages: readonly AgentTranscriptMessage[],
): ItemsReading {
  const lists = taskTodos(messages);
  const live = reading.writing ? newestTodos(messages, lists)?.callId : undefined;

  return {
    ...reading,
    computerApps: computerAppsOf(messages),
    askPosts: newestAskPosts(messages),
    goals: goalConditions(messages),
    todos: { lists, live },
  };
}

/** What an automation is called where it can't be named: by the panel's words (`namedAutomationActor`). */
const ORIGIN_WORDS = {
  AUTOMATION: "Automation",
  DELETED: "(deleted)",
  RUN_BY: "Run by",
  ISSUE: "issue",
} as const;

/** How long after one line the same sender's next still joins its run: five minutes, as a thread's runs reach. */
const RUN_REACH_MS = 5 * 60 * 1000;

/** How many lines of a call's block its card draws, as the panel's card cuts one. */
const BLOCK_LINES = 40;

/** What the block a failed call's body ends with is headed. */
const ERROR_TITLE = "Error";

/** A block's words cut to the lines its card draws. */
function cutLines(text: string): string {
  const lines = text.trimEnd().split("\n");

  return lines.length <= BLOCK_LINES ? lines.join("\n") : lines.slice(0, BLOCK_LINES).join("\n");
}

/** Whether a reader turned a fold from how it stands on its own. */
function foldTurned(toggles: TranscriptToggles, place: TranscriptPlace): boolean {
  return toggles.folds.get(place.message)?.has(place.row) === true;
}

/** Whether a reader opened a thought, which stands closed on its own. */
function thoughtOpened(toggles: TranscriptToggles, place: TranscriptPlace): boolean {
  const { work, message, row, member } = place;

  return toggles.thoughts.get(work)?.get(message)?.get(row)?.has(member) === true;
}

/** An item's place with another piece of its row. */
function pieceOf(place: TranscriptPlace, piece: TranscriptPiece): TranscriptPlace {
  return { ...place, piece };
}

/**
 * A call's body as its cards draw it: a command and what it printed as one
 * terminal, or what it was given and what it answered; then the error it
 * ended in. What it answered is cut to the lines a card draws unless it is
 * `whole`, as an answer its page carried cut is drawn once read whole, and
 * its two ends where that read failed.
 */
function callBody(
  input: ToolBlock,
  output: ToolBlock | undefined,
  errorText: string | undefined,
  whole = false,
): readonly CallBodyBlock[] {
  const answered = whole ? (text: string) => text.trimEnd() : cutLines;
  const error = errorText === undefined ? [] : [{ title: ERROR_TITLE, text: errorText }];

  if (input.kind === TOOL_BLOCK.COMMAND) {
    const printed = output === undefined ? "" : readableBlock(output).text.trimEnd();
    const prompt = `${COMMAND_PROMPT}${input.text}`;

    return [
      {
        title: BLOCK_TITLE.TERMINAL,
        text: answered(printed === "" ? prompt : `${prompt}\n${printed}`),
      },
      ...error,
    ];
  }

  const given = readableBlock(input).text;
  const shown = output === undefined ? undefined : shownOutput(output);

  const answer =
    errorText !== undefined || shown === undefined
      ? []
      : [
          {
            title: BLOCK_TITLE.OUTPUT,
            text: shown.text.trim() === "" ? NO_OUTPUT : answered(shown.text),
          },
        ];

  return [
    ...(given === "" ? [] : [{ title: BLOCK_TITLE.INPUT, text: cutLines(given) }]),
    ...answer,
    ...error,
  ];
}

/** Where a call stands by its state, a call the service answered without doing it (`refused`) standing as failed. */
function standingOf(state: ToolState, refused: boolean): CallStanding {
  if (state === TOOL_STATE.OUTPUT_ERROR || refused) return CALL_STANDING.FAILED;

  return state === TOOL_STATE.OUTPUT_AVAILABLE ? CALL_STANDING.DONE : CALL_STANDING.RUNNING;
}

/** Whether a call's answer is the envelope the writer settles a call nothing answered with, such as one under way when the turn was stopped: dispatched, its effect unknown, so it never reads as having ended well. */
function unknownOutcome(output: WireValue | undefined): boolean {
  return isRecord(output) && output.status === UNKNOWN_ACTION_STATUS;
}

/** Whether a call is a set of pictures shown, which draws as its pictures. */
function showedPictures(part: Extract<AgentPart, { kind: typeof AGENT_PART.TOOL }>): boolean {
  return (
    isShowMediaTool(part.tool) &&
    part.state === TOOL_STATE.OUTPUT_AVAILABLE &&
    isRecord(part.output) &&
    part.output.status === "accepted"
  );
}

type ItemBase = Pick<TranscriptItem, "place" | "depth">;

/** What the line under a suggestion's card says of who started the agent from it, after the suggesting agent, as the panel's says it. */
const STARTED_BY = {
  YOU: ", started by you",
  MEMBER: (name: string) => `, started by ${name}`,
} as const;

/**
 * Who a line sent from a suggestion came from, as the panel heads it: Suggested
 * by the agent whose reply held it, opening that agent; and, on the first
 * line of an agent started from it, who started it, the reader where it is
 * their own, in the sender's place. None for any other line. Note that the
 * line's own metadata says so, as on the panel, so no experiment gates it:
 * only a send from a suggestion writes one.
 */
function suggestionFrom(
  line: AgentTranscriptMessage,
  reading: TranscriptReading,
  sender: string | undefined,
): readonly OriginPart[] | undefined {
  const suggestedBy = suggestedByOf(line);

  if (suggestedBy === undefined) return undefined;

  const by = {
    lead: SUGGESTION_LEAD,
    words: suggestedBy.name,
    address: reading.placeAddress?.({
      kind: LINK_DESTINATION.AGENT,
      agentId: suggestedBy.agent_id,
    }),
  };

  if (suggestionStartOf(line) === undefined) return [by];

  return [{ ...by, after: sender === undefined ? STARTED_BY.YOU : STARTED_BY.MEMBER(sender) }];
}

/**
 * Where a press on a line's sender opens, as the panel's sender line opens
 * it (`lineSender`, `useActorDoor`): another agent its page, an
 * automation its page, a member their page, and a GitHub account its own
 * page on GitHub; none for the app, someone no account names, a member who
 * left that the line names by no id, or a place whose workspace can't be
 * named.
 */
function senderAddressOf(sentBy: AgentSender, reading: TranscriptReading): string | undefined {
  const address = reading.placeAddress;

  if (sentBy.agent === true) {
    return sentBy.agentId === undefined
      ? undefined
      : address?.({ kind: LINK_DESTINATION.AGENT, agentId: sentBy.agentId });
  }

  switch (sentBy.kind) {
    case AGENT_SENDER.AUTOMATION:
      return sentBy.automationId === undefined
        ? undefined
        : address?.({ kind: LINK_DESTINATION.AUTOMATION, automationId: sentBy.automationId });
    case AGENT_SENDER.GITHUB:
      return githubAccountPage(sentBy.name, isBotLogin(sentBy.name));
    case AGENT_SENDER.MEMBER:
    case undefined:
      return sentBy.userId === undefined
        ? undefined
        : address?.({ kind: LINK_DESTINATION.PERSON, userId: sentBy.userId });
    default:
      return undefined;
  }
}

/** The media types a sent line's file is drawn as a picture for: a picture's, and a still GIF, as a message box sends an animated one's first frame. */
const PICTURE_TYPES: ReadonlySet<string> = new Set([
  ...Object.values(PICTURE_TYPE),
  AGENT_ATTACHMENT_TYPE.GIF,
]);

/** A picture a sent line carried: its place on the line, its name, and its bytes where the line kept them, or the picture it was kept as, read by its id. */
export interface SaidPicture {
  readonly key: string;
  readonly name: string;
  readonly url: string | undefined;
  readonly pictureId: string | undefined;
}

/** The pictures a sent line carried, in order, as the panel lists a line's files (`messageFileChips`); a file that is no picture, such as a PDF, stands as its chip (`saidFiles`). */
function saidPictures(chips: readonly MessageFileChip[]): readonly SaidPicture[] {
  return chips.flatMap((file, index): SaidPicture[] =>
    PICTURE_TYPES.has(file.mediaType)
      ? [
          {
            key: String(index),
            name: file.name,
            // Note that a picture kept apart is read by its id, so the empty `data:` address its line keeps in the bytes' place never stands in for it.
            url: file.pictureId === undefined && file.url !== "" ? file.url : undefined,
            pictureId: file.pictureId,
          },
        ]
      : [],
  );
}

/** A sent line's pictures as its words place them: those its words name, by name, drawn where each marker stands, and the rest, drawn over the words. */
export interface PlacedPictures<Placed = SaidPicture> {
  readonly pictures: readonly Placed[];
  readonly wordPictures: ReadonlyMap<string, Placed> | undefined;
}

/**
 * A sent line's pictures placed by its words, as the panel places a
 * message's files (`useWordFiles`): each picture a marker outside code
 * names drawn where the marker stands, the first picture of its name alone,
 * so a later one of that name stays over the words with every picture the
 * words name none of, such as a line's sent before markers.
 */
function placedPictures<Placed extends { readonly name: string }>(
  words: string,
  all: readonly Placed[],
  person: boolean,
): PlacedPictures<Placed> {
  // Note that a picture a person's file's marker names by its own name, "[File: sketch.png]", draws as its chip there too, as the panel draws it, while an agent's stays over its words.
  const named = new Set(
    fileMarkers(words).flatMap((marker) =>
      person || isPictureName(marker.name) ? [marker.name] : [],
    ),
  );

  const wordPictures = new Map<string, Placed>();

  const pictures = all.filter((picture) => {
    if (!named.has(picture.name) || wordPictures.has(picture.name)) return true;
    wordPictures.set(picture.name, picture);

    return false;
  });

  return { pictures, wordPictures: wordPictures.size === 0 ? undefined : wordPictures };
}

/** A file a sent line carried that is no picture, such as a PDF or a text file: its place on the line, its name and type, its bytes where the line kept them, and its size in words. */
export interface SaidFile {
  readonly key: string;
  readonly name: string;
  readonly mediaType: string;
  /** The file's bytes in base64; none where the line kept none, which leaves the chip its name alone. */
  readonly base64: string | undefined;
  readonly size: string | undefined;
}

/** A text file's words, or none where its bytes are no base64 the system reads. */
function saidWords(base64: string): string | undefined {
  try {
    return attachmentText(base64);
  } catch {
    return undefined;
  }
}

/** What a sent file's chip says of its size, as the panel's: a text file's count of lines, any other file's bytes. Note that a damaged text file says its bytes, as the panel's chip does, so the row still draws. */
function saidSize(file: FileChip, base64: string): string {
  const words = attachmentView(file) === ATTACHMENT_VIEW.TEXT ? saidWords(base64) : undefined;

  return words === undefined ? sizeLabel(base64) : linesLabel(words);
}

/** The files a sent line carried that are no picture, in order, as the panel lists a line's files (`messageFileChips`). */
function saidFiles(chips: readonly MessageFileChip[]): readonly SaidFile[] {
  return chips.flatMap((file, index): SaidFile[] => {
    if (PICTURE_TYPES.has(file.mediaType)) return [];
    const base64 = chipBase64(file);
    const kept = base64 === "" ? undefined : base64;

    return [
      {
        key: String(index),
        name: file.name,
        mediaType: file.mediaType,
        base64: kept,
        size: kept === undefined ? undefined : saidSize(file, kept),
      },
    ];
  });
}

/** How a person's files are read and renamed as pictures, as their line marks each in its words (`markedPictures`). */
const PERSON_FILES: MarkedPicturesOf<MessageFileChip> = {
  nameOf: (file) => file.name,
  isPicture: (file) => PICTURE_TYPES.has(file.mediaType),
  renamed: (file, name) => ({ ...file, name }),
};

/**
 * A person's line's words and files as it draws them: each picture they put
 * in marked in their words as a picture, so it stands there as its chip
 * whether they named it or not, one they never named at the start of the
 * words, as the panel draws a person's (`markedPictures`); and their other
 * files as their chips.
 */
function personSaid(
  words: string,
  chips: readonly MessageFileChip[],
): PlacedPictures & { readonly drawn: string | undefined; readonly files: readonly SaidFile[] } {
  const marked = markedPictures(words, chips, PERSON_FILES);

  return {
    drawn: marked.words === words ? undefined : marked.words,
    ...placedPictures(marked.words, saidPictures(marked.files), true),
    files: saidFiles(marked.files),
  };
}

/** What a thread line's chip names where its words name no item, as a line kept in an older shape. */
const THREAD_CHIP_WORDS = "thread";

/** A head's lead for a line another sent, after their name, or for the reader's own, opening it. */
function leadOf(lead: LineLead, sender: string | undefined): string {
  return sender === undefined ? lead.OWN : lead.AFTER_NAME;
}

/** What a sent line is drawn as, as the panel draws it (`MessageRow`): the member's own words alone, and the head they stand under, never the instructions the agent was handed. */
interface SaidReading {
  readonly words: string;
  readonly head: SaidHead | undefined;
}

/**
 * A line's words and head as the panel reads them: a comment's quote over
 * its member's words, under the description or page it is on; a Slack
 * message's member's words, under Slack's chip; a thread's words without
 * the header that names the item to the agent, under what the member did
 * and the thread's chip; a wakeup's prompt under the wakeup it set, by how
 * long it waited (`before`, the turn that set it); and any other line's
 * words as they are.
 */
function saidReadingOf(
  line: AgentTranscriptMessage,
  words: string,
  sender: string | undefined,
  reading: TranscriptReading,
  before: AgentTranscriptMessage | undefined,
): SaidReading {
  const comment = commentLineOf(line);

  if (comment !== undefined) {
    const taskId = comment.task_id;
    const pageId = comment.page_id;

    const address =
      taskId === undefined
        ? undefined
        : reading.placeAddress?.(
            pageId === undefined
              ? { kind: LINK_DESTINATION.TASK, taskId }
              : { kind: LINK_DESTINATION.PAGE, taskId, pageId },
          );

    return {
      words: commentLineWords(comment),
      head: {
        lead: leadOf(COMMENT_LINE_LEAD, sender),
        subject: commentLineSubject(comment),
        address,
      },
    };
  }

  const slack = slackLineOf(line);

  if (slack !== undefined) {
    return {
      words: slack.words,
      head: {
        lead: leadOf(SLACK_LINE_LEAD, sender),
        subject: SLACK_LINE_SUBJECT,
        address: slack.url,
      },
    };
  }

  const thread = threadLineOf(line);

  if (thread !== undefined) {
    return {
      words: threadLineWords(words, thread.event),
      head: {
        lead: leadOf(THREAD_LINE_DID[thread.event], sender),
        subject: threadLineTitle(words, thread.event) ?? THREAD_CHIP_WORDS,
        thread: thread.item_id,
      },
    };
  }

  if (!isWakeupLine(line)) return { words, head: undefined };
  const delay = wakeupDelayOf(before);

  return {
    words,
    head: {
      lead: WAKEUP_LINE_LEAD,
      subject: delay === undefined ? undefined : wakeupLineSubject(delay),
      wakeup: true,
    },
  };
}

/** Where a turn was cut off and carried on by itself, as the panel's step: why, opening on the words the agent was sent, closed as it lands. */
function carryOnItem(
  line: AgentTranscriptMessage,
  base: ItemBase,
  reading: TranscriptReading,
): TranscriptItem | undefined {
  const carryOn = carryOnLineOf(line);

  if (carryOn === undefined) return undefined;

  return {
    ...base,
    kind: TRANSCRIPT_ITEM.CARRY_ON,
    line: carryOnLineWords(carryOn.reason),
    sent: messageWords(line),
    open: foldTurned(reading.toggles, base.place),
  };
}

/** A line someone sent, as its item: one sent from a suggestion headed by who suggested it, its words without the lead that names that agent to the agent reading them; a thread's, a comment's, a Slack message's, or a wakeup's under its head, as the panel heads it; one GitHub sent as the panel's folding card; a carry-on as the panel's step. */
function saidItem(
  line: AgentTranscriptMessage,
  base: ItemBase,
  reading: TranscriptReading,
  before?: AgentTranscriptMessage,
): TranscriptItem {
  const carryOn = carryOnItem(line, base, reading);

  if (carryOn !== undefined) return carryOn;
  const github = githubLineOf(line);

  // Note that what GitHub said is drawn as the panel's card, closed as it lands since its head says what happened, never as the prompt the agent read.
  if (github !== undefined) {
    const fold = githubLineFold(github, messageWords(line));

    return {
      ...base,
      kind: TRANSCRIPT_ITEM.GITHUB,
      fold,
      open: fold.folds && foldTurned(reading.toggles, base.place),
      copy: githubLineWords(github, messageWords(line)),
    };
  }

  // Note that a line is the reader's own only by a user id that matches theirs, so an app's line, which has none, keeps its name while the reader is unknown.
  const own =
    line.sentBy === undefined ||
    (line.sentBy.userId !== undefined && line.sentBy.userId === reading.readerId);

  const sender = own ? undefined : line.sentBy?.name;

  const from = suggestionFrom(line, reading, sender);
  const said = messageWords(line);
  // Note that another agent's message reads as a person reads it, without the head and the reply line that are the model's alone, as the panel draws it (`agentMessageWords`).
  const words = agentMessageOf(line) === undefined ? said : (agentMessageWords(said) ?? said);
  // Note that a started agent's first line names who started it in its head, so its sender stands nowhere else.
  const started = from !== undefined && suggestionStartOf(line) !== undefined;
  const steered = saidReadingOf(line, words, sender, reading, before);

  const shown = from === undefined ? steered.words : suggestionWords(words);
  const chips = messageFileChips(line);

  // Note that another agent's pictures stand over its words, as an agent's do, and a person's as their chips (`personSaid`).
  const drawn =
    agentMessageOf(line) === undefined
      ? personSaid(shown, chips)
      : { ...placedPictures(shown, saidPictures(chips), false), files: saidFiles(chips) };

  return {
    ...base,
    kind: TRANSCRIPT_ITEM.SAID,
    words: shown,
    ...drawn,
    sender: started ? undefined : sender,
    senderAddress:
      started || own || line.sentBy === undefined
        ? undefined
        : senderAddressOf(line.sentBy, reading),
    received: !own,
    from,
    head: steered.head,
    by: sender === undefined ? undefined : line.sentBy?.userId,
    at: line.sentAt,
    stamp: undefined,
    joinsAbove: false,
    joinsBelow: false,
  };
}

/** An automation's prompt as its agent's first line, in place of the line's own words and sender, with the pictures and files the line carried, folded in its card until the reader opens it. */
function originItem(
  line: AgentTranscriptMessage,
  base: ItemBase,
  origin: TranscriptOrigin,
  toggles: TranscriptToggles,
): TranscriptItem {
  const words = origin.prompt ?? messageWords(line);

  return {
    ...base,
    kind: TRANSCRIPT_ITEM.SAID,
    words,
    ...placedPictures(words, saidPictures(messageFileChips(line)), false),
    files: saidFiles(messageFileChips(line)),
    sender: undefined,
    // Note that an automation's prompt is the automation's, so it stands at the leading edge under the run's card, as the panel stands its received lines.
    received: true,
    by: undefined,
    at: line.sentAt,
    stamp: undefined,
    joinsAbove: false,
    joinsBelow: false,
    from: origin.from,
    body: origin.body,
    // Note that the prompt stands closed under its first line, as the panel's Prompt card does, since it is there to be read rather than in the way of the agent's own words, and a prompt runs long.
    card: {
      lead: CARD_LEAD.PROMPT,
      title: cardTitle(words),
      open: foldTurned(toggles, base.place),
    },
  };
}

/**
 * The description an agent was handed, or the task a worker was, as its
 * first line, as the panel's Description and Subagent task cards stand it:
 * the line as sent, under whoever sent it, folded in its card under its
 * first line until the reader opens it. A line GitHub sent keeps its own
 * card.
 */
function briefItem(
  line: AgentTranscriptMessage,
  base: ItemBase,
  reading: TranscriptReading,
  lead: CardLead,
): TranscriptItem {
  const item = saidItem(line, base, reading);

  if (item.kind !== TRANSCRIPT_ITEM.SAID) return item;

  return {
    ...item,
    card: {
      lead,
      title: cardTitle(item.words),
      open: foldTurned(reading.toggles, base.place),
    },
  };
}

/**
 * What an automation's agent's transcript opens on, from the run that
 * started it (`AGENTS_ORIGIN_FOLLOW`), as the panel's `AutomationSender`
 * names it: the automation, opening `automationAddress` where it still
 * stands, "Name (deleted)" once it's gone, and "Automation" where no name
 * was kept; then the issue or pull request its GitHub event named, or the
 * issue its integration's event was about, each opening its address; and
 * who asked for a run now. None of the run is known while it's unread.
 */
export function transcriptOriginOf(input: {
  readonly automationId: string | undefined;
  readonly automationName: string | undefined;
  readonly automationAddress: string | undefined;
  readonly run: AgentOrigin | undefined;
}): TranscriptOrigin {
  const { automationId, automationName, run } = input;

  const automation =
    automationId === undefined && automationName !== undefined
      ? `${automationName} ${ORIGIN_WORDS.DELETED}`
      : (automationName ?? ORIGIN_WORDS.AUTOMATION);

  const subject = run?.subject;
  const issue = run?.issue;

  const from: readonly (OriginPart | undefined)[] = [
    {
      words: automation,
      address: automationId === undefined ? undefined : input.automationAddress,
    },
    subject === undefined
      ? undefined
      : {
          words:
            subject.title === undefined
              ? `#${subject.number}`
              : `#${subject.number} ${subject.title}`,
          address: subject.url,
        },
    issue === undefined
      ? undefined
      : {
          words: issue.title ?? `${INTEGRATION_NAME[issue.provider]} ${ORIGIN_WORDS.ISSUE}`,
          address: issue.url,
        },
    run?.runBy === undefined
      ? undefined
      : { words: `${ORIGIN_WORDS.RUN_BY} ${run.runBy.name}`, address: undefined },
  ];

  return {
    prompt: run?.prompt,
    from: from.filter((part) => part !== undefined),
    body: run?.body,
  };
}

/** A line's place in the list: its own row, in the turn it stands in. */
function linePlace(message: string, row: string): TranscriptPlace {
  return { message, row, member: undefined, piece: TRANSCRIPT_PIECE.LINE };
}

/** The Inbox thread a call names by the id its answer gave it, which its chip opens; none for any other call, a refused one, or one still running. */
function calledThread(
  part: Extract<AgentPart, { kind: typeof AGENT_PART.TOOL }>,
): string | undefined {
  const target = toolTarget(part);

  return target?.kind === TOOL_TARGET.INBOX ? target.item : undefined;
}

/** The Inbox thread a call posted an ask on, by its id; none for any other call, a post that asked nothing among them. */
function askPostThread(
  part: Extract<AgentPart, { kind: typeof AGENT_PART.TOOL }>,
): string | undefined {
  return isRecord(part.input) && isRecord(part.input.ask) ? calledThread(part) : undefined;
}

/**
 * How a call's line names what it did, as the panel's row does: a call that
 * made something by that thing's chip after its verb; a read or a write by
 * its first file's chip and how many more it named; a page read by its
 * site's chip; and any other by its verb and subject.
 */
function callNaming(
  view: ToolCallView,
): Pick<Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.CALL }>, "line" | "chip"> {
  if (isMadeCallKind(view.kind)) {
    return { line: madeCallLine(view.kind), chip: view.subject === "" ? undefined : view.subject };
  }

  const file = calledFile(view.kind, view.files);

  const site =
    view.kind === CALL_KIND.WEB_PAGE && view.page !== undefined ? siteName(view.page) : undefined;

  const chip = file === undefined ? site : fileName(file);

  if (chip === undefined) {
    return { line: callLine(view.kind, view.subject, view.description), chip: undefined };
  }

  return { line: { ...callLine(view.kind, moreFiles(view.files), undefined), code: false }, chip };
}

/** What the chip of a call that sent another agent words names it where neither the call nor its answer names it yet, as a start before it answers, as the panel's chip names it (`UNNAMED_AGENT`). */
const UNNAMED_AGENT = "Agent";

/**
 * How a call about one coding agent names it, as the panel's row does: its
 * verb, the agent's chip, which opens the agent's page, and the words it
 * sent as the line's preview; for a message or a start, the words it sent,
 * which its open body quotes; and whether the row's own press opens the
 * agent, as the panel's row about an agent does where it sent no words.
 * None for any other call, or one about an agent neither it nor its answer
 * names, whose line says its own words. Note that an agent on another task
 * opens here too, where the panel's row folds it open, because the app
 * opens any agent of the workspace on its own page, while the panel's
 * column draws only its task's own; and that an archive opens nothing, as
 * the panel's does, since its agent left the lists it would open in.
 */
function agentNaming(
  part: Extract<AgentPart, { kind: typeof AGENT_PART.TOOL }>,
  view: ToolCallView,
  standing: CallStanding,
  reading: ItemsReading,
):
  | Pick<
      Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.CALL }>,
      "line" | "chip" | "agent" | "sent" | "opensAgent"
    >
  | undefined {
  if (!isAgentCallKind(view.kind)) return undefined;
  const called = calledAgent(part);
  // Note that a call that failed or was refused quotes nothing it sent, because its body is where its error or refusal is read, as the panel's row folds its input and answer open.
  const failed = standing === CALL_STANDING.FAILED || callRefused(part.output);
  const sent = failed ? undefined : sentWords(part.tool, part.input);
  const name = called?.title ?? (sent === undefined ? undefined : UNNAMED_AGENT);

  if (name === undefined) return undefined;

  const agent =
    called?.id === undefined
      ? undefined
      : reading.placeAddress?.({ kind: LINK_DESTINATION.AGENT, agentId: called.id });

  return {
    // Note that the line previews what it sent by its first line alone, as the panel's line cuts it, so VoiceOver hears the words whole once, from the open body.
    line: agentCallLine(view.kind, view.subject.trim().split("\n")[0]),
    chip: name,
    agent,
    sent,
    opensAgent:
      agent !== undefined &&
      sent === undefined &&
      standing === CALL_STANDING.DONE &&
      !failed &&
      view.kind !== CALL_KIND.ARCHIVE_AGENT,
  };
}

/**
 * The pull request a call opened, as its card stands: as the task list holds
 * it now where it holds it, and otherwise as the call opened it, a draft or
 * open, with no line counts; none for a call that opened none.
 */
function openedPullRequest(
  part: Extract<AgentPart, { kind: typeof AGENT_PART.TOOL }>,
  base: ItemBase,
  pullRequests: readonly AgentPullRequest[],
): readonly TranscriptItem[] {
  const { input, output } = part;

  if (part.tool !== AGENT_TOOL.OPEN_PULL_REQUEST || !isRecord(output)) return [];
  const { number, url } = output;

  if (!isWireNumber(number) || !isWireString(url)) return [];
  const place = pieceOf(base.place, TRANSCRIPT_PIECE.PULL_REQUEST);
  const held = pullRequests.find((each) => each.number === number && each.url === url);

  if (held !== undefined) {
    const { title, additions, deletions } = held;
    const state = pullRequestMarkState(held);
    const kind = TRANSCRIPT_ITEM.PULL_REQUEST;

    return [{ ...base, place, kind, number, title, url, state, additions, deletions }];
  }

  const title = isRecord(input) && isWireString(input.title) ? input.title : "";
  const draft = isRecord(input) && input.draft === true;

  return [
    {
      ...base,
      place,
      kind: TRANSCRIPT_ITEM.PULL_REQUEST,
      number,
      title,
      url,
      state: draft ? PULL_REQUEST_STATE.DRAFT : PULL_REQUEST_STATE.OPEN,
      additions: undefined,
      deletions: undefined,
    },
  ];
}

/**
 * An open call's answer its page carried cut, as its body draws it: the call
 * read whole once its read lands and answers the same call; until then the
 * words saying it is read, and its two ends where the read failed or
 * answered some other part.
 */
function wholeRead(
  part: Extract<AgentPart, { kind: typeof AGENT_PART.TOOL }>,
  cut: AgentPartCut,
  reading: TranscriptReading,
):
  | {
      readonly whole: Extract<AgentPart, { kind: typeof AGENT_PART.TOOL }>;
      readonly output?: never;
      readonly reading?: never;
    }
  | { readonly whole?: never; readonly output: ToolBlock; readonly reading: boolean } {
  const read = reading.wholePart?.(cut);
  const whole = read?.state === WHOLE_PART.WHOLE ? wholeCallOf(read.part, part.callId) : undefined;

  if (whole !== undefined) return { whole };
  const failed = read?.state === WHOLE_PART.FAILED || read?.state === WHOLE_PART.WHOLE;

  return {
    output: { kind: TOOL_BLOCK.TEXT, text: failed ? cutPartText(cut) : CUT_PART_WORDS.OUTPUT },
    reading: !failed,
  };
}

/**
 * A call carrying the agent's to-do list, a write of the whole list or a call
 * on Claude Code's task list, as the panel's `TodosRow` draws it: the list as
 * it stood after the call (`todosOfPart`), folded until pressed; none where
 * no list reads from it, which stands as a call's row.
 */
function todosItems(
  part: Extract<AgentPart, { kind: typeof AGENT_PART.TOOL }>,
  base: ItemBase,
  reading: ItemsReading,
): readonly TranscriptItem[] {
  const todos = todosOfPart(part, reading.todos.lists);

  if (todos === undefined) return [];
  const open = reading.toggles.calls.has(part.callId);

  return [
    {
      ...base,
      kind: TRANSCRIPT_ITEM.TODOS,
      callId: part.callId,
      summary: todosSummary(todos),
      standing: standingOf(part.state, false),
      checked: part.state === TOOL_STATE.OUTPUT_AVAILABLE && !unknownOutcome(part.output),
      open,
      todos,
      live: reading.todos.live === part.callId,
      body:
        open && part.errorText !== undefined ? [{ title: ERROR_TITLE, text: part.errorText }] : [],
    },
  ];
}

/**
 * What the agent thought as its one item, as the panel's thought draws it:
 * folded under its line, which previews its first line of words, until the
 * reader opens it in place. A thought its page carried cut previews its
 * head, and open is read whole, as an open call's cut answer is: its body
 * says so while the read is under way, draws the thought whole once it
 * lands, and its two ends where it could not be read. A thought with no
 * words, such as a model's encrypted one, draws nothing.
 */
function thoughtItems(
  part: Extract<AgentPart, { kind: typeof AGENT_PART.REASONING }>,
  base: ItemBase,
  reading: ItemsReading,
): readonly TranscriptItem[] {
  const { cut } = part;
  const shown = cut === undefined ? part.text : cut.head;

  if (shown.trim() === "") return [];
  const open = thoughtOpened(reading.toggles, base.place);
  const item = { ...base, kind: TRANSCRIPT_ITEM.THOUGHT, preview: thoughtPreview(shown), open };

  if (!open) return [{ ...item, words: "", cut: undefined }];

  if (cut === undefined) return [{ ...item, words: thoughtWords(part.text), cut: undefined }];
  const read = reading.wholePart?.(cut);
  const whole = read?.state === WHOLE_PART.WHOLE ? agentPart(read.part) : undefined;

  if (whole?.kind === AGENT_PART.REASONING) {
    return [{ ...item, words: thoughtWords(whole.text), cut: undefined }];
  }

  // Note that a read that failed, or answered with a part that is no thought, leaves the thought at its two ends.
  const settled = read?.state === WHOLE_PART.FAILED || read?.state === WHOLE_PART.WHOLE;

  return [
    settled
      ? { ...item, words: thoughtWords(cutPartText(cut)), cut: undefined }
      : { ...item, words: "", cut },
  ];
}

/** One tool call as its items: its line, then what it showed. */
function callItems(
  part: Extract<AgentPart, { kind: typeof AGENT_PART.TOOL }>,
  base: ItemBase,
  reading: ItemsReading,
): readonly TranscriptItem[] {
  const todos = isTodos(part) ? todosItems(part, base, reading) : [];

  if (todos.length > 0) return todos;
  const { toggles } = reading;
  const shownSet = showedPictures(part);
  const pictures = shownSet ? shownPicturesOf(part.input, part.output) : [];
  // Note that a computer call's window stands in its body, seen once it is opened, as the panel's does, because the agent reads a window at nearly every step and shows what matters itself.
  const inBody = part.tool === AGENT_TOOL.COMPUTER;

  // Note that a picture a call answered that was not kept has no bytes to draw, so it is left out.
  const called: readonly ShownMedia[] = calledPicturesOf(
    part.tool,
    part.input,
    part.output,
    part.pictures,
  ).flatMap((each) =>
    each.kept
      ? [
          {
            id: each.picture.id,
            caption: "",
            label: each.name,
            kind: shownKindOf(each.picture.mediaType),
          },
        ]
      : [],
  );

  const media: readonly ShownMedia[] = [
    // Note that a picture a set showed that was not kept stands in its place as one still on its way, as the panel's set draws it, so the set never vanishes whole.
    ...pictures.map(({ picture, caption, name }) => ({
      id: picture?.id,
      caption,
      label: caption === "" ? name : caption,
      kind: picture === undefined ? SHOWN_MEDIA.PICTURE : shownKindOf(picture.mediaType),
    })),
    ...recordedVideosOf(part.tool, part.output).map(({ picture, caption, name }) => ({
      id: picture.id,
      caption,
      label: caption === "" ? name : caption,
      kind: SHOWN_MEDIA.VIDEO,
    })),
    ...(inBody ? [] : called),
  ];

  const mediaItem: readonly TranscriptItem[] =
    media.length === 0
      ? []
      : [
          {
            ...base,
            place: pieceOf(base.place, TRANSCRIPT_PIECE.MEDIA),
            kind: TRANSCRIPT_ITEM.MEDIA,
            media,
          },
        ];

  // Note that a set of pictures shown stands as its pictures alone, as the panel draws it.
  if (shownSet) return mediaItem;
  const open = toggles.calls.has(part.callId);
  const read = open && part.cut !== undefined ? wholeRead(part, part.cut, reading) : undefined;
  const drawn = read?.whole ?? part;
  const view = toolCallView({ tool: drawn.tool, input: drawn.input, output: drawn.output });

  const shown = shownPageVersion({
    tool: part.tool,
    callId: part.callId,
    input: part.input,
    output: part.output,
  });

  const standing = standingOf(part.state, view.refused === true);
  const named = agentNaming(drawn, view, standing, reading);

  // A worker the plan's limit ended draws the limit's notice in its answer's place, as the panel's row does.
  const limit = callUsageLimit(part);

  const limited: readonly TranscriptItem[] =
    limit === undefined
      ? []
      : [
          {
            ...base,
            place: pieceOf(base.place, TRANSCRIPT_PIECE.NOTICE),
            kind: TRANSCRIPT_ITEM.NOTICE,
            notice: usageLimitNotice(limit, reading.now, false),
          },
        ];

  const body =
    open && named?.sent === undefined
      ? callBody(
          view.input,
          limit === undefined ? (read?.output ?? view.output) : undefined,
          drawn.errorText,
          read !== undefined,
        )
      : [];

  const answered = open && inBody ? called : [];

  const call: TranscriptItem = {
    ...base,
    kind: TRANSCRIPT_ITEM.CALL,
    callId: part.callId,
    callKind: view.kind,
    provider: view.provider,
    // Note that a computer call that kept no icon wears the one an earlier call on its app kept, as the panel's row does (`useComputerIcon`).
    appIcon: view.appIcon ?? reading.computerApps.byCall.get(part.callId)?.icon,
    ...(named ?? { ...callNaming(view), agent: undefined, sent: undefined, opensAgent: false }),
    thread: calledThread(part),
    postsAsk: askedOfReader(part, view, reading),
    // Note that the row leads with the integration's mark, so it names only what the mark does not: the account among several, or a server of no integration's.
    runOn: callPlace(view, CALL_MARK.LEADS),
    standing,
    checked: standing === CALL_STANDING.DONE && limit === undefined && !unknownOutcome(part.output),
    open,
    // Note that a call that sent another agent words opens on them alone, quoted, as the panel's row folds them open in the place of its input and answer; and a settled call given nothing and answering nothing to draw says so once opened, as the panel's "No output" line does, rather than opening on nothing.
    body:
      open &&
      named?.sent === undefined &&
      limit === undefined &&
      body.length === 0 &&
      answered.length === 0 &&
      standing !== CALL_STANDING.RUNNING
        ? [{ title: BLOCK_TITLE.OUTPUT, text: NO_OUTPUT }]
        : body,
    cut: read?.reading === true ? part.cut : undefined,
    answered,
  };

  const page: readonly TranscriptItem[] =
    shown === undefined
      ? []
      : [
          {
            ...base,
            place: pieceOf(base.place, TRANSCRIPT_PIECE.PAGE),
            kind: TRANSCRIPT_ITEM.PAGE,
            title: view.subject,
            page: shown.page,
            version: shown.version,
          },
        ];

  const opened = openedPullRequest(part, base, reading.pullRequests);

  // Note that a pull request the call opened stands as its card alone, as a set of pictures shown stands as its pictures, since the call's line named the same pull request over it; a call refused opens none and keeps its line with the reason.
  if (opened.length > 0) return [...page, ...opened, ...mediaItem];

  // Note that a finished call a page's card stands for is drawn as its card alone, as the card names the page the call's line would say again.
  if (
    page.length > 0 &&
    call.kind === TRANSCRIPT_ITEM.CALL &&
    call.standing === CALL_STANDING.DONE &&
    !open
  )
    return [...page, ...mediaItem];

  return [call, ...limited, ...page, ...mediaItem];
}

/**
 * A pair as a worker's row says it, as the panel's model label does: the
 * model's name, then its effort where the model has one of its own. Note
 * that the speed and the context window the panel's label reads off the
 * catalog are left out, since the transcript reads no catalog, and a fast
 * model's id names its speed in its name anyway.
 */
function pairWords(choice: ModelChoice): string {
  const model = modelLabel(choice.model);

  return choice.effort === NO_EFFORT ? model : `${model} ${effortLabel(choice.effort)}`;
}

/** The job a delegation's row names, as the panel's does: the few words the agent named it by, else its task's first line, else what a worker's call is called. */
function jobOf(view: DelegationView): string {
  return view.title ?? (cardTitle(view.task) || CALL_WORDS[CALL_KIND.WORKER].verb);
}

/** A worker as its own page names it, read off the delegation that started it: the task it was handed, which its page opens on (`workerLines`), the job its row names, and the pair it runs on. */
export interface DelegatedWorker {
  readonly task: string;
  readonly job: string;
  readonly pair: string | undefined;
}

/**
 * The worker the delegation call `callId` started, as the agent's messages
 * hold the call, with the pair its own session says it runs on where its
 * standing is known (`subagents`); none where the messages hold no such
 * call, as where the page that held it is not read.
 */
export function delegatedWorker(
  messages: readonly AgentTranscriptMessage[],
  callId: string,
  standing: AgentSubagentStanding | undefined,
): DelegatedWorker | undefined {
  const part = messages
    .flatMap((message) => agentParts(message))
    .filter(isDelegation)
    .find((each) => each.callId === callId);

  if (part === undefined) return undefined;
  const view = delegationView(part, undefined);
  const choice = standing ?? view.choice;

  return {
    task: view.task,
    job: jobOf(view),
    pair: choice === undefined ? undefined : pairWords(choice),
  };
}

/**
 * One delegation to a worker as its row, as the panel's subagent row
 * (`TranscriptSubagent`) stands: the job, the pair it runs on, and where it
 * stands, each read from the worker's own session where the page says
 * (`workers`), since its call may settle the moment the worker is under
 * way, and when it began, which a running row counts from. A failure stands
 * under its line unless it only repeats the job. A press opens the
 * worker's own page where the screen offers one; a native harness's
 * subagent, whose work no page keeps, and a worker the screen opens no page
 * for, fold open on the task and the answer instead.
 */
function workerItems(
  part: Extract<AgentPart, { kind: typeof AGENT_PART.TOOL }>,
  base: ItemBase,
  reading: ItemsReading,
): readonly TranscriptItem[] {
  const view = delegationView(part, undefined);
  const standing = reading.workers?.get(part.callId);
  const choice = standing === undefined ? view.choice : standing;
  const state = standing === undefined ? part.state : workerToolState(standing.status);
  const job = jobOf(view);
  const native = nativeSubagent(part);
  const open = reading.toggles.calls.has(part.callId);
  const call = native && open ? toolCallView(part) : undefined;
  // A worker the plan's limit ended draws the limit's notice under its row, in its answer's place, as the panel's row does.
  const limit = callUsageLimit(part);

  const limited: readonly TranscriptItem[] =
    limit === undefined
      ? []
      : [
          {
            ...base,
            place: pieceOf(base.place, TRANSCRIPT_PIECE.NOTICE),
            kind: TRANSCRIPT_ITEM.NOTICE,
            notice: usageLimitNotice(limit, reading.now, false),
          },
        ];

  const body = !open
    ? []
    : call !== undefined
      ? callBody(call.input, limit === undefined ? call.output : undefined, undefined)
      : callBody(
          { kind: TOOL_BLOCK.TEXT, text: view.task },
          view.result === undefined ? undefined : { kind: TOOL_BLOCK.TEXT, text: view.result },
          undefined,
        );

  return [
    {
      ...base,
      kind: TRANSCRIPT_ITEM.WORKER,
      callId: part.callId,
      job,
      pair: choice === undefined ? undefined : pairWords(choice),
      harness: choice === undefined ? undefined : providerOf(choice.model),
      standing: standingOf(state, false),
      // Note that a worker stopped or cut off by the plan's limit settles as at rest, as its row's standing reads it, but never ends on the check.
      checked:
        state === TOOL_STATE.OUTPUT_AVAILABLE &&
        standing?.status !== AGENT_STATUS.CANCELED &&
        limit === undefined &&
        !unknownOutcome(part.output),
      startedAt: standing?.startedAt ?? reading.delegations?.get(part.callId),
      // Note that an error that only repeats the job says nothing the row's failed mark does not.
      failure:
        part.errorText === undefined || part.errorText.trim() === job.trim()
          ? undefined
          : part.errorText,
      native,
      task: view.task,
      open,
      body,
    },
    ...limited,
  ];
}

/** What leads a goal's trail, as the panel's glyph for each move of its standing. */
function goalMark(event: GoalNoticeShown["event"]): NoticeMark {
  switch (event) {
    case GOAL_EVENT.MET:
      return NOTICE_MARK.GOAL_MET;
    case GOAL_EVENT.PAUSED:
      return NOTICE_MARK.GOAL_PAUSED;
    case GOAL_EVENT.RESUMED:
      return NOTICE_MARK.GOAL_RESUMED;
    default:
      return NOTICE_MARK.GOAL;
  }
}

/** A goal's notice as the panel draws it (`goalNoticeShown`): a trail, or a card whose reason folds under its head; none for its setting or a project's own Stop hook. */
function goalNotice(
  shown: GoalNoticeShown | undefined,
  place: TranscriptPlace,
  toggles: TranscriptToggles,
): TranscriptNotice | undefined {
  if (shown === undefined) return undefined;

  if (shown.look === GOAL_NOTICE_LOOK.TRAIL) {
    return { kind: TRANSCRIPT_NOTICE.LINE, mark: goalMark(shown.event), words: shown.words };
  }

  const reason = shown.reason === null || shown.reason === "" ? undefined : shown.reason;

  return {
    kind: TRANSCRIPT_NOTICE.GOAL_CARD,
    words: shown.words,
    reason,
    turn: shown.turn,
    blocked: shown.event === GOAL_EVENT.IMPOSSIBLE,
    // Note that a card stands closed as it lands, as the panel's does, its head already saying what happened; a notice is always a row of its own (`turnRows`), so its place folds it alone.
    open: reason !== undefined && foldTurned(toggles, place),
  };
}

/** A quiet notice kept between stretches of work, as its item, in the panel's words (`@repo/features/agent-notice-words`). */
function noticeItems(
  part: AgentPart,
  base: ItemBase,
  reading: ItemsReading,
): readonly TranscriptItem[] {
  const notice = noticeOf(part, base.place, reading);

  return notice === undefined ? [] : [{ ...base, kind: TRANSCRIPT_ITEM.NOTICE, notice }];
}

/** The notice a part draws as; none for a part that is no notice, or one that draws nothing. */
function noticeOf(
  part: AgentPart,
  place: TranscriptPlace,
  reading: ItemsReading,
): TranscriptNotice | undefined {
  switch (part.kind) {
    case AGENT_PART.COMPACTED:
      return {
        kind: TRANSCRIPT_NOTICE.LINE,
        mark: NOTICE_MARK.COMPACTED,
        words: compactedWords(part.notice),
      };
    case AGENT_PART.SESSION_CLEARED:
      return {
        kind: TRANSCRIPT_NOTICE.LINE,
        mark: NOTICE_MARK.NEW_SESSION,
        words: NEW_SESSION_WORDS,
      };
    case AGENT_PART.AGENT_MOVED:
      // Note that a phone is never the Mac an agent moved to, so a Mac is named as it was as the agent moved.
      return {
        kind: TRANSCRIPT_NOTICE.LINE,
        mark: NOTICE_MARK.MOVED,
        words: movedWords(movedTo(part.mark, undefined)),
      };
    case AGENT_PART.CONNECTION_LOST:
      return {
        kind: TRANSCRIPT_NOTICE.CONNECTION_LOST,
        words: connectionLostWords(part.notice),
        caption: connectionLostCaption(part.notice, reading.now),
        waiting: part.notice.restoredAt === null,
      };
    case AGENT_PART.USAGE_LIMIT:
      return usageLimitNotice(part.notice, reading.now, true);
    case AGENT_PART.GOAL:
      return goalNotice(goalNoticeShown(part.notice, reading.goals), place, reading.toggles);
    default:
      return undefined;
  }
}

/** The usage limit's notice as its item draws it: its title, and what comes next where `next` is said. */
function usageLimitNotice(notice: UsageLimitNotice, now: number, next: boolean): TranscriptNotice {
  return {
    kind: TRANSCRIPT_NOTICE.USAGE_LIMIT,
    title: usageLimitTitle(notice),
    next: next ? usageLimitNext(notice, now) : undefined,
    pause: next && usageLimitPauseStanding(notice, now),
  };
}

/** Whether any item is a usage limit's pause still standing, which a reset credit on the agent's plan is offered on, so the page reads the reader's plans only while one stands. */
export function standsUsagePause(items: readonly TranscriptItem[]): boolean {
  return items.some(
    (item) =>
      item.kind === TRANSCRIPT_ITEM.NOTICE &&
      item.notice.kind === TRANSCRIPT_NOTICE.USAGE_LIMIT &&
      item.notice.pause,
  );
}

/** One part as its items; none for a part with nothing to draw. */
function partItems(
  part: AgentPart,
  base: ItemBase,
  reading: ItemsReading,
): readonly TranscriptItem[] {
  switch (part.kind) {
    case AGENT_PART.TEXT:
      return part.text.trim() === ""
        ? []
        : [{ ...base, kind: TRANSCRIPT_ITEM.WORDS, words: part.text }];
    case AGENT_PART.REASONING:
      return thoughtItems(part, base, reading);
    case AGENT_PART.TOOL:
      return isDelegation(part) ? workerItems(part, base, reading) : callItems(part, base, reading);
    case AGENT_PART.ARRIVED:
      return [saidItem(part.line, base, reading)];
    case AGENT_PART.COMPACTED:
    case AGENT_PART.SESSION_CLEARED:
    case AGENT_PART.AGENT_MOVED:
    case AGENT_PART.CONNECTION_LOST:
    case AGENT_PART.GOAL:
    case AGENT_PART.USAGE_LIMIT:
      return noticeItems(part, base, reading);
    default:
      return [];
  }
}

/** A turn's rows as items, a group's rows after its line while it stands open, each in the work of a Manager's chat it stands in, where it stands in one. */
function rowItems(
  rows: readonly TurnRow<AgentPart>[],
  message: string,
  depth: number,
  reading: ItemsReading,
  work?: ChatWorkPlace,
): readonly TranscriptItem[] {
  return rows.flatMap((row): readonly TranscriptItem[] => {
    const base = {
      place: { message, row: row.key, member: undefined, piece: TRANSCRIPT_PIECE.LINE, work },
      depth,
    };

    if (row.kind === TURN_ROW.BLOCK) return partItems(row.block, base, reading);

    // Note that a fold holding a call that waits on the reader, or one that posted an ask still waiting on them, stands open as the turn's latest work does, since a line landing after it, such as the reader's own steer, closes the run it stood in and would leave the call, or the ask drawn in its place, undrawn.
    const waits = row.blocks.some((block) => {
      if (block.kind !== AGENT_PART.TOOL) return false;
      const asked = reading.askPosts.has(block.callId) ? askPostThread(block) : undefined;

      return (
        reading.waitingCalls?.has(block.callId) === true ||
        (asked !== undefined && reading.askingThreads?.has(asked) === true)
      );
    });

    const open = (row.open || waits) !== foldTurned(reading.toggles, base.place);

    const line: TranscriptItem = {
      ...base,
      kind: TRANSCRIPT_ITEM.FOLD,
      summary: row.summary,
      open,
      running: row.running,
    };

    if (!open) return [line];

    const held = row.blocks.flatMap((block, at) =>
      partItems(block, { place: { ...base.place, member: at }, depth: depth + 1 }, reading),
    );

    return [line, ...held];
  });
}

type SaidItem = Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.SAID }>;

/** Whether `next` joins the run `last` ends, as Messages groups a sender's bubbles: the same sender, sent within `RUN_REACH_MS`, neither headed by where it came from. */
function joinsRun(last: SaidItem, next: SaidItem): boolean {
  if (last.from !== undefined || next.from !== undefined || next.body !== undefined) return false;

  if (last.by !== next.by || last.sender !== next.sender) return false;

  if (last.at === undefined || next.at === undefined) return false;

  return next.at >= last.at && next.at - last.at <= RUN_REACH_MS;
}

/**
 * The items with the lines sent in runs, as a channel draws a conversation:
 * lines one sender sent back to back stand tight under one sender's name,
 * the day and time standing beside the name of each run's first line
 * rather than under every line. A Manager's chat (`chatRuns`) runs its
 * messages as the panel does (`managerChatView`), by each one's place in
 * its run.
 */
function inRuns(
  items: readonly TranscriptItem[],
  now: number,
  chatRuns: ReadonlyMap<string, ChatRunPlace> | undefined,
): readonly TranscriptItem[] {
  const timed = items.map((item, index): TranscriptItem => {
    if (item.kind !== TRANSCRIPT_ITEM.SAID) return item;

    const before = items[index - 1];

    // Note that a Manager's chat stands in the runs the panel groups it in, so a run reads the same on either, whatever its work or what it showed stands between two of its messages.
    const joinsAbove =
      chatRuns === undefined
        ? before?.kind === TRANSCRIPT_ITEM.SAID && joinsRun(before, item)
        : chatRuns.get(item.place.message)?.opens === false;

    // Note that each run says when it opened in its head, beside its sender's name, as a flat message does (`MessageRow`), rather than over a pause.
    const stamp = !joinsAbove && item.at !== undefined ? callHeading(item.at, now) : undefined;

    return { ...item, joinsAbove, stamp, chat: chatRuns !== undefined };
  });

  return timed.map((item, index): TranscriptItem => {
    const after = timed[index + 1];

    if (item.kind !== TRANSCRIPT_ITEM.SAID || after?.kind !== TRANSCRIPT_ITEM.SAID) return item;

    return { ...item, joinsBelow: after.joinsAbove };
  });
}

/** The rows a step's card opens for: an agent's calls, its workers, its to-do lists, and a fold of calls. */
const CALL_ROWS: ReadonlySet<TranscriptItem["kind"]> = new Set([
  TRANSCRIPT_ITEM.CALL,
  TRANSCRIPT_ITEM.WORKER,
  TRANSCRIPT_ITEM.TODOS,
  TRANSCRIPT_ITEM.FOLD,
]);

/** The rows a step's card holds beside them: its calls' rows and the thoughts between them. */
const STEP_ROWS: ReadonlySet<TranscriptItem["kind"]> = new Set([
  ...CALL_ROWS,
  TRANSCRIPT_ITEM.THOUGHT,
]);

/** Whether a row is a call standing as the ask it posted (`postsAsk`), which stands apart from any step's card, as a pull request's card does. */
function standsAsAsk(item: TranscriptItem | undefined): boolean {
  return item?.kind === TRANSCRIPT_ITEM.CALL && item.postsAsk;
}

/** Whether `next` stands in the step `first` opens: one more of its calls, workers, to-do lists, folds or thoughts, in the same turn's same work, beside it or held deeper in one of its folds; never past the last row, and never any other row at any depth, such as the agent's words, a pull request's card, or a notice an open fold holds, nor one seated otherwise than the card (`standsUnderWriter`), each of which closes the card. */
function inStep(first: TranscriptItem, next: TranscriptItem | undefined): boolean {
  if (next === undefined || !STEP_ROWS.has(next.kind) || standsAsAsk(next)) return false;

  if (standsUnderWriter(next) !== standsUnderWriter(first)) return false;

  if (next.place.message !== first.place.message || next.place.work !== first.place.work)
    return false;

  return next.depth >= first.depth;
}

/** Where the row at `at` of a card of `count` rows stands in it. */
function groupPlaceAt(at: number, count: number): CallGroupPlace {
  if (count === 1) return CALL_GROUP_PLACE.ALONE;

  if (at === 0) return CALL_GROUP_PLACE.FIRST;

  return at === count - 1 ? CALL_GROUP_PLACE.LAST : CALL_GROUP_PLACE.MIDDLE;
}

/** Whether a row is a call the agent holds for the reader's answer (`waiting`), whose card closes on it, so its answer stands in a card of its own after it, as round 4's approval card stands. */
function waitsOnReader(
  item: TranscriptItem | undefined,
  waiting: ReadonlySet<string> | undefined,
): boolean {
  return item?.kind === TRANSCRIPT_ITEM.CALL && waiting?.has(item.callId) === true;
}

/** Where the step the row at `at` opens ends: past its last row, past a call waiting on the reader (`waiting`), or past the row alone where it opens none. */
function stepEnd(
  items: readonly TranscriptItem[],
  at: number,
  waiting: ReadonlySet<string> | undefined,
): number {
  const first = items[at];

  if (first === undefined || !STEP_ROWS.has(first.kind) || standsAsAsk(first)) return at + 1;

  let end = at + 1;

  while (!waitsOnReader(items[end - 1], waiting) && inStep(first, items[end])) end += 1;

  return end;
}

/**
 * The items with each step's calls in one card, as round 4 stands an
 * agent's work (`CallGroup`): a run of its calls, workers, to-do lists and
 * folds, the thoughts between them, and the same an open fold among them
 * holds, each row marked with where it stands in the card. Note that each
 * row stays an item of its own, so the list still draws, recycles and lazily
 * reads them one by one, the card drawn slice by slice; that a run of
 * thoughts alone opens no card; and that a call the agent holds for the
 * reader's answer (`waiting`) closes its card, its answer standing in a
 * card of its own after it; and that a call standing as the ask it posted
 * (`postsAsk`) stands apart from every card, closing the one before it.
 */
function inCallGroups(
  items: readonly TranscriptItem[],
  waiting: ReadonlySet<string> | undefined,
): readonly TranscriptItem[] {
  const grouped: TranscriptItem[] = [];

  for (let at = 0; at < items.length; ) {
    const end = stepEnd(items, at, waiting);
    const step = items.slice(at, end);
    const depth = step[0]?.depth ?? 0;

    grouped.push(
      ...(step.some((item) => CALL_ROWS.has(item.kind) && !standsAsAsk(item))
        ? step.map((item, index) => ({
            ...item,
            group: { place: groupPlaceAt(index, step.length), depth },
          }))
        : step),
    );

    at = end;
  }

  return grouped;
}

/**
 * The transcript with the member's messages on their way at its end, each
 * as their own line under the id its row lands under, so the row takes its
 * place, as the host draws them (`AppTranscript.sending`); a message the
 * service refused stands there too, where it went, which the page marks Not
 * delivered (`AgentTranscript`'s `undelivered`), as the panel keeps it.
 * Note that each line carries the files this phone still holds of it
 * (`held`, by the line's id) as its row will carry them, so a picture its
 * words name stands as its chip from the moment it goes, as the panel's
 * sent line draws it (`sentLineMessage`), rather than as its marker's words
 * until the row lands; a file the phone holds no bytes of, such as one sent
 * from another device, is left off, as the panel leaves it.
 */
export function withSending(
  messages: readonly AgentTranscriptMessage[],
  sending: readonly SendingMessage[],
  held: (lineId: string) => readonly AgentAttachment[],
): readonly AgentTranscriptMessage[] {
  if (sending.length === 0) return messages;

  return [
    ...messages,
    ...sending.map(
      (message): AgentTranscriptMessage => ({
        id: message.id,
        role: MESSAGE_ROLE.USER,
        parts: [
          { type: AGENT_PART.TEXT, text: message.text },
          ...held(message.id).map((file) => ({
            type: "file",
            mediaType: file.mediaType,
            filename: file.name,
            url: `data:${file.mediaType};base64,${file.data}`,
          })),
        ],
        sentAt: message.sentAt,
      }),
    ),
  ];
}

/** The place a Manager's greeting stands under, which no message of its chat holds. */
const GREETING_PLACE = linePlace("greeting", "greeting");

/** A stretch of a Manager's work as the rows a turn draws (`workRows`), set a step in, each in the work's place, so it keys and folds apart from the chat's own rows. */
function workItems(
  parts: readonly AgentPart[],
  message: string,
  work: ChatWorkPlace,
  moving: boolean,
  reading: ItemsReading,
): readonly TranscriptItem[] {
  // Note that each row stands in the work's place from the start, so a thought's opening is read by it as it is drawn.
  return rowItems(workRows(parts, moving), message, 1, reading, work);
}

/** A Manager's greeting as its chat's first message, under its name, though no one sent it and nothing stores it; none where there is none. */
function greetingItems(
  greeting: string | undefined,
  managerName: string | undefined,
): readonly TranscriptItem[] {
  if (greeting === undefined) return [];

  return [
    {
      place: GREETING_PLACE,
      depth: 0,
      kind: TRANSCRIPT_ITEM.SAID,
      words: greeting,
      sender: undefined,
      received: true,
      manager: true,
      channel: { name: managerName ?? "", manager: true, userId: undefined },
      by: undefined,
      at: undefined,
      stamp: undefined,
      joinsAbove: false,
      joinsBelow: false,
    },
  ];
}

/** The kinds of an agent's rows that stand under the head its turn opens with (`TurnHead`), past its seat, as a flat message's words stand past its writer's face: what the agent wrote, thought, called, and showed, and its turn's foot. */
const UNDER_WRITER: ReadonlySet<TranscriptItem["kind"]> = new Set([
  TRANSCRIPT_ITEM.WORDS,
  TRANSCRIPT_ITEM.THOUGHT,
  TRANSCRIPT_ITEM.CALL,
  TRANSCRIPT_ITEM.WORKER,
  TRANSCRIPT_ITEM.FOLD,
  TRANSCRIPT_ITEM.MEDIA,
  TRANSCRIPT_ITEM.PAGE,
  TRANSCRIPT_ITEM.PULL_REQUEST,
  TRANSCRIPT_ITEM.TODOS,
  TRANSCRIPT_ITEM.CARRY_ON,
  TRANSCRIPT_ITEM.FOOT,
]);

/** Whether a row stands under its turn's head, past its seat, on an agent's own page (`underWriter`); a Manager's chat's work stands past its message's seat by its own place (`TranscriptPlace.work`). */
export function standsUnderWriter(item: TranscriptItem): boolean {
  return item.underWriter === true;
}

/**
 * A stretch of an agent's own turn with each row of a kind that stands
 * under its head marked so (`underWriter`), and the first of them opening
 * the turn (`opensTurn`), saying when it began (`stamp`); a notice among
 * them stands at the margin.
 */
function underWriter(
  items: readonly TranscriptItem[],
  stamp: string | undefined,
): readonly TranscriptItem[] {
  const first = items.findIndex((item) => UNDER_WRITER.has(item.kind));

  return items.map((item, at) => {
    if (!UNDER_WRITER.has(item.kind)) return item;

    return { ...item, underWriter: true, opensTurn: at === first ? { stamp } : undefined };
  });
}

/** No voice calls standing, for a page that says none. */
const NO_CALLS: readonly AgentStandingCall[] = [];

/** Who a teammate's call names where neither a line of theirs nor the members read names them, as the panel's mark names someone unnamed. */
const UNNAMED_CALLER = "Someone";

/** Which end of a call a mark stands at. */
type CallMarkEnd = typeof CALL_ITEM.START | typeof CALL_ITEM.END;

/**
 * The teammate whose call a span was, as its mark names them: by the name
 * a line of theirs carries, else the members' read, and their page; none for
 * the reader's own call, one only the voice's lines stand for, or while the
 * reader is not known, as the panel's mark reads its caller (`lineSender`).
 */
function callerOf(
  span: CallSpan,
  reading: TranscriptReading,
): { readonly name: string; readonly address: string | undefined } | undefined {
  const { caller } = span;

  if (caller === undefined) return undefined;
  const { userId } = caller;

  if (userId !== undefined && (reading.readerId === undefined || userId === reading.readerId)) {
    return undefined;
  }

  const listed = userId === undefined ? undefined : reading.memberName?.(userId);
  const name = caller.name === "" ? listed : caller.name;

  return { name: name ?? UNNAMED_CALLER, address: senderAddressOf(caller, reading) };
}

/**
 * A call's mark, as the panel's `CallStarts` and `CallEnds` draw it: who
 * called where a teammate did, and when it began or how long it ran. Note
 * that it stands by its call and its end alone, never the row it hangs on,
 * so a standing call's start keeps its place in the list as its first line
 * lands and moves it, rather than counting as a row landed anew.
 */
function callMarkItem(
  span: CallSpan,
  end: CallMarkEnd,
  reading: TranscriptReading,
): TranscriptItem {
  const caller = callerOf(span, reading);
  const start = end === CALL_ITEM.START;
  const at = start ? span.startedAt : undefined;
  const own = start ? CALL_MARK_WORDS.STARTED : CALL_MARK_WORDS.ENDED;
  const teammate = start ? CALL_MARK_WORDS.TEAMMATE_STARTED : CALL_MARK_WORDS.TEAMMATE_ENDED;
  const since = at === undefined ? undefined : callHeading(at, reading.now);

  return {
    place: {
      ...linePlace(span.callId, span.callId),
      piece: start ? TRANSCRIPT_PIECE.CALL_START : TRANSCRIPT_PIECE.CALL_END,
    },
    depth: 0,
    kind: TRANSCRIPT_ITEM.CALL_MARK,
    end,
    caller,
    words: caller === undefined ? own : teammate,
    detail: start ? since : callLengthWords(span),
    at,
  };
}

/**
 * Each row's items with the marks of the calls among the rows, as the
 * panel hangs them on its rows (`callMarksOf`): a call's start before the
 * row its first line stands in, its end after the row its last does once
 * it no longer stands, and the start of a call that stands with no line yet
 * after every row. A transcript with no row marks nothing, as the panel's
 * empty transcript stands its lead line alone, so a blank agent's empty
 * state still says what it waits on.
 */
function withCallMarks(
  placed: readonly PlacedMessage[],
  reading: TranscriptReading,
  itemsOf: (row: PlacedMessage, index: number) => readonly TranscriptItem[],
): readonly TranscriptItem[] {
  const marks = callMarksOf(placed, reading.calls ?? NO_CALLS);
  const gaps = transcriptGapsOver(placed, reading.gaps);

  const at = (spans: readonly CallSpan[] | undefined, end: CallMarkEnd) =>
    (spans ?? []).map((span) => callMarkItem(span, end, reading));

  const rows = placed.flatMap((row, index) => [
    ...(gaps.get(row.message.id) ?? []),
    ...at(marks.opens.get(row.message.id), CALL_ITEM.START),
    ...itemsOf(row, index),
    ...at(marks.closes.get(row.message.id), CALL_ITEM.END),
  ]);

  if (rows.length === 0) return rows;

  return [...rows, ...at(marks.opening, CALL_ITEM.START)];
}

/**
 * A gap's row, keyed by the held message under it (`below`), which stands
 * as the gap narrows from its newer end page by page, so the row keeps its
 * key while each page lands under it, as the panel keys its gap.
 */
function gapItem(below: string, before: GapCursor): TranscriptItem {
  return {
    place: pieceOf(linePlace(below, below), TRANSCRIPT_PIECE.GAP),
    depth: 0,
    kind: TRANSCRIPT_ITEM.GAP,
    before,
  };
}

/** Each transcript gap's row by the message held past it, over which it stands, as the panel stands it; none for a gap whose message under it is not held, or with none held past it. Note that the message under it may be a line that reached a turn while it ran, which stands inside that turn (`arrived`), so the gap stands past the turn. */
function transcriptGapsOver(
  placed: readonly PlacedMessage[],
  gaps: readonly TranscriptGap[] | undefined,
): ReadonlyMap<string, readonly TranscriptItem[]> {
  const over = new Map<string, TranscriptItem[]>();

  for (const gap of gaps ?? []) {
    const under = placed.findIndex(
      ({ message, arrived }) =>
        message.id === gap.below || arrived.some((line) => line.id === gap.below),
    );

    const past = under === -1 ? undefined : placed[under + 1];

    if (past === undefined) continue;
    over.set(past.message.id, [
      ...(over.get(past.message.id) ?? []),
      gapItem(gap.below, gap.before),
    ]);
  }

  return over;
}

/** A chat's gaps' rows: by the oldest message of the channel held over each, as the panel lays it (`messageRowsOf`), oldest gap first, and after the channel's newest message those with none of the channel's held over them, as where every message newer than a gap is a thread's reply. */
interface ChatGapsPlaced {
  readonly over: ReadonlyMap<string, readonly TranscriptItem[]>;
  readonly after: readonly TranscriptItem[];
}

function chatGapsOver(
  lines: readonly ManagerChatLine[],
  gaps: readonly ChatGap[] | undefined,
): ChatGapsPlaced {
  const waiting = (gaps ?? []).toSorted((one, other) => one.below - other.below);
  const over = new Map<string, readonly TranscriptItem[]>();

  for (const line of lines) {
    const under = waiting.filter((gap) => gap.below < line.message.seq);

    if (under.length === 0) continue;
    waiting.splice(0, under.length);
    over.set(
      line.message.id,
      under.map((gap) => gapItem(String(gap.below), gap.above)),
    );
  }

  return { over, after: waiting.map((gap) => gapItem(String(gap.below), gap.above)) };
}

/** The foot under a line the voice said on a call: when it was said, and its words, which Copy and Share take, as the panel's voice line ends (`VoiceLineRow`). */
function spokenFoot(message: AgentTranscriptMessage, now: number): TranscriptItem {
  return {
    place: { ...linePlace(message.id, message.id), piece: TRANSCRIPT_PIECE.FOOT },
    depth: 0,
    kind: TRANSCRIPT_ITEM.FOOT,
    words: message.sentAt === undefined ? "" : callHeading(message.sentAt, now),
    copy: messageWords(message),
    spoken: true,
  };
}

/**
 * The transcript as the list's items, oldest first: each line sent, and each
 * of the agent's turns as the panel folds it, its newest moving while the
 * agent may still write, each line that reached a turn while it ran standing
 * where it arrived.
 */
export function transcriptItems(
  messages: readonly AgentTranscriptMessage[],
  reading: TranscriptReading,
): readonly TranscriptItem[] {
  const placed = placedMessages(messages);
  // A turn a call's delegation opened folds its written words with its work, as the panel's does.
  const delegated = delegatedTurnsOf(placed);
  const { origin } = reading;
  const read = itemsReading(reading, messages);

  // Note that an automation's prompt, the description an agent was handed, and the task a worker was are each the first line anyone sent, which its card stands in place of.
  const briefLead =
    reading.worker === true
      ? CARD_LEAD.WORKER
      : reading.brief === AGENT_BRIEF.DESCRIPTION
        ? CARD_LEAD.DESCRIPTION
        : undefined;

  const head =
    origin === undefined && briefLead === undefined
      ? undefined
      : placed.find(({ message }) => message.role === MESSAGE_ROLE.USER)?.message.id;

  // Note that the turn the agent still writes is its newest one while unfinished, wherever it stands, as the panel reads it, because a call's lines said while it runs stand after it.
  const newest = reading.writing
    ? placed.findLast(({ message }) => isAgentTurn(message))?.message
    : undefined;

  const writing = newest?.finishedAt === undefined ? newest?.id : undefined;

  // Note that a turn holding a worker still at work reads as running, as the panel's does, since its call may settle the moment the worker is under way.
  const running = new Map(
    [...(reading.workers?.values() ?? [])].map(
      (standing) => [standing.callId, workerToolState(standing.status)] as const,
    ),
  );

  // Note that a call's start and end stand between the rows, as the panel's marks do, and a line the voice said ends on when it was said rather than on a turn's foot.
  const items = withCallMarks(placed, reading, ({ message, arrived }, index) => {
    if (message.role === MESSAGE_ROLE.USER) {
      const base = { place: linePlace(message.id, message.id), depth: 0 };

      // Note that a wakeup's head says how long it waited, which the turn before it that set it says, as the panel reads it.
      if (message.id !== head)
        return [saidItem(message, base, reading, placed[index - 1]?.message)];

      return [
        origin !== undefined
          ? originItem(message, base, origin, reading.toggles)
          : briefLead === undefined
            ? saidItem(message, base, reading)
            : briefItem(message, base, reading, briefLead),
      ];
    }

    const moving = message.id === writing;

    const rows = agentRows(message, moving, {
      workers: running,
      arrived,
      delegated: delegated.has(message.id),
    });

    // Note that what the voice said on a call stands as the agent's words do but under no head of the agent's, since the agent never said it.
    const own = isAgentTurn(message);

    const turn = turnStretches(rows).flatMap((stretch, at) =>
      stretch.line === undefined
        ? own
          ? underWriter(
              rowItems(stretch.rows, message.id, 0, read),
              // Note that the turn's head says when it began, and a head over its words picking up after a line that reached it says no time.
              at === 0 && message.startedAt !== undefined
                ? callHeading(message.startedAt, reading.now)
                : undefined,
            )
          : rowItems(stretch.rows, message.id, 0, read)
        : [
            saidItem(
              stretch.line,
              { place: linePlace(message.id, stretch.line.id), depth: 0 },
              reading,
            ),
          ],
    );

    if (isVoiceLine(message)) return [...turn, spokenFoot(message, reading.now)];
    const { startedAt, finishedAt } = message;

    // Note that a turn that finished ends on how long it worked, as the panel's turn does.
    const foot: readonly TranscriptItem[] =
      moving || startedAt === undefined || finishedAt === undefined
        ? []
        : [
            {
              place: { ...linePlace(message.id, message.id), piece: TRANSCRIPT_PIECE.FOOT },
              depth: 0,
              kind: TRANSCRIPT_ITEM.FOOT,
              // Note that the foot stands past the seat only under a head the turn opened, so a turn of a notice alone ends at the margin with it.
              underWriter: turn.some(standsUnderWriter),
              words: workedForText(startedAt, finishedAt, reading.now),
              // Note that the copy is the turn's words whole, as the panel's foot copies them (`messageWords`), so words a closed fold holds are copied too.
              copy: messageWords(message),
            },
          ];

    return [...turn, ...foot];
  });

  const last = placed.at(-1)?.message.id;
  const runs = inRuns(items, reading.now, undefined);

  if (!reading.writing || last === undefined) return inCallGroups(runs, reading.waitingCalls);

  return inCallGroups(
    [
      ...runs,
      {
        place: { ...linePlace(last, last), piece: TRANSCRIPT_PIECE.WORKING },
        depth: 0,
        kind: TRANSCRIPT_ITEM.WORKING,
        words: WORKING_LINE,
      },
    ],
    reading.waitingCalls,
  );
}

/** No thread's reason, for a chat read with none. */
const NO_REASONS: ReadonlyMap<string, ThreadReason> = new Map();

/** No rows, while a worker's page has nothing to draw, the same array each time so a page reading it reads no change. */
const NO_ITEMS: readonly TranscriptItem[] = [];

/**
 * A worker's transcript as its own page's items: the task it was handed
 * first (`workerLines`), standing as the panel's Subagent task card, then
 * its own turns, read as an agent's are. Note that the task, which its
 * owner's transcript already holds, stands at once while the worker's own
 * first page is read, as Slack draws a thread's root before its replies;
 * and that nothing stands where that first read `failed` or no task is
 * known yet, so the page's empty state says so, with Try again where it
 * failed.
 */
export function workerTranscriptItems(
  transcript:
    | { readonly messages: readonly AgentTranscriptMessage[]; readonly pages: number }
    | undefined,
  task: string,
  failed: boolean,
  reading: Omit<TranscriptReading, "worker">,
): readonly TranscriptItem[] {
  const unread = transcript === undefined || transcript.pages === 0;

  if (unread && (failed || task === "")) return NO_ITEMS;

  return transcriptItems(workerLines(task, unread ? [] : transcript.messages), {
    ...reading,
    worker: true,
  });
}

/** What a picture, a recording, or a sound clip a chat message carried is heard as where it has no caption or name. */
const CHAT_MEDIA_WORDS = {
  [SHOWN_MEDIA.PICTURE]: "Picture",
  [SHOWN_MEDIA.VIDEO]: "Recording",
  [SHOWN_MEDIA.AUDIO]: "Sound clip",
} as const satisfies Record<ShownMediaKind, string>;

/** A file a chat message carried kept apart under an id, such as a picture its row names by it, rather than carried as its bytes. */
type KeptChatFile = Extract<ManagerChatAttachment, { readonly id: string }>;

/** Whether a chat message's file was kept apart, under an id, rather than carried as its `data:` URL. */
function keptChatFile(file: ManagerChatAttachment): file is KeptChatFile {
  return "id" in file;
}

/** A file a chat message carried as a sent line's chip: one kept apart named by its name or its caption and read by its id, any other carrying its bytes. */
function chatFileChip(file: ManagerChatAttachment): MessageFileChip {
  if (!keptChatFile(file)) return file;

  return {
    name: file.name ?? file.caption ?? "",
    mediaType: file.mediaType,
    url: "",
    pictureId: file.id,
  };
}

/** The files a Manager's message showed and kept apart, by their ids, as a set it showed stands. */
function chatShownMedia(files: readonly KeptChatFile[]): readonly ShownMedia[] {
  return files.map((file) => {
    const kind = shownKindOf(file.mediaType);
    const caption = file.caption ?? "";

    return {
      id: file.id,
      caption,
      label: caption === "" ? (file.name ?? CHAT_MEDIA_WORDS[kind]) : caption,
      kind,
    };
  });
}

/** What a chat message's still picture is read from: the id it was kept under, or the `data:` URL a person's message carried it as. */
export type ChatPictureSource =
  | { readonly pictureId: string; readonly url?: undefined }
  | { readonly url: string; readonly pictureId?: undefined };

/** One still picture a chat message carried, as a card draws it: what it is read from, the name its words' marker names it by, what it is heard as, and its size where it was kept with one. */
export interface ChatCardPicture {
  readonly key: string;
  readonly name: string;
  readonly source: ChatPictureSource;
  readonly alt: string;
  readonly size: { readonly width: number; readonly height: number } | undefined;
}

/** Whether a chat message's file is a still picture: a kept one its type does not say plays, or a carried one its type says is an image. */
function chatStill(file: ManagerChatAttachment): boolean {
  if (shownKindOf(file.mediaType) !== SHOWN_MEDIA.PICTURE) return false;

  return keptChatFile(file) || file.mediaType.startsWith("image/");
}

/** How a person's chat files are read and renamed as pictures, as their words mark each (`markedPictures`). */
const CHAT_FILES: MarkedPicturesOf<ManagerChatAttachment> = {
  nameOf: (file) => chatFileChip(file).name,
  // Note that a picture is marked as its chat marks it (`PERSON_FILES`), so a card and the chat it opens draw the same chips.
  isPicture: (file) => chatStill(file) && PICTURE_TYPES.has(file.mediaType),
  renamed: (file, name) => ({ ...file, name }),
};

/**
 * The still pictures a chat message carried, as a card away from its chat
 * draws them, placed by its words as its chat places them
 * (`placedPictures`): each its words name by a marker drawn where the marker
 * stands, the rest over the words, each heard as the chat's set names it
 * (`chatShownMedia`) and read as its chat reads it: a kept one by its id at
 * the size it was kept with, and a person's carried one by its bytes. Note
 * that its recordings, clips, and other files stand in its thread alone.
 */
export function chatCardPictures(
  message: Pick<ManagerChatLiveMessage, "text" | "attachments" | "authorKind">,
): PlacedPictures<ChatCardPicture> & { readonly words: string } {
  // Note that a person's pictures are marked in their words, so each stands as its chip there, as their chat draws them (`personSaid`).
  const person = message.authorKind === MANAGER_CHAT_AUTHOR.PERSON;

  const { words, files } = person
    ? markedPictures(message.text, message.attachments, CHAT_FILES)
    : { words: message.text, files: message.attachments };

  const stills = files.flatMap((file, index): ChatCardPicture[] => {
    // Note that a person's picture is one their chat draws as a picture (`CHAT_FILES`), so a card and the thread it opens draw a GIF alike.
    if (person ? !CHAT_FILES.isPicture(file) : !chatStill(file)) return [];

    if (!keptChatFile(file)) {
      return [
        {
          key: `${index}`,
          name: file.name,
          source: { url: file.url },
          alt: file.name,
          size: undefined,
        },
      ];
    }

    const [shown] = chatShownMedia([file]);
    const { width, height } = file;
    const size = width === undefined || height === undefined ? undefined : { width, height };

    return [
      {
        key: file.id,
        name: chatFileChip(file).name,
        source: { pictureId: file.id },
        alt: shown?.label ?? "",
        size,
      },
    ];
  });

  return {
    words,
    ...placedPictures(words, stills, message.authorKind === MANAGER_CHAT_AUTHOR.PERSON),
  };
}

/** A Manager's chat message's carried files as its line draws them: its pictures placed by its words, and its other files as their chips. */
function chatSaidFiles(
  words: string,
  files: readonly ManagerChatAttachment[],
): PlacedPictures & { readonly files: readonly SaidFile[] } {
  const chips = files.map(chatFileChip);

  return { ...placedPictures(words, saidPictures(chips), false), files: saidFiles(chips) };
}

/** A finished turn's work as its first message holds it: whether it stands open, none where the message opens no work, and its rows while it does. */
interface ChatWork {
  readonly shown: boolean | undefined;
  readonly items: readonly TranscriptItem[];
}

/**
 * A finished turn's work under the Manager's first message of it, as the
 * panel's message menu opens it: whether it stands open, which the message's
 * long press offers as Show work or Hide work, and its rows set a step in
 * while it does; none for a message that opens no turn's work. Note that the
 * work is turned by the message's own place, since no line stands over it.
 */
function chatWork(line: ManagerChatLine, view: ManagerChatView, reading: ItemsReading): ChatWork {
  const { message } = line;
  const work = line.work === undefined ? [] : (view.work.get(line.work) ?? []);

  if (work.length === 0) return { shown: undefined, items: [] };
  const shown = foldTurned(reading.toggles, linePlace(message.id, message.id));

  return {
    shown,
    items: shown ? workItems(work, message.id, CHAT_WORK_PLACE.MESSAGE, false, reading) : [],
  };
}

/** Who sent a message of the chat, as its row heads it, and the page a press on a person's face or name opens where `reading` can name it. */
function chatSenderOf(
  message: ManagerChatLine["message"],
  reading?: TranscriptReading | undefined,
): ChatSender {
  const manager = message.authorKind === MANAGER_CHAT_AUTHOR.AGENT;
  const userId = manager ? undefined : (message.authorUserId ?? undefined);

  return {
    name: message.authorName,
    manager,
    userId,
    address:
      userId === undefined
        ? undefined
        : reading?.placeAddress?.({ kind: LINK_DESTINATION.PERSON, userId }),
  };
}

/** A thread's replier as its bar stands their face: the Manager, or a person, linked to their page where their account stands. */
function replierSender(replier: ChatThreadReplier, reading: TranscriptReading): ChatSender {
  if (replier.kind === MANAGER_CHAT_AUTHOR.AGENT)
    return { name: replier.name, manager: true, userId: undefined, address: undefined };
  const userId = replier.userId ?? undefined;

  return {
    name: replier.name,
    manager: false,
    userId,
    address:
      userId === undefined
        ? undefined
        : reading.placeAddress?.({ kind: LINK_DESTINATION.PERSON, userId }),
  };
}

/** When a thread's last reply came, as its bar says it after the count; none before anyone answered. */
function lastReplyWords(lastAt: number | undefined, now: number): string | undefined {
  return lastAt === undefined
    ? undefined
    : `${CHAT_THREAD_WORDS.LAST_REPLY} ${repliedText(lastAt, now)}`;
}

/**
 * Each thread's summary in the chat by its root's id, as fresh as the reads
 * following it now say (`fresherThreadSummary`), as the panel's chat
 * freshens it: a row the chat's newest page holds as its live read answers
 * it; one of an older page as the reader's threads count it where their live
 * answer's newest page holds the thread; else, for the thread standing open
 * beside the chat, as an iPad's inspector stands one, as its own read
 * summarizes its root (`open`).
 */
function freshSummaries(
  view: ManagerChatView,
  readerThreads: ReaderThreadsReading | undefined,
): ReadonlyMap<string, ManagerChatThreadSummary> {
  const messages = view.top.map(({ message }) => message);
  const newest = newestChatPage(messages.toReversed());
  const reader = readerThreads?.live === true ? readerThreads : undefined;

  return new Map(
    messages.flatMap(({ id, threadRoot, thread }) =>
      threadRoot !== null || thread === undefined
        ? []
        : [
            [
              id,
              fresherThreadSummary(thread, {
                live: newest.has(id),
                thread:
                  reader === undefined
                    ? undefined
                    : newestReaderThread(reader.threads, reader.agentId, id),
                open: readerThreads?.open?.root === id ? readerThreads.open.summary : undefined,
              }),
            ] as const,
          ],
    ),
  );
}

/**
 * The thread a message of the channel stands in, as its row offers it: its
 * own, or its root's for a reply also posted to the chat, with the replies
 * the view holds of it, or where the chat is read by its own messages and
 * holds none, the summary its root carries, and the answers its asks were
 * given in the Inbox beside either (`chatRowThreadReplies`), as the panel's
 * summary counts and faces them. Note that only a root carries a summary,
 * so a reply also posted to the chat counts the replies held alone, as the
 * panel's does.
 */
function threadMarkOf(
  line: ManagerChatLine,
  view: ManagerChatView,
  threads: ChatThreadsReading,
  reading: TranscriptReading,
): ChatThreadMark {
  const root = line.message.threadRoot ?? line.message.id;
  const messages = (view.threads.get(root) ?? []).map(({ message }) => message);

  const summary = line.message.threadRoot === null ? threads.summaries.get(root) : undefined;

  // Note that a summary names the replies an ask stands on, whose asks ride on the chat's page where its replies are not read.
  const ids = new Set([root, ...messages.map(({ id }) => id), ...(summary?.asked ?? [])]);

  // The asks the thread's root and replies carry, whose answers stand among its replies.
  const asks = threads.asks.filter(({ item }) => {
    const asked = chatAskMessage(item);

    return asked !== undefined && ids.has(asked);
  });

  const replies = chatRowThreadReplies(messages, asks, summary);
  const reason = threads.reasons.get(root);

  // Note that a root asking before anyone answered says so beside Reply in thread, as the panel's does, so its ask is never missed.
  const words =
    replies.count > 0
      ? repliesWords(replies.count)
      : reason === undefined
        ? ""
        : CHAT_THREAD_WORDS.REPLY;

  return {
    root,
    replies: replies.count,
    repliers: replies.repliers.map((replier) => replierSender(replier, reading)),
    words,
    reason,
    last: lastReplyWords(replies.lastAt, reading.now),
  };
}

/**
 * One message of a Manager's chat as its items, each headed by who sent it
 * as a channel's row is: a person's as their line; the Manager's words as
 * its line and what it showed as the set's pictures under them; and, over
 * under the Manager's first message of a finished turn, the turn's work
 * while its long press's Show work holds it open. In the channel (`threads`,
 * each thread's reason by its root), its line offers the thread it stands in.
 */
function chatLineItems(
  line: ManagerChatLine,
  view: ManagerChatView,
  reading: ItemsReading,
  threads: ChatThreadsReading | undefined,
): readonly TranscriptItem[] {
  const { message } = line;
  const base = { place: linePlace(message.id, message.id), depth: 0 };

  const said = {
    ...base,
    kind: TRANSCRIPT_ITEM.SAID,
    words: message.text,
    at: message.createdAt,
    stamp: undefined,
    joinsAbove: false,
    joinsBelow: false,
    channel: chatSenderOf(message, reading),
    thread: threads === undefined ? undefined : threadMarkOf(line, view, threads, reading),
    edited: message.editedAt !== null,
    reactions: message.reactions ?? [],
  } as const;

  if (message.authorKind === MANAGER_CHAT_AUTHOR.PERSON) {
    const own = message.authorUserId !== null && message.authorUserId === reading.readerId;

    return [
      {
        ...said,
        ...personSaid(message.text, message.attachments.map(chatFileChip)),
        sender: own ? undefined : message.authorName,
        received: !own,
        by: own ? undefined : (message.authorUserId ?? undefined),
      },
    ];
  }

  const work = chatWork(line, view, reading);
  // Note that what the Manager showed and kept stands over its words, as the panel's chat stands it, and any file it carried as its bytes stands on its bubble, as a person's would.
  const media = chatShownMedia(message.attachments.filter(keptChatFile));
  const carried = message.attachments.filter((file) => !keptChatFile(file));

  // Note that a message of what it showed alone still stands as a line of no words, since its line carries who sent it and the thread it stands in, so its thread opens as any message's does.
  return [
    {
      ...said,
      ...chatSaidFiles(message.text, carried),
      shown: media.length === 0 ? undefined : media,
      sender: undefined,
      received: true,
      manager: true,
      by: undefined,
      workShown: work.shown,
    },
    ...work.items,
  ];
}

/**
 * The reader's messages on their way to a Manager's chat as their own lines
 * after its messages, each under the key it went under, so the page marks
 * one refused Not delivered by it (`AgentTranscript`'s `undelivered`), each
 * in the run the chat's view placed it in (`places`), the one its row will
 * stand in, as the panel draws them.
 */
function chatSendingItems(
  sending: readonly ManagerChatSending[],
  places: ReadonlyMap<string, ChatRunPlace>,
  reading: ChatReading,
): readonly { readonly item: TranscriptItem; readonly place: ChatRunPlace }[] {
  return sending.map((line) => ({
    item: {
      place: linePlace(line.clientKey, line.clientKey),
      depth: 0,
      kind: TRANSCRIPT_ITEM.SAID,
      words: line.text,
      // Note that a line on its way carries its files' bytes, so its pictures stand as their chips as they will once its row lands, never its marker's words.
      ...personSaid(line.text, sendingChatAttachments(line.attachments).map(chatFileChip)),
      sender: undefined,
      channel: { name: reading.readerName ?? "", manager: false, userId: reading.readerId },
      received: false,
      by: undefined,
      at: line.sentAt,
      stamp: undefined,
      joinsAbove: false,
      joinsBelow: false,
    },
    place: places.get(line.clientKey) ?? CHAT_RUN_ALONE,
  }));
}

/** The reader's messages on their way to one scope of the chat, its top (`root` none) or one thread, oldest sent first. */
function sendingTo(
  sending: readonly ManagerChatSending[] | undefined,
  root: string | undefined,
): readonly ManagerChatSending[] {
  return (sending ?? []).filter((line) => line.threadRoot === root);
}

/** The first message of the chat's top after `newAfter`, skipping the reader's own where `readerId` names them, which New stands over; none where New stands nowhere. */
function newLineOf(
  top: readonly ManagerChatLine[],
  newAfter: number | undefined,
  readerId: string | undefined,
): ManagerChatLine | undefined {
  if (newAfter === undefined) return undefined;

  return top.find(
    (line) =>
      line.message.createdAt > newAfter &&
      (readerId === undefined || line.message.authorUserId !== readerId),
  );
}

/** The New rule over a message of the chat, by its id. */
function newRuleItem(id: string): TranscriptItem {
  return {
    place: { ...linePlace(id, id), piece: TRANSCRIPT_PIECE.RULE },
    depth: 0,
    kind: TRANSCRIPT_ITEM.RULE,
    words: CHAT_NEW_WORDS,
    look: RULE_LOOK.NEW,
  };
}

/**
 * A Manager's chat as the list's items, oldest first, as the panel's chat
 * draws it from its rows (`managerChatView`), a team channel: the greeting
 * it opens on, then the messages at its top, each a row headed by who sent
 * it where it opens their run, in the runs the panel groups them in, each
 * offering its thread with its replies summed under it, with no turn's
 * foot; the reader's messages on their way to it after them; and while the
 * Manager may still write, the quiet working line the chat ends on, which
 * is no row of the Manager's (`managerWorkingLine`), and the turn under
 * way's work below it once the reader opens it; and New over the first message after the
 * reader's mark where one is handed (`newAfter`). The transcript is read
 * only for the work its turns did. A thread's replies stand on its own page
 * (`managerThreadItems`).
 */
export function managerChatItems(
  view: ManagerChatView,
  transcript: readonly AgentTranscriptMessage[],
  reading: ChatReading,
): readonly TranscriptItem[] {
  const read = itemsReading(reading, transcript);

  const fresh = newLineOf(
    view.top,
    reading.newAfter,
    reading.newOverOwn === true ? undefined : reading.readerId,
  );

  const gaps = chatGapsOver(view.top, reading.chatGaps);
  const summaries = freshSummaries(view, reading.readerThreads);

  const items = view.top.flatMap((line) => [
    ...(gaps.over.get(line.message.id) ?? []),
    ...(line === fresh ? [newRuleItem(line.message.id)] : []),
    ...chatLineItems(line, view, read, {
      reasons: reading.threadReasons ?? NO_REASONS,
      asks: reading.asks ?? [],
      summaries,
    }),
  ]);

  const newest = view.top.at(-1)?.message;
  const going = sendingTo(reading.sending, undefined);
  const sending = chatSendingItems(going, view.sending.channel, reading);

  // Note that the message under New, or under a gap, opens a run of its own, under its sender's name, as the panel heads it, since no run reads across messages not drawn.
  const runs = new Map<string, ChatRunPlace>([
    ...view.top.map(
      (line) =>
        [
          line.message.id,
          line === fresh || gaps.over.has(line.message.id)
            ? { ...line.place, opens: true }
            : line.place,
        ] as const,
    ),
    ...sending.map(
      ({ item, place }, index) =>
        [
          item.place.message,
          index === 0 && gaps.after.length > 0 ? { ...place, opens: true } : place,
        ] as const,
    ),
  ]);

  const drawn = inRuns(
    [
      ...greetingItems(reading.greeting, reading.managerName),
      ...items,
      ...gaps.after,
      ...sending.map(({ item }) => item),
    ],
    reading.now,
    runs,
  );

  if (!reading.writing) return inCallGroups(drawn, reading.waitingCalls);
  const last = going.at(-1)?.clientKey ?? newest?.id ?? GREETING_PLACE.message;
  const liveShown = view.live.length > 0 && reading.toggles.liveWork;

  const line = managerWorkingLine(view, {
    working: true,
    name: reading.managerName ?? "",
    waiting: 0,
  });

  // Note that the turn under way says so in the quiet line the chat ends on, never in a row of the Manager's, as the panel's chat ends on it (`managerWorkingLine`), a fold once the turn has done work, whose work stands below it, still moving, while it is open.
  return inCallGroups(
    [
      ...drawn,
      {
        place: { ...linePlace(last, last), piece: TRANSCRIPT_PIECE.WORKING },
        depth: 0,
        kind: TRANSCRIPT_ITEM.WORKING,
        words: line?.words ?? WORKING_LINE,
        chat: true,
        workShown: view.live.length === 0 ? undefined : liveShown,
      },
      ...(liveShown ? workItems(view.live, last, CHAT_WORK_PLACE.LIVE, true, read) : []),
    ],
    reading.waitingCalls,
  );
}

/**
 * A member's message on an ask's Inbox thread as a line of a Manager's
 * thread, standing under its writer as their own message, as the panel's
 * thread lays it: the reader's own trailing, anyone else's at the leading
 * edge under their name; its answer and words drawn by the page as the
 * classic thread draws them (`inbox`).
 */
function inboxReplyItem(
  item: Pick<InboxItem, "id">,
  message: InboxMessage,
  reading: ItemsReading,
): TranscriptItem {
  const userId = message.member?.userId;
  const own = userId !== undefined && userId === reading.readerId;
  const name = message.member?.name ?? "";

  return {
    place: linePlace(message.id, message.id),
    depth: 0,
    kind: TRANSCRIPT_ITEM.SAID,
    words: message.text,
    at: message.createdAt,
    stamp: undefined,
    joinsAbove: false,
    joinsBelow: false,
    channel: {
      name,
      manager: message.author !== INBOX_MESSAGE_AUTHOR.MEMBER,
      userId,
      address:
        userId === undefined
          ? undefined
          : reading.placeAddress?.({ kind: LINK_DESTINATION.PERSON, userId }),
    },
    inbox: { itemId: item.id, messageId: message.id },
    sender: own ? undefined : name,
    received: !own,
    by: own ? undefined : userId,
  };
}

/**
 * A member's resolve without an answer of an ask a Manager's thread
 * carries, laid where it was resolved (`chatThreadLines`), as the classic
 * thread draws it: the note the close carried, where it carried one, as its
 * writer's message (`inboxReplyItem`), then the quiet line saying who
 * resolved it without an answer and when (`chatResolveShown`), led by the
 * resolve's glyph, as the classic thread's line of what happened.
 */
function resolvedItems(
  item: Pick<InboxItem, "id">,
  resolve: ChatAskResolve,
  reading: ItemsReading,
): readonly TranscriptItem[] {
  const shown = chatResolveShown(resolve, {
    agentName: "",
    readerId: reading.readerId,
    memberName: () => undefined,
  });

  const when = shown.at === undefined ? "" : ` · ${sinceText(shown.at, reading.now)}`;

  return [
    ...(resolve.note === undefined ? [] : [inboxReplyItem(item, resolve.note, reading)]),
    {
      place: pieceOf(linePlace(resolve.id, resolve.id), TRANSCRIPT_PIECE.NOTICE),
      depth: 0,
      kind: TRANSCRIPT_ITEM.NOTICE,
      notice: {
        kind: TRANSCRIPT_NOTICE.LINE,
        mark: NOTICE_MARK.RESOLVED,
        words: `${shown.who.name} ${shown.did}${when}`,
      },
    },
  ];
}

/**
 * One thread of a Manager's chat as its page's items, as the panel's
 * thread tab draws it: the message it hangs on (`root`, by its id), alone in
 * its run, then the rule counting its replies where anyone answered, its
 * replies oldest first in their runs, and the reader's replies on their way
 * after them; none of them offering a thread; and New over the reply the
 * page holds it over (`newLine`), which opens a run of its own. None where
 * the root is not among the chat's messages read, as a rewind drops it or an
 * older page holds it.
 */
export function managerThreadItems(
  view: ManagerChatView,
  root: string,
  transcript: readonly AgentTranscriptMessage[],
  reading: ChatReading,
): readonly TranscriptItem[] | undefined {
  const rootLine = view.top.find(
    (line) => line.message.id === root && line.message.threadRoot === null,
  );

  if (rootLine === undefined) return undefined;
  const read = itemsReading(reading, transcript);
  const replies = view.threads.get(root) ?? [];
  const sending = chatSendingItems(sendingTo(reading.sending, root), view.sending.channel, reading);
  const head = chatLineItems({ ...rootLine, place: CHAT_RUN_ALONE }, view, read, undefined);
  const reason = reading.threadReasons?.get(root);
  const gaps = chatGapsOver(replies, reading.chatGaps);

  // Note that each member's message on an ask's Inbox thread stands among the replies by when it was written, after the root whatever was written before it, as a feed's card lays it.
  const byId = new Map(replies.map((line) => [line.message.id, line] as const));

  const laid = chatThreadLines(
    [rootLine.message, ...replies.map((line) => line.message)],
    reading.asks ?? [],
  ).filter((line) => line.kind !== CHAT_THREAD_LINE.CHAT || line.message.id !== root);

  // Note that a reply after a line laid in opens its own run, since another stands between it and the run it followed.
  const opened = new Set(
    laid.flatMap((line, index) =>
      line.kind === CHAT_THREAD_LINE.CHAT &&
      laid[index - 1] !== undefined &&
      laid[index - 1]?.kind !== CHAT_THREAD_LINE.CHAT
        ? [line.message.id]
        : [],
    ),
  );

  const lines = laid.flatMap((line) => {
    if (line.kind === CHAT_THREAD_LINE.INBOX)
      return [inboxReplyItem(line.item, line.message, read)];

    if (line.kind === CHAT_THREAD_LINE.RESOLVED)
      return resolvedItems(line.item, line.resolve, read);
    const reply = byId.get(line.message.id);

    if (reply === undefined) return [];

    return [
      ...(gaps.over.get(reply.message.id) ?? []),
      ...(reply.message.id === reading.newLine ? [newRuleItem(reply.message.id)] : []),
      ...chatLineItems(reply, view, read, undefined),
    ];
  });

  const runs = new Map<string, ChatRunPlace>([
    [root, CHAT_RUN_ALONE],
    ...replies.map((line) => {
      const id = line.message.id;

      // Note that the reply under New, or under a gap, opens a run of its own, under its sender's name, as the panel's thread heads it, and one drawn opening a run keeps its head as earlier replies land under it, so no row drawn changes.
      const opens =
        line.place.opens ||
        opened.has(id) ||
        id === reading.newLine ||
        gaps.over.has(id) ||
        reading.heads?.has(id) === true;

      if (opens) reading.heads?.add(id);

      return [id, opens === line.place.opens ? line.place : { ...line.place, opens }] as const;
    }),
    ...sending.map(
      ({ item, place }, index) =>
        [
          item.place.message,
          index === 0 && gaps.after.length > 0 ? { ...place, opens: true } : place,
        ] as const,
    ),
  ]);

  const count = laid.length;

  const rule: readonly TranscriptItem[] =
    count === 0
      ? []
      : [
          {
            place: { ...linePlace(root, root), piece: TRANSCRIPT_PIECE.RULE },
            depth: 0,
            kind: TRANSCRIPT_ITEM.RULE,
            words: repliesWords(count),
            reason,
          },
        ];

  return inCallGroups(
    inRuns(
      [...head, ...rule, ...lines, ...gaps.after, ...sending.map(({ item }) => item)],
      reading.now,
      runs,
    ),
    reading.waitingCalls,
  );
}

/**
 * The items with their working line saying that the agent waits on the
 * reader (`waitingOnYouWords`), as the panel's does, and its folds not
 * turning, so an agent held for an answer never reads as working on; the
 * items as they stand where none waits.
 */
export function withWaitingLine(
  items: readonly TranscriptItem[],
  waiting: string | undefined,
): readonly TranscriptItem[] {
  if (waiting === undefined) return items;

  return items.map((item) =>
    item.kind === TRANSCRIPT_ITEM.WORKING
      ? { ...item, words: waiting, waiting: true }
      : item.kind === TRANSCRIPT_ITEM.FOLD
        ? { ...item, running: false }
        : item,
  );
}

/** The press an end line ends on: which way on, what it says, and whether its act is out, which holds it busy. */
export interface EndPress {
  readonly kind: EndLinePress;
  readonly label: string;
  readonly busy: boolean;
}

/** The line a transcript ends on once its turn was stopped or failed (`withEndLine`). */
export interface TranscriptEnd {
  readonly words: string;
  readonly failed: boolean;
  readonly press: EndPress | undefined;
}

/** Where the end line stands: after every row, apart from any message, so it stands where the transcript holds none, as an agent that failed before writing one; there is one at most. */
const END_PLACE: TranscriptPlace = {
  message: "",
  row: "",
  member: undefined,
  piece: TRANSCRIPT_PIECE.END,
};

/**
 * The items with the end line after their last, as the panel's transcript
 * ends on its `TurnEnd`: once the agent's turn was stopped or failed and it
 * writes no more, alone where no row stands, as for an agent whose first
 * launch failed before it wrote any; the items as they stand where it has
 * none.
 */
export function withEndLine(
  items: readonly TranscriptItem[],
  end: TranscriptEnd | undefined,
): readonly TranscriptItem[] {
  if (end === undefined) return items;

  return [...items, { place: END_PLACE, depth: 0, kind: TRANSCRIPT_ITEM.END, ...end }];
}

/** The calls the items draw a row for, by id, so a call the agent holds that none draws, such as a subagent's, is answered elsewhere. */
/**
 * The reader's own lines dated at or after `since`, by the id each is drawn
 * under: on a page that opened at `since`, the lines they sent from it,
 * whichever way they went (its composer, an Inbox ask's box), as none a
 * page read in from before it opened, a gap's among them, is dated then.
 */
export function ownLinesSince(
  items: readonly TranscriptItem[],
  since: number,
): ReadonlySet<string> {
  return new Set(
    items.flatMap((item) =>
      item.kind === TRANSCRIPT_ITEM.SAID &&
      !item.received &&
      item.at !== undefined &&
      item.at >= since
        ? [item.place.row]
        : [],
    ),
  );
}

export function drawnCallIds(items: readonly TranscriptItem[]): ReadonlySet<string> {
  return new Set(
    items.flatMap((item) =>
      item.kind === TRANSCRIPT_ITEM.CALL || item.kind === TRANSCRIPT_ITEM.TODOS
        ? [item.callId]
        : [],
    ),
  );
}

/** The toggles with a fold's, by its place, a call's, by its id, a thought's, by its work and its place, or the turn under way's work below a Manager's chat's working line, turned the other way. */
export function toggledAt(toggles: TranscriptToggles, item: TranscriptItem): TranscriptToggles {
  // Note that a Manager's chat's working line folds the turn under way's work.
  if (item.kind === TRANSCRIPT_ITEM.WORKING) return { ...toggles, liveWork: !toggles.liveWork };

  if (item.kind === TRANSCRIPT_ITEM.THOUGHT) {
    const { work, message, row, member } = item.place;
    const turns = new Map(toggles.thoughts.get(work));
    const rows = new Map(turns.get(message));
    const members = new Set(rows.get(row));

    if (!members.delete(member)) members.add(member);

    return {
      ...toggles,
      thoughts: new Map(toggles.thoughts).set(work, turns.set(message, rows.set(row, members))),
    };
  }

  if (
    item.kind === TRANSCRIPT_ITEM.CALL ||
    item.kind === TRANSCRIPT_ITEM.TODOS ||
    item.kind === TRANSCRIPT_ITEM.WORKER
  ) {
    const calls = new Set(toggles.calls);

    if (!calls.delete(item.callId)) calls.add(item.callId);

    return { ...toggles, calls };
  }

  const { message, row } = item.place;
  const held = new Set(toggles.folds.get(message));

  if (!held.delete(row)) held.add(row);

  return { ...toggles, folds: new Map(toggles.folds).set(message, held) };
}

/** The parts of every open call or thought its page carried cut and whose whole read has not settled, which the page reads whole. */
export function openCuts(items: readonly TranscriptItem[]): readonly AgentPartCut[] {
  return items.flatMap((item) =>
    (item.kind === TRANSCRIPT_ITEM.CALL || item.kind === TRANSCRIPT_ITEM.THOUGHT) &&
    item.cut !== undefined
      ? [item.cut]
      : [],
  );
}

/** A file a sent line carried, as the app writes its bytes for the chip that opens it: the line it rode in on, by the line's own id, and the file, which holds its place on that line. */
export interface ShownFile {
  readonly message: string;
  readonly file: SaidFile;
}

/** Every file the items' sent lines carried bytes of, which the app writes where the chip opens it from. */
export function shownFiles(items: readonly TranscriptItem[]): readonly ShownFile[] {
  return items.flatMap((item) =>
    item.kind === TRANSCRIPT_ITEM.SAID
      ? (item.files ?? []).flatMap((file) =>
          // Note that a line keeps its own id as its row, while a line that reached a turn under way shares the turn's message with every other such line, so the row keys its files apart.
          file.base64 === undefined ? [] : [{ message: item.place.row, file }],
        )
      : [],
  );
}

/**
 * The rows on screen and the `reach` rows on each side of them, in the
 * transcript's order, whose pictures a page reads before they scroll in;
 * the rows on screen alone where none of them stands among `items`. Note
 * that a row is found by its identity, as the list hands back the rows it
 * was given.
 */
export function rowsNear(
  items: readonly TranscriptItem[],
  shown: readonly TranscriptItem[],
  reach: number,
): readonly TranscriptItem[] {
  const places = shown.flatMap((item) => {
    const at = items.indexOf(item);

    return at < 0 ? [] : [at];
  });

  if (places.length === 0) return shown;

  return items.slice(Math.max(0, Math.min(...places) - reach), Math.max(...places) + reach + 1);
}

/** The ids of the pieces whose bytes were kept, which the list reads; a picture a set showed that was not kept has none. */
function keptIds(media: readonly ShownMedia[]): readonly string[] {
  return media.flatMap(({ id }) => (id === undefined ? [] : [id]));
}

/** The ids of the pictures alone among those the items show (`shownMediaIds`): a call's app icon, a sent line's pictures, and each shown piece that is a picture, never a recording or a sound clip. */
export function shownPictureIds(items: readonly TranscriptItem[]): readonly string[] {
  const pictures = (media: readonly ShownMedia[]) =>
    media.flatMap(({ id, kind }) => (kind === SHOWN_MEDIA.PICTURE && id !== undefined ? [id] : []));

  return items.flatMap((item) => {
    if (item.kind === TRANSCRIPT_ITEM.MEDIA) return pictures(item.media);

    if (item.kind === TRANSCRIPT_ITEM.CALL) {
      return [...(item.appIcon === undefined ? [] : [item.appIcon]), ...pictures(item.answered)];
    }

    if (item.kind === TRANSCRIPT_ITEM.SAID) {
      return [
        ...pictures(item.shown ?? []),
        ...[...(item.pictures ?? []), ...(item.wordPictures?.values() ?? [])].flatMap(
          ({ pictureId }) => (pictureId === undefined ? [] : [pictureId]),
        ),
      ];
    }

    return [];
  });
}

/** The ids of the recordings alone among those the items show (`shownMediaIds`), each a shown piece or one a call answered. */
export function shownRecordingIds(items: readonly TranscriptItem[]): readonly string[] {
  const recordings = (media: readonly ShownMedia[]) =>
    media.flatMap(({ id, kind }) => (kind === SHOWN_MEDIA.VIDEO && id !== undefined ? [id] : []));

  return items.flatMap((item) => {
    if (item.kind === TRANSCRIPT_ITEM.MEDIA) return recordings(item.media);

    if (item.kind === TRANSCRIPT_ITEM.SAID) return recordings(item.shown ?? []);

    return item.kind === TRANSCRIPT_ITEM.CALL ? recordings(item.answered) : [];
  });
}

/** The ids of every picture, recording, and sound clip the items show, an open call's body's among them, which the list reads the bytes of. */
export function shownMediaIds(items: readonly TranscriptItem[]): readonly string[] {
  return items.flatMap((item) => {
    if (item.kind === TRANSCRIPT_ITEM.MEDIA) return keptIds(item.media);

    // Note that an app's icon is read wherever its call's row stands, and what an open call's body holds as it opens, so a turn of many windows reads only the ones opened.
    if (item.kind === TRANSCRIPT_ITEM.CALL) {
      return [...(item.appIcon === undefined ? [] : [item.appIcon]), ...keptIds(item.answered)];
    }

    // Note that a picture a sent line kept by its id is read as the agent's shown ones are, through the same door.
    if (item.kind === TRANSCRIPT_ITEM.SAID) {
      return [
        ...keptIds(item.shown ?? []),
        ...[...(item.pictures ?? []), ...(item.wordPictures?.values() ?? [])].flatMap(
          ({ pictureId }) => (pictureId === undefined ? [] : [pictureId]),
        ),
      ];
    }

    return [];
  });
}

/** What a GitHub page's address holds, which words must hold before they are read for the pages their chips name. */
const GITHUB_PAGE_HOST = "github.com/";

/**
 * The words of the rows that may name a GitHub page by a link, which a
 * transcript's chips read GitHub's answer for (`markdownGithubPages`): the
 * agent's words, a sent line's, and the words and note a call sent, but only those that
 * hold a GitHub address at all, so a long transcript's rows are not each
 * read again as its newest row moves.
 */
export function transcriptGithubWords(items: readonly TranscriptItem[]): readonly string[] {
  return items
    .flatMap((item) => {
      if (item.kind === TRANSCRIPT_ITEM.WORDS || item.kind === TRANSCRIPT_ITEM.SAID)
        return [item.words];

      if (item.kind === TRANSCRIPT_ITEM.CALL && item.sent !== undefined)
        return [item.sent.words, item.sent.note].filter((words) => words !== undefined);

      return [];
    })
    .filter((words) => words.includes(GITHUB_PAGE_HOST));
}

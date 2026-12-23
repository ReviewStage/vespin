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
  folderFallbackWords,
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
  sleepsNow,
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
import { CHAT_PIECE, type ChatPiece, chatPieces } from "@repo/features/chat-picture-places";
import { fileName } from "@repo/features/code-ref-words";
import { isAudioType, isVideoType } from "@repo/features/conversation-picture-wire";
import {
  fileMarkers,
  isPictureName,
  type MarkedPicturesOf,
  markedPictures,
} from "@repo/features/file-marker";
import { githubAccountPage, isBotLogin } from "@repo/features/github-login";
import { EMPTY_INBOX_DRAFT } from "@repo/features/inbox-draft";
import type { ThreadReason } from "@repo/features/inbox-feed-model";
import { SETTLED_SAID, type SettledSaid } from "@repo/features/inbox-list-model";
import { threadResolvedAsk } from "@repo/features/inbox-settled-asks";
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
  type ChatAnswerShown,
  type ChatAskQuiet,
  type ChatAskResolve,
  type ChatThreadAsk,
  type ChatThreadReplier,
  chatAnswerShown,
  chatAskMessage,
  chatLineAnswer,
  chatLineOpens,
  chatLineSettled,
  chatResolveShown,
  chatThreadLinesWithQuiet,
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
  type PendingThreadReply,
} from "@repo/features/manager-chat-thread-summary";
import {
  CHAT_NEW_WORDS,
  CHAT_RUN_ALONE,
  type ChatRunPlace,
  type ManagerChatLine,
  type ManagerChatView,
  managerWorkingLine,
  repliesWords,
} from "@repo/features/manager-chat-view";
import type { ManagerThreadView } from "@repo/features/manager-threads-live";
import { type MessageFileChip, messageFileChips } from "@repo/features/message-files";
import { effortLabel, persistentStatusWords } from "@repo/features/model-effort";
import { modelLabel, providerOf } from "@repo/features/model-label";
import { type ModelChoice, type ModelProvider, NO_EFFORT } from "@repo/features/models-wire";
import { PICTURE_TYPE } from "@repo/features/picture-wire";
import { cardTitle } from "@repo/features/plain-words";
import { type PullRequestMarkState, pullRequestMarkState } from "@repo/features/pull-request-model";
import type { RecordingMark } from "@repo/features/recording-wire";
import { SUGGESTION_LEAD, suggestionWords } from "@repo/features/reply-button-wire";
import {
  callHeading,
  dayRuleText,
  sameDay,
  timeOfDayText,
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
  type ToolBlock,
} from "@repo/features/tool-call-block";
import {
  calledAgent,
  callRefused,
  type DelegationView,
  delegationView,
  type SentWords,
  type SetupResult,
  sentWords,
  setupResultOf,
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
  reactionLine,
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
  type CallMarks,
  type CallSpan,
  callMarksOf,
  delegatedTurnsOf,
  isAgentTurn,
  isVoiceLine,
} from "@repo/features/voice-call-lines";
import { CALL_MARK_WORDS, callLengthWords } from "@repo/features/voice-call-words";
import { type WriteVia, writeViaOf } from "@repo/features/write-via";
import {
  isRecord,
  isWireNumber,
  isWireString,
  MESSAGE_ROLE,
  UNKNOWN_ACTION_STATUS,
  type WireValue,
} from "@repo/wire";
import {
  GOAL_EVENT,
  TOOL_PART_STATE,
  type ToolPartState,
  type UsageLimitNotice,
} from "@repo/wire/ui-messages";
import { emojiIndex } from "./emoji-index.js";
import type { MediaSize } from "./media-frame.js";

export const TRANSCRIPT_ITEM = {
  SAID: "said",
  WORDS: "words",
  THOUGHT: "thought",
  CALL: "call",
  WORKER: "worker",
  FOLD: "fold",
  MEDIA: "media",
  PAGE: "page",
  PULL_REQUEST: "pull-request",
  SETUP: "setup",
  GITHUB: "github",
  TODOS: "todos",
  CARRY_ON: "carry-on",
  FOOT: "foot",
  WORKING: "working",
  RULE: "rule",
  NOTICE: "notice",
  END: "end",
  CALL_MARK: "call-mark",
  GAP: "gap",
} as const;

export const TRANSCRIPT_NOTICE = {
  LINE: "line",
  CONNECTION_LOST: "connection-lost",
  GOAL_CARD: "goal-card",
  USAGE_LIMIT: "usage-limit",
} as const;

export const NOTICE_MARK = {
  COMPACTED: "compacted",
  NEW_SESSION: "new-session",
  MOVED: "moved",
  FOLDER_FALLBACK: "folder-fallback",
  GOAL: "goal",
  GOAL_MET: "goal-met",
  GOAL_PAUSED: "goal-paused",
  GOAL_RESUMED: "goal-resumed",
  RESOLVED: "resolved",
} as const;

export type NoticeMark = (typeof NOTICE_MARK)[keyof typeof NOTICE_MARK];

export type TranscriptNotice =
  | {
      readonly kind: typeof TRANSCRIPT_NOTICE.LINE;
      readonly mark: NoticeMark;
      readonly words: string;
    }
  | {
      readonly kind: typeof TRANSCRIPT_NOTICE.CONNECTION_LOST;
      readonly words: string;
      readonly caption: string;
      readonly waiting: boolean;
    }
  | {
      readonly kind: typeof TRANSCRIPT_NOTICE.GOAL_CARD;
      readonly words: string;
      readonly reason: string | undefined;
      readonly turn: string | undefined;
      readonly blocked: boolean;
      readonly open: boolean;
    }
  | {
      readonly kind: typeof TRANSCRIPT_NOTICE.USAGE_LIMIT;
      readonly title: string;
      readonly next: string | undefined;
      readonly pause: boolean;
    };

const TRANSCRIPT_PIECE = {
  LINE: "line",
  PAGE: "page",
  PULL_REQUEST: "pull-request",
  SETUP: "setup",
  MEDIA: "media",
  FOOT: "foot",
  WORKING: "working",
  RULE: "rule",
  NOTICE: "notice",
  END: "end",
  CALL_START: "call-start",
  CALL_END: "call-end",
  GAP: "gap",
  DAY: "day",
} as const;

type TranscriptPiece = (typeof TRANSCRIPT_PIECE)[keyof typeof TRANSCRIPT_PIECE];

export const RULE_LOOK = {
  REPLIES: "replies",
  NEW: "new",
  DAY: "day",
} as const;

type RuleLook = (typeof RULE_LOOK)[keyof typeof RULE_LOOK];

export interface TranscriptPlace {
  readonly message: string;
  readonly row: string;
  readonly member: number | undefined;
  readonly piece: TranscriptPiece;
  readonly work?: ChatWorkPlace | undefined;
}

const CHAT_WORK_PLACE = {
  MESSAGE: "message",
  LIVE: "live",
} as const;

type ChatWorkPlace = (typeof CHAT_WORK_PLACE)[keyof typeof CHAT_WORK_PLACE];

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

export const SHOWN_MEDIA = {
  PICTURE: "picture",
  VIDEO: "video",
  AUDIO: "audio",
} as const;

type ShownMediaKind = (typeof SHOWN_MEDIA)[keyof typeof SHOWN_MEDIA];

function shownKindOf(mediaType: string): ShownMediaKind {
  if (isVideoType(mediaType)) return SHOWN_MEDIA.VIDEO;

  return isAudioType(mediaType) ? SHOWN_MEDIA.AUDIO : SHOWN_MEDIA.PICTURE;
}

export interface ShownMedia {
  readonly id: string | undefined;
  readonly caption: string;
  readonly label: string;
  readonly kind: ShownMediaKind;
  readonly size?: MediaSize | undefined;
  readonly marks?: readonly RecordingMark[] | undefined;
}

function shownSizeOf(
  width: number | undefined,
  height: number | undefined,
): Pick<ShownMedia, "size"> {
  return width === undefined || height === undefined ? {} : { size: { width, height } };
}

export interface OriginPart {
  readonly lead?: string | undefined;
  readonly words: string;
  readonly after?: string | undefined;
  readonly address: string | undefined;
}

export interface TranscriptOrigin {
  readonly prompt: string | undefined;
  readonly from: readonly OriginPart[];
  readonly body: string | undefined;
}

export interface ChatSender {
  readonly name: string;
  readonly manager: boolean;
  readonly userId: string | undefined;
  readonly address?: string | undefined;
}

export interface ChatInboxReply {
  readonly itemId: string;
  readonly messageId: string;
}

export interface SlackMark {
  readonly address: string | undefined;
}

export interface ChatThreadMark {
  readonly root: string;
  readonly said: readonly string[];
  readonly replies: number;
  readonly repliers: readonly ChatSender[];
  readonly words: string;
  readonly reason?: ThreadReason | undefined;
}

interface SaidAgent {
  readonly agentId: string | undefined;
  readonly harness: ModelProvider | undefined;
}

export interface SaidHead {
  readonly lead: string;
  readonly subject: string | undefined;
  readonly wakeup?: boolean | undefined;
  readonly address?: string | undefined;
  readonly thread?: string | undefined;
}

export const CARD_LEAD = {
  PROMPT: "prompt",
  DESCRIPTION: "description",
  WORKER: "worker",
} as const;

export type CardLead = (typeof CARD_LEAD)[keyof typeof CARD_LEAD];

export interface SaidCard {
  readonly lead: CardLead;
  readonly title: string;
  readonly open: boolean;
}

interface TurnHead {
  readonly at: number | undefined;
}

export type TranscriptItem = {
  readonly place: TranscriptPlace;
  readonly depth: number;
  readonly underWriter?: boolean | undefined;
  readonly opensTurn?: TurnHead | undefined;
} & (
  | {
      readonly kind: typeof TRANSCRIPT_ITEM.SAID;
      readonly words: string;
      readonly settled?: SettledSaid | undefined;
      readonly pictures?: readonly SaidPicture[] | undefined;
      readonly wordPictures?: ReadonlyMap<string, SaidPicture> | undefined;
      readonly files?: readonly SaidFile[] | undefined;
      readonly drawn?: string | undefined;
      readonly shown?: readonly ShownMedia[] | undefined;
      readonly placed?: readonly ChatPiece<ShownMedia>[] | undefined;
      readonly sender: string | undefined;
      readonly senderAddress?: string | undefined;
      readonly received: boolean;
      readonly agent?: SaidAgent | undefined;
      readonly manager?: boolean | undefined;
      readonly chat?: boolean | undefined;
      readonly channel?: ChatSender | undefined;
      readonly thread?: ChatThreadMark | undefined;
      readonly slack?: SlackMark | undefined;
      readonly inbox?: ChatInboxReply | undefined;
      readonly quiet?: true | undefined;
      readonly answer?: ChatAnswerShown | undefined;
      readonly editedAt?: number | undefined;
      readonly reactions?: readonly ManagerChatReactionCount[] | undefined;
      readonly workShown?: boolean | undefined;
      readonly from?: readonly OriginPart[] | undefined;
      readonly body?: string | undefined;
      readonly card?: SaidCard | undefined;
      readonly head?: SaidHead | undefined;
      readonly by: string | undefined;
      readonly via?: WriteVia | undefined;
      readonly at: number | undefined;
      readonly stamp: string | undefined;
      readonly joinsAbove: boolean;
      readonly joinsBelow: boolean;
    }
  | { readonly kind: typeof TRANSCRIPT_ITEM.WORDS; readonly words: string }
  | {
      readonly kind: typeof TRANSCRIPT_ITEM.THOUGHT;
      readonly preview: string;
      readonly open: boolean;
      readonly words: string;
      readonly cut: AgentPartCut | undefined;
    }
  | {
      readonly kind: typeof TRANSCRIPT_ITEM.CALL;
      readonly callId: string;
      readonly callKind: CallKind;
      readonly provider: IntegrationProvider | undefined;
      readonly appIcon: string | undefined;
      readonly emoji: string | undefined;
      readonly line: CallLine;
      readonly chip: string | undefined;
      readonly thread: string | undefined;
      readonly postsAsk: boolean;
      readonly agent: string | undefined;
      readonly sent: SentWords | undefined;
      readonly opensAgent: boolean;
      readonly runOn: string | undefined;
      readonly standing: CallStanding;
      readonly checked: boolean;
      readonly open: boolean;
      readonly body: readonly CallBodyBlock[];
      readonly cut: AgentPartCut | undefined;
      readonly answered: readonly ShownMedia[];
    }
  | {
      readonly kind: typeof TRANSCRIPT_ITEM.WORKER;
      readonly callId: string;
      readonly job: string;
      readonly pair: string | undefined;
      readonly harness: ModelProvider | undefined;
      readonly standing: CallStanding;
      readonly checked: boolean;
      readonly startedAt: number | undefined;
      readonly failure: string | undefined;
      readonly native: boolean;
      readonly task: string;
      readonly open: boolean;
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
      readonly workShown?: boolean | undefined;
    }
  | {
      readonly kind: typeof TRANSCRIPT_ITEM.TODOS;
      readonly callId: string;
      readonly summary: string;
      readonly standing: CallStanding;
      readonly checked: boolean;
      readonly open: boolean;
      readonly todos: AgentTodos["todos"];
      readonly live: boolean;
      readonly body: readonly CallBodyBlock[];
    }
  | {
      readonly kind: typeof TRANSCRIPT_ITEM.FOOT;
      readonly words: string;
      readonly copy: string;
      readonly spoken?: boolean | undefined;
    }
  | {
      readonly kind: typeof TRANSCRIPT_ITEM.CALL_MARK;
      readonly end: typeof CALL_ITEM.START | typeof CALL_ITEM.END;
      readonly caller: { readonly name: string; readonly address: string | undefined } | undefined;
      readonly words: string;
      readonly detail: string | undefined;
      readonly at: number | undefined;
    }
  | {
      readonly kind: typeof TRANSCRIPT_ITEM.WORKING;
      readonly words: string;
      readonly persistent?: PersistentWorking | undefined;
      readonly waiting?: boolean | undefined;
      readonly chat?: boolean | undefined;
      readonly workShown?: boolean | undefined;
    }
  | {
      readonly kind: typeof TRANSCRIPT_ITEM.END;
      readonly words: string;
      readonly failed: boolean;
      readonly press: EndPress | undefined;
    }
  | {
      readonly kind: typeof TRANSCRIPT_ITEM.RULE;
      readonly words: string;
      readonly look?: RuleLook | undefined;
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
      readonly fold: GitHubLineFold;
      readonly open: boolean;
      readonly copy: string;
    }
  | {
      readonly kind: typeof TRANSCRIPT_ITEM.CARRY_ON;
      readonly line: string;
      readonly sent: string;
      readonly open: boolean;
    }
  | {
      readonly kind: typeof TRANSCRIPT_ITEM.PULL_REQUEST;
      readonly number: number;
      readonly title: string;
      readonly url: string;
      readonly state: PullRequestMarkState;
      readonly additions: number | undefined;
      readonly deletions: number | undefined;
    }
  | { readonly kind: typeof TRANSCRIPT_ITEM.SETUP; readonly result: SetupResult }
  | { readonly kind: typeof TRANSCRIPT_ITEM.NOTICE; readonly notice: TranscriptNotice }
  | {
      readonly kind: typeof TRANSCRIPT_ITEM.GAP;
      readonly before: GapCursor;
    }
);

export type GapCursor = string | number;

interface TranscriptGap {
  readonly before: string;
  readonly below: string;
}

interface ChatGap {
  readonly above: number;
  readonly below: number;
}

export interface TranscriptToggles {
  readonly folds: ReadonlyMap<string, ReadonlySet<string>>;
  readonly calls: ReadonlySet<string>;
  readonly thoughts: OpenedThoughts;
  readonly liveWork: boolean;
}

type OpenedThoughts = ReadonlyMap<
  ChatWorkPlace | undefined,
  ReadonlyMap<string, ReadonlyMap<string, ReadonlySet<number | undefined>>>
>;

export const NO_TOGGLES: TranscriptToggles = {
  folds: new Map(),
  calls: new Set(),
  thoughts: new Map(),
  liveWork: false,
};

export interface PersistentWorking {
  readonly startedAt: number | undefined;
  readonly sleeping: boolean;
}

export interface TranscriptReading {
  readonly writing: boolean;
  readonly persistent?: { readonly startedAt: number | undefined } | undefined;
  readonly readerId: string | undefined;
  readonly toggles: TranscriptToggles;
  readonly now: number;
  readonly pullRequests: readonly AgentPullRequest[];
  readonly wholePart?: ((cut: AgentPartCut) => WholePartRead | undefined) | undefined;
  readonly origin?: TranscriptOrigin | undefined;
  readonly brief?: AgentBrief | undefined;
  readonly worker?: boolean | undefined;
  readonly placeAddress?: ((place: LinkDestination) => string | undefined) | undefined;
  readonly managerAgentId?: string | undefined;
  readonly waitingCalls?: ReadonlySet<string> | undefined;
  readonly askingThreads?: ReadonlySet<string> | undefined;
  readonly workers?: ReadonlyMap<string, AgentSubagentStanding> | undefined;
  readonly delegations?: ReadonlyMap<string, number> | undefined;
  readonly calls?: readonly AgentStandingCall[] | undefined;
  readonly memberName?: ((userId: string) => string | undefined) | undefined;
  readonly gaps?: readonly TranscriptGap[] | undefined;
}

interface ChatReading extends Omit<TranscriptReading, "origin" | "brief" | "worker" | "gaps"> {
  readonly chatGaps?: readonly ChatGap[] | undefined;
  readonly greeting?: string | undefined;
  readonly heads?: Set<string> | undefined;
  readonly sending?: readonly ManagerChatSending[] | undefined;
  readonly managerName?: string | undefined;
  readonly readerName?: string | undefined;
  readonly newAfter?: number | undefined;
  readonly newOverOwn?: boolean | undefined;
  readonly newLine?: string | undefined;
  readonly threadReasons?: ReadonlyMap<string, ThreadReason> | undefined;
  readonly asks?:
    | readonly ChatThreadAsk<Pick<InboxItem, "id" | "key"> & { readonly title?: string }>[]
    | undefined;
  readonly readerThreads?: ReaderThreadsReading | undefined;
  readonly inboxReactions?: InboxReactions | undefined;
}

type InboxReactions = (messageId: string) => readonly ManagerChatReactionCount[] | undefined;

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
  readonly open?:
    | {
        readonly root: string;
        readonly summary: Pick<ManagerChatThreadSummary, "count" | "lastAt" | "asked">;
      }
    | undefined;
}

interface TodosReading {
  readonly lists: ReadonlyMap<string, AgentTodos["todos"]>;
  readonly live: string | undefined;
}

interface ChatThreadsReading {
  readonly reasons: ReadonlyMap<string, ThreadReason>;
  readonly asks: readonly ChatThreadAsk<Pick<InboxItem, "key">>[];
  readonly summaries: ReadonlyMap<string, ManagerChatThreadSummary>;
  readonly sending?: readonly ManagerChatSending[] | undefined;
  readonly readerName?: string | undefined;
}

type ItemsReading = TranscriptReading & {
  readonly computerApps: ComputerApps;
  readonly askPosts: ReadonlySet<string>;
  readonly goals: ReadonlySet<string>;
  readonly todos: TodosReading;
};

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

const ORIGIN_WORDS = {
  AUTOMATION: "Automation",
  DELETED: "(deleted)",
  RUN_BY: "Run by",
  ISSUE: "issue",
} as const;

const RUN_REACH_MS = 5 * 60 * 1000;

const BLOCK_LINES = 40;

const ERROR_TITLE = "Error";

function cutLines(text: string): string {
  const lines = text.trimEnd().split("\n");

  return lines.length <= BLOCK_LINES ? lines.join("\n") : lines.slice(0, BLOCK_LINES).join("\n");
}

function foldTurned(toggles: TranscriptToggles, place: TranscriptPlace): boolean {
  return toggles.folds.get(place.message)?.has(place.row) === true;
}

function thoughtOpened(toggles: TranscriptToggles, place: TranscriptPlace): boolean {
  const { work, message, row, member } = place;

  return toggles.thoughts.get(work)?.get(message)?.get(row)?.has(member) === true;
}

function pieceOf(place: TranscriptPlace, piece: TranscriptPiece): TranscriptPlace {
  return { ...place, piece };
}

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

function standingOf(state: ToolPartState, refused: boolean): CallStanding {
  if (state === TOOL_PART_STATE.OUTPUT_ERROR || refused) return CALL_STANDING.FAILED;

  return state === TOOL_PART_STATE.OUTPUT_AVAILABLE ? CALL_STANDING.DONE : CALL_STANDING.RUNNING;
}

function unknownOutcome(output: WireValue | undefined): boolean {
  return isRecord(output) && output.status === UNKNOWN_ACTION_STATUS;
}

function showedPictures(part: Extract<AgentPart, { kind: typeof AGENT_PART.TOOL }>): boolean {
  return (
    isShowMediaTool(part.tool) &&
    part.state === TOOL_PART_STATE.OUTPUT_AVAILABLE &&
    isRecord(part.output) &&
    part.output.status === "accepted"
  );
}

type ItemBase = Pick<TranscriptItem, "place" | "depth">;

const STARTED_BY = {
  YOU: ", started by you",
  MEMBER: (name: string) => `, started by ${name}`,
} as const;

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

function saidAgentOf(sentBy: AgentSender | undefined): SaidAgent | undefined {
  if (sentBy?.agent !== true) return undefined;

  return {
    agentId: sentBy.agentId,
    harness: sentBy.model === undefined ? undefined : providerOf(sentBy.model),
  };
}

const PICTURE_TYPES: ReadonlySet<string> = new Set([
  ...Object.values(PICTURE_TYPE),
  AGENT_ATTACHMENT_TYPE.GIF,
]);

export interface SaidPicture {
  readonly key: string;
  readonly name: string;
  readonly url: string | undefined;
  readonly pictureId: string | undefined;
  readonly size?: MediaSize | undefined;
}

function saidPictures(chips: readonly MessageFileChip[]): readonly SaidPicture[] {
  return chips.flatMap((file, index): SaidPicture[] =>
    PICTURE_TYPES.has(file.mediaType)
      ? [
          {
            key: String(index),
            name: file.name,
            url: file.pictureId === undefined && file.url !== "" ? file.url : undefined,
            pictureId: file.pictureId,
            ...(file.width === undefined || file.height === undefined
              ? undefined
              : { size: { width: file.width, height: file.height } }),
          },
        ]
      : [],
  );
}

export interface PlacedPictures<Placed = SaidPicture> {
  readonly pictures: readonly Placed[];
  readonly wordPictures: ReadonlyMap<string, Placed> | undefined;
}

function placedPictures<Placed extends { readonly name: string }>(
  words: string,
  all: readonly Placed[],
  person: boolean,
): PlacedPictures<Placed> {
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

export interface SaidFile {
  readonly key: string;
  readonly name: string;
  readonly mediaType: string;
  readonly base64: string | undefined;
  readonly size: string | undefined;
}

function saidWords(base64: string): string | undefined {
  try {
    return attachmentText(base64);
  } catch {
    return undefined;
  }
}

function saidSize(file: FileChip, base64: string): string {
  const words = attachmentView(file) === ATTACHMENT_VIEW.TEXT ? saidWords(base64) : undefined;

  return words === undefined ? sizeLabel(base64) : linesLabel(words);
}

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

const PERSON_FILES: MarkedPicturesOf<MessageFileChip> = {
  nameOf: (file) => file.name,
  isPicture: (file) => PICTURE_TYPES.has(file.mediaType),
  renamed: (file, name) => ({ ...file, name }),
};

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

const THREAD_CHIP_WORDS = "thread";

function leadOf(lead: LineLead, sender: string | undefined): string {
  return sender === undefined ? lead.OWN : lead.AFTER_NAME;
}

interface SaidReading {
  readonly words: string;
  readonly head: SaidHead | undefined;
}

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

function saidItem(
  line: AgentTranscriptMessage,
  base: ItemBase,
  reading: TranscriptReading,
  before?: AgentTranscriptMessage,
): TranscriptItem {
  const carryOn = carryOnItem(line, base, reading);

  if (carryOn !== undefined) return carryOn;
  const github = githubLineOf(line);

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

  const own =
    line.sentBy === undefined ||
    (line.sentBy.userId !== undefined && line.sentBy.userId === reading.readerId);

  const sender = own ? undefined : line.sentBy?.name;

  const from = suggestionFrom(line, reading, sender);
  const said = messageWords(line);
  const words = agentMessageOf(line) === undefined ? said : (agentMessageWords(said) ?? said);
  const started = from !== undefined && suggestionStartOf(line) !== undefined;
  const steered = saidReadingOf(line, words, sender, reading, before);

  const shown = from === undefined ? steered.words : suggestionWords(words);
  const chips = messageFileChips(line);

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
    agent: started || own ? undefined : saidAgentOf(line.sentBy),
    from,
    head: steered.head,
    by: sender === undefined ? undefined : line.sentBy?.userId,
    via: started ? undefined : line.sentBy?.via,
    at: line.sentAt,
    stamp: undefined,
    joinsAbove: false,
    joinsBelow: false,
  };
}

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
    received: true,
    by: undefined,
    at: line.sentAt,
    stamp: undefined,
    joinsAbove: false,
    joinsBelow: false,
    from: origin.from,
    body: origin.body,
    card: {
      lead: CARD_LEAD.PROMPT,
      title: cardTitle(words),
      open: foldTurned(toggles, base.place),
    },
  };
}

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

function linePlace(message: string, row: string): TranscriptPlace {
  return { message, row, member: undefined, piece: TRANSCRIPT_PIECE.LINE };
}

function calledThread(
  part: Extract<AgentPart, { kind: typeof AGENT_PART.TOOL }>,
): string | undefined {
  const target = toolTarget(part);

  return target?.kind === TOOL_TARGET.INBOX ? target.item : undefined;
}

function askPostThread(
  part: Extract<AgentPart, { kind: typeof AGENT_PART.TOOL }>,
): string | undefined {
  return isRecord(part.input) && isRecord(part.input.ask) ? calledThread(part) : undefined;
}

function namedEmoji(name: string | undefined): string | undefined {
  return name === undefined ? undefined : emojiIndex().byName(name)?.emoji;
}

function callNaming(
  view: ToolCallView,
): Pick<Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.CALL }>, "line" | "chip"> {
  if (view.reaction !== undefined) {
    const unknown = namedEmoji(view.reaction) === undefined ? view.reaction : undefined;
    const line = callLine(view.kind, view.subject, view.description);

    return { line: reactionLine(line, unknown), chip: undefined };
  }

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

const UNNAMED_AGENT = "Agent";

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
  const failed = standing === CALL_STANDING.FAILED || callRefused(part.output);
  const sent = failed ? undefined : sentWords(part.tool, part.input);
  const name = called?.title ?? (sent === undefined ? undefined : UNNAMED_AGENT);

  if (name === undefined) return undefined;

  const agent =
    called?.id === undefined
      ? undefined
      : reading.placeAddress?.({ kind: LINK_DESTINATION.AGENT, agentId: called.id });

  return {
    line: agentCallLine(view.kind, view.subject),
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
      checked: part.state === TOOL_PART_STATE.OUTPUT_AVAILABLE && !unknownOutcome(part.output),
      open,
      todos,
      live: reading.todos.live === part.callId,
      body:
        open && part.errorText !== undefined ? [{ title: ERROR_TITLE, text: part.errorText }] : [],
    },
  ];
}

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

  const settled = read?.state === WHOLE_PART.FAILED || read?.state === WHOLE_PART.WHOLE;

  return [
    settled
      ? { ...item, words: thoughtWords(cutPartText(cut)), cut: undefined }
      : { ...item, words: "", cut },
  ];
}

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
  const inBody = part.tool === AGENT_TOOL.COMPUTER;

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
            ...shownSizeOf(each.picture.width, each.picture.height),
          },
        ]
      : [],
  );

  const media: readonly ShownMedia[] = [
    ...pictures.map(({ picture, caption, name }) => ({
      id: picture?.id,
      caption,
      label: caption === "" ? name : caption,
      kind: picture === undefined ? SHOWN_MEDIA.PICTURE : shownKindOf(picture.mediaType),
      ...shownSizeOf(picture?.width, picture?.height),
      ...(picture?.marks === undefined ? undefined : { marks: picture.marks }),
    })),
    ...recordedVideosOf(part.tool, part.output).map(({ picture, caption, name }) => ({
      id: picture.id,
      caption,
      label: caption === "" ? name : caption,
      kind: SHOWN_MEDIA.VIDEO,
      ...(picture.marks === undefined ? undefined : { marks: picture.marks }),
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
    appIcon: view.appIcon ?? reading.computerApps.byCall.get(part.callId)?.icon,
    emoji: namedEmoji(view.reaction),
    ...(named ?? { ...callNaming(view), agent: undefined, sent: undefined, opensAgent: false }),
    thread: calledThread(part),
    postsAsk: askedOfReader(part, view, reading),
    runOn: callPlace(view, CALL_MARK.LEADS),
    standing,
    checked: standing === CALL_STANDING.DONE && limit === undefined && !unknownOutcome(part.output),
    open,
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

  if (opened.length > 0) return [...page, ...opened, ...mediaItem];

  if (
    page.length > 0 &&
    call.kind === TRANSCRIPT_ITEM.CALL &&
    call.standing === CALL_STANDING.DONE &&
    !open
  )
    return [...page, ...mediaItem];

  return [call, ...limited, ...page, ...mediaItem];
}

function pairWords(choice: ModelChoice): string {
  const model = modelLabel(choice.model);

  return choice.effort === NO_EFFORT ? model : `${model} ${effortLabel(choice.effort)}`;
}

function jobOf(view: DelegationView): string {
  return view.title ?? (cardTitle(view.task) || CALL_WORDS[CALL_KIND.WORKER].verb);
}

export interface DelegatedWorker {
  readonly task: string;
  readonly job: string;
  readonly pair: string | undefined;
}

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
      checked:
        state === TOOL_PART_STATE.OUTPUT_AVAILABLE &&
        standing?.status !== AGENT_STATUS.CANCELED &&
        limit === undefined &&
        !unknownOutcome(part.output),
      startedAt: standing?.startedAt ?? reading.delegations?.get(part.callId),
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
    open: reason !== undefined && foldTurned(toggles, place),
  };
}

function noticeItems(
  part: AgentPart,
  base: ItemBase,
  reading: ItemsReading,
): readonly TranscriptItem[] {
  const notice = noticeOf(part, base.place, reading);

  return notice === undefined ? [] : [{ ...base, kind: TRANSCRIPT_ITEM.NOTICE, notice }];
}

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
      return {
        kind: TRANSCRIPT_NOTICE.LINE,
        mark: NOTICE_MARK.MOVED,
        words: movedWords(movedTo(part.mark, undefined)),
      };
    case AGENT_PART.FOLDER_FALLBACK:
      return {
        kind: TRANSCRIPT_NOTICE.LINE,
        mark: NOTICE_MARK.FOLDER_FALLBACK,
        words: folderFallbackWords(part.notice),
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

function usageLimitNotice(notice: UsageLimitNotice, now: number, next: boolean): TranscriptNotice {
  return {
    kind: TRANSCRIPT_NOTICE.USAGE_LIMIT,
    title: usageLimitTitle(notice),
    next: next ? usageLimitNext(notice, now) : undefined,
    pause: next && usageLimitPauseStanding(notice, now),
  };
}

export function standsUsagePause(items: readonly TranscriptItem[]): boolean {
  return items.some(
    (item) =>
      item.kind === TRANSCRIPT_ITEM.NOTICE &&
      item.notice.kind === TRANSCRIPT_NOTICE.USAGE_LIMIT &&
      item.notice.pause,
  );
}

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
    case AGENT_PART.FOLDER_FALLBACK:
    case AGENT_PART.CONNECTION_LOST:
    case AGENT_PART.GOAL:
    case AGENT_PART.USAGE_LIMIT:
      return noticeItems(part, base, reading);
    default:
      return [];
  }
}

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

function joinsRun(last: SaidItem, next: SaidItem): boolean {
  if (last.from !== undefined || next.from !== undefined || next.body !== undefined) return false;

  if (last.card !== undefined || next.card !== undefined) return false;

  if (last.settled !== undefined || next.settled !== undefined) return false;

  if (last.by !== next.by || last.sender !== next.sender) return false;

  if (last.via?.clientId !== next.via?.clientId) return false;

  if (last.at === undefined || next.at === undefined) return false;

  return next.at >= last.at && next.at - last.at <= RUN_REACH_MS;
}

function crossesDay(last: number | undefined, next: number | undefined): boolean {
  return last !== undefined && next !== undefined && !sameDay(last, next);
}

function inChatRuns(
  items: readonly TranscriptItem[],
  now: number,
  chatRuns: ReadonlyMap<string, ChatRunPlace>,
): readonly TranscriptItem[] {
  let lastAt: number | undefined;
  let saidAbove: SaidItem | undefined;

  const timed = items.map((item): TranscriptItem => {
    if (item.kind !== TRANSCRIPT_ITEM.SAID) return item;

    const settledBefore = saidAbove?.settled !== undefined;
    saidAbove = item;

    const runs =
      chatRuns.get(item.place.message)?.opens === false &&
      item.settled === undefined &&
      !settledBefore;

    const joinsAbove = runs && !crossesDay(lastAt, item.at);
    lastAt = item.at ?? lastAt;

    return saidInRun(item, joinsAbove, true);
  });

  const joined = timed.map((item, index): TranscriptItem => {
    const after = timed[index + 1];

    if (item.kind !== TRANSCRIPT_ITEM.SAID || after?.kind !== TRANSCRIPT_ITEM.SAID) return item;

    return { ...item, joinsBelow: after.joinsAbove };
  });

  return withDayRules(joined, now);
}

function saidInRun(item: SaidItem, joinsAbove: boolean, chat: boolean): SaidItem {
  const stamp = !joinsAbove && item.at !== undefined ? timeOfDayText(item.at) : undefined;

  return { ...item, joinsAbove, stamp, chat };
}

function headAt(item: TranscriptItem): number | undefined {
  if (item.opensTurn !== undefined) return item.opensTurn.at;

  if (item.kind !== TRANSCRIPT_ITEM.SAID || item.joinsAbove) return undefined;

  return item.at;
}

function dayRuleItem(over: TranscriptItem, at: number, now: number): TranscriptItem {
  return {
    place: pieceOf(over.place, TRANSCRIPT_PIECE.DAY),
    depth: 0,
    kind: TRANSCRIPT_ITEM.RULE,
    words: dayRuleText(at, now),
    look: RULE_LOOK.DAY,
  };
}

function withDayRules(items: readonly TranscriptItem[], now: number): readonly TranscriptItem[] {
  let day: number | undefined;

  return items.flatMap((item) => {
    const at = headAt(item);

    if (at === undefined || (day !== undefined && sameDay(day, at))) return [item];
    day = at;

    return [dayRuleItem(item, at, now), item];
  });
}

export type MessageLinkOf = (messageId: string) => string | undefined;

export function deliveredMessageLink(
  link: MessageLinkOf | undefined,
  inFlight: ReadonlySet<string>,
): MessageLinkOf | undefined {
  if (link === undefined) return undefined;

  return (messageId) => (inFlight.has(messageId) ? undefined : link(messageId));
}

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

const GREETING_PLACE = linePlace("greeting", "greeting");

function workItems(
  parts: readonly AgentPart[],
  message: string,
  work: ChatWorkPlace,
  moving: boolean,
  reading: ItemsReading,
): readonly TranscriptItem[] {
  return rowItems(workRows(parts, moving), message, 1, reading, work);
}

function greetingItems(
  greeting: string | undefined,
  managerName: string | undefined,
  at: number,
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
      at,
      stamp: undefined,
      joinsAbove: false,
      joinsBelow: false,
    },
  ];
}

const UNDER_WRITER: ReadonlySet<TranscriptItem["kind"]> = new Set([
  TRANSCRIPT_ITEM.WORDS,
  TRANSCRIPT_ITEM.THOUGHT,
  TRANSCRIPT_ITEM.CALL,
  TRANSCRIPT_ITEM.WORKER,
  TRANSCRIPT_ITEM.FOLD,
  TRANSCRIPT_ITEM.MEDIA,
  TRANSCRIPT_ITEM.PAGE,
  TRANSCRIPT_ITEM.PULL_REQUEST,
  TRANSCRIPT_ITEM.SETUP,
  TRANSCRIPT_ITEM.TODOS,
  TRANSCRIPT_ITEM.CARRY_ON,
  TRANSCRIPT_ITEM.FOOT,
]);

function underWriter(
  items: readonly TranscriptItem[],
  startedAt: number | undefined,
): readonly TranscriptItem[] {
  const first = items.findIndex((item) => UNDER_WRITER.has(item.kind));

  const head: TurnHead = { at: startedAt };

  return items.map((item, at) => {
    if (!UNDER_WRITER.has(item.kind)) return item;

    return { ...item, underWriter: true, opensTurn: at === first ? head : undefined };
  });
}

const NO_CALLS: readonly AgentStandingCall[] = [];

const UNNAMED_CALLER = "Someone";

type CallMarkEnd = typeof CALL_ITEM.START | typeof CALL_ITEM.END;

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

function gapItem(below: string, before: GapCursor): TranscriptItem {
  return {
    place: pieceOf(linePlace(below, below), TRANSCRIPT_PIECE.GAP),
    depth: 0,
    kind: TRANSCRIPT_ITEM.GAP,
    before,
  };
}

function transcriptGapsOver(
  placed: readonly PlacedMessage[],
  gaps: readonly TranscriptGap[] | undefined,
): ReadonlyMap<string, readonly TranscriptGap[]> {
  const over = new Map<string, TranscriptGap[]>();

  for (const gap of gaps ?? []) {
    const under = placed.findIndex(
      ({ message, arrived }) =>
        message.id === gap.below || arrived.some((line) => line.id === gap.below),
    );

    const past = under === -1 ? undefined : placed[under + 1];

    if (past === undefined) continue;
    over.set(past.message.id, [...(over.get(past.message.id) ?? []), gap]);
  }

  return over;
}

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

function placedItems(
  { message, arrived }: PlacedMessage,
  before: AgentTranscriptMessage | undefined,
  reading: ItemsReading,
  head: string | undefined,
  briefLead: CardLead | undefined,
  moving: boolean,
  running: ReadonlyMap<string, ToolPartState>,
  delegated: boolean,
): readonly TranscriptItem[] {
  const { origin } = reading;

  if (message.role === MESSAGE_ROLE.USER) {
    const base = { place: linePlace(message.id, message.id), depth: 0 };

    if (message.id !== head) return [saidItem(message, base, reading, before)];

    return [
      origin !== undefined
        ? originItem(message, base, origin, reading.toggles)
        : briefLead === undefined
          ? saidItem(message, base, reading)
          : briefItem(message, base, reading, briefLead),
    ];
  }

  const rows = agentRows(message, moving, {
    workers: running,
    arrived,
    delegated,
  });

  const own = isAgentTurn(message);

  const stretches = turnStretches(rows);

  const turn = stretches.flatMap((stretch, at) =>
    stretch.line === undefined
      ? own
        ? underWriter(
            rowItems(stretch.rows, message.id, 0, reading),
            at === 0 ? message.startedAt : stretches[at - 1]?.line?.sentAt,
          )
        : rowItems(stretch.rows, message.id, 0, reading)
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

  const foot: readonly TranscriptItem[] =
    moving || startedAt === undefined || finishedAt === undefined
      ? []
      : [
          {
            place: { ...linePlace(message.id, message.id), piece: TRANSCRIPT_PIECE.FOOT },
            depth: 0,
            kind: TRANSCRIPT_ITEM.FOOT,
            words: workedForText(startedAt, finishedAt, reading.now),
            copy: messageWords(message),
          },
        ];

  return [...turn, ...foot];
}

function workingItem(
  last: string,
  reading: TranscriptReading,
  messages: readonly AgentTranscriptMessage[],
): TranscriptItem {
  const persistent =
    reading.persistent === undefined
      ? undefined
      : { startedAt: reading.persistent.startedAt, sleeping: sleepsNow(messages) };

  return {
    place: { ...linePlace(last, last), piece: TRANSCRIPT_PIECE.WORKING },
    depth: 0,
    kind: TRANSCRIPT_ITEM.WORKING,
    words: persistent === undefined ? WORKING_LINE : persistentStatusWords(persistent.sleeping),
    ...(persistent === undefined ? undefined : { persistent }),
  };
}

interface PlacedRun {
  readonly end: number;
  readonly day: number | undefined;
  readonly timedNotice: boolean;
}

export interface TranscriptItemsCache {
  readonly items: readonly TranscriptItem[];
  readonly reading: ItemsReading;
  readonly placed: readonly PlacedMessage[];
  readonly runs: readonly PlacedRun[];
  readonly marks: CallMarks;
  readonly gaps: ReadonlyMap<string, readonly TranscriptGap[]>;
  readonly delegated: ReadonlySet<string>;
  readonly head: string | undefined;
  readonly writing: string | undefined;
}

function sameEntries<T>(
  previous: readonly T[] | undefined,
  next: readonly T[] | undefined,
  same: (a: T, b: T) => boolean,
): boolean {
  if (previous === next) return true;

  if (previous === undefined || next === undefined) return false;

  return (
    previous.length === next.length &&
    previous.every((item, at) => {
      const other = next[at];

      return other !== undefined && same(item, other);
    })
  );
}

function sameMembers<T>(previous: ReadonlySet<T>, next: ReadonlySet<T>): boolean {
  return previous.size === next.size && [...previous].every((item) => next.has(item));
}

const TRANSCRIPT_READING_KEYS = {
  readerId: true,
  toggles: true,
  pullRequests: true,
  wholePart: true,
  origin: true,
  brief: true,
  worker: true,
  placeAddress: true,
  managerAgentId: true,
  waitingCalls: true,
  askingThreads: true,
  workers: true,
  delegations: true,
  calls: true,
  memberName: true,
  gaps: true,
} satisfies Record<keyof Omit<TranscriptReading, "now" | "writing" | "persistent">, true>;

function isTranscriptReadingKey(key: string): key is keyof typeof TRANSCRIPT_READING_KEYS {
  return Object.hasOwn(TRANSCRIPT_READING_KEYS, key);
}

function sameReading(previous: ItemsReading, next: ItemsReading): boolean {
  const { now, computerApps, askPosts, goals, todos } = next;

  return (
    sameDay(previous.now, now) &&
    Object.keys(TRANSCRIPT_READING_KEYS)
      .filter(isTranscriptReadingKey)
      .every((key) => Object.is(previous[key], next[key])) &&
    sameMembers(previous.askPosts, askPosts) &&
    sameEntries([...previous.goals], [...goals], Object.is) &&
    previous.todos.live === todos.live &&
    previous.computerApps.byCall.size === computerApps.byCall.size &&
    [...previous.computerApps.byCall].every(
      ([id, app]) => computerApps.byCall.has(id) && computerApps.byCall.get(id)?.icon === app.icon,
    )
  );
}

function sameCallStart(a: CallSpan, b: CallSpan): boolean {
  return (
    a.callId === b.callId &&
    a.startedAt === b.startedAt &&
    a.caller?.name === b.caller?.name &&
    a.caller?.userId === b.caller?.userId &&
    a.caller?.agent === b.caller?.agent &&
    a.caller?.agentId === b.caller?.agentId &&
    a.caller?.kind === b.caller?.kind &&
    a.caller?.automationId === b.caller?.automationId
  );
}

function sameCallEnd(a: CallSpan, b: CallSpan): boolean {
  return sameCallStart(a, b) && a.lengthMs === b.lengthMs;
}

function sameTodosAt(
  message: AgentTranscriptMessage,
  previous: TodosReading,
  next: TodosReading,
): boolean {
  return (
    previous.lists === next.lists ||
    agentParts(message).every(
      (part) =>
        !isTodos(part) ||
        part.tool === AGENT_TOOL.WRITE_TODOS ||
        previous.lists.get(part.callId) === next.lists.get(part.callId),
    )
  );
}

function sameNoticesAt(message: AgentTranscriptMessage, before: number, now: number): boolean {
  return agentParts(message).every((part) => {
    switch (part.kind) {
      case AGENT_PART.CONNECTION_LOST:
        return (
          connectionLostCaption(part.notice, before) === connectionLostCaption(part.notice, now)
        );
      case AGENT_PART.USAGE_LIMIT:
        return (
          usageLimitNext(part.notice, before) === usageLimitNext(part.notice, now) &&
          usageLimitPauseStanding(part.notice, before) === usageLimitPauseStanding(part.notice, now)
        );
      default:
        return true;
    }
  });
}

function reusablePlaced(
  previous: TranscriptItemsCache,
  next: Omit<TranscriptItemsCache, "items" | "runs">,
  at: number,
): boolean {
  const before = previous.placed[at];
  const after = next.placed[at];

  if (before === undefined || after === undefined || before.message !== after.message) return false;
  const { message } = after;
  const { id } = message;

  return (
    (previous.writing === id) === (next.writing === id) &&
    (previous.head === id) === (next.head === id) &&
    previous.delegated.has(id) === next.delegated.has(id) &&
    sameEntries(before.arrived, after.arrived, Object.is) &&
    sameEntries(previous.gaps.get(id), next.gaps.get(id), Object.is) &&
    sameEntries(previous.marks.opens.get(id), next.marks.opens.get(id), sameCallStart) &&
    sameEntries(previous.marks.closes.get(id), next.marks.closes.get(id), sameCallEnd) &&
    sameTodosAt(message, previous.reading.todos, next.reading.todos) &&
    (previous.reading.now === next.reading.now ||
      previous.runs[at]?.timedNotice !== true ||
      sameNoticesAt(message, previous.reading.now, next.reading.now))
  );
}

function runOver(
  items: TranscriptItem[],
  tail: readonly TranscriptItem[],
  day: number | undefined,
  now: number,
): number | undefined {
  for (const raw of tail) {
    const above = items.at(-1);

    const joinsAbove =
      above?.kind === TRANSCRIPT_ITEM.SAID &&
      raw.kind === TRANSCRIPT_ITEM.SAID &&
      joinsRun(above, raw) &&
      !crossesDay(above.at, raw.at);

    const item = raw.kind === TRANSCRIPT_ITEM.SAID ? saidInRun(raw, joinsAbove, false) : raw;

    if (above?.kind === TRANSCRIPT_ITEM.SAID && above.joinsBelow !== joinsAbove) {
      items[items.length - 1] = { ...above, joinsBelow: joinsAbove };
    }

    const at = headAt(item);

    if (at !== undefined && (day === undefined || !sameDay(day, at))) {
      items.push(dayRuleItem(item, at, now));
      day = at;
    }

    items.push(item);
  }

  return day;
}

export function incrementalTranscriptItems(
  previous: TranscriptItemsCache | undefined,
  messages: readonly AgentTranscriptMessage[],
  reading: TranscriptReading,
): TranscriptItemsCache {
  const placed = placedMessages(messages);
  const read = itemsReading(reading, messages);
  const delegated = delegatedTurnsOf(placed);
  const marks = callMarksOf(placed, reading.calls ?? NO_CALLS);
  const gaps = transcriptGapsOver(placed, reading.gaps);

  const briefLead =
    reading.worker === true
      ? CARD_LEAD.WORKER
      : reading.brief === AGENT_BRIEF.DESCRIPTION
        ? CARD_LEAD.DESCRIPTION
        : undefined;

  const head =
    reading.origin === undefined && briefLead === undefined
      ? undefined
      : placed.find(({ message }) => message.role === MESSAGE_ROLE.USER)?.message.id;

  const newest = reading.writing
    ? placed.findLast(({ message }) => isAgentTurn(message))?.message
    : undefined;

  const writing = newest?.finishedAt === undefined ? newest?.id : undefined;
  const next = { reading: read, placed, marks, gaps, delegated, head, writing };

  let prefix = 0;

  if (previous !== undefined && sameReading(previous.reading, read)) {
    while (reusablePlaced(previous, next, prefix)) prefix++;
  }

  const runs = previous?.runs.slice(0, prefix) ?? [];
  const boundary = runs.at(-1);
  const items = previous?.items.slice(0, boundary?.end ?? 0) ?? [];
  let day = boundary?.day;

  const running = new Map(
    [...(reading.workers?.values() ?? [])].map(
      (standing) => [standing.callId, workerToolState(standing.status)] as const,
    ),
  );

  for (let at = prefix; at < placed.length; at++) {
    const row = placed[at];

    if (row === undefined) continue;
    const { id } = row.message;

    const tail = [
      ...(gaps.get(id) ?? []).map((gap) => gapItem(gap.below, gap.before)),
      ...(marks.opens.get(id) ?? []).map((span) => callMarkItem(span, CALL_ITEM.START, reading)),
      ...placedItems(
        row,
        placed[at - 1]?.message,
        read,
        head,
        briefLead,
        id === writing,
        running,
        delegated.has(id),
      ),
      ...(marks.closes.get(id) ?? []).map((span) => callMarkItem(span, CALL_ITEM.END, reading)),
    ];

    day = runOver(items, tail, day, reading.now);
    runs.push({
      end: items.length,
      day,
      timedNotice: tail.some(
        (item) =>
          item.kind === TRANSCRIPT_ITEM.NOTICE &&
          (item.notice.kind === TRANSCRIPT_NOTICE.CONNECTION_LOST ||
            (item.notice.kind === TRANSCRIPT_NOTICE.USAGE_LIMIT && item.notice.next !== undefined)),
      ),
    });
  }

  if (items.length > 0) {
    runOver(
      items,
      marks.opening.map((span) => callMarkItem(span, CALL_ITEM.START, reading)),
      day,
      reading.now,
    );
  }

  const last = items.at(-1);

  if (last?.kind === TRANSCRIPT_ITEM.SAID && last.joinsBelow) {
    items[items.length - 1] = { ...last, joinsBelow: false };
  }

  const lastMessage = placed.at(-1)?.message.id;

  if (reading.writing && lastMessage !== undefined) {
    items.push(workingItem(lastMessage, reading, messages));
  }

  return { ...next, items, runs };
}

export function transcriptItems(
  messages: readonly AgentTranscriptMessage[],
  reading: TranscriptReading,
): readonly TranscriptItem[] {
  return incrementalTranscriptItems(undefined, messages, reading).items;
}

const NO_REASONS: ReadonlyMap<string, ThreadReason> = new Map();

const NO_ITEMS: readonly TranscriptItem[] = [];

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

const CHAT_MEDIA_WORDS = {
  [SHOWN_MEDIA.PICTURE]: "Picture",
  [SHOWN_MEDIA.VIDEO]: "Recording",
  [SHOWN_MEDIA.AUDIO]: "Sound clip",
} as const satisfies Record<ShownMediaKind, string>;

type KeptChatFile = Extract<ManagerChatAttachment, { readonly id: string }>;

function keptChatFile(file: ManagerChatAttachment): file is KeptChatFile {
  return "id" in file;
}

function chatFileChip(file: ManagerChatAttachment): MessageFileChip {
  if (!keptChatFile(file)) return file;

  return {
    name: file.name ?? file.caption ?? "",
    mediaType: file.mediaType,
    url: "",
    pictureId: file.id,
    ...(file.width === undefined || file.height === undefined
      ? undefined
      : { width: file.width, height: file.height }),
  };
}

function placedMedia(
  text: string,
  kept: readonly KeptChatFile[],
  media: readonly ShownMedia[],
): readonly ChatPiece<ShownMedia>[] {
  return chatPieces(text, [...media.keys()], (index) => kept[index]?.at).map((piece) =>
    piece.kind === CHAT_PIECE.WORDS
      ? piece
      : { ...piece, pictures: piece.pictures.flatMap((index) => media[index] ?? []) },
  );
}

function chatShownMedia(files: readonly KeptChatFile[]): readonly ShownMedia[] {
  return files.map((file) => {
    const kind = shownKindOf(file.mediaType);
    const caption = file.caption ?? "";

    return {
      id: file.id,
      caption,
      label: caption === "" ? (file.name ?? CHAT_MEDIA_WORDS[kind]) : caption,
      kind,
      ...shownSizeOf(file.width, file.height),
      ...(file.marks === undefined ? undefined : { marks: file.marks }),
    };
  });
}

export type ChatPictureSource =
  | { readonly pictureId: string; readonly url?: undefined }
  | { readonly url: string; readonly pictureId?: undefined };

export interface ChatCardPicture {
  readonly key: string;
  readonly name: string;
  readonly source: ChatPictureSource;
  readonly alt: string;
  readonly caption: string | undefined;
  readonly at: number | undefined;
  readonly size: { readonly width: number; readonly height: number } | undefined;
}

function chatStill(file: ManagerChatAttachment): boolean {
  if (shownKindOf(file.mediaType) !== SHOWN_MEDIA.PICTURE) return false;

  return keptChatFile(file) || file.mediaType.startsWith("image/");
}

const CHAT_FILES: MarkedPicturesOf<ManagerChatAttachment> = {
  nameOf: (file) => chatFileChip(file).name,
  isPicture: (file) => chatStill(file) && PICTURE_TYPES.has(file.mediaType),
  renamed: (file, name) => ({ ...file, name }),
};

export function chatCardPictures(
  message: Pick<ManagerChatLiveMessage, "text" | "attachments" | "authorKind">,
): PlacedPictures<ChatCardPicture> & { readonly words: string } {
  const person = message.authorKind === MANAGER_CHAT_AUTHOR.PERSON;

  const { words, files } = person
    ? markedPictures(message.text, message.attachments, CHAT_FILES)
    : { words: message.text, files: message.attachments };

  const stills = files.flatMap((file, index): ChatCardPicture[] => {
    if (person ? !CHAT_FILES.isPicture(file) : !chatStill(file)) return [];

    if (!keptChatFile(file)) {
      return [
        {
          key: `${index}`,
          name: file.name,
          source: { url: file.url },
          alt: file.name,
          caption: undefined,
          at: undefined,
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
        caption: shown?.caption,
        at: file.at,
        size,
      },
    ];
  });

  return {
    words,
    ...placedPictures(words, stills, message.authorKind === MANAGER_CHAT_AUTHOR.PERSON),
  };
}

function chatSaidFiles(
  words: string,
  files: readonly ManagerChatAttachment[],
): PlacedPictures & { readonly files: readonly SaidFile[] } {
  const chips = files.map(chatFileChip);

  return { ...placedPictures(words, saidPictures(chips), false), files: saidFiles(chips) };
}

interface ChatWork {
  readonly shown: boolean | undefined;
  readonly items: readonly TranscriptItem[];
  readonly setup: readonly TranscriptItem[];
}

function chatWork(line: ManagerChatLine, view: ManagerChatView, reading: ItemsReading): ChatWork {
  const { message } = line;
  const work = line.work === undefined ? [] : (view.work.get(line.work) ?? []);

  if (work.length === 0) return { shown: undefined, items: [], setup: [] };
  const shown = foldTurned(reading.toggles, linePlace(message.id, message.id));

  return {
    shown,
    items: shown ? workItems(work, message.id, CHAT_WORK_PLACE.MESSAGE, false, reading) : [],
    setup: chatSetupItems(message.id, work),
  };
}

function chatSetupItems(message: string, parts: readonly AgentPart[]): readonly TranscriptItem[] {
  return parts.flatMap((part) => {
    const result = part.kind === AGENT_PART.TOOL ? setupResultOf(part.output) : undefined;

    if (result === undefined || part.kind !== AGENT_PART.TOOL) return [];

    return [
      {
        place: pieceOf(linePlace(message, part.callId), TRANSCRIPT_PIECE.SETUP),
        depth: 0,
        kind: TRANSCRIPT_ITEM.SETUP,
        result,
      },
    ];
  });
}

function senderAddress(
  manager: boolean,
  userId: string | undefined,
  reading?: TranscriptReading | undefined,
): string | undefined {
  if (manager) {
    return reading?.managerAgentId === undefined
      ? undefined
      : reading.placeAddress?.({ kind: LINK_DESTINATION.AGENT, agentId: reading.managerAgentId });
  }

  return userId === undefined
    ? undefined
    : reading?.placeAddress?.({ kind: LINK_DESTINATION.PERSON, userId });
}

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
    address: senderAddress(manager, userId, reading),
  };
}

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

function threadMarkOf(
  line: ManagerChatLine,
  view: ManagerChatView,
  threads: ChatThreadsReading,
  reading: TranscriptReading,
): ChatThreadMark {
  const root = line.message.threadRoot ?? line.message.id;
  const messages = (view.threads.get(root) ?? []).map(({ message }) => message);

  const summary = line.message.threadRoot === null ? threads.summaries.get(root) : undefined;

  const ids = new Set([root, ...messages.map(({ id }) => id), ...(summary?.asked ?? [])]);

  const asks = threads.asks.filter(({ item }) => {
    const asked = chatAskMessage(item);

    return asked !== undefined && ids.has(asked);
  });

  const pending: readonly PendingThreadReply[] | undefined =
    threads.sending === undefined
      ? undefined
      : threads.sending.flatMap((message): readonly PendingThreadReply[] => {
          if (message.threadRoot !== root || message.refused !== undefined) return [];
          const sentBy = message.sentBy ?? reading.readerId;

          return [
            {
              clientKey: message.clientKey,
              sentAt: message.sentAt,
              ...(sentBy === undefined ? undefined : { sentBy }),
              ...(threads.readerName === undefined
                ? undefined
                : { authorName: threads.readerName }),
            },
          ];
        });

  const replies = chatRowThreadReplies(messages, asks, summary, pending);
  const reason = threads.reasons.get(root);

  const words = replies.count > 0 ? repliesWords(replies.count) : "";

  return {
    root,
    said: [...ids],
    replies: replies.count,
    repliers: replies.repliers.map((replier) => replierSender(replier, reading)),
    words,
    reason,
  };
}

function slackMarkOf(message: ManagerChatLiveMessage): SlackMark | undefined {
  if (message.slackMirrored === true) return { address: message.slackThreadUrl };

  if (message.slackMessageUrl !== undefined) return { address: message.slackMessageUrl };

  return message.slackWritten === true ? { address: undefined } : undefined;
}

function chatLineItems(
  line: ManagerChatLine,
  view: ManagerChatView,
  reading: ItemsReading,
  threads: ChatThreadsReading | undefined,
): readonly TranscriptItem[] {
  const { message } = line;
  const text = message.text;
  const base = { place: linePlace(message.id, message.id), depth: 0 };

  const said = {
    ...base,
    kind: TRANSCRIPT_ITEM.SAID,
    words: text,
    settled: chatLineSettled(line),
    at: message.createdAt,
    stamp: undefined,
    joinsAbove: false,
    joinsBelow: false,
    channel: chatSenderOf(message, reading),
    thread: threads === undefined ? undefined : threadMarkOf(line, view, threads, reading),
    slack: slackMarkOf(message),
    editedAt: message.editedAt ?? undefined,
    reactions: message.reactions ?? [],
  } as const;

  const answer = chatAnswerShown(line);
  const answered = answer === undefined ? undefined : { answer };

  if (message.authorKind === MANAGER_CHAT_AUTHOR.PERSON) {
    const own = message.authorUserId !== null && message.authorUserId === reading.readerId;

    return [
      {
        ...said,
        ...answered,
        ...personSaid(text, message.attachments.map(chatFileChip)),
        sender: own ? undefined : message.authorName,
        received: !own,
        by: own ? undefined : (message.authorUserId ?? undefined),
        via: writeViaOf(message),
      },
    ];
  }

  const work = chatWork(line, view, reading);
  const kept = message.attachments.filter(keptChatFile);
  const media = chatShownMedia(kept);
  const carried = message.attachments.filter((file) => !keptChatFile(file));
  const placed = text === "" || media.length === 0 ? undefined : placedMedia(text, kept, media);

  return [
    {
      ...said,
      ...answered,
      ...chatSaidFiles(text, carried),
      shown: media.length === 0 || placed !== undefined ? undefined : media,
      placed,
      sender: undefined,
      received: true,
      manager: true,
      by: undefined,
      workShown: work.shown,
    },
    ...work.setup,
    ...work.items,
  ];
}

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

function sendingTo(
  sending: readonly ManagerChatSending[] | undefined,
  root: string | undefined,
): readonly ManagerChatSending[] {
  return (sending ?? []).filter((line) => line.threadRoot === root);
}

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

function newRuleItem(id: string): TranscriptItem {
  return {
    place: { ...linePlace(id, id), piece: TRANSCRIPT_PIECE.RULE },
    depth: 0,
    kind: TRANSCRIPT_ITEM.RULE,
    words: CHAT_NEW_WORDS,
    look: RULE_LOOK.NEW,
  };
}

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
      sending: reading.sending,
      readerName: reading.readerName,
    }),
  ]);

  const newest = view.top.at(-1)?.message;
  const going = sendingTo(reading.sending, undefined);
  const sending = chatSendingItems(going, view.sending.channel, reading);

  const first = view.top[0];

  const greeted =
    reading.greeting !== undefined &&
    first !== undefined &&
    first !== fresh &&
    !gaps.over.has(first.message.id) &&
    first.message.slackMirrored !== true &&
    first.message.authorKind === MANAGER_CHAT_AUTHOR.AGENT;

  const runs = new Map<string, ChatRunPlace>([
    ...view.top.map(
      (line) =>
        [
          line.message.id,
          line === first && greeted
            ? { ...line.place, opens: false }
            : line === fresh || gaps.over.has(line.message.id)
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

  const drawn = inChatRuns(
    [
      ...greetingItems(
        reading.greeting,
        reading.managerName,
        first?.message.createdAt ?? reading.now,
      ),
      ...items,
      ...gaps.after,
      ...sending.map(({ item }) => item),
    ],
    reading.now,
    runs,
  );

  if (!reading.writing) return drawn;
  const last = going.at(-1)?.clientKey ?? newest?.id ?? GREETING_PLACE.message;
  const liveShown = view.live.length > 0 && reading.toggles.liveWork;

  const line = managerWorkingLine(view, {
    working: true,
    name: reading.managerName ?? "",
    waiting: 0,
  });

  return [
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
  ];
}

function inboxReplyItem(
  item: Pick<InboxItem, "id">,
  message: InboxMessage,
  reading: ItemsReading,
  reactionsOf: InboxReactions | undefined,
  settled?: SettledSaid,
  named?: string,
): Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.SAID }> {
  const userId = message.member?.userId;
  const own = userId !== undefined && userId === reading.readerId;
  const name = message.member?.name ?? named ?? "";

  return {
    place: linePlace(message.id, message.id),
    depth: 0,
    kind: TRANSCRIPT_ITEM.SAID,
    words: message.text,
    settled,
    at: message.createdAt,
    stamp: undefined,
    joinsAbove: false,
    joinsBelow: false,
    channel: {
      name,
      manager: message.author !== INBOX_MESSAGE_AUTHOR.MEMBER,
      userId,
      address: senderAddress(message.author !== INBOX_MESSAGE_AUTHOR.MEMBER, userId, reading),
    },
    inbox: { itemId: item.id, messageId: message.id },
    reactions: reactionsOf?.(message.id),
    sender: own ? undefined : name,
    received: !own,
    by: own ? undefined : userId,
    via: message.author === INBOX_MESSAGE_AUTHOR.MEMBER ? message.via : undefined,
  };
}

function resolvedItems(
  item: Pick<InboxItem, "id"> & { readonly title?: string | undefined },
  thread: readonly InboxMessage[],
  resolve: ChatAskResolve,
  reading: ItemsReading,
  reactionsOf: InboxReactions | undefined,
): readonly TranscriptItem[] {
  const { note, closer } = resolve;

  if (note !== undefined)
    return [inboxReplyItem(item, note, reading, reactionsOf, SETTLED_SAID.RESOLVED)];

  const name = chatResolveShown(resolve, {
    agentName: "",
    readerId: reading.readerId,
    memberName: () => undefined,
  }).who.name;

  const bare: InboxMessage = {
    id: resolve.id,
    author: INBOX_MESSAGE_AUTHOR.MEMBER,
    text: "",
    createdAt: resolve.at,
    ...(closer === undefined ? undefined : { member: { userId: closer.userId, name } }),
  };

  const resolved = threadResolvedAsk(thread, resolve.key);
  const reply = inboxReplyItem(item, bare, reading, undefined, SETTLED_SAID.RESOLVED, name);

  return [
    resolved === undefined
      ? reply
      : {
          ...reply,
          answer: {
            ask: {
              ask: resolved,
              draft: EMPTY_INBOX_DRAFT,
              itemId: item.id,
              title: item.title ?? "",
              folded: true,
            },
          },
        },
  ];
}

function quietItem(
  key: string,
  quiet: ChatAskQuiet,
  managerName: string | undefined,
  reading?: TranscriptReading | undefined,
): TranscriptItem {
  const place = `quiet:${key}`;

  return {
    place: linePlace(place, place),
    depth: 0,
    kind: TRANSCRIPT_ITEM.SAID,
    words: quiet.why ?? "",
    settled: quiet.said,
    quiet: true,
    at: quiet.at,
    stamp: undefined,
    joinsAbove: false,
    joinsBelow: false,
    channel: {
      name: managerName ?? "",
      manager: true,
      userId: undefined,
      address: senderAddress(true, undefined, reading),
    },
    sender: undefined,
    received: true,
    manager: true,
    by: undefined,
  };
}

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
  const going = sendingTo(reading.sending, root);
  const sending = chatSendingItems(going, view.sending.channel, reading);
  const head = chatLineItems({ ...rootLine, place: CHAT_RUN_ALONE }, view, read, undefined);
  const reason = reading.threadReasons?.get(root);
  const gaps = chatGapsOver(replies, reading.chatGaps);

  const byId = new Map(replies.map((line) => [line.message.id, line] as const));

  const laid = chatThreadLinesWithQuiet(
    [rootLine.message, ...replies.map((line) => line.message)],
    reading.asks ?? [],
  ).filter((line) => line.kind !== CHAT_THREAD_LINE.CHAT || line.message.id !== root);

  const opened = new Set(
    laid.flatMap((line, index) =>
      line.kind === CHAT_THREAD_LINE.CHAT && chatLineOpens(line, laid[index - 1])
        ? [line.message.id]
        : [],
    ),
  );

  const lines = laid.flatMap((line) => {
    if (line.kind === CHAT_THREAD_LINE.QUIET)
      return [quietItem(line.key, line.quiet, reading.managerName, read)];

    if (line.kind === CHAT_THREAD_LINE.INBOX)
      return [inboxReplyItem(line.item, line.message, read, reading.inboxReactions)];

    if (line.kind === CHAT_THREAD_LINE.RESOLVED)
      return resolvedItems(line.item, line.thread, line.resolve, read, reading.inboxReactions);
    const reply = byId.get(line.message.id);

    if (reply === undefined) return [];

    return [
      ...(gaps.over.get(reply.message.id) ?? []),
      ...(reply.message.id === reading.newLine ? [newRuleItem(reply.message.id)] : []),
      ...chatLineItems({ ...reply, ...chatLineAnswer(line) }, view, read, undefined),
    ];
  });

  const runs = new Map<string, ChatRunPlace>([
    [root, CHAT_RUN_ALONE],
    ...replies.map((line) => {
      const id = line.message.id;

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

  const confirmedKeys = new Set(
    replies.flatMap(({ message }) => [
      message.id,
      ...(message.clientKey === "" ? [] : [message.clientKey]),
    ]),
  );

  const pendingCount = going.filter(
    (line) => line.refused === undefined && !confirmedKeys.has(line.clientKey),
  ).length;

  const count = laid.filter((line) => line.kind !== CHAT_THREAD_LINE.QUIET).length + pendingCount;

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

  return inChatRuns(
    [...head, ...rule, ...lines, ...gaps.after, ...sending.map(({ item }) => item)],
    reading.now,
    runs,
  );
}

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

export interface EndPress {
  readonly kind: EndLinePress;
  readonly label: string;
  readonly busy: boolean;
}

export interface TranscriptEnd {
  readonly words: string;
  readonly failed: boolean;
  readonly press: EndPress | undefined;
}

const END_PLACE: TranscriptPlace = {
  message: "",
  row: "",
  member: undefined,
  piece: TRANSCRIPT_PIECE.END,
};

export function withEndLine(
  items: readonly TranscriptItem[],
  end: TranscriptEnd | undefined,
): readonly TranscriptItem[] {
  if (end === undefined) return items;

  return [...items, { place: END_PLACE, depth: 0, kind: TRANSCRIPT_ITEM.END, ...end }];
}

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

export function toggledAt(toggles: TranscriptToggles, item: TranscriptItem): TranscriptToggles {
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

export function openCuts(items: readonly TranscriptItem[]): readonly AgentPartCut[] {
  return items.flatMap((item) =>
    (item.kind === TRANSCRIPT_ITEM.CALL || item.kind === TRANSCRIPT_ITEM.THOUGHT) &&
    item.cut !== undefined
      ? [item.cut]
      : [],
  );
}

export interface ShownFile {
  readonly message: string;
  readonly file: SaidFile;
}

export function shownFiles(items: readonly TranscriptItem[]): readonly ShownFile[] {
  return items.flatMap((item) =>
    item.kind === TRANSCRIPT_ITEM.SAID
      ? (item.files ?? []).flatMap((file) =>
          file.base64 === undefined ? [] : [{ message: item.place.row, file }],
        )
      : [],
  );
}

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

function saidMedia(
  item: Extract<TranscriptItem, { kind: typeof TRANSCRIPT_ITEM.SAID }>,
): readonly ShownMedia[] {
  return [
    ...(item.shown ?? []),
    ...(item.placed ?? []).flatMap((piece) =>
      piece.kind === CHAT_PIECE.PICTURES ? piece.pictures : [],
    ),
  ];
}

function keptIds(media: readonly ShownMedia[]): readonly string[] {
  return media.flatMap(({ id }) => (id === undefined ? [] : [id]));
}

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
        ...pictures(saidMedia(item)),
        ...[...(item.pictures ?? []), ...(item.wordPictures?.values() ?? [])].flatMap(
          ({ pictureId }) => (pictureId === undefined ? [] : [pictureId]),
        ),
      ];
    }

    return [];
  });
}

export function shownRecordingIds(items: readonly TranscriptItem[]): readonly string[] {
  const recordings = (media: readonly ShownMedia[]) =>
    media.flatMap(({ id, kind }) => (kind === SHOWN_MEDIA.VIDEO && id !== undefined ? [id] : []));

  return items.flatMap((item) => {
    if (item.kind === TRANSCRIPT_ITEM.MEDIA) return recordings(item.media);

    if (item.kind === TRANSCRIPT_ITEM.SAID) return recordings(saidMedia(item));

    return item.kind === TRANSCRIPT_ITEM.CALL ? recordings(item.answered) : [];
  });
}

export function sentByAgentIds(items: readonly TranscriptItem[]): readonly string[] {
  return [
    ...new Set(
      items.flatMap((item) =>
        item.kind === TRANSCRIPT_ITEM.SAID && item.agent?.agentId !== undefined
          ? [item.agent.agentId]
          : [],
      ),
    ),
  ];
}

export function shownMediaIds(items: readonly TranscriptItem[]): readonly string[] {
  return items.flatMap((item) => {
    if (item.kind === TRANSCRIPT_ITEM.MEDIA) return keptIds(item.media);

    if (item.kind === TRANSCRIPT_ITEM.CALL) {
      return [...(item.appIcon === undefined ? [] : [item.appIcon]), ...keptIds(item.answered)];
    }

    if (item.kind === TRANSCRIPT_ITEM.SAID) {
      return [
        ...keptIds(saidMedia(item)),
        ...[...(item.pictures ?? []), ...(item.wordPictures?.values() ?? [])].flatMap(
          ({ pictureId }) => (pictureId === undefined ? [] : [pictureId]),
        ),
      ];
    }

    return [];
  });
}

export function saidFileNames(
  item: Pick<
    Extract<TranscriptItem, { readonly kind: typeof TRANSCRIPT_ITEM.SAID }>,
    "pictures" | "wordPictures" | "files"
  >,
): ReadonlySet<string> {
  return new Set([
    ...(item.wordPictures?.keys() ?? []),
    ...(item.pictures ?? []).map((picture) => picture.name),
    ...(item.files ?? []).map((file) => file.name),
  ]);
}

export function saidPicturesByName(
  item: Pick<
    Extract<TranscriptItem, { readonly kind: typeof TRANSCRIPT_ITEM.SAID }>,
    "pictures" | "wordPictures"
  >,
): ReadonlyMap<string, SaidPicture> {
  const byName = new Map<string, SaidPicture>();

  for (const [name, picture] of item.wordPictures ?? []) byName.set(name, picture);

  for (const picture of item.pictures ?? []) {
    if (!byName.has(picture.name)) byName.set(picture.name, picture);
  }

  return byName;
}

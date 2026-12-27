import type { Harness } from "@repo/agent-runner/protocol";
import { waitingOnYouWords } from "@repo/features/agent-approval-model";
import { endLineReason } from "@repo/features/agent-continue-model";
import {
  continuedEndLine,
  type EndLineParts,
  endLineParts,
  RETRY_LINE,
} from "@repo/features/agent-end-line";
import {
  goalConditions,
  goalControlLines,
  goalControlWords,
  goalReachOf,
  goalRuns,
  readGoal,
} from "@repo/features/agent-goal-model";
import { folderFallbackWords, movedTo } from "@repo/features/agent-notice-words";
import {
  AGENT_PART,
  type AgentPart,
  type AgentPartCut,
  agentPart,
  agentParts,
  agentRows,
  callUsageLimit,
  computerAppsOf,
  delegates,
  holdsOnlyNotices,
  isTodos,
  messageWords,
  nativeSubagent,
  type PlacedMessage,
  placedMessages,
  sleepsNow,
  type TurnStretch,
  turnStretches,
  wholeCallOf,
  workerStatusOf,
  workerToolState,
  workRows,
} from "@repo/features/agent-parts";
import type { QueuedMessage } from "@repo/features/agent-queue-wire";
import { editsInPlace, REWIND_ACTION, rewindPoints } from "@repo/features/agent-rewind-model";
import {
  noticeHarnessOf,
  usageLimitAgentOf,
  usagePayingHarness,
} from "@repo/features/agent-runtime-models";
import { teammateStarter } from "@repo/features/agent-starter";
import {
  agentAtWork,
  agentBooting,
  firstBootUnread,
  queuedMayGoNow,
  turnUnderWay,
} from "@repo/features/agent-status";
import {
  dockedTodos,
  newestTodos,
  type StandingTodos,
  taskTodos,
  todosOfPart,
} from "@repo/features/agent-todos";
import { AGENT_TOOL, isShowMediaTool } from "@repo/features/agent-tools";
import { TRANSCRIPT_KIND } from "@repo/features/agent-view";
import {
  AGENT_BRIEF,
  AGENT_FAILURE,
  AGENT_MACHINE,
  AGENT_SENDER,
  AGENT_STATUS,
  type AgentBrief,
  type AgentOrigin,
  type AgentPullRequestAnswer,
  type AgentSender,
  type AgentStandingCall,
  type AgentStatus,
  type AgentSubagentStanding,
  type AgentSummary,
  type AgentTodos,
  type AgentTranscriptMessage,
  agentMessageWords,
  QUEUE_CHANGE,
} from "@repo/features/agent-wire";
import { carryOnLineWords } from "@repo/features/carry-on-words";
import { DEVICE_LAUNCH_UNSTARTED } from "@repo/features/device-agent-wire";
import { ENTITY_KIND } from "@repo/features/entity-kind";
import { FAILURE_REASON, type FailureReason } from "@repo/features/failure-remedy";
import { GOAL_REACH, planPayerOf } from "@repo/features/harness-spec";
import { INTEGRATION_NAME } from "@repo/features/integration-wire";
import type { NumberedAddress } from "@repo/features/link-grammar";
import type { MentionHolder } from "@repo/features/mention-holder";
import { messageFileChips } from "@repo/features/message-files";
import type { LinkedMessageKey } from "@repo/features/message-preview-wire";
import type { MessageReactions } from "@repo/features/message-reactions";
import {
  type CatalogModel,
  type ModelChoice,
  type ModelProvider,
  PERSISTENT_EFFORT,
} from "@repo/features/models-wire";
import { cardTitle, plainWords } from "@repo/features/plain-words";
import { briefAgent, replayOpening } from "@repo/features/replay-card-model";
import { suggestionWords } from "@repo/features/reply-button-wire";
import {
  FAILURE_CONDITION,
  FAILURE_SURFACE,
  type FailureAbout,
} from "@repo/features/shown-failure";
import { skillWord } from "@repo/features/skill-word";
import { GOAL_LINE } from "@repo/features/slash-command";
import { SURFACE_KIND } from "@repo/features/surface-open";
import type { TaskStatus } from "@repo/features/task-wire";
import { TIME_LOOK } from "@repo/features/time-look";
import { TOOL_BLOCK } from "@repo/features/tool-call-block";
import {
  calledAgent,
  delegationView,
  isServerCallTool,
  loadedSkill,
  sentMessageIdOf,
  sentWords,
  shownPageVersion,
  TARGET_HINT,
  TOOL_TARGET,
  type ToolTarget,
  targetLink,
  todoFocus,
  todosSummary,
  toolCallView,
  toolTarget,
  type WorkerJobs,
} from "@repo/features/tool-call-model";
import {
  BRIEF_LABEL,
  DRAWN_WORDS,
  type DrawnWords,
  drawnMessageWords,
  drawnRowsWords,
} from "@repo/features/transcript-copy";
import {
  agentMessageOf,
  carryOnLineOf,
  commentLineOf,
  githubLineOf,
  isWakeupLine,
  mayForwardLine,
  shownLineWords,
  slackLineOf,
  suggestedByOf,
  suggestionStartOf,
  threadLineOf,
  WAKEUP_LINE_LEAD,
  wakeupDelayOf,
  wakeupLineSubject,
  workerLines,
} from "@repo/features/transcript-lines";
import {
  CALL_KIND,
  CALL_WORDS,
  isMadeCallKind,
  readAlike,
  sameFieldsBy,
} from "@repo/features/turn-rows";
import {
  callMarksOf,
  delegatedTurnsOf,
  isAgentTurn,
  isVoiceLine,
} from "@repo/features/voice-call-lines";
import { blankAgentLine } from "@repo/features/voice-call-words";
import { replyFromWords } from "@repo/features/words";
import type { AppTranscriptGap } from "@repo/host/app-state";
import {
  ANNOUNCE,
  CodeBlock,
  CodeBlockActions,
  CodeBlockCode,
  CodeBlockCopyButton,
  CodeBlockHeader,
  CodeBlockTitle,
  DisclosureChevron,
  DocumentIcon,
  GlyphSlot,
  INLINE_REF_LOOK,
  InlineRef,
  MESSAGE_LINE_ALIGN,
  MESSAGE_LINE_INSET,
  MessageActions,
  MessageHead,
  MessageLine,
  OneLine,
  STATUS_TONE,
  SUBJECT_FIT,
  SubjectLine,
  TEXT_ELEMENT,
  TEXT_VARIANT,
  Text,
  TraceCollapsible,
  TraceCollapsibleContent,
  TraceCollapsibleTrigger,
  TraceLine,
  useKeptAnnounce,
  withContextMenu,
  yieldingToInner,
} from "@repo/ui";
import {
  Conversation,
  ConversationContent,
  ConversationEmptyState,
  ConversationLead,
  ConversationRows,
  ConversationScrollButton,
} from "@repo/ui/conversation";
import { AlarmClockCheckIcon, GLYPH, ICON_SIZE } from "@repo/ui/icons";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { pullRequestLabelOf } from "@repo/ui/tab-strip-model";
import { useDisclosure } from "@repo/ui/use-disclosure";
import { VIRTUAL_ROW_CONTAIN, type VirtualRowsHandle } from "@repo/ui/virtual-rows";
import {
  type CarryOnReason,
  type GitHubLineMetadata,
  MESSAGE_ROLE,
  type SuggestedBy,
  type WireValue,
} from "@repo/wire";
import { type AgentMovedMark, TOOL_PART_STATE } from "@repo/wire/ui-messages";
import { useMutation, useQuery } from "@tanstack/react-query";
import { WebhookIcon, ZapIcon } from "lucide-react";
import {
  createContext,
  memo,
  type ReactNode,
  type RefObject,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { ACTOR_KIND, ACTOR_STATE, type Actor } from "../actor-model.js";
import {
  ActorLine,
  ActorRef,
  AutomationCard,
  automationActor,
  namedAutomationActor,
} from "../actor-ref.js";
import {
  Message,
  MessageContent,
  type MessageProps,
  MessageToolbar,
  RECEIVED_MESSAGE_CLASS,
} from "../ai-elements/message.js";
import { Plan, PlanContent, PlanHeader, PlanIcon, PlanTitle } from "../ai-elements/plan.js";
import { viaMarkOf } from "../app-marks.js";
import { appPlatform } from "../app-platform.js";
import { AutomationsWanted, useAutomation } from "../automation-directory.js";
import { useConnected } from "../connection.js";
import { copyThroughShell, useCopyToast } from "../copy-feedback.js";
import { EntityGlyph } from "../entities/entity-glyph.js";
import { TaskStatusMark } from "../entities/task-marks.js";
import { FIND_DETAIL, FindDetailFolds, useFindDetails, useFindOpen } from "../find-in-tab.js";
import { useShownWhileKept } from "../kept-pool.js";
import { agentOriginQuery } from "../live-reads.js";
import { useThisMac } from "../machine-name.js";
import { useMemberDirectory, usePerson } from "../member-directory.js";
import { PlaceholderScope } from "../placeholder-scope.js";
import { usePhoneRoom } from "../stage-room.js";
import { STEADY_DOORS, useSteadyDoor, useSteadyDoors } from "../steady-door.js";
import {
  useTaskListCollections,
  useTaskListRow,
  useTaskListRowAs,
} from "../task-list-collections.js";
import { Time } from "../time.js";
import { useToast } from "../toast.js";
import { type FindRow, useVirtualFind } from "../virtual-find.js";
import { useVoiceCall } from "../voice-call.js";
import {
  type AgentApprovalsControl,
  ApprovalsProvider,
  heldCallPart,
  looseApprovals,
  showWaitingCall,
  transcriptCallIds,
  useAgentApprovals,
  useApprovingSend,
  useCallHeld,
} from "./agent-approvals.js";
import {
  AgentBootLine,
  BOOT_LINE,
  type BootLine,
  bootLineOf,
  type FirstHeld,
} from "./agent-boot-line.js";
import { type AgentBox, useAgentBox } from "./agent-box.js";
import { COMPOSER_DOCK_CLASS } from "./agent-composer.js";
import { AgentComposerDock, boxTakesWords } from "./agent-composer-dock.js";
import { AgentEndRow, useTurnEndSaid } from "./agent-end-row.js";
import { useForwardToast } from "./agent-forward.js";
import { GoalConditions, GoalDock, GoalNoticeView } from "./agent-goal.js";
import { useCallRoute } from "./agent-machines.js";
import {
  agentLines,
  agentName,
  agentWorkingSince,
  type DockedPullRequest,
  dockedPullRequests,
  finishedReplyLead,
  lineSender,
  macOwnerOf,
  messageSender,
  providerOf,
  SENT_LINE_STATE,
  tabTurnOf,
  transcriptRowKey,
  WORKING_PHASE,
  type WorkingPhase,
  workerWorkingPhase,
  workingLineWords,
} from "./agent-model.js";
import {
  AgentPicturesProvider,
  CALL_PICTURES_PLACE,
  CallPictures,
  ComputerAppsProvider,
  ShownPictures,
  useAgentPictureDoor,
  useComputerIcon,
} from "./agent-pictures.js";
import { PublishedBar, type PublishedDoors } from "./agent-published.js";
import { AgentQueueDock } from "./agent-queue-dock.js";
import { AgentRail, type RailLine } from "./agent-rail.js";
import { AgentHoverCard, listedActor, SendingAgent } from "./agent-ref.js";
import type { HeldTranscript } from "./agent-tab-card.js";
import { AgentTabFoot, AgentTabFrame } from "./agent-tab-frame.js";
import { type CallableAgents, useCallableAgents } from "./agent-talk.js";
import { CHAT_RUN, CHAT_SIDE, ChatBubble } from "./chat-bubble.js";
import { useMessageActions } from "./chat-message-actions.js";
import { ComputerDock, useAppsDocked } from "./computer-dock.js";
import { ComputerPermissionNote } from "./computer-permission-note.js";
import { ConnectionLostNotice } from "./connection-lost-notice.js";
import { ConnectionNames, useNamedServer } from "./connection-names.js";
import { CopyMessageAction } from "./copy-message.js";
import { DescriptionPictures } from "./description-pictures.js";
import { DeviceHoldDock } from "./device-hold-dock.js";
import { EditComposer } from "./edit-composer.js";
import { newestOwnWords } from "./follow-offer.js";
import { FollowOfferDock } from "./follow-offer-dock.js";
import { ForkedToLine, useForkOffered } from "./fork-action.js";
import { GitHubSignInCard, type GitHubSignInDoors } from "./github-sign-in-card.js";
import {
  sameComputerApps,
  sameEntries,
  sameFields,
  sameIds,
  sameSet,
  useKept,
  useShared,
  useSteady,
} from "./kept-draws.js";
import {
  CommentLineHead,
  GitHubLineCard,
  SlackLineHead,
  SuggestionLineHead,
  ThreadLineHead,
} from "./line-cards.js";
import { LogGap } from "./log-gap.js";
import { useMachineAskHeld } from "./machine-ask-waiting.js";
import { MachineCallCard } from "./machine-refusal-card.js";
import { CHIP_OR_LINK_FRAME, ChipOrLink, linkChip } from "./mention-chip.js";
import {
  agentMessagePlace,
  asksTranscriptLine,
  MESSAGE_GONE,
  MessagePlaceProvider,
  transcriptLineOf,
  useMessageAsked,
  useMessagePlace,
  useMessageReveal,
} from "./message-links.js";
import { FallbackQuoteHolder } from "./message-preview-read.js";
import { MessageReactionsOn } from "./message-reactions.js";
import { OutOfMemoryOffer } from "./out-of-memory-offer.js";
import { PhoneDock } from "./phone-dock.js";
import { ReplayCard, type ReplayPlace, replayPlace } from "./replay-card.js";
import {
  REPLY_SCOPE,
  ReplyDoorProvider,
  ReplyToSelection,
  useBoxReplyDoor,
} from "./reply-to-selection.js";
import { RewindProvider, useEditingMessageId, useMessageEdit } from "./rewind-action.js";
import { type SentLine as RailSentLine, sentLineOf } from "./sent-lines.js";
import { MentionedServers, SentToAgent } from "./server-card.js";
import {
  CarryOnLine,
  CompactedLine,
  FolderFallbackLine,
  MovedLine,
  NewSessionLine,
} from "./session-line.js";
import { SetupCallCard } from "./setup-call-card.js";
import { ShownPage } from "./shown-page.js";
import { SentMessage, type SentMessageBody, useSkill } from "./skill-chip.js";
import type { SkillSource } from "./skill-picker.js";
import { SkillCard } from "./skill-ref.js";
import { useStartingAgent } from "./starting-agent.js";
import { PlanGlyph } from "./tab-look.js";
import { useMentionDoors } from "./task-mentions.js";
import { type AgentThreads, ThreadsDock } from "./threads-dock.js";
import { TranscriptAgent } from "./transcript-agent.js";
import {
  AgentReactions,
  CallPlaceProvider,
  CallReactions,
  SlackMessageChip,
  TranscriptNote,
  TranscriptOpeningCall,
  TranscriptReasoning,
  TranscriptRows,
  TranscriptSubagent,
  TranscriptTodos,
  TranscriptTodosDock,
  TranscriptTool,
  type TranscriptToolProps,
  TranscriptWords,
} from "./transcript-blocks.js";
import { OlderReadFailed, TranscriptReadFailed } from "./transcript-read-failed.js";
import {
  keptPieces,
  PIECE_ROWS,
  pieceHoldsCall,
  pieceKey,
  type TurnPiece,
  turnPieces,
} from "./turn-pieces.js";
import {
  NotSentLine,
  UndeliveredLines,
  useLineMarked,
  useLineRemedies,
  useLineSending,
  useSentLineMarks,
  useUndeliveredLines,
  useUnsentLines,
} from "./undelivered-mark.js";
import { UsageHoldDock } from "./usage-hold.js";
import { UsageLimitNotice, WorkerUsageLimit } from "./usage-limit-notice.js";
import { type HeldComposer, useAgentComposer } from "./use-agent-composer.js";
import { useAgentEndDoors } from "./use-agent-end-doors.js";
import { useAgentPullRequest } from "./use-agent-pull-request.js";
import { useAgentQueue, useQueueEditing } from "./use-agent-queue.js";
import { type AgentTranscriptControl, useAgentTranscript } from "./use-agent-transcript.js";
import type { AgentsControl } from "./use-agents.js";
import { useTaskStatus } from "./use-known-names.js";
import { usePlainLinkNames } from "./use-link-standing.js";
import { opensAsLink } from "./use-open-link.js";
import { CallEnds, CallStarts, VoiceLineRow } from "./voice-call-rows.js";
import { type CutBody, useWholePart, useWholePartDoor, WholePartsProvider } from "./whole-parts.js";
import { PersistentLine, WorkedFor, WorkingLine } from "./working-time.js";

const TRANSCRIPT_SURFACES = [SURFACE_KIND.TRANSCRIPT] as const;

interface TranscriptLead {
  label: string;
  icon: ReactNode;
  description?: true;
  startingLine: string;
}

const AGENT_LEAD: TranscriptLead = {
  label: BRIEF_LABEL.DESCRIPTION,
  icon: <DocumentIcon />,
  description: true,
  startingLine: "The agent is starting.",
};

const TASK_TARGET: ToolTarget = { kind: TOOL_TARGET.DESCRIPTION };

const ROW_ESTIMATE_PX = 172;

const NONE_DISABLED: readonly string[] = [];

const WORKER_LEAD: TranscriptLead = {
  label: BRIEF_LABEL.SUBAGENT_TASK,
  icon: <EntityGlyph kind={ENTITY_KIND.AGENT} />,
  startingLine: "The worker is starting.",
};

const AUTOMATION_LEAD: TranscriptLead = {
  label: BRIEF_LABEL.PROMPT,
  icon: <ZapIcon />,
  startingLine: "The agent is starting.",
};

const SUGGESTION_LEAD_CARD: TranscriptLead = {
  label: "Suggestion",
  icon: <GLYPH.STEER />,
  startingLine: "The agent is starting.",
};

const WEBHOOK_BODY_LABEL = "Webhook body";

const WEBHOOK_BODY_KIND = "body";

interface TranscriptOrigin {
  readonly sender: ReactNode;
  readonly lead?: TranscriptLead | undefined;
  readonly text?: string | undefined;
  readonly body?: string | undefined;
  readonly files?: AgentTranscriptMessage | undefined;
}

export interface BriefTask {
  readonly name: string;
  readonly status: TaskStatus | undefined;
  readonly card: ReactNode;
}

interface DelegatedWorker {
  readonly callId: string;
  readonly task: string;
  readonly status: AgentStatus;
}

export interface TranscriptCards {
  readonly target: (target: ToolTarget, name?: string) => ReactNode;
  readonly worker: (worker: DelegatedWorker) => ReactNode;
  readonly agent?: ((agentId: string) => Actor | undefined) | undefined;
  readonly task?: BriefTask | undefined;
  readonly standsOn?: MentionHolder | undefined;
}

export interface DelegationDoors {
  models: readonly CatalogModel[] | undefined;
  own?: ModelChoice | undefined;
  starts?: ReadonlyMap<string, number> | undefined;
  onOpen?: ((callId: string, task: string, status: AgentStatus) => void) | undefined;
  onOpenTarget?: ((target: ToolTarget) => void) | undefined;
  cards?: TranscriptCards | undefined;
  standings?: ReadonlyMap<string, AgentSubagentStanding> | undefined;
  jobs?: WorkerJobs | undefined;
}

const LiveDoors = createContext<Pick<DelegationDoors, "cards"> | undefined>(undefined);

function useLiveDoors(
  doors: Pick<DelegationDoors, "cards"> | undefined,
): Pick<DelegationDoors, "cards"> | undefined {
  return useContext(LiveDoors) ?? doors;
}

function LineMessage({
  message,
  words,
  forwardable,
  forwards,
  children,
  ...drawn
}: MessageProps & {
  message: AgentTranscriptMessage;
  words: string;
  forwardable: boolean;
  forwards?: LinkedMessageKey | undefined;
}): ReactNode {
  const place = useMessagePlace(message.id);
  const actions = useMessageActions({ words, link: place, forwards });

  const menu =
    forwardable && place !== undefined && actions.forwards ? actions.contextMenu : undefined;

  return (
    <>
      <Message
        {...drawn}
        {...withContextMenu<HTMLDivElement>(yieldingToInner(menu, opensAsLink), {})}
      >
        {children}
      </Message>
      {actions.menu}
    </>
  );
}

function AgentMessageRow({ message }: { message: AgentTranscriptMessage }): ReactNode {
  const agentId = useContext(TranscriptAgent);
  const messageId = message.clientId ?? message.id;

  const holder = useMemo(
    () => (agentId === undefined ? undefined : { agentId, messageId }),
    [agentId, messageId],
  );

  const sent = agentMessageOf(message);
  const reactions = useContext(MessageReactionsOn).get(messageId);

  if (sent === undefined) return null;
  const text = messageWords(message);
  const words = agentMessageWords(text) ?? text;
  const sender = lineSender(message.sentBy, undefined, undefined);

  return (
    <LineMessage
      message={message}
      words={words}
      forwardable
      forwards={holder}
      from={MESSAGE_ROLE.ASSISTANT}
      className={RECEIVED_MESSAGE_CLASS}
      data-agent-message=""
      data-message-id={message.id}
    >
      <MessageHead
        sender={
          sender?.kind === ACTOR_KIND.AGENT && sender.agentId !== undefined ? (
            <SendingAgent actor={sender} agentId={sender.agentId} />
          ) : (
            <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.INHERIT} truncate>
              {message.sentBy?.name}
            </Text>
          )
        }
      />
      {words === "" ? null : (
        <ChatBubble side={CHAT_SIDE.RECEIVED} run={CHAT_RUN.ALONE}>
          <FallbackQuoteHolder value={holder}>
            <TranscriptWords text={words} />
          </FallbackQuoteHolder>
        </ChatBubble>
      )}
      {reactions === undefined ? null : <AgentReactions reactions={reactions} />}
      <MessageLine
        align={MESSAGE_LINE_ALIGN.START}
        time={
          message.sentAt === undefined ? undefined : (
            <Time at={message.sentAt} look={TIME_LOOK.DAY} />
          )
        }
        actions={
          <CopyMessageAction
            words={words}
            copyable={words !== ""}
            messageId={message.id}
            forwards={holder}
          />
        }
      />
    </LineMessage>
  );
}

function GitHubLineRow({
  message,
  line,
  sender,
}: {
  message: AgentTranscriptMessage;
  line: GitHubLineMetadata;
  sender: ReactNode;
}): React.JSX.Element {
  const words = line.words ?? "";

  return (
    <Message
      from={MESSAGE_ROLE.ASSISTANT}
      className={RECEIVED_MESSAGE_CLASS}
      data-message-id={message.id}
    >
      <GitHubLineCard line={line} words={messageWords(message)} sender={sender} />
      <MessageLine
        align={MESSAGE_LINE_ALIGN.START}
        time={
          message.sentAt === undefined ? undefined : (
            <Time at={message.sentAt} look={TIME_LOOK.DAY} />
          )
        }
        actions={<CopyMessageAction words={words} copyable={words !== ""} messageId={message.id} />}
      />
    </Message>
  );
}

interface CalledAgentChip {
  readonly agent: Actor;
  readonly card: ReactNode;
}

function useCalledAgentChip(
  part: Extract<AgentPart, { kind: typeof AGENT_PART.TOOL }>,
  cards: TranscriptCards | undefined,
): CalledAgentChip | undefined {
  const called = calledAgent(part);
  const id = called?.id;
  const listed = useTaskListRow(useTaskListCollections().agents, id);
  const onTask = id === undefined ? undefined : cards?.agent?.(id);

  if (id !== undefined && onTask !== undefined) {
    return { agent: onTask, card: cards?.target({ kind: TOOL_TARGET.AGENT, agent: id }) };
  }

  if (called?.title === undefined) return undefined;
  const model = called.model ?? listed?.model;

  const agent = listedActor(
    {
      kind: ACTOR_KIND.AGENT,
      agentId: id,
      name: called.title,
      provider: model === undefined ? undefined : providerOf(model),
      state: ACTOR_STATE.REST,
    },
    listed,
  );

  return {
    agent,
    card: id === undefined ? undefined : <AgentHoverCard actor={agent} agentId={id} />,
  };
}

function SentReactions({
  part,
}: {
  part: Extract<AgentPart, { kind: typeof AGENT_PART.TOOL }>;
}): ReactNode {
  const reactions = useContext(MessageReactionsOn);
  const messageId = sentMessageIdOf(part.tool, part.output);
  const shown = messageId === undefined ? undefined : reactions.get(messageId);

  return shown === undefined ? null : <CallReactions reactions={shown} />;
}

export function ToolCallView({
  part,
  jobs,
  cards,
  made,
  cut,
}: {
  part: Extract<AgentPart, { kind: typeof AGENT_PART.TOOL }>;
  jobs?: WorkerJobs | undefined;
  cards?: TranscriptCards | undefined;
  made?: TranscriptToolProps["made"];
  cut?: CutBody | undefined;
}): ReactNode {
  const call = useNamedServer(toolCallView({ ...part, jobs }));

  const appIcon = useComputerIcon(
    part.callId,
    call.kind === CALL_KIND.COMPUTER ? call.appIcon : undefined,
  );

  const inBody = part.tool === AGENT_TOOL.COMPUTER;
  const askHeld = useMachineAskHeld(part);
  const held = useCallHeld(part.callId) ?? askHeld;
  const limit = callUsageLimit(part);
  const iconed = call.kind === CALL_KIND.COMPUTER ? { ...call, appIcon } : call;
  const view = limit === undefined ? iconed : { ...iconed, output: undefined };
  const called = useCalledAgentChip(part, cards);

  return (
    <>
      <TranscriptTool
        data-call-id={part.callId}
        state={part.state}
        view={view}
        agent={called?.agent}
        agentCard={called?.card}
        made={made}
        errorText={part.errorText}
        cut={cut}
        held={held}
        answered={
          inBody ? (
            <CallPictures
              tool={part.tool}
              input={part.input}
              output={part.output}
              place={CALL_PICTURES_PLACE.IN_BODY}
            />
          ) : undefined
        }
      />
      {inBody ? null : (
        <CallPictures
          tool={part.tool}
          input={part.input}
          output={part.output}
          runnerKept={part.pictures}
        />
      )}
      <ComputerPermissionNote tool={part.tool} output={part.output} />
      <MachineCallCard tool={part.tool} output={part.output} />
      <SetupCallCard tool={part.tool} input={part.input} output={part.output} />
      <SentReactions part={part} />
      {part.outOfMemory === undefined ? null : <OutOfMemoryOffer outOfMemory={part.outOfMemory} />}
      {limit === undefined ? null : <WorkerUsageLimit notice={limit} />}
    </>
  );
}

function AgentCallView({
  part,
  jobs,
  doors,
}: {
  part: Extract<AgentPart, { kind: typeof AGENT_PART.TOOL }>;
  jobs: WorkerJobs | undefined;
  doors: DelegationDoors | undefined;
}): ReactNode {
  const cards = useLiveDoors(doors)?.cards;

  return <ToolCallView part={part} jobs={jobs} cards={cards} />;
}

function runningStandings(
  standings: ReadonlyMap<string, AgentSubagentStanding> | undefined,
): readonly AgentSubagentStanding[] {
  return [...(standings?.values() ?? [])].filter(
    (standing) => workerToolState(standing.status) === TOOL_PART_STATE.INPUT_AVAILABLE,
  );
}

function workerStarts(
  waits: ReadonlyMap<string, number>,
  standings: ReadonlyMap<string, AgentSubagentStanding>,
): ReadonlyMap<string, number> {
  return new Map([
    ...waits,
    ...runningStandings(standings).map(
      (standing) => [standing.callId, standing.startedAt] as const,
    ),
  ]);
}

function DelegationRow({
  part,
  doors,
}: {
  part: Extract<AgentPart, { kind: typeof AGENT_PART.TOOL }>;
  doors: DelegationDoors | undefined;
}): ReactNode {
  const view = delegationView(part, doors?.own);
  const links = usePlainLinkNames();
  const live = useLiveDoors(doors);
  const onOpen = doors?.onOpen;
  const standing = doors?.standings?.get(part.callId);

  const choice =
    standing === undefined ? view.choice : { model: standing.model, effort: standing.effort };

  const status = standing?.status ?? workerStatusOf(part.state);
  const native = nativeSubagent(part);
  const opens = onOpen !== undefined && !native;
  const call = toolCallView(part);
  const limit = callUsageLimit(part);

  const body = native
    ? { input: call.input, output: limit === undefined ? call.output : undefined }
    : opens
      ? undefined
      : {
          input: { kind: TOOL_BLOCK.TEXT, text: view.task },
          output:
            view.result === undefined ? undefined : { kind: TOOL_BLOCK.TEXT, text: view.result },
        };

  return (
    <div className="flex min-w-0 flex-col gap-tight-gap">
      <TranscriptSubagent
        callId={part.callId}
        job={view.title ?? (cardTitle(view.task, links) || CALL_WORDS[CALL_KIND.WORKER].verb)}
        pair={choice === undefined ? undefined : { choice, models: doors?.models ?? [] }}
        state={standing === undefined ? part.state : workerToolState(standing.status)}
        startedAt={doors?.starts?.get(part.callId)}
        errorText={part.errorText}
        onOpen={opens ? () => onOpen(part.callId, view.task, status) : undefined}
        card={
          opens ? live?.cards?.worker({ callId: part.callId, task: view.task, status }) : undefined
        }
        body={body}
      />
      {limit === undefined ? null : <WorkerUsageLimit notice={limit} />}
    </div>
  );
}

function TodosRow({
  part,
  todos,
  live,
}: {
  part: Extract<AgentPart, { kind: typeof AGENT_PART.TOOL }>;
  todos: AgentTodos["todos"] | undefined;
  live: boolean;
}): ReactNode {
  if (todos === undefined) return <ToolCallView part={part} />;

  return (
    <TranscriptTodos
      data-call-id={part.callId}
      state={part.state}
      subject={todosSummary(todos)}
      todos={todos}
      errorText={part.errorText}
      live={live}
    />
  );
}

interface TodosPlace {
  readonly live: string | undefined;
  readonly lists: ReadonlyMap<string, AgentTodos["todos"]>;
}

const NO_TODOS: TodosPlace = {
  live: undefined,
  lists: new Map(),
};

function sameTodosPlace(a: TodosPlace | undefined, b: TodosPlace | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;

  return a.live === b.live && sameEntries(a.lists, b.lists);
}

function todosPlace(messages: readonly AgentTranscriptMessage[], working: boolean): TodosPlace {
  const lists = taskTodos(messages);
  const standing = newestTodos(messages, lists);

  return {
    live: working ? standing?.callId : undefined,
    lists,
  };
}

const TodosDock = memo(function TodosDock({
  docked,
}: {
  docked: StandingTodos | undefined;
}): ReactNode {
  if (docked === undefined) return null;

  return (
    <div className={`agent-todos-dock ${COMPOSER_DOCK_CLASS}`}>
      <TranscriptTodosDock todos={docked.todos} focus={todoFocus(docked.todos)} />
    </div>
  );
});

const NONE_DOCKED: readonly DockedPullRequest[] = [];

function useDockedPullRequests(
  published: AgentPullRequestAnswer | undefined,
  agentId: string,
  taskId: string | null,
): readonly DockedPullRequest[] {
  const listed = useTaskListRow(useTaskListCollections().taskPullRequests, taskId ?? undefined);

  const docked = useMemo(
    () => dockedPullRequests(published, listed?.pullRequests ?? [], agentId),
    [published, listed, agentId],
  );

  const drawn = docked.length > 1 || (published !== undefined && published.pullRequest !== null);

  return drawn ? docked : NONE_DOCKED;
}

const PublishedDock = memo(function PublishedDock({
  published,
  docked,
  doors,
}: {
  published: AgentPullRequestAnswer | undefined;
  docked: readonly DockedPullRequest[];
  doors: PublishedDoors;
}): ReactNode {
  if (docked.length === 0) return null;

  return (
    <div className={`agent-published-dock ${COMPOSER_DOCK_CLASS}`}>
      <PublishedBar published={published} docked={docked} doors={doors} />
    </div>
  );
});

function LoadedSkillView({
  part,
}: {
  part: Extract<AgentPart, { kind: typeof AGENT_PART.TOOL }>;
}): ReactNode {
  const subject = useSkill(loadedSkill(part.input));

  if (subject === undefined || part.state === TOOL_PART_STATE.OUTPUT_ERROR) {
    return <ToolCallView part={part} />;
  }

  return (
    <OpeningCallView
      part={part}
      hint={subject.skill.path ?? skillWord(subject.skill.name)}
      card={<SkillCard subject={subject} />}
      onOpen={subject.onOpen}
    />
  );
}

function OpeningCallView({
  part,
  hint,
  card,
  cards,
  onOpen,
}: {
  part: Extract<AgentPart, { kind: typeof AGENT_PART.TOOL }>;
  hint: string;
  card?: ReactNode;
  cards?: TranscriptCards | undefined;
  onOpen: () => void;
}): ReactNode {
  const view = toolCallView(part);
  const called = useCalledAgentChip(part, cards);

  const opening = (
    <TranscriptOpeningCall
      callId={part.callId}
      kind={view.kind}
      subject={view.subject}
      agent={called?.agent}
      state={part.state}
      hint={hint}
      card={card ?? called?.card}
      sent={sentWords(part.tool, part.input)}
      onOpen={onOpen}
    />
  );

  return (
    <>
      {opening}
      <SentReactions part={part} />
    </>
  );
}

type AgentTarget = Extract<ToolTarget, { readonly kind: typeof TOOL_TARGET.AGENT }>;

function TargetCallView({
  part,
  target,
  doors,
  onOpen,
}: {
  part: Extract<AgentPart, { kind: typeof AGENT_PART.TOOL }>;
  target: AgentTarget;
  doors: DelegationDoors | undefined;
  onOpen: () => void;
}): ReactNode {
  const cards = useLiveDoors(doors)?.cards;

  return (
    <OpeningCallView part={part} hint={TARGET_HINT[target.kind]} cards={cards} onOpen={onOpen} />
  );
}

const UNTITLED_PAGE = "Page";

function madeLabel(target: ToolTarget, subject: string | undefined, href: string): string {
  const bare =
    target.kind === TOOL_TARGET.DESCRIPTION ||
    target.kind === TOOL_TARGET.COMMENT ||
    target.kind === TOOL_TARGET.PULL_REQUEST ||
    target.kind === TOOL_TARGET.MESSAGE ||
    target.kind === TOOL_TARGET.AGENT;

  return bare || subject === undefined || subject === "" ? href : subject;
}

function MadeCallView({
  part,
  target,
  doors,
}: {
  part: Extract<AgentPart, { kind: typeof AGENT_PART.TOOL }>;
  target: ToolTarget | undefined;
  doors: DelegationDoors | undefined;
}): ReactNode {
  const mentions = useMentionDoors();
  const standsOn = useLiveDoors(doors)?.cards?.standsOn;
  const agentId = useContext(TranscriptAgent);
  const { kind, subject } = toolCallView(part);
  const holder = mentions.holder ?? standsOn;

  const href =
    target === undefined
      ? undefined
      : targetLink(target, { workspace: mentions.place.workspace, holder, agentId });

  const chip =
    target === undefined || href === undefined ? undefined : target.kind ===
      TOOL_TARGET.SLACK_MESSAGE ? (
      <SlackMessageChip href={href} author={target.author} />
    ) : (
      linkChip(href, madeLabel(target, subject, href), mentions)
    );

  const lineKind =
    kind === CALL_KIND.AGENT_REACT && target?.kind === TOOL_TARGET.MESSAGE
      ? CALL_KIND.CHAT_REACT
      : kind;

  const shown = target?.kind === TOOL_TARGET.PAGE ? shownPageVersion(part) : undefined;

  return (
    <>
      <ToolCallView
        part={part}
        jobs={doors?.jobs}
        made={
          chip === undefined || !isMadeCallKind(lineKind) ? undefined : { kind: lineKind, chip }
        }
      />
      {shown === undefined || holder === undefined ? null : (
        <ShownPage
          place={holder}
          pageId={shown.page}
          version={shown.version}
          title={subject === "" ? UNTITLED_PAGE : subject}
        />
      )}
    </>
  );
}

function CutToolCallView({
  part,
  cut,
  jobs,
}: {
  part: Extract<AgentPart, { kind: typeof AGENT_PART.TOOL }>;
  cut: AgentPartCut;
  jobs: WorkerJobs | undefined;
}): ReactNode {
  const { callId } = part;

  const isCall = useCallback(
    (read: WireValue) => wholeCallOf(read, callId) !== undefined,
    [callId],
  );

  const read = useWholePart(cut, isCall);

  if ("body" in read) return <ToolCallView part={part} jobs={jobs} cut={read.body} />;

  return <ToolCallView part={wholeCallOf(read.part, callId) ?? part} jobs={jobs} />;
}

function isThought(read: WireValue): boolean {
  return agentPart(read).kind === AGENT_PART.REASONING;
}

function CutReasoningView({ cut }: { cut: AgentPartCut }): ReactNode {
  const read = useWholePart(cut, isThought);

  if ("body" in read) return <TranscriptReasoning text="" cut={read.body} />;
  const whole = agentPart(read.part);

  return <TranscriptReasoning text={whole.kind === AGENT_PART.REASONING ? whole.text : ""} />;
}

function ToolPartView({
  part,
  delegation,
  todos,
}: {
  part: Extract<AgentPart, { kind: typeof AGENT_PART.TOOL }>;
  delegation: DelegationDoors | undefined;
  todos: TodosPlace;
}): ReactNode {
  if (part.cut !== undefined) {
    return <CutToolCallView part={part} cut={part.cut} jobs={delegation?.jobs} />;
  }

  if (isShowMediaTool(part.tool) && part.state !== TOOL_PART_STATE.OUTPUT_ERROR) {
    return <ShownPictures input={part.input} output={part.output} />;
  }

  if (delegates(part)) return <DelegationRow part={part} doors={delegation} />;
  const target = part.state === TOOL_PART_STATE.OUTPUT_ERROR ? undefined : toolTarget(part);
  const { kind } = toolCallView(part);

  if (target !== undefined && (target.kind !== TOOL_TARGET.AGENT || isMadeCallKind(kind))) {
    return <MadeCallView part={part} target={target} doors={delegation} />;
  }

  const openTarget = delegation?.onOpenTarget;

  if (target !== undefined && openTarget !== undefined) {
    return (
      <TargetCallView
        part={part}
        target={target}
        doors={delegation}
        onOpen={() => openTarget(target)}
      />
    );
  }

  if (isTodos(part)) {
    return (
      <TodosRow
        part={part}
        todos={todosOfPart(part, todos.lists)}
        live={part.callId === todos.live}
      />
    );
  }

  return kind === CALL_KIND.LOAD_SKILL ? (
    <LoadedSkillView part={part} />
  ) : calledAgent(part) === undefined ? (
    <MadeCallView part={part} target={undefined} doors={delegation} />
  ) : (
    <AgentCallView part={part} jobs={delegation?.jobs} doors={delegation} />
  );
}

function AgentMovedLine({ mark }: { mark: AgentMovedMark }): React.JSX.Element {
  const thisMac = useThisMac();

  return <MovedLine to={movedTo(mark, thisMac)} />;
}

function AgentPartView({
  part,
  delegation,
  todos,
  moving = false,
}: {
  part: AgentPart;
  delegation: DelegationDoors | undefined;
  todos: TodosPlace;
  moving?: boolean;
}): ReactNode {
  switch (part.kind) {
    case AGENT_PART.USAGE_LIMIT:
      return <UsageLimitNotice notice={part.notice} />;
    case AGENT_PART.CONNECTION_LOST:
      return (
        <div className="agent-log-box">
          <ConnectionLostNotice notice={part.notice} />
        </div>
      );
    case AGENT_PART.COMPACTED:
      return <CompactedLine notice={part.notice} />;
    case AGENT_PART.SESSION_CLEARED:
      return <NewSessionLine />;
    case AGENT_PART.AGENT_MOVED:
      return <AgentMovedLine mark={part.mark} />;
    case AGENT_PART.GOAL:
      return <GoalNoticeView notice={part.notice} />;
    case AGENT_PART.FOLDER_FALLBACK:
      return <FolderFallbackLine words={folderFallbackWords(part.notice)} />;
    case AGENT_PART.TEXT:
      return (
        <div {...{ [REPLY_SCOPE]: "" }}>
          <TranscriptWords text={part.text} streaming={moving} />
        </div>
      );
    case AGENT_PART.REASONING:
      return part.cut === undefined ? (
        <TranscriptReasoning text={part.text} />
      ) : (
        <CutReasoningView cut={part.cut} />
      );
    case AGENT_PART.TOOL:
      return <ToolPartView part={part} delegation={delegation} todos={todos} />;
    case AGENT_PART.STEP_START:
    case AGENT_PART.OTHER:
    case AGENT_PART.ARRIVED:
      return null;
  }
}

const SteadyAgentPart = memo(AgentPartView, (a, b) =>
  sameFieldsBy(a, b, { part: (ours, theirs) => readAlike(ours, theirs, 1) }),
);

function OriginBody({ body }: { body: string }): React.JSX.Element {
  return (
    <TraceCollapsible className="agent-origin-body text-caption-inline">
      <TraceCollapsibleTrigger brightens>
        <TraceLine>
          <DisclosureChevron />
          <GlyphSlot size={ICON_SIZE.MEDIUM}>
            <WebhookIcon />
          </GlyphSlot>
          {WEBHOOK_BODY_LABEL}
        </TraceLine>
      </TraceCollapsibleTrigger>
      <TraceCollapsibleContent>
        <CodeBlock>
          <CodeBlockHeader>
            <CodeBlockTitle mono>{WEBHOOK_BODY_KIND}</CodeBlockTitle>
            <CodeBlockActions>
              <CodeBlockCopyButton value={body} copy={copyThroughShell} />
            </CodeBlockActions>
          </CodeBlockHeader>
          <CodeBlockCode code={body} />
        </CodeBlock>
      </TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

function PlanCard({
  text,
  lead,
  title: given,
  sender,
  sentAt,
  body,
  files,
  messageId,
  taskId,
}: {
  text: string;
  lead: TranscriptLead;
  messageId?: string | undefined;
  title?: string | undefined;
  sender?: ReactNode;
  sentAt?: number | undefined;
  body?: string | undefined;
  files?: AgentTranscriptMessage | undefined;
  taskId?: string | undefined;
}): ReactNode {
  const derived = cardTitle(text, usePlainLinkNames());
  const title = given ?? derived;
  const named = sender != null;
  const listed = useTaskStatus(lead.description ? taskId : undefined);
  const handed = useContext(LiveDoors)?.cards?.task?.status;
  const status = lead.description ? (listed ?? handed) : undefined;

  const card = (line: SentMessageBody | undefined) => {
    const words = line?.words ?? <TranscriptWords text={text} />;

    return (
      <Message from={MESSAGE_ROLE.USER} className="agent-origin" data-message-id={messageId}>
        {line?.files}
        <Plan data-origin-description="" aria-label={lead.label}>
          <PlanHeader>
            <PlanIcon>
              {status === undefined ? lead.icon : <TaskStatusMark status={status} />}
            </PlanIcon>
            <PlanTitle label={lead.label} previews={title === derived}>
              {title}
            </PlanTitle>
          </PlanHeader>
          <PlanContent>
            {taskId === undefined ? (
              words
            ) : (
              <DescriptionPictures taskId={taskId} text={text}>
                {words}
              </DescriptionPictures>
            )}
            {body === undefined ? null : <OriginBody body={body} />}
          </PlanContent>
        </Plan>
        <MessageLine
          sender={named ? sender : undefined}
          time={sentAt === undefined ? undefined : <Time at={sentAt} look={TIME_LOOK.DAY} />}
          wrap
          actions={<CopyMessageAction words={text} messageId={messageId} />}
        />
      </Message>
    );
  };

  return files === undefined ? (
    card(undefined)
  ) : (
    <SentMessage files={messageFileChips(files)} words={text}>
      {card}
    </SentMessage>
  );
}

function TaskRef({ task, onOpen }: { task: BriefTask; onOpen?: (() => void) | undefined }) {
  return (
    <InlineRef
      look={INLINE_REF_LOOK.WASH}
      glyph={
        <GlyphSlot size={ICON_SIZE.MEDIUM} inset>
          <PlanGlyph status={task.status} />
        </GlyphSlot>
      }
      label={task.name}
      onPress={onOpen === undefined ? undefined : () => onOpen()}
      card={task.card}
      data-task-ref=""
    />
  );
}

function TaskSender({
  task,
  onOpen,
  starter,
  forWhom,
}: {
  task: BriefTask | undefined;
  onOpen: (() => void) | undefined;
  starter: Actor | undefined;
  forWhom: Actor | undefined;
}): React.JSX.Element {
  const live = useContext(LiveDoors);
  const named = live === undefined ? task : live.cards?.task;

  return (
    <ActorLine>
      {named === undefined ? null : <TaskRef task={named} onOpen={onOpen} />}
      {starter === undefined ? null : (
        <ActorLine>
          {named === undefined ? "Started by " : " · started by "}
          <MessageSender actor={starter} />
          {forWhom === undefined ? null : (
            <ActorLine>
              {" · for "}
              <ActorRef actor={forWhom} sentence />
            </ActorLine>
          )}
        </ActorLine>
      )}
    </ActorLine>
  );
}

function SuggestionSender({
  suggestedBy,
  starter,
}: {
  suggestedBy: SuggestedBy;
  starter: Actor | undefined;
}): React.JSX.Element {
  return (
    <ActorLine>
      <SuggestionLineHead suggestedBy={suggestedBy} then="," />
      <ActorLine>
        {starter === undefined ? " started by you" : " started by "}
        {starter === undefined ? null : <ActorRef actor={starter} sentence />}
      </ActorLine>
    </ActorLine>
  );
}

function suggestionOrigin(
  first: AgentTranscriptMessage | undefined,
  starter: Actor | undefined,
): TranscriptOrigin | undefined {
  const suggestedBy = first === undefined ? undefined : suggestionStartOf(first);

  if (first === undefined || suggestedBy === undefined) return undefined;

  return {
    lead: SUGGESTION_LEAD_CARD,
    sender: <SuggestionSender suggestedBy={suggestedBy} starter={starter} />,
    text: suggestionWords(messageWords(first)),
    files: first,
  };
}

function OriginSubject({
  subject,
  openGitHub,
}: {
  subject: NonNullable<AgentOrigin["subject"]>;
  openGitHub: (url: string) => void;
}): React.JSX.Element {
  const doors = useMentionDoors();

  const words =
    subject.title === undefined
      ? `#${subject.number}`
      : pullRequestLabelOf({ number: subject.number, title: subject.title });

  const { url } = subject;

  if (url === undefined)
    return (
      <OneLine className="agent-origin-subject" words={words}>
        <ReplayPrivate>{words}</ReplayPrivate>
      </OneLine>
    );

  return (
    <ChipOrLink
      href={url}
      words={words}
      doors={doors}
      onOpen={openGitHub}
      frame={CHIP_OR_LINK_FRAME.SUBJECT}
    />
  );
}

function issueWords(issue: NonNullable<AgentOrigin["issue"]>): string {
  return issue.title ?? `${INTEGRATION_NAME[issue.provider]} issue`;
}

function OriginIssue({ issue }: { issue: NonNullable<AgentOrigin["issue"]> }): React.JSX.Element {
  const words = issueWords(issue);

  if (issue.url === undefined)
    return (
      <OneLine className="agent-origin-subject" words={words}>
        <ReplayPrivate>{words}</ReplayPrivate>
      </OneLine>
    );

  return <ChipOrLink href={issue.url} words={words} frame={CHIP_OR_LINK_FRAME.SUBJECT} />;
}

function AutomationSender({
  automationId,
  name,
  run,
  openGitHub,
}: {
  automationId: string | undefined;
  name: string | undefined;
  run: AgentOrigin | undefined;
  openGitHub: (url: string) => void;
}): React.JSX.Element {
  const known = useAutomation(automationId);
  const runner = usePerson(run?.runBy);
  const subject = run?.subject;

  return (
    <ActorLine>
      {known === undefined ? (
        <ActorRef actor={namedAutomationActor(automationId, name)} />
      ) : (
        <ActorRef
          actor={automationActor(known.automation)}
          card={
            <AutomationCard automation={known.automation} workspaceName={known.workspaceName} />
          }
          onOpen={known.onOpen}
        />
      )}
      {subject === undefined ? null : (
        <ActorLine>
          {" · "}
          <OriginSubject subject={subject} openGitHub={openGitHub} />
        </ActorLine>
      )}
      {run?.issue === undefined ? null : (
        <ActorLine>
          {" · "}
          <OriginIssue issue={run.issue} />
        </ActorLine>
      )}
      {run?.runBy === undefined ? null : (
        <ActorLine>
          {" · Run by "}
          <ActorRef actor={runner} sentence />
        </ActorLine>
      )}
    </ActorLine>
  );
}

function useBriefFor(agent: AgentSummary, started: boolean): Actor | undefined {
  const asked = started ? (agent.taskId ?? undefined) : undefined;

  const assignee = useTaskListRowAs(
    useTaskListCollections().tasks,
    asked,
    (task) => task?.assignee,
  );

  const member = assignee ?? agent.startedBy;
  const person = usePerson(member);

  return started && member !== undefined ? person : undefined;
}

function agentOrigin(input: {
  agent: AgentSummary;
  run: AgentOrigin | undefined;
  task: BriefTask | undefined;
  onOpenTask: (() => void) | undefined;
  starter: Actor | undefined;
  forWhom: Actor | undefined;
  openGitHub: (url: string) => void;
}): TranscriptOrigin | undefined {
  const { agent, run, task, starter, forWhom } = input;

  if (agent.automationId !== undefined || agent.automationName !== undefined) {
    return {
      lead: AUTOMATION_LEAD,
      sender: (
        <AutomationSender
          automationId={agent.automationId}
          name={agent.automationName}
          run={run}
          openGitHub={input.openGitHub}
        />
      ),
      text: run?.prompt,
      body: run?.body,
    };
  }

  if (agent.brief === AGENT_BRIEF.PROMPT || agent.brief === AGENT_BRIEF.BLANK) {
    return undefined;
  }

  return {
    sender:
      task === undefined && starter === undefined ? undefined : (
        <TaskSender task={task} onOpen={input.onOpenTask} starter={starter} forWhom={forWhom} />
      ),
  };
}

function AutomationLineSender({
  actor,
}: {
  actor: Extract<Actor, { kind: typeof ACTOR_KIND.AUTOMATION }>;
}): React.JSX.Element {
  const known = useAutomation(actor.automationId);

  return known === undefined ? (
    <ActorRef actor={actor} />
  ) : (
    <ActorRef
      actor={automationActor(known.automation)}
      card={<AutomationCard automation={known.automation} workspaceName={known.workspaceName} />}
      onOpen={known.onOpen}
    />
  );
}

function MessageSender({ actor }: { actor: Actor }): React.JSX.Element {
  if (actor.kind === ACTOR_KIND.AUTOMATION) return <AutomationLineSender actor={actor} />;

  return actor.kind === ACTOR_KIND.AGENT && actor.agentId !== undefined ? (
    <SendingAgent actor={actor} agentId={actor.agentId} />
  ) : (
    <ActorRef actor={actor} />
  );
}

function CarryOnView({
  message,
  reason,
  words,
}: {
  message: AgentTranscriptMessage;
  reason: CarryOnReason;
  words: string;
}): React.JSX.Element {
  return (
    <FindDetailFolds>
      <CarryOnLine
        line={carryOnLineWords(reason)}
        sent={words}
        data-message-id={message.id}
        {...FIND_DETAIL}
      />
    </FindDetailFolds>
  );
}

function WakeupHead({ delay }: { delay: number | undefined }): React.JSX.Element {
  return (
    <SubjectLine lead={WAKEUP_LINE_LEAD} fit={SUBJECT_FIT.OWN}>
      {delay === undefined ? null : (
        <InlineRef
          look={INLINE_REF_LOOK.PILL}
          glyph={<AlarmClockCheckIcon />}
          label={wakeupLineSubject(delay)}
        />
      )}
    </SubjectLine>
  );
}

interface ArrivedLine {
  readonly message: AgentTranscriptMessage;
  readonly sender: Actor | undefined;
}

const NO_ARRIVED: readonly ArrivedLine[] = [];

const NO_STANDING_CALLS: readonly AgentStandingCall[] = [];

const NO_CALL_IDS: ReadonlySet<string> = new Set();

function TurnFoot({ workedFor, copy }: { workedFor: ReactNode; copy: ReactNode }): ReactNode {
  if (workedFor === null && copy === null) return null;

  return (
    <MessageToolbar className="agent-turn-foot" data-turn-foot="">
      <MessageLine
        align={MESSAGE_LINE_ALIGN.START}
        inset={MESSAGE_LINE_INSET.FLUSH}
        sender={<span className="flex min-w-0 flex-wrap items-center">{workedFor}</span>}
        actions={copy}
      />
    </MessageToolbar>
  );
}

interface StretchPlace {
  readonly standings: ReadonlyMap<string, AgentSubagentStanding> | undefined;
  readonly arrived: readonly ArrivedLine[];
  readonly delegated: boolean;
}

function turnStretchesOf(
  message: AgentTranscriptMessage,
  moving: boolean,
  { standings, arrived, delegated }: StretchPlace,
): readonly TurnStretch[] {
  const workers = new Map(
    [...(standings?.values() ?? [])].map(
      (standing) => [standing.callId, workerToolState(standing.status)] as const,
    ),
  );

  return turnStretches(
    agentRows(message, moving, {
      workers,
      arrived: arrived.map((line) => line.message),
      delegated,
      holdDocked: true,
    }),
  );
}

function NotSentMessage({
  message,
  words,
  body,
  head,
}: {
  message: AgentTranscriptMessage;
  words: string;
  body: SentMessageBody;
  head: ReactNode;
}): React.JSX.Element {
  const { sentAt } = message;
  const actions = useMessageActions({ words, ...useLineRemedies(message.id) });

  return (
    <>
      <Message
        from={message.role}
        data-message-id={message.id}
        data-undelivered=""
        {...withContextMenu<HTMLDivElement>(yieldingToInner(actions.contextMenu, opensAsLink), {})}
      >
        {head}
        {body.files}
        {body.words === null ? null : (
          <ChatBubble side={CHAT_SIDE.SENT} run={CHAT_RUN.ALONE}>
            <SentToAgent id={message.id} arrived={message.arrivedIn !== undefined}>
              {body.words}
            </SentToAgent>
          </ChatBubble>
        )}
        <NotSentLine messageId={message.id} />
        <MessageLine
          align={MESSAGE_LINE_ALIGN.END}
          sender={viaMarkOf(message.sentBy?.via)}
          time={sentAt === undefined ? undefined : <Time at={sentAt} look={TIME_LOOK.DAY} />}
          actions={<MessageActions held={actions.held}>{actions.bar}</MessageActions>}
        />
      </Message>
      {actions.menu}
    </>
  );
}

function AgentMessage({
  message,
  description,
  lead,
  moving,
  delegation,
  todos = NO_TODOS,
  briefTitle,
  sender,
  senderFor,
  origin,
  arrived = NO_ARRIVED,
  wakeupDelay,
  taskId,
  forkable = true,
  delegated = false,
  piece,
}: {
  message: AgentTranscriptMessage;
  delegated?: boolean;
  piece?: TurnPiece | undefined;
  forkable?: boolean;
  description: boolean;
  taskId?: string | undefined;
  origin?: TranscriptOrigin | undefined;
  briefTitle?: string | undefined;
  lead: TranscriptLead;
  moving: boolean;
  delegation: DelegationDoors | undefined;
  todos?: TodosPlace;
  sender?: Actor | undefined;
  senderFor?: Actor | undefined;
  arrived?: readonly ArrivedLine[];
  wakeupDelay?: number | undefined;
}): ReactNode {
  const words = messageWords(message);
  const forwardable = mayForwardLine(message);
  const forkOffered = useForkOffered();
  const sending = useLineSending(message.id);
  const marked = useLineMarked(message.id);
  const editor = useMessageEdit(message.id);
  const editing = useDisclosure(editor !== undefined);
  const lastEditor = useRef(editor);

  if (editor !== undefined) lastEditor.current = editor;
  const drawnEditor = editor ?? (editing.mounted ? lastEditor.current : undefined);
  const doors = useKept(delegation, sameDoors);
  const todosKept = useKept(todos, sameTodosPlace);

  const drawPart = useCallback(
    (part: AgentPart) => (
      <SteadyAgentPart part={part} delegation={doors} todos={todosKept} moving={moving} />
    ),
    [doors, todosKept, moving],
  );

  if (description) {
    return (
      <PlanCard
        text={origin?.text ?? words}
        lead={origin?.lead ?? lead}
        title={briefTitle}
        sender={origin?.sender}
        sentAt={message.sentAt}
        body={origin?.body}
        files={origin?.files}
        messageId={message.id}
        taskId={taskId}
      />
    );
  }

  if (agentMessageOf(message) !== undefined) return <AgentMessageRow message={message} />;

  if (isVoiceLine(message)) return <VoiceLineRow message={message} />;

  const carryOn = carryOnLineOf(message);

  if (carryOn !== undefined) {
    return <CarryOnView message={message} reason={carryOn.reason} words={words} />;
  }

  const via = message.sentBy?.via;

  const named =
    sender === undefined ? null : senderFor === undefined && via === undefined ? (
      <MessageSender actor={sender} />
    ) : (
      <ActorLine>
        <MessageSender actor={sender} />
        {via === undefined ? null : " "}
        {viaMarkOf(via)}
        {senderFor === undefined ? null : " · for "}
        {senderFor === undefined ? null : <ActorRef actor={senderFor} sentence />}
      </ActorLine>
    );

  const github = githubLineOf(message);

  if (github !== undefined) return <GitHubLineRow message={message} line={github} sender={named} />;

  if (message.role === MESSAGE_ROLE.USER) {
    const sentAt = message.sentAt;
    const thread = threadLineOf(message);
    const comment = commentLineOf(message);
    const slack = slackLineOf(message);

    const suggested = suggestedByOf(message);

    const shown = shownLineWords(message);

    if (drawnEditor !== undefined) {
      return (
        <Message from={message.role} data-message-id={message.id} data-editing="">
          <div
            ref={editing.ref}
            className="edit-composer origin-top-right animate-edit-composer-in data-leaving:animate-edit-composer-out"
            data-leaving={editing.leaving ? "" : undefined}
            inert={editing.leaving}
          >
            <EditComposer message={message} words={shown} edit={drawnEditor} />
          </div>
        </Message>
      );
    }

    const received = sender !== undefined;

    const threadHead =
      comment !== undefined ? (
        <CommentLineHead line={comment} received={received} fit={SUBJECT_FIT.OWN} />
      ) : slack !== undefined ? (
        <SlackLineHead line={slack} received={received} />
      ) : suggested !== undefined ? (
        <SuggestionLineHead suggestedBy={suggested} fit={SUBJECT_FIT.OWN} />
      ) : thread === undefined ? null : (
        <ThreadLineHead line={thread} words={words} received={received} fit={SUBJECT_FIT.OWN} />
      );

    const subject = isWakeupLine(message) ? <WakeupHead delay={wakeupDelay} /> : threadHead;

    const copy = (
      <CopyMessageAction
        words={shown}
        copyable={shown !== ""}
        messageId={message.id}
        forwardable={forwardable}
        rewind={editsInPlace(message, shown) ? REWIND_ACTION.EDIT : undefined}
      />
    );

    if (marked) {
      return (
        <SentMessage files={messageFileChips(message)} words={shown}>
          {(body) => <NotSentMessage message={message} words={shown} body={body} head={subject} />}
        </SentMessage>
      );
    }

    return (
      <SentMessage files={messageFileChips(message)} words={shown} sending={sending}>
        {(body) => (
          <LineMessage
            message={message}
            words={shown}
            forwardable={forwardable}
            from={received ? MESSAGE_ROLE.ASSISTANT : message.role}
            className={received ? RECEIVED_MESSAGE_CLASS : undefined}
            data-message-id={message.id}
          >
            {received ? <MessageHead sender={named}>{subject}</MessageHead> : subject}
            {body.files}
            {body.words !== null ? (
              <ChatBubble
                side={received ? CHAT_SIDE.RECEIVED : CHAT_SIDE.SENT}
                run={CHAT_RUN.ALONE}
              >
                <SentToAgent id={message.id} arrived={message.arrivedIn !== undefined}>
                  {body.words}
                </SentToAgent>
              </ChatBubble>
            ) : null}
            <MessageLine
              align={received ? MESSAGE_LINE_ALIGN.START : MESSAGE_LINE_ALIGN.END}
              sender={received ? undefined : viaMarkOf(via)}
              time={sentAt === undefined ? undefined : <Time at={sentAt} look={TIME_LOOK.DAY} />}
              actions={copy}
            />
          </LineMessage>
        )}
      </SentMessage>
    );
  }

  const { startedAt, finishedAt } = message;

  const workedFor =
    startedAt === undefined || finishedAt === undefined ? null : (
      <WorkedFor
        startedAt={startedAt}
        endedAt={finishedAt}
        record={message}
        models={delegation?.models}
      />
    );

  const stretches =
    piece?.stretches ??
    turnStretchesOf(message, moving, { standings: delegation?.standings, arrived, delegated });

  const first = piece?.first ?? true;

  const last =
    piece?.last === false ? -1 : stretches.findLastIndex((stretch) => stretch.line === undefined);

  const copyable = words !== "";

  const onlyNotices = holdsOnlyNotices(message);

  const foot =
    moving || onlyNotices ? null : (
      <TurnFoot
        workedFor={workedFor}
        copy={
          copyable || (forkable && forkOffered) ? (
            <CopyMessageAction
              words={words}
              copyable={copyable}
              messageId={message.id}
              forkable={forkable}
              forwardable={forwardable}
              rewind={REWIND_ACTION.REVERT}
            />
          ) : null
        }
      />
    );

  if ((moving || onlyNotices) && stretches.every((stretch) => stretch.rows?.length === 0))
    return null;

  return stretches.map((stretch, index) => {
    if (stretch.line !== undefined) {
      const line = stretch.line;

      return (
        <SteadyAgentMessage
          key={line.id}
          message={line}
          description={false}
          lead={lead}
          moving={false}
          delegation={delegation}
          sender={arrived.find((each) => each.message.id === line.id)?.sender}
        />
      );
    }

    const ends = index === last;
    const opens = index === 0 && first;

    return (
      <LineMessage
        key={index === 0 ? message.id : (stretch.rows[0]?.key ?? message.id)}
        message={message}
        words={words}
        forwardable={forwardable && !moving}
        from={message.role}
        data-message-id={opens ? message.id : undefined}
      >
        {opens ? named : null}
        <MessageContent>
          <TranscriptRows rows={stretch.rows}>{drawPart}</TranscriptRows>
        </MessageContent>
        {ends ? foot : null}
        {ends ? <ForkedToLine messageId={message.id} /> : null}
      </LineMessage>
    );
  });
}

export function TurnWorkRows({
  parts,
  moving,
  delegation,
  reactions,
}: {
  parts: readonly AgentPart[];
  moving: boolean;
  delegation: DelegationDoors | undefined;
  reactions: MessageReactions;
}): React.JSX.Element {
  const rows = useMemo(() => workRows(parts, moving), [parts, moving]);

  const drawPart = useCallback(
    (part: AgentPart) => (
      <SteadyAgentPart part={part} delegation={delegation} todos={NO_TODOS} moving={moving} />
    ),
    [delegation, moving],
  );

  return (
    <MessageReactionsOn value={reactions}>
      <MessageContent>
        <TranscriptRows rows={rows}>{drawPart}</TranscriptRows>
      </MessageContent>
    </MessageReactionsOn>
  );
}

type AgentMessageProps = Parameters<typeof AgentMessage>[0];

function sameDoors(a: DelegationDoors | undefined, b: DelegationDoors | undefined): boolean {
  if (a === b) return true;

  if (a === undefined || b === undefined) return false;

  return (
    a.models === b.models &&
    sameFields(a.own, b.own) &&
    sameEntries(a.starts, b.starts) &&
    a.onOpen === b.onOpen &&
    a.onOpenTarget === b.onOpenTarget &&
    a.standings === b.standings &&
    a.jobs === b.jobs
  );
}

function sameArrived(
  a: readonly ArrivedLine[] | undefined,
  b: readonly ArrivedLine[] | undefined,
): boolean {
  if (a === b) return true;

  if (a === undefined || b === undefined || a.length !== b.length) return false;

  return a.every(
    (line, index) =>
      line.message === b[index]?.message && sameFields(line.sender, b[index]?.sender),
  );
}

function sameMessageDraw(a: AgentMessageProps, b: AgentMessageProps): boolean {
  return sameFieldsBy(a, b, {
    message: (ours, theirs) => ours === theirs || sameHeldPiece(a, b),
    todos: sameTodosPlace,
    sender: sameFields,
    senderFor: sameFields,
    arrived: sameArrived,
    delegation: sameDoors,
  });
}

function sameHeldPiece(a: AgentMessageProps, b: AgentMessageProps): boolean {
  return (
    a.piece !== undefined && a.piece === b.piece && !a.piece.last && a.message.id === b.message.id
  );
}

const SteadyAgentMessage = memo(AgentMessage, sameMessageDraw);

function SourceMessage({
  message,
  readerId,
}: {
  message: AgentTranscriptMessage;
  readerId: string | undefined;
}): ReactNode {
  const { members, former } = useMemberDirectory();

  return (
    <AgentMessage
      message={message}
      description={false}
      lead={AGENT_LEAD}
      moving={false}
      delegation={undefined}
      sender={messageSender(message, readerId, members, former)}
      forkable={false}
    />
  );
}

type MessageBringer = (messageId: string, then: (row: HTMLElement) => void) => boolean;

type PlacedRow = PlacedMessage;

const NO_FIND_ROWS: readonly FindRow[] = [];

function drawsMessage(row: PlacedRow, messageId: string): boolean {
  return row.message.id === messageId || row.arrived.some((line) => line.id === messageId);
}

const wordsFound = {
  [DRAWN_WORDS.SAID]: new WeakMap<AgentTranscriptMessage, string>(),
  [DRAWN_WORDS.DETAILS]: new WeakMap<AgentTranscriptMessage, string>(),
} as const;

function findWordsOf(message: AgentTranscriptMessage, which: DrawnWords): string {
  const kept = wordsFound[which].get(message);

  if (kept !== undefined) return kept;
  const words = drawnMessageWords(message, which);
  wordsFound[which].set(message, words);

  return words;
}

function findRowOf(row: PlacedRow): FindRow {
  const messages = [row.message, ...row.arrived];

  return {
    key: transcriptRowKey(row.message),
    words: messages.map((message) => findWordsOf(message, DRAWN_WORDS.SAID)).join("\n"),
    details: messages.map((message) => findWordsOf(message, DRAWN_WORDS.DETAILS)).join("\n"),
  };
}

export const LOG_ROW_CLASS = "agent-log-row";

interface LogEntry {
  readonly key: string;
  readonly row: PlacedRow;
  readonly index: number;
  readonly piece?: TurnPiece | undefined;
}

function entryDraws(entry: LogEntry, messageId: string): boolean {
  const { piece, row } = entry;

  if (piece === undefined) return drawsMessage(row, messageId);
  const holds = piece.stretches.some((stretch) => stretch.line?.id === messageId);

  return holds || (piece.first && drawsMessage(row, messageId) && !heldElsewhere(row, messageId));
}

function entryHoldsCall({ piece, row }: LogEntry, callId: string): boolean {
  return piece === undefined
    ? transcriptCallIds([row.message]).has(callId)
    : pieceHoldsCall(piece, callId);
}

function heldElsewhere(row: PlacedRow, messageId: string): boolean {
  return row.arrived.some((line) => line.id === messageId);
}

interface OpeningLines {
  readonly description: AgentTranscriptMessage | undefined;
  readonly task: AgentTranscriptMessage | undefined;
}

function openingLinesOf(
  brief: AgentBrief | undefined,
  origin: TranscriptOrigin | undefined,
  first: AgentTranscriptMessage | undefined,
): OpeningLines {
  const blank = brief === AGENT_BRIEF.BLANK && origin === undefined;
  const carded = !blank && (brief !== AGENT_BRIEF.PROMPT || origin !== undefined);

  return { description: carded ? first : undefined, task: carded || blank ? undefined : first };
}

function railLinesOf(
  entries: readonly LogEntry[],
  readOf: (message: AgentTranscriptMessage) => readonly RailSentLine[],
): readonly RailLine[] {
  return entries.flatMap((entry) => {
    const { row } = entry;
    const drawn = [row.message, ...row.arrived].filter((message) => entryDraws(entry, message.id));

    return drawn.flatMap((message) => readOf(message).map((line) => ({ rowKey: entry.key, line })));
  });
}

const callsServerRead = new WeakMap<AgentTranscriptMessage, boolean>();

function messageCallsServer(message: AgentTranscriptMessage): boolean {
  const held = callsServerRead.get(message);

  if (held !== undefined) return held;

  const calls = agentParts(message).some(
    (part) => part.kind === AGENT_PART.TOOL && isServerCallTool(part.tool),
  );

  callsServerRead.set(message, calls);

  return calls;
}

function cachedByMessage(
  readOf: (message: AgentTranscriptMessage) => readonly RailSentLine[],
): (message: AgentTranscriptMessage) => readonly RailSentLine[] {
  const read = new WeakMap<AgentTranscriptMessage, readonly RailSentLine[]>();

  return (message) => {
    const kept = read.get(message);

    if (kept !== undefined) return kept;
    const lines = readOf(message);
    read.set(message, lines);

    return lines;
  };
}

function sameRailLines(one: readonly RailLine[], other: readonly RailLine[]): boolean {
  return (
    one.length === other.length &&
    one.every((each, at) => each.rowKey === other[at]?.rowKey && each.line === other[at]?.line)
  );
}

const pieceWords = new WeakMap<TurnPiece, Omit<FindRow, "key">>();

function pieceWordsOf(piece: TurnPiece, which: DrawnWords): string {
  return piece.stretches
    .map((stretch) =>
      stretch.line !== undefined
        ? findWordsOf(stretch.line, which)
        : drawnRowsWords(stretch.rows, which),
    )
    .join("\n");
}

function findEntryOf(entry: LogEntry): FindRow {
  const { piece, row } = entry;

  if (piece === undefined) return findRowOf(row);
  let own = pieceWords.get(piece);

  if (own === undefined) {
    own = {
      words: pieceWordsOf(piece, DRAWN_WORDS.SAID),
      details: pieceWordsOf(piece, DRAWN_WORDS.DETAILS),
    };
    pieceWords.set(piece, own);
  }

  return { key: entry.key, ...own };
}

interface PiecesRead {
  readonly message: AgentTranscriptMessage;
  readonly moving: boolean;
  readonly place: StretchPlace;
  readonly pieces: readonly TurnPiece[];
}

function sameRead(
  read: PiecesRead,
  message: AgentTranscriptMessage,
  moving: boolean,
  place: StretchPlace,
): boolean {
  return (
    read.message === message &&
    read.moving === moving &&
    read.place.standings === place.standings &&
    read.place.arrived === place.arrived &&
    read.place.delegated === place.delegated
  );
}

function useLogEntries(
  placing: ReturnType<typeof transcriptPlacing>,
  standings: ReadonlyMap<string, AgentSubagentStanding> | undefined,
  arrivals: ReadonlyMap<string, readonly ArrivedLine[]>,
): readonly LogEntry[] {
  const reads = useRef(new Map<string, PiecesRead>());

  return useMemo(() => {
    const held = reads.current;
    const next = new Map<string, PiecesRead>();
    const { placed, writing, delegated } = placing;

    const entries = placed.flatMap((row, index): LogEntry[] => {
      const { message } = row;
      const key = transcriptRowKey(message);
      const arrived = arrivals.get(message.id) ?? NO_ARRIVED;

      if (
        message.role !== MESSAGE_ROLE.ASSISTANT ||
        message.parts.length + arrived.length <= PIECE_ROWS * 2
      ) {
        return [{ key, row, index }];
      }

      const moving = message.id === writing;
      const place: StretchPlace = { standings, arrived, delegated: delegated.has(message.id) };
      const was = held.get(message.id);

      const read =
        was !== undefined && sameRead(was, message, moving, place)
          ? was
          : {
              message,
              moving,
              place,
              pieces: keptPieces(was?.pieces, turnPieces(turnStretchesOf(message, moving, place))),
            };

      next.set(message.id, read);

      return read.pieces.map((piece, at) => ({ key: pieceKey(key, at), row, index, piece }));
    });

    reads.current = next;

    return entries;
  }, [placing, standings, arrivals]);
}

function sameLines(
  a: readonly AgentTranscriptMessage[],
  b: readonly AgentTranscriptMessage[],
): boolean {
  return a === b || (a.length === b.length && a.every((line, index) => line === b[index]));
}

function useArrivals(
  placed: readonly PlacedRow[],
  readerId: string | undefined,
  members: Parameters<typeof lineSender>[2],
  former: Parameters<typeof lineSender>[3],
): ReadonlyMap<string, readonly ArrivedLine[]> {
  const kept = useRef<{
    readonly by: readonly unknown[];
    readonly named: WeakMap<
      AgentTranscriptMessage,
      {
        readonly lines: readonly AgentTranscriptMessage[];
        readonly arrived: readonly ArrivedLine[];
      }
    >;
  }>(undefined);

  return useMemo(() => {
    const by = [readerId, members, former];

    if (kept.current === undefined || !kept.current.by.every((each, at) => each === by[at])) {
      kept.current = { by, named: new WeakMap() };
    }

    const { named } = kept.current;

    return new Map(
      placed.map(({ message, arrived }) => {
        const was = named.get(message);

        if (was !== undefined && sameLines(was.lines, arrived)) return [message.id, was.arrived];

        const lines =
          arrived.length === 0
            ? NO_ARRIVED
            : arrived.map((line) => ({
                message: line,
                sender: messageSender(line, readerId, members, former),
              }));

        named.set(message, { lines: arrived, arrived: lines });

        return [message.id, lines];
      }),
    );
  }, [placed, readerId, members, former]);
}

function useReplySaid({
  messages,
  status,
  statusKept,
  name,
  tab,
}: {
  messages: readonly AgentTranscriptMessage[];
  status: AgentStatus | undefined;
  statusKept: boolean;
  name: string;
  tab: RefObject<HTMLElement | null>;
}): void {
  const writing = useRef<boolean | undefined>(undefined);
  const said = useRef<string | undefined>(undefined);
  const say = useKeptAnnounce();
  useEffect(() => {
    if (status === undefined || statusKept) return;
    const was = writing.current;
    writing.current = agentAtWork(status);

    if (was !== true || status !== AGENT_STATUS.COMPLETED) return;
    const reply = finishedReplyLead(messages);

    if (reply === undefined || reply.messageId === said.current) return;
    said.current = reply.messageId;
    const log = tab.current?.querySelector('[role="log"]');
    const reading = log?.contains(document.activeElement) === true;
    say(ANNOUNCE.POLITE, replyFromWords(name, reading ? undefined : reply.lead));
  }, [messages, status, statusKept, name, tab, say]);
}

function transcriptPlacing(
  messages: readonly AgentTranscriptMessage[],
  working: boolean,
  undelivered: ReadonlySet<string>,
  unsent: ReadonlySet<string>,
  replayed: boolean,
  standingCalls: readonly AgentStandingCall[],
  fromStart: boolean,
) {
  const todos = todosPlace(messages, working);

  const first = !fromStart
    ? undefined
    : messages.find(
        (message) =>
          message.role === MESSAGE_ROLE.USER &&
          agentMessageOf(message) === undefined &&
          !undelivered.has(message.id),
      );

  const opening = !replayed || first === undefined ? undefined : replayOpening(first);
  const placed = placedMessages(messages, (id) => undelivered.has(id) || unsent.has(id));

  const newest = working ? placed.findLast((row) => isAgentTurn(row.message))?.message : undefined;

  const writing = newest?.finishedAt === undefined ? newest?.id : undefined;
  const calls = callMarksOf(placed, standingCalls);
  const delegated = delegatedTurnsOf(placed);

  return { todos, first, opening, placed, writing, calls, delegated };
}

function gapsOverOf(
  messages: readonly AgentTranscriptMessage[],
  gaps: readonly AppTranscriptGap[] | undefined,
): ReadonlyMap<string, AppTranscriptGap> {
  return new Map(
    (gaps ?? []).flatMap((gap) => {
      const past = messages[messages.findIndex((message) => message.id === gap.below) + 1];

      return past === undefined ? [] : [[past.id, gap] as const];
    }),
  );
}

function TranscriptGapOver({
  gap,
  onGap,
}: {
  gap: AppTranscriptGap | undefined;
  onGap: ((gap: AppTranscriptGap) => Promise<object>) | undefined;
}): ReactNode {
  const { mutate, isPending, isError } = useMutation({
    mutationFn: (read: AppTranscriptGap) =>
      (onGap?.(read) ?? Promise.resolve({})).then((answer) => {
        if ("failure" in answer) throw new Error(String(answer.failure));

        return answer;
      }),
  });

  if (gap === undefined || onGap === undefined) return null;

  return <LogGap at={gap.before} onRead={() => mutate(gap)} reading={isPending} failed={isError} />;
}

function AgentTranscriptView({
  messages,
  standingCalls = NO_STANDING_CALLS,
  persistent = false,
  brief,
  lead = AGENT_LEAD,
  delegation,
  reading,
  failed,
  failedWith,
  working,
  phase = WORKING_PHASE.WORKING,
  approvals,
  turnId,
  startedAt,
  ended: turnEnded,
  endReason = FAILURE_REASON.OTHER,
  keyProvider,
  noticeHarness,
  onOpenApiKeys,
  onRetry,
  onOlder,
  loadingOlder = false,
  olderFailed = false,
  gaps,
  onGap,
  fromStart,
  overEnd,
  earlierOmitted = false,
  briefTitle,
  briefSender,
  briefFor,
  origin,
  readerId,
  agentId,
  taskId,
  failureAbout,
  replay,
  endPress,
  signIn,
  bringIn,
  showApproval,
  boot,
  starting,
}: {
  messages: readonly AgentTranscriptMessage[];
  standingCalls?: readonly AgentStandingCall[];
  persistent?: boolean;
  boot?: ReactNode;
  starting?: ReactNode;
  bringIn?: RefObject<MessageBringer | undefined> | undefined;
  showApproval?: RefObject<(() => void) | undefined> | undefined;
  brief?: AgentBrief | undefined;
  lead?: TranscriptLead;
  delegation?: DelegationDoors | undefined;
  reading: boolean;
  failed: boolean;
  failedWith?: unknown;
  working: boolean;
  phase?: WorkingPhase;
  approvals?: AgentApprovalsControl | undefined;
  turnId?: string | null | undefined;
  startedAt?: number | undefined;
  ended?: EndLineParts | undefined;
  endReason?: FailureReason;
  keyProvider?: ModelProvider | undefined;
  noticeHarness?: Harness | undefined;
  onOpenApiKeys?: (() => void) | undefined;
  onRetry: () => void;
  onOlder?: (() => void) | undefined;
  loadingOlder?: boolean;
  olderFailed?: boolean;
  gaps?: readonly AppTranscriptGap[] | undefined;
  onGap?: ((gap: AppTranscriptGap) => Promise<object>) | undefined;
  fromStart: boolean;
  overEnd?: number | undefined;
  earlierOmitted?: boolean;
  briefTitle?: string | undefined;
  briefSender?: Actor | undefined;
  briefFor?: Actor | undefined;
  origin?: TranscriptOrigin | undefined;
  readerId?: string | undefined;
  agentId?: string | undefined;
  taskId?: string | undefined;
  failureAbout?: FailureAbout | undefined;
  replay?: ReplayPlace | undefined;
  endPress?: ReactNode;
  signIn?: GitHubSignInDoors | undefined;
}): React.JSX.Element | null {
  const connected = useConnected();
  const ownCall = useVoiceCall().call;
  const { members, former } = useMemberDirectory();
  const undelivered = useUndeliveredLines();
  const unsent = useUnsentLines();
  const lastTurn = messages.findLast(isAgentTurn);

  const currentParts = lastTurn !== undefined && lastTurn.id === turnId ? agentParts(lastTurn) : [];

  const lastPart = currentParts.at(-1);

  const endsOnNotice =
    lastPart?.kind === AGENT_PART.USAGE_LIMIT &&
    lastPart.notice.moved === undefined &&
    lastPart.notice.resetsAt === null;

  const limitEnded = turnEnded?.failure === AGENT_FAILURE.PLAN_LIMIT;

  const limitNotice =
    limitEnded && !endsOnNotice && noticeHarness !== undefined ? (
      <UsageLimitNotice notice={{ agent: usageLimitAgentOf(noticeHarness), resetsAt: null }} />
    ) : undefined;

  const ended = endsOnNotice || limitNotice !== undefined ? undefined : turnEnded;

  useTurnEndSaid(ended, working);

  const signInCard =
    ended?.unstarted === DEVICE_LAUNCH_UNSTARTED.GITHUB_SIGN_IN && signIn !== undefined ? (
      <div className="agent-sign-in self-stretch">
        <GitHubSignInCard {...signIn} />
      </div>
    ) : undefined;

  const replayed = replay !== undefined;

  const placing = useMemo(
    () =>
      transcriptPlacing(messages, working, undelivered, unsent, replayed, standingCalls, fromStart),
    [messages, working, undelivered, unsent, replayed, standingCalls, fromStart],
  );

  const arrivals = useArrivals(placing.placed, readerId, members, former);
  const cards = delegation?.cards;
  const live = useMemo(() => ({ cards }), [cards]);

  const callsServer = useMemo(() => messages.some(messageCallsServer), [messages]);

  const entries = useLogEntries(placing, delegation?.standings, arrivals);

  const rowKeys = useKept(
    entries.map((entry) => entry.key),
    sameIds,
  );

  const log = useRef<HTMLDivElement>(null);
  const rowsHandle = useRef<VirtualRowsHandle>(null);
  const asksHeld = approvals !== undefined && approvals.asks.length > 0;

  const callIds = useMemo(
    () => (asksHeld ? transcriptCallIds(messages) : NO_CALL_IDS),
    [asksHeld, messages],
  );

  const finding = useFindOpen();
  const findsDetails = useFindDetails();

  const findRows = useMemo(
    () => (finding ? entries.map(findEntryOf) : NO_FIND_ROWS),
    [finding, entries],
  );

  const rowClassOf = useCallback(
    (index: number) => {
      if (index === 0) return LOG_ROW_CLASS;
      const entry = entries[index];

      return entry?.piece?.continues === true
        ? `${LOG_ROW_CLASS} agent-log-row-continued`
        : `${LOG_ROW_CLASS} agent-log-row-next`;
    },
    [entries],
  );

  const editingId = useEditingMessageId();

  const rowContainOf = useCallback(
    (index: number) =>
      editingId !== undefined && entries[index]?.row.message.id === editingId
        ? VIRTUAL_ROW_CONTAIN.NONE
        : VIRTUAL_ROW_CONTAIN.PAINT,
    [editingId, entries],
  );

  useVirtualFind({
    root: log,
    rows: findRows,
    handle: rowsHandle,
    findable: rowKeys.length > 0,
    details: findsDetails,
  });
  const { first: firstLine, opening: replayOpened } = placing;

  const drawnOrigin = useMemo(
    () =>
      origin ??
      suggestionOrigin(
        firstLine,
        firstLine === undefined ? undefined : messageSender(firstLine, readerId, members, former),
      ),
    [origin, firstLine, readerId, members, former],
  );

  const bringMessage = useCallback(
    (messageId: string, then: (row: HTMLElement) => void) => {
      const note = replayOpened?.note;
      const held = note !== undefined && messageId === note.id ? firstLine?.id : messageId;
      const entry = held === undefined ? undefined : entries.find((each) => entryDraws(each, held));

      return entry !== undefined && rowsHandle.current?.bringIn(entry.key, then) === true;
    },
    [entries, firstLine, replayOpened],
  );

  const railBringIn = useSteadyDoor(bringMessage);

  useLayoutEffect(() => {
    if (bringIn === undefined) return;
    bringIn.current = bringMessage;
  });

  useLayoutEffect(() => {
    if (showApproval === undefined || approvals === undefined) return;
    showApproval.current = () =>
      showWaitingCall({
        asks: approvals.asks,
        log: log.current,
        rows: rowsHandle.current,
        rowOf: (callId) => entries.find((entry) => entryHoldsCall(entry, callId))?.key,
      });
  });

  const readRailLines = useMemo(() => {
    const { description, task } = openingLinesOf(brief, drawnOrigin, firstLine);

    const read = (message: AgentTranscriptMessage, opening: AgentTranscriptMessage) => {
      const line = sentLineOf(message, readerId, members, former);

      if (line === undefined) return [];

      const said =
        opening === description && drawnOrigin?.text !== undefined
          ? { ...line, words: plainWords(drawnOrigin.text) }
          : line;

      return [opening === task ? { ...said, sender: briefSender } : said];
    };

    const readOf = (message: AgentTranscriptMessage): readonly RailSentLine[] => {
      if (message !== firstLine || replayOpened === undefined) return read(message, message);
      const note = replayOpened.note;

      return [
        ...(message === description ? read(replayOpened.brief, message) : []),
        ...(note === undefined
          ? []
          : read(note, note).map((line) => ({ ...line, sender: briefSender }))),
      ];
    };

    return cachedByMessage(readOf);
  }, [brief, drawnOrigin, briefSender, firstLine, replayOpened, readerId, members, former]);

  const railLines = useKept(
    useMemo(() => railLinesOf(entries, readRailLines), [entries, readRailLines]),
    sameRailLines,
  );

  const gapsOver = useMemo(() => gapsOverOf(messages, gaps), [messages, gaps]);

  if (messages.length > 0) {
    const { todos, first, opening, placed, writing, calls, delegated } = placing;

    const callerOf = (caller: AgentSender) => lineSender(caller, readerId, members, former);

    const { description, task } = openingLinesOf(brief, drawnOrigin, first);
    const loose = approvals === undefined ? [] : looseApprovals(approvals.asks, callIds);

    const waitsOnYou = approvals !== undefined && approvals.waiting > 0;

    const workingWords = waitsOnYou
      ? waitingOnYouWords(approvals.waiting)
      : workingLineWords(phase);

    const persists = persistent && !waitsOnYou && phase === WORKING_PHASE.WORKING;

    const trailing =
      !working &&
      loose.length === 0 &&
      ended === undefined &&
      limitNotice === undefined &&
      !(failed && connected) ? null : (
        <>
          {loose.length === 0 ? null : (
            <div className="agent-loose-approvals flex flex-col">
              {loose.map((ask) => (
                <ToolCallView key={ask.approval.id} part={heldCallPart(ask)} />
              ))}
            </div>
          )}
          {!working ? null : persists ? (
            <PersistentLine startedAt={startedAt} sleeping={sleepsNow(messages)} />
          ) : (
            <WorkingLine startedAt={startedAt} words={workingWords} waiting={waitsOnYou} />
          )}
          {limitNotice}
          {ended === undefined ? null : (
            <div
              className={`agent-end flex flex-col items-start gap-control-gap ${signInCard === undefined ? "" : "agent-log-box"}`}
              data-ended={ended === undefined ? undefined : ""}
            >
              {ended === undefined
                ? null
                : (signInCard ?? (
                    <AgentEndRow
                      ended={ended}
                      endReason={endReason}
                      keyProvider={keyProvider}
                      onOpenApiKeys={onOpenApiKeys}
                      about={failureAbout ?? { agentId, taskId }}
                      press={endPress}
                    />
                  ))}
            </div>
          )}
          {failed && connected ? (
            <TranscriptReadFailed failedWith={failedWith} agentId={agentId} onRetry={onRetry} />
          ) : null}
        </>
      );

    const ownLast = rowKeys.findLast((_, at) => {
      const message = entries[at]?.row.message;

      return (
        message?.role === MESSAGE_ROLE.USER &&
        messageSender(message, readerId, members, former) === undefined
      );
    });

    return (
      <TranscriptAgent value={agentId}>
        <LiveDoors value={live}>
          <ConnectionNames needed={callsServer}>
            <Conversation
              list={log}
              onNearTop={loadingOlder ? undefined : onOlder}
              older={onOlder !== undefined}
              overEnd={overEnd}
            >
              {olderFailed && onOlder !== undefined ? <OlderReadFailed onRetry={onOlder} /> : null}
              <ConversationContent streams>
                <ConversationRows
                  keys={rowKeys}
                  estimate={ROW_ESTIMATE_PX}
                  gap={0}
                  contain={rowContainOf}
                  rowClassName={rowClassOf}
                  handle={rowsHandle}
                  ownLast={ownLast}
                >
                  {(at) => {
                    const entry = entries[at];

                    if (entry === undefined) return null;
                    const { row, index, piece } = entry;
                    const { message } = row;
                    const tails = piece === undefined || piece.last;
                    const heads = piece === undefined || piece.first;

                    const sender =
                      message === task
                        ? briefSender
                        : messageSender(message, readerId, members, former);

                    const opened = message === first ? opening : undefined;
                    const folded = opened !== undefined && message !== description;

                    return (
                      <>
                        {heads ? (
                          <TranscriptGapOver gap={gapsOver.get(message.id)} onGap={onGap} />
                        ) : null}
                        {heads ? (
                          <CallStarts spans={calls.opens.get(message.id)} callerOf={callerOf} />
                        ) : null}
                        {folded ? null : (
                          <SteadyAgentMessage
                            message={opened === undefined ? message : opened.brief}
                            description={message === description}
                            taskId={message === description ? taskId : undefined}
                            lead={lead}
                            moving={message.id === writing}
                            delegation={delegation}
                            todos={todos}
                            briefTitle={briefTitle}
                            origin={message === description ? drawnOrigin : undefined}
                            sender={sender}
                            senderFor={message === task ? briefFor : undefined}
                            wakeupDelay={
                              isWakeupLine(message)
                                ? wakeupDelayOf(placed[index - 1]?.message)
                                : undefined
                            }
                            arrived={arrivals.get(message.id) ?? NO_ARRIVED}
                            delegated={delegated.has(message.id)}
                            piece={piece}
                          />
                        )}
                        {!tails ? null : opened !== undefined && replay !== undefined ? (
                          <>
                            <ReplayCard
                              replay={opened.replay}
                              brief={folded ? { message: opened.brief, sender } : undefined}
                              sentAt={message.sentAt}
                              place={replay}
                              taskId={taskId}
                            />
                            {opened.note === undefined ? null : (
                              <SteadyAgentMessage
                                message={opened.note}
                                description={false}
                                lead={lead}
                                moving={false}
                                delegation={delegation}
                                sender={briefSender}
                                senderFor={briefFor}
                              />
                            )}
                          </>
                        ) : null}
                        {earlierOmitted && message === description ? (
                          <TranscriptNote>Earlier steps are not shown.</TranscriptNote>
                        ) : null}
                        {tails ? (
                          <CallEnds spans={calls.closes.get(message.id)} callerOf={callerOf} />
                        ) : null}
                        {at === entries.length - 1 ? (
                          <>
                            <CallStarts spans={calls.opening} callerOf={callerOf} />
                            {trailing}
                          </>
                        ) : null}
                      </>
                    );
                  }}
                </ConversationRows>
              </ConversationContent>
              <AgentRail lines={railLines} list={log} rows={rowsHandle} bringIn={railBringIn} />
              <ConversationScrollButton />
            </Conversation>
          </ConnectionNames>
        </LiveDoors>
      </TranscriptAgent>
    );
  }

  if (failed) {
    return (
      <TranscriptReadFailed failedWith={failedWith} agentId={agentId} onRetry={onRetry} centered />
    );
  }

  if (reading && ended === undefined) return null;

  if (ended === undefined && boot === undefined) {
    const blank = brief === AGENT_BRIEF.BLANK && origin === undefined;

    const leadLine = blank
      ? blankAgentLine(
          standingCalls.length > 0,
          ownCall?.agentId === agentId ? ownCall?.stage : undefined,
        )
      : lead.startingLine;

    return (
      <ConversationLead>
        {starting ?? <WorkingLine startedAt={undefined} words={leadLine} waiting={blank} />}
      </ConversationLead>
    );
  }

  return (
    <ConversationEmptyState>
      {
        <>
          {ended === undefined ? (
            boot
          ) : signInCard !== undefined ? (
            signInCard
          ) : (
            <AgentEndRow
              ended={ended}
              endReason={endReason}
              keyProvider={keyProvider}
              onOpenApiKeys={onOpenApiKeys}
              about={failureAbout ?? { agentId, taskId }}
              press={endPress}
              centered
            />
          )}
        </>
      }
    </ConversationEmptyState>
  );
}

function AgentTabView({
  agent,
  box,
  transcript,
  composer,
  approvals,
  published,
  threads,
  doors,
  startedAt,
  counts,
  delegationStarts,
  onStop,
  onRetry,
  onUnarchive,
  onOpenSubagent,
  onOpenTarget,
  cards,
  openGitHub,
  onOpenApiKeys,
  keywords,
  calls,
  skills,
  starter,
  readerId,
  run,
  replay,
  endPress,
  closedRemedy,
  continuedNote,
  continued = false,
  continuable = false,
  bringIn,
  readOnly = false,
}: {
  agent: AgentSummary;
  bringIn?: RefObject<MessageBringer | undefined> | undefined;
  replay?: ReplayPlace | undefined;
  run?: AgentOrigin | undefined;
  box: AgentBox;
  transcript: AgentTranscriptControl;
  composer: HeldComposer;
  approvals: AgentApprovalsControl;
  published: AgentPullRequestAnswer | undefined;
  threads?: AgentThreads | undefined;
  doors: PublishedDoors;
  startedAt: number | undefined;
  counts: boolean;
  delegationStarts: ReadonlyMap<string, number> | undefined;
  onStop: () => Promise<boolean>;
  onRetry: () => Promise<boolean>;
  onUnarchive?: (() => Promise<boolean>) | undefined;
  onOpenSubagent?: DelegationDoors["onOpen"];
  onOpenTarget?: DelegationDoors["onOpenTarget"];
  cards?: TranscriptCards | undefined;
  openGitHub: (url: string) => void;
  onOpenApiKeys?: ((provider: ModelProvider | undefined) => void) | undefined;
  keywords?: readonly string[] | undefined;
  calls: CallableAgents;
  skills?: SkillSource | undefined;
  starter?: string | undefined;
  readerId?: string | undefined;
  endPress?: ReactNode;
  closedRemedy?: ReactNode;
  continuedNote?: ReactNode;
  continued?: boolean;
  continuable?: boolean;
  readOnly?: boolean;
}): React.JSX.Element {
  const { models, servers, mode } = box;
  const { cut } = composer;

  const kept = useMemo(
    () =>
      cut === undefined
        ? transcript.messages
        : transcript.messages.filter((message) => !cut.has(message.id)),
    [transcript.messages, cut],
  );

  const goalReach = goalReachOf(agent.runtime);
  const starterId = agent.startedBy?.userId;

  const controls = useMemo(
    () => goalControlLines(kept, goalReach, starterId),
    [kept, goalReach, starterId],
  );

  const lines = useMemo(
    () =>
      agentLines(
        kept.filter((message) => !controls.has(message.id)),
        composer.sent.filter(
          (line) =>
            line.state !== SENT_LINE_STATE.PENDING || !goalControlWords(line.text, goalReach),
        ),
      ),
    [kept, composer.sent, goalReach, controls],
  );

  const conditions = useMemo(() => goalConditions(kept), [kept]);

  const pendingWords = useMemo(
    () =>
      composer.sent
        .filter((line) => line.state === SENT_LINE_STATE.PENDING)
        .map((line) => line.text),
    [composer.sent],
  );

  const dockLines = useMemo(
    () =>
      agentLines(
        kept,
        composer.sent.filter((line) => line.state === SENT_LINE_STATE.PENDING),
      ),
    [kept, composer.sent],
  );

  const queue = useAgentQueue(agent.id, transcript.queue);
  const pictures = useAgentPictureDoor(agent.id);

  const computerApps = useKept(
    useMemo(() => computerAppsOf(lines), [lines]),
    sameComputerApps,
  );

  const queueDoors = useSteadyDoors(queue, STEADY_DOORS.OWN_FUNCTIONS);
  const publishedDoors = useSteadyDoors(doors, STEADY_DOORS.OWN_FUNCTIONS);

  const queueEditing = useSteadyDoors(
    useQueueEditing(composer, queue, pictures),
    STEADY_DOORS.OWN_FUNCTIONS,
  );

  const boxOpen =
    !readOnly &&
    boxTakesWords({
      archived: onUnarchive !== undefined,
      continued: continuedNote !== undefined,
      closed: composer.closed,
    });

  const rewinds = boxOpen && transcript.calls.length === 0;

  const pausesGoal = boxOpen && goalReach === GOAL_REACH.PAUSES;
  const onEdit = useSteady(rewinds ? composer.edit : undefined);
  const onCancelEdit = useSteady(composer.dropEdit);
  const onSendEdit = useSteady(rewinds ? composer.sendEdit : undefined);
  const onRevert = useSteady(rewinds ? composer.revert : undefined);
  const pending = composer.sent.length > 0;

  const going = useKept(composer.going, sameSet);

  const points = useKept(
    useMemo(() => rewindPoints(kept, pending, readerId, going), [kept, pending, readerId, going]),
    (a, b) =>
      sameSet(a.editable, b.editable) &&
      sameEntries(a.revertsAt, b.revertsAt) &&
      sameSet(a.followed, b.followed) &&
      sameEntries(a.revertTakes, b.revertTakes) &&
      sameEntries(a.editTakes, b.editTakes),
  );

  const editorNow = { agentId: agent.id, keywords, skills };
  const editorProps = useRef(editorNow);
  const [appsRoom, setAppsRoom] = useState(0);
  const [modelAsked, setModelAsked] = useState(0);
  editorProps.current = editorNow;
  const editor = useCallback(() => editorProps.current, []);

  const rewind = useMemo(
    () =>
      onEdit === undefined ||
      onCancelEdit === undefined ||
      onSendEdit === undefined ||
      onRevert === undefined
        ? undefined
        : {
            editing: composer.editing,
            onEdit,
            onCancelEdit,
            onSendEdit,
            onRevert,
            editor,
            ...points,
          },
    [composer.editing, onEdit, onCancelEdit, onSendEdit, onRevert, points, editor],
  );

  const standing = tabTurnOf(agent, composer);

  const unread = transcript.pageStatus === undefined && !transcript.failed;
  const bootStanding = { ...agent, boot: transcript.boot?.phase, read: !unread };
  const firstBoot = firstBootUnread(bootStanding);
  const booting = agentBooting(bootStanding);

  const head = transcript.queue?.messages[0];

  const firstHeld: FirstHeld | undefined =
    head === undefined
      ? undefined
      : queueEditing.editing === head.id
        ? { byReader: true }
        : head.editing === true
          ? { byReader: false }
          : undefined;

  const bootLine: BootLine | undefined = firstBoot
    ? { kind: BOOT_LINE.STARTING, since: agent.createdAt, step: transcript.boot?.step }
    : bootLineOf(transcript.boot, firstHeld);

  const bootDrawn =
    bootLine === undefined ? undefined : (
      <AgentBootLine
        line={bootLine}
        machine={agent.machine ?? AGENT_MACHINE.VERCEL}
        host={agent.mac}
        retry={agent.id}
      />
    );

  const bootFailed = bootLine?.kind === BOOT_LINE.FAILED;

  const signIn: GitHubSignInDoors | undefined = boxOpen
    ? {
        host: agent.mac,
        repository: published?.repository ?? undefined,
        onRetry,
        copy: copyThroughShell,
      }
    : undefined;

  const name = agentName(agent, models);
  const keyProvider = providerOf(agent.model);
  const noticeHarness = noticeHarnessOf(agent.runtime, agent.model);
  const tab = useRef<HTMLElement>(null);
  useReplySaid({
    messages: transcript.messages,
    status: transcript.pageStatus,
    statusKept: transcript.statusKept,
    name,
    tab,
  });

  const steering = useKept(
    new Set(composer.sent.filter((line) => line.steers).map((line) => line.id)),
    sameSet,
  );

  const marks = useSentLineMarks(composer, onUnarchive !== undefined);

  const starterActor = usePerson(agent.startedBy);
  const startingAgent = useStartingAgent(agent.startedByAgentId, models ?? [])?.actor;
  const forWhom = useBriefFor(agent, startingAgent !== undefined);
  const briefSender = startingAgent ?? (starter === undefined ? undefined : starterActor);
  const wholeParts = useWholePartDoor(agent.id);
  const { members, former } = useMemberDirectory();
  const { door: replyDoor, reply: replyThroughBox } = useBoxReplyDoor();

  const replies =
    !readOnly && continuedNote === undefined && composer.closed === undefined && !composer.sending;

  const macOwner = useKept(macOwnerOf(agent.startedBy, members, readerId, former), sameFields);
  const callRoute = useCallRoute(agent.id);
  const disabledServers = servers?.disabled ?? NONE_DISABLED;

  const mentioned = useMemo(
    () => ({ disabled: disabledServers, steering }),
    [disabledServers, steering],
  );

  const openSubagent = useSteady(onOpenSubagent);
  const openTarget = useSteady(onOpenTarget);
  const steadyGitHub = useSteady(openGitHub) ?? openGitHub;
  const briefed = replay === undefined ? agent : briefAgent(agent, replay.agents);
  const { automationId, automationName, brief } = briefed;
  const briefTask = cards?.task;
  const tasked = briefTask !== undefined;
  const originStarter = useKept(briefSender, sameFields);
  const originFor = useKept(forWhom, sameFields);

  const origin = useMemo(
    () =>
      agentOrigin({
        agent: briefed,
        run,
        task: briefTask,
        onOpenTask: openTarget === undefined ? undefined : () => openTarget(TASK_TARGET),
        starter: originStarter,
        forWhom: originFor,
        openGitHub: steadyGitHub,
      }),
    [
      automationId,
      automationName,
      brief,
      run,
      tasked,
      openTarget,
      originStarter,
      originFor,
      steadyGitHub,
    ],
  );

  const automationLines = useMemo(
    () =>
      lines.some(
        (line) =>
          line.sentBy?.kind === AGENT_SENDER.AUTOMATION && line.sentBy.automationId !== undefined,
      ),
    [lines],
  );

  const { usage, payer, payerSubscriptionId, context } = transcript;

  const dockTranscript = useMemo(
    () => ({ usage, payer, payerSubscriptionId, context }),
    [usage, payer, payerSubscriptionId, context],
  );

  const mayGoNow = queuedMayGoNow(bootStanding);

  const dockQueue = useMemo(
    () => ({ working: standing.working, editing: queueEditing, mayGoNow }),
    [standing.working, queueEditing, mayGoNow],
  );

  const todosDocked = useShared(
    useMemo(
      () => dockedTodos(newestTodos(lines, taskTodos(lines)), standing.working),
      [lines, standing.working],
    ),
  );

  const goalRead = useShared(
    useMemo(
      () =>
        goalReach === GOAL_REACH.NONE ? undefined : readGoal(kept, transcript.hasOlder, goalReach),
      [kept, transcript.hasOlder, goalReach],
    ),
  );

  const ownWords = useMemo(
    () => (agent.taskId === null ? undefined : newestOwnWords(kept, pendingWords, readerId)),
    [agent.taskId, kept, pendingWords, readerId],
  );

  const appsDocked = useAppsDocked(dockLines, standing.working);

  const clearGoal = useSteady(boxOpen ? () => composer.sendWords(GOAL_LINE.CLEAR) : undefined);
  const pauseGoal = useSteady(pausesGoal ? () => composer.sendWords(GOAL_LINE.PAUSE) : undefined);
  const resumeGoal = useSteady(pausesGoal ? () => composer.sendWords(GOAL_LINE.RESUME) : undefined);

  const steerQueued = useSteady(
    mayGoNow
      ? (message: QueuedMessage) =>
          queue.change({ change: QUEUE_CHANGE.STEER, messageId: message.id })
      : undefined,
  );

  const resumeQueue = useSteadyDoor(() => queue.change({ change: QUEUE_CHANGE.RESUME }));

  const dockPlace = useMemo(
    () => ({ owner: macOwner, route: callRoute, pictures, computerApps }),
    [macOwner, callRoute, pictures, computerApps],
  );

  const stop = useSteadyDoor(onStop);
  const phone = usePhoneRoom();
  const docked = useDockedPullRequests(published, agent.id, agent.taskId);
  const showApproval = useRef<(() => void) | undefined>(undefined);

  const queueDock = readOnly ? null : (
    <AgentQueueDock
      messages={queue.messages}
      paused={queue.paused}
      editing={queueEditing.editing}
      onMove={queueDoors.move}
      onSteer={steerQueued}
      onEdit={queueEditing.edit}
      onCancelEdit={queueEditing.cancelRow}
      onDelete={queueDoors.remove}
      onResume={resumeQueue}
    />
  );

  return (
    <AgentTabFrame ref={tab} label={name} drops>
      <CallPlaceProvider owner={macOwner} route={callRoute}>
        <AgentPicturesProvider value={pictures}>
          <ComputerAppsProvider value={computerApps}>
            <WholePartsProvider value={wholeParts}>
              <MentionedServers value={mentioned}>
                <UndeliveredLines value={marks}>
                  <RewindProvider value={rewind}>
                    <ReplyDoorProvider value={replies ? replyThroughBox : undefined}>
                      <AutomationsWanted wanted={automationLines}>
                        <ApprovalsProvider asks={approvals.asks}>
                          <GoalConditions value={conditions}>
                            <MessageReactionsOn value={transcript.reactions}>
                              <AgentTranscriptView
                                messages={lines}
                                standingCalls={transcript.calls}
                                persistent={agent.effort === PERSISTENT_EFFORT.EFFORT}
                                brief={agent.brief}
                                briefSender={briefSender}
                                briefFor={forWhom}
                                origin={origin}
                                readerId={readerId}
                                agentId={agent.id}
                                taskId={agent.taskId ?? undefined}
                                replay={replay}
                                delegation={{
                                  models,
                                  own: { model: agent.model, effort: agent.effort },
                                  starts:
                                    delegationStarts &&
                                    workerStarts(delegationStarts, transcript.subagents),
                                  onOpen: openSubagent,
                                  onOpenTarget: openTarget,
                                  cards,
                                  standings: transcript.subagents,
                                }}
                                reading={transcript.reading && !firstBoot}
                                failed={transcript.failed}
                                failedWith={transcript.failedWith}
                                working={standing.drawsLine && !booting}
                                boot={bootFailed ? bootDrawn : undefined}
                                starting={bootFailed ? undefined : bootDrawn}
                                phase={standing.phase}
                                turnId={standing.turnId ?? agent.turnId}
                                startedAt={
                                  !counts
                                    ? undefined
                                    : composer.rewinding
                                      ? composer.rewoundAt
                                      : (agentWorkingSince(lines) ?? startedAt)
                                }
                                ended={
                                  transcript.pages === 0 || standing.working || booting
                                    ? undefined
                                    : continuedEndLine(
                                        endLineParts(
                                          standing.status,
                                          standing.failure,
                                          starter,
                                          continuable,
                                          transcript.hostLost,
                                          transcript.launchStopped === undefined
                                            ? undefined
                                            : {
                                                step: transcript.launchStopped,
                                                runtime: agent.runtime,
                                                unstarted: transcript.launchUnstarted,
                                              },
                                          transcript.hostAsleep,
                                          agent.runtime,
                                        ),
                                        continued,
                                      )
                                }
                                endReason={endLineReason(standing.failure, starter)}
                                keyProvider={keyProvider}
                                noticeHarness={noticeHarness}
                                onOpenApiKeys={
                                  onOpenApiKeys === undefined
                                    ? undefined
                                    : () => onOpenApiKeys(keyProvider)
                                }
                                endPress={endPress}
                                signIn={signIn}
                                onRetry={transcript.onRetry}
                                onOlder={transcript.hasOlder ? transcript.loadOlder : undefined}
                                loadingOlder={transcript.loadingOlder}
                                olderFailed={transcript.olderFailed}
                                gaps={transcript.gaps}
                                onGap={transcript.readGap}
                                fromStart={transcript.pages > 0 && !transcript.hasOlder}
                                overEnd={appsRoom}
                                bringIn={bringIn}
                                showApproval={showApproval}
                                approvals={mode === undefined || readOnly ? undefined : approvals}
                              />
                            </MessageReactionsOn>
                          </GoalConditions>
                        </ApprovalsProvider>
                      </AutomationsWanted>
                    </ReplyDoorProvider>
                  </RewindProvider>
                </UndeliveredLines>
              </MentionedServers>
            </WholePartsProvider>
          </ComputerAppsProvider>
        </AgentPicturesProvider>
      </CallPlaceProvider>
      <AgentTabFoot>
        <TodosDock docked={todosDocked} />
        {phone ? null : (
          <>
            <PublishedDock published={published} docked={docked} doors={publishedDoors} />
            <ThreadsDock threads={threads} />
          </>
        )}
        {agent.taskId === null ? null : (
          <FollowOfferDock taskId={agent.taskId} words={ownWords} readerId={readerId} />
        )}
        {goalRead === undefined ? null : (
          <GoalDock
            read={goalRead}
            going={pendingWords}
            working={standing.working}
            reach={goalReach}
            onClear={clearGoal}
            onPause={pauseGoal}
            onResume={resumeGoal}
          />
        )}
        <AgentPicturesProvider value={pictures}>
          <CallPlaceProvider owner={macOwner} route={callRoute}>
            <ComputerDock agentId={agent.id} inUse={appsDocked} onRoom={setAppsRoom} />
          </CallPlaceProvider>
          {phone ? (
            <PhoneDock
              approvals={
                readOnly
                  ? undefined
                  : { waiting: approvals.waiting, onShow: () => showApproval.current?.() }
              }
              threads={threads}
              pullRequests={{ docked, doors: publishedDoors }}
              queue={
                readOnly
                  ? undefined
                  : {
                      count: queue.messages.length,
                      editing:
                        queueEditing.editing !== undefined ||
                        queue.messages.some((message) => message.editing === true),
                      rows: queueDock,
                    }
              }
            />
          ) : (
            queueDock
          )}
        </AgentPicturesProvider>
        {standing.heldForDevice ? (
          <DeviceHoldDock mac={agent.mac} onCancel={readOnly ? undefined : stop} />
        ) : null}
        {standing.usageHold === undefined ? null : (
          <UsageHoldDock
            hold={standing.usageHold}
            harness={usagePayingHarness(transcript.payer, agent)}
            subscriptionId={transcript.payerSubscriptionId}
            own={starter === undefined}
            onSwitchModel={
              boxOpen && box.model !== undefined ? () => setModelAsked((was) => was + 1) : undefined
            }
            onOpenPlans={readOnly ? undefined : onOpenApiKeys}
          />
        )}
        {readOnly ? null : (
          <AgentComposerDock
            agent={agent}
            box={box}
            composer={composer}
            transcript={dockTranscript}
            approvalsWaiting={approvals.waiting}
            onStop={stop}
            onUnarchive={onUnarchive}
            continuedNote={continuedNote}
            keywords={keywords}
            skills={skills}
            replyDoor={replyDoor}
            closedRemedy={closedRemedy}
            queue={dockQueue}
            place={dockPlace}
            modelAsked={modelAsked}
            calls={calls}
            takesDrops
          />
        )}
      </AgentTabFoot>
      {replies ? <ReplyToSelection scope={tab} onReply={replyThroughBox} /> : null}
    </AgentTabFrame>
  );
}

interface AgentTabDoors {
  threads?: AgentThreads | undefined;
  control: AgentsControl;
  shown: boolean;
  onOpenSubagent: (callId: string, task: string, status: AgentStatus) => void;
  onOpenTarget?: DelegationDoors["onOpenTarget"];
  cards?: TranscriptCards | undefined;
  onOpenPullRequest?: ((pullRequest: NumberedAddress) => void) | undefined;
  onHeld: (agentId: string, held: HeldTranscript) => void;
  readOnly?: boolean | undefined;
}

type AgentTabProps = AgentTabDoors &
  (
    | { agent: AgentSummary; agentId?: undefined }
    | { agent: AgentSummary | undefined; agentId: string }
  );

export function AgentTab(props: AgentTabProps): React.JSX.Element {
  return (
    <PlaceholderScope surfaces={TRANSCRIPT_SURFACES}>
      <AgentTabScoped {...props} />
    </PlaceholderScope>
  );
}

function AgentTabScoped(props: AgentTabProps): React.JSX.Element {
  const { agent, control, shown, onHeld, agentId: _agentId, ...rest } = props;
  const agentId = props.agentId === undefined ? props.agent.id : props.agentId;

  const transcript = useAgentTranscript({
    transcript: useMemo(() => ({ kind: TRANSCRIPT_KIND.AGENT, agentId }), [agentId]),
    shown,
    timesOpen: SURFACE_KIND.TRANSCRIPT,
  });

  const { messages, pageStatus, runStartedAt, subagentTitles } = transcript;
  useEffect(() => {
    if (pageStatus === undefined || messages.length === 0) return;
    const status = pageStatus;
    onHeld(agentId, { messages, status, runStartedAt, title: undefined, subagentTitles });
  }, [onHeld, agentId, messages, pageStatus, runStartedAt, subagentTitles]);

  if (agent === undefined) return <AgentTabFrame>{null}</AgentTabFrame>;

  return (
    <AgentTabBody {...rest} agent={agent} control={control} shown={shown} transcript={transcript} />
  );
}

function AgentTabBody({
  agent,
  control,
  shown,
  transcript,
  onOpenSubagent,
  onOpenPullRequest,
  onOpenTarget,
  cards,
  threads,
  readOnly = false,
}: Omit<AgentTabDoors, "onHeld"> & {
  agent: AgentSummary;
  transcript: AgentTranscriptControl;
}): React.JSX.Element {
  const drawsShown = useShownWhileKept(shown);
  const { messages } = transcript;

  const run = useQuery(
    agentOriginQuery(agent.automationName === undefined ? undefined : agent.id),
  ).data;

  const starter = teammateStarter(agent.startedBy, control.me);
  const approvals = useAgentApprovals({ agent, write: control.onAnswerApproval });
  const calls = useCallableAgents(control);
  const send = useApprovingSend(control.onMessage, approvals);

  const composer = useAgentComposer({
    agentId: agent.id,
    taskId: agent.taskId,
    messages: transcript.messages,
    sending: transcript.sending,
    running: turnUnderWay(agent),
    send,
    unsend: control.onUnsend,
    rewind: control.onRewind,
    payer: planPayerOf(agent.runtime),
    runtime: agent.runtime,
    starter,
    shown,
    onOpen:
      onOpenTarget === undefined
        ? undefined
        : () => onOpenTarget({ kind: TOOL_TARGET.AGENT, agent: agent.id }),
  });

  const runtime = agent.runtime;

  const goalRunning = useMemo(
    () =>
      transcript.pages === 0
        ? undefined
        : goalRuns(transcript.messages, transcript.hasOlder, runtime),
    [transcript.pages, transcript.messages, transcript.hasOlder, runtime],
  );

  const box = useAgentBox({
    agentId: agent.id,
    agent,
    agents: control,
    goalRuns: goalRunning,
    reach: transcript.switchReach,
  });

  const { published } = useAgentPullRequest({
    agentId: agent.id,
    shown,
    known: control.pullRequests.get(agent.id),
  });

  useForwardToast(agent);
  const copyWithToast = useCopyToast();
  const openGitHub = (url: string) => appPlatform().openGitHub(url);
  const toast = useToast();
  const bringIn = useRef<MessageBringer | undefined>(undefined);
  const transcriptLineAsked = asksTranscriptLine(useMessageAsked(agent.id), messages);
  useMessageReveal({
    agentId: agent.id,
    shown: shown && (!readOnly || transcriptLineAsked),
    caughtUp: transcript.caughtUp,
    whole: !transcript.hasOlder,
    olderFailed: transcript.olderFailed,
    loadOlder: transcript.loadOlder,
    pages: transcript.pages,
    settled: !agentAtWork(agent.status),
    rowOf: (messageId) => transcriptLineOf(messages, messageId)?.id,
    drawn: (messageId) => messages.some((message) => message.id === messageId),
    bringIn: (messageId, then) => bringIn.current?.(messageId, then) === true,
    gone: () =>
      toast({
        words: MESSAGE_GONE,
        tone: STATUS_TONE.DANGER,
        failure: {
          surface: FAILURE_SURFACE.MESSAGE_REVEAL,
          cause: FAILURE_CONDITION.GONE,
          about: { agentId: agent.id },
          refused: true,
        },
      }),
  });

  const { unarchive, endPress, continuedNote, closedRemedy, continued, continuable } =
    useAgentEndDoors({
      agent,
      control,
      composer,
      starter,
      onOpenTarget,
      shown,
    });

  const readIds = useKept(
    messages.map((message) => message.id),
    sameIds,
  );

  const messagePlace = useMemo(
    () =>
      agentMessagePlace(
        agent.id,
        readIds.map((id) => ({ id })),
      ),
    [agent.id, readIds],
  );

  return (
    <MessagePlaceProvider value={messagePlace}>
      <AgentTabView
        agent={agent}
        bringIn={bringIn}
        box={box}
        transcript={transcript}
        composer={composer}
        approvals={approvals}
        published={published}
        threads={threads}
        doors={{
          openGitHub,
          copy: copyWithToast,
          openPullRequest: onOpenPullRequest,
        }}
        startedAt={agent.runStartedAt}
        counts={drawsShown}
        delegationStarts={drawsShown ? transcript.delegations : undefined}
        onStop={() => control.onStop(agent.id)}
        onRetry={() => control.onRetry(agent.id, RETRY_LINE)}
        onUnarchive={unarchive}
        onOpenSubagent={onOpenSubagent}
        onOpenTarget={onOpenTarget}
        cards={cards}
        openGitHub={openGitHub}
        onOpenApiKeys={control.onOpenApiKeys}
        keywords={control.keywords}
        calls={calls}
        skills={control.readSkills}
        starter={starter}
        readerId={control.me}
        run={run ?? undefined}
        replay={replayPlace({
          agent,
          control,
          tile: cards?.agent,
          target: cards?.target,
          onOpenTarget,
          openGitHub,
          shown,
          message: (message) => <SourceMessage message={message} readerId={control.me} />,
        })}
        endPress={endPress}
        continued={continued}
        continuable={continuable}
        continuedNote={continuedNote}
        closedRemedy={closedRemedy}
        readOnly={readOnly}
      />
    </MessagePlaceProvider>
  );
}

export function AgentSubagentTab({
  agentId,
  callId,
  task,
  status,
  control,
  shown,
  onStatus,
  onHeld,
  sender,
  onOpenTarget,
  cards,
}: {
  agentId: string;
  callId: string;
  task: string;
  onOpenTarget?: DelegationDoors["onOpenTarget"];
  cards?: TranscriptCards | undefined;
  sender?: ReactNode;
  status: AgentStatus;
  control: AgentsControl;
  shown: boolean;
  onStatus: (status: AgentStatus) => void;
  onHeld: (callId: string, held: HeldTranscript) => void;
}): React.JSX.Element {
  const transcript = useAgentTranscript({
    transcript: useMemo(
      () => ({ kind: TRANSCRIPT_KIND.AGENT, agentId, callId }),
      [agentId, callId],
    ),
    shown,
    onStatus: (_agentId, next) => onStatus(next.status),
  });

  const { messages, pageStatus, runStartedAt, pageTitle } = transcript;

  const owner =
    control.agents?.find((each) => each.id === agentId) ??
    control.archived?.find((each) => each.id === agentId);

  const pictures = useAgentPictureDoor(agentId, callId);
  const wholeParts = useWholePartDoor(agentId, callId);
  const { members, former } = useMemberDirectory();
  const macOwner = useKept(macOwnerOf(owner?.startedBy, members, control.me, former), sameFields);
  const callRoute = useCallRoute(agentId);
  const lines = useMemo(() => workerLines(task, transcript.messages), [task, transcript.messages]);

  const computerApps = useKept(
    useMemo(() => computerAppsOf(lines), [lines]),
    sameComputerApps,
  );

  const models = control.models;
  const openTarget = useSteady(onOpenTarget);

  const delegation = useMemo(
    () => ({ models, onOpenTarget: openTarget, cards }),
    [models, openTarget, cards],
  );

  const origin = useMemo(() => (sender === undefined ? undefined : { sender }), [sender]);
  useEffect(() => {
    if (pageStatus === undefined || messages.length === 0) return;
    const held = { messages, status: pageStatus, runStartedAt, title: pageTitle };
    onHeld(callId, { ...held, subagentTitles: new Map() });
  }, [onHeld, callId, messages, pageStatus, runStartedAt, pageTitle]);
  const name = cardTitle(task, usePlainLinkNames());
  const tab = useRef<HTMLElement>(null);
  useReplySaid({ messages, status: pageStatus, statusKept: transcript.statusKept, name, tab });

  return (
    <AgentTabFrame ref={tab} label={name}>
      <CallPlaceProvider owner={macOwner} route={callRoute}>
        <AgentPicturesProvider value={pictures}>
          <ComputerAppsProvider value={computerApps}>
            <WholePartsProvider value={wholeParts}>
              <AgentTranscriptView
                messages={lines}
                lead={WORKER_LEAD}
                origin={origin}
                delegation={delegation}
                reading={transcript.reading}
                failed={transcript.failed}
                failedWith={transcript.failedWith}
                working={agentAtWork(status)}
                phase={workerWorkingPhase(status)}
                startedAt={shown ? transcript.runStartedAt : undefined}
                ended={
                  transcript.pages === 0
                    ? undefined
                    : endLineParts(
                        status,
                        transcript.failure,
                        undefined,
                        false,
                        undefined,
                        undefined,
                        undefined,
                        owner?.runtime,
                      )
                }
                failureAbout={{ agentId, taskId: owner?.taskId ?? undefined, callId }}
                onRetry={transcript.onRetry}
                onOlder={transcript.hasOlder ? transcript.loadOlder : undefined}
                loadingOlder={transcript.loadingOlder}
                olderFailed={transcript.olderFailed}
                gaps={transcript.gaps}
                onGap={transcript.readGap}
                fromStart
              />
            </WholePartsProvider>
          </ComputerAppsProvider>
        </AgentPicturesProvider>
      </CallPlaceProvider>
    </AgentTabFrame>
  );
}

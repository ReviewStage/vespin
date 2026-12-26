import { computerAppsOf, messageWords } from "@repo/features/agent-parts";
import { REPLAY_STEP_KIND, type Replay, type ReplayStep } from "@repo/features/agent-replay";
import { TRANSCRIPT_KIND } from "@repo/features/agent-view";
import {
  AGENT_SENDER,
  type AgentPullRequest,
  type AgentSummary,
  type AgentTodos,
  type AgentTranscriptMessage,
} from "@repo/features/agent-wire";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import { messageFileChips } from "@repo/features/message-files";
import {
  briefOrigin,
  type CarriedTranscript,
  carriedTranscript,
  earlierMessagesLine,
  earlierStepsLine,
  leftOutLine,
  REPLAY_PAGE,
  type ReplayPage,
  replayCallsServer,
  replayCount,
  replayPage,
  replayTaskTodos,
  replayVerb,
  replayWords,
  STEP_VIEW,
  type StepView,
  stepView,
  summaryLine,
} from "@repo/features/replay-card-model";
import { TIME_LOOK } from "@repo/features/time-look";
import { TOOL_TARGET, type ToolCallView, type ToolTarget } from "@repo/features/tool-call-model";
import { CALL_KIND } from "@repo/features/turn-rows";
import type { AppTranscriptGap } from "@repo/host/app-state";
import {
  BUTTON_VARIANT,
  Button,
  DISCLOSURE_BODY,
  Disclosure,
  DisclosureBody,
  DisclosureSummary,
  GlyphSlot,
  Inline,
  MESSAGE_LINE_ALIGN,
  MessageHead,
  MessageLine,
  OneLine,
  TEXT_ELEMENT,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
} from "@repo/ui";
import { ICON_SIZE } from "@repo/ui/icons";
import { pullRequestLabelOf, TAB_WORDS } from "@repo/ui/tab-strip-model";
import { MESSAGE_ROLE } from "@repo/wire";
import { useMutation, useQuery } from "@tanstack/react-query";
import { ChevronsUpIcon, SplitIcon, TextQuoteIcon } from "lucide-react";
import { Fragment, type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { ACTOR_KIND, ACTOR_STATE, type Actor, actorName } from "../actor-model.js";
import { ActorRef } from "../actor-ref.js";
import { Message, RECEIVED_MESSAGE_CLASS } from "../ai-elements/message.js";
import { PLAN_BODY_LAYOUT, Plan, PlanContent, PlanHeader, PlanIcon } from "../ai-elements/plan.js";
import { useFindOpen } from "../find-in-tab.js";
import { useShownWhileKept } from "../kept-pool.js";
import { pullRequestPublishedQuery } from "../live-reads.js";
import { useMemberDirectory } from "../member-directory.js";
import { Time } from "../time.js";
import { lineSender, providerOf } from "./agent-model.js";
import {
  AgentPicturesProvider,
  ComputerAppsProvider,
  useAgentPictureDoor,
} from "./agent-pictures.js";
import { CHAT_RUN, CHAT_SIDE, ChatBubble } from "./chat-bubble.js";
import { ConnectionNames, useNamedServer } from "./connection-names.js";
import { CopyMessageAction } from "./copy-message.js";
import { ForkProvider } from "./fork-action.js";
import { CHIP_OR_LINK_FRAME, ChipOrLink, ORIGIN_CHIP } from "./mention-chip.js";
import { RewindProvider } from "./rewind-action.js";
import { SentMessage } from "./skill-chip.js";
import { useMentionDoors } from "./task-mentions.js";
import { TranscriptAgent } from "./transcript-agent.js";
import { TranscriptTool, TranscriptWords } from "./transcript-blocks.js";
import { useAgentTranscript } from "./use-agent-transcript.js";
import type { AgentsControl } from "./use-agents.js";
import { useOpenPlace } from "./use-open-link.js";
import { useListedAgent } from "./use-workspace-agents.js";
import { useWholePartDoor, WholePartsProvider } from "./whole-parts.js";

export interface ReplayPlace {
  readonly agents: readonly AgentSummary[];
  readonly startedBy: AgentSummary["startedBy"];
  readonly readerId: string | undefined;
  readonly tile: (agentId: string) => Actor | undefined;
  readonly card: (agentId: string) => ReactNode;
  readonly onOpen: ((agentId: string) => void) | undefined;
  readonly pullRequests: ReadonlyMap<string, AgentPullRequest>;
  readonly readAgent: ((agentId: string) => Promise<AgentSummary | undefined>) | undefined;
  readonly openGitHub: (url: string) => void;
  readonly shown: boolean;
  readonly message: (message: AgentTranscriptMessage) => ReactNode;
}

const NO_AGENTS: readonly AgentSummary[] = [];

export function replayPlace(input: {
  agent: AgentSummary;
  control: Pick<AgentsControl, "agents" | "archived" | "pullRequests" | "readAgent" | "me">;
  tile: ((agentId: string) => Actor | undefined) | undefined;
  target: ((target: ToolTarget) => ReactNode) | undefined;
  onOpenTarget: ((target: ToolTarget) => void) | undefined;
  openGitHub: (url: string) => void;
  shown: boolean;
  message: (message: AgentTranscriptMessage) => ReactNode;
}): ReplayPlace {
  const { agent, control, tile, target, onOpenTarget, openGitHub, shown, message } = input;
  const agents = [...(control.agents ?? NO_AGENTS), ...(control.archived ?? NO_AGENTS)];

  return {
    agents,
    startedBy: agent.startedBy,
    readerId: control.me,
    tile: (agentId) => tile?.(agentId),
    card: (agentId) => target?.({ kind: TOOL_TARGET.AGENT, agent: agentId }),
    onOpen:
      onOpenTarget === undefined
        ? undefined
        : (agentId) => onOpenTarget({ kind: TOOL_TARGET.AGENT, agent: agentId }),
    pullRequests: control.pullRequests,
    readAgent: control.readAgent,
    openGitHub,
    shown,
    message,
  };
}

function unlistedActor(agentId: string, read: AgentSummary | undefined): Actor {
  return {
    kind: ACTOR_KIND.AGENT,
    agentId,
    name: read?.title ?? TAB_WORDS.AGENT,
    provider: read === undefined ? undefined : providerOf(read.model),
    state: ACTOR_STATE.REST,
  };
}

function useSource(agentId: string, place: ReplayPlace): AgentSummary | undefined {
  const inWindow = useListedAgent(agentId);
  const listed = place.agents.find((each) => each.id === agentId) ?? inWindow;
  const [read, setRead] = useState<AgentSummary | undefined>(undefined);
  const reader = place.readAgent;
  const unlisted = listed === undefined;
  useEffect(() => {
    if (!unlisted || reader === undefined) return;
    let current = true;
    void reader(agentId).then((answer) => {
      if (current) setRead(answer);
    });

    return () => {
      current = false;
    };
  }, [agentId, reader, unlisted]);

  return listed ?? (read?.id === agentId ? read : undefined);
}

function useLineSender(
  view: Extract<StepView, { kind: typeof STEP_VIEW.LINE }>,
  readerId: string | undefined,
): ReactNode {
  const { members, former } = useMemberDirectory();

  if (view.own) return undefined;

  const actor =
    view.sentBy === undefined ? undefined : lineSender(view.sentBy, readerId, members, former);

  if (actor !== undefined) return <ActorRef actor={actor} />;

  if (readerId !== undefined && view.sentBy?.userId === readerId) return undefined;

  return (
    <Text
      as={TEXT_ELEMENT.SPAN}
      variant={TEXT_VARIANT.INHERIT}
      truncate
      className="message-sender-words"
    >
      {view.sender}
    </Text>
  );
}

function LineStep({
  view,
  readerId,
}: {
  view: Extract<StepView, { kind: typeof STEP_VIEW.LINE }>;
  readerId: string | undefined;
}): React.JSX.Element {
  const sender = useLineSender(view, readerId);
  const received = sender !== undefined;

  return (
    <Message
      from={received ? MESSAGE_ROLE.ASSISTANT : MESSAGE_ROLE.USER}
      className={received ? RECEIVED_MESSAGE_CLASS : undefined}
      data-replay-step={REPLAY_STEP_KIND.LINE}
    >
      {received ? <MessageHead sender={sender} /> : null}
      <ChatBubble side={received ? CHAT_SIDE.RECEIVED : CHAT_SIDE.SENT} run={CHAT_RUN.ALONE}>
        <TranscriptWords text={view.words} />
      </ChatBubble>
      <MessageLine
        align={received ? MESSAGE_LINE_ALIGN.START : MESSAGE_LINE_ALIGN.END}
        time={view.at === undefined ? undefined : <Time at={view.at} look={TIME_LOOK.DAY} />}
        actions={<CopyMessageAction words={view.words} />}
      />
    </Message>
  );
}

function replayedCall(view: ToolCallView): ToolCallView {
  const unplaced = { machine: undefined, namedMachine: undefined, notRun: undefined };

  switch (view.kind) {
    case CALL_KIND.MACHINE_COMMAND:
      return { ...view, ...unplaced };
    case CALL_KIND.COMPUTER:
      return { ...view, ...unplaced, appIcon: undefined };
    default:
      return view;
  }
}

function CallStep({
  view,
  place,
}: {
  view: Extract<StepView, { kind: typeof STEP_VIEW.CALL }>;
  place: ReplayPlace;
}): React.JSX.Element {
  const call = replayedCall(useNamedServer(view.view));
  const agentId = view.agent?.id;
  const listed = agentId === undefined ? undefined : place.tile(agentId);
  const title = view.agent?.title;

  const agent =
    listed ??
    (title === undefined
      ? undefined
      : {
          kind: ACTOR_KIND.AGENT,
          agentId,
          name: title,
          provider: view.agent?.model === undefined ? undefined : providerOf(view.agent.model),
          state: ACTOR_STATE.REST,
        });

  return (
    <TranscriptTool
      data-replay-step={REPLAY_STEP_KIND.TOOL}
      state={view.state}
      view={call}
      agent={agent}
      agentCard={agentId === undefined ? undefined : place.card(agentId)}
      errorText={view.errorText}
    />
  );
}

function BriefStep({
  message,
  sender,
  at,
}: {
  message: AgentTranscriptMessage;
  sender: Actor | undefined;
  at: number | undefined;
}): React.JSX.Element {
  const words = messageWords(message);
  const received = sender !== undefined;

  return (
    <SentMessage files={messageFileChips(message)} words={words}>
      {(body) => (
        <Message
          from={received ? MESSAGE_ROLE.ASSISTANT : MESSAGE_ROLE.USER}
          className={received ? RECEIVED_MESSAGE_CLASS : undefined}
          data-replay-step={REPLAY_STEP_KIND.LINE}
        >
          {received ? <MessageHead sender={<ActorRef actor={sender} />} /> : null}
          {body.files}
          {words === "" ? null : (
            <ChatBubble side={received ? CHAT_SIDE.RECEIVED : CHAT_SIDE.SENT} run={CHAT_RUN.ALONE}>
              {body.words}
            </ChatBubble>
          )}
          <MessageLine
            align={received ? MESSAGE_LINE_ALIGN.START : MESSAGE_LINE_ALIGN.END}
            time={at === undefined ? undefined : <Time at={at} look={TIME_LOOK.DAY} />}
            actions={<CopyMessageAction words={words} copyable={words !== ""} />}
          />
        </Message>
      )}
    </SentMessage>
  );
}

function StepRow({
  step,
  todos,
  place,
}: {
  step: ReplayStep;
  todos: AgentTodos["todos"] | undefined;
  place: ReplayPlace;
}): React.JSX.Element {
  const view = stepView(step, todos);

  switch (view.kind) {
    case STEP_VIEW.LINE:
      return <LineStep view={view} readerId={place.readerId} />;
    case STEP_VIEW.SAID:
      return (
        <div data-replay-step={step.kind}>
          <TranscriptWords text={view.words} />
        </div>
      );
    case STEP_VIEW.CALL:
      return <CallStep view={view} place={place} />;
  }
}

function SummaryRow({ line, text }: { line: string; text: string }): React.JSX.Element {
  return (
    <Disclosure data-replay-summary="">
      <DisclosureSummary>
        <GlyphSlot size={ICON_SIZE.MEDIUM}>
          <TextQuoteIcon />
        </GlyphSlot>
        {line}
      </DisclosureSummary>
      <DisclosureBody inset={DISCLOSURE_BODY.FLUSH}>
        <TranscriptWords text={text} />
      </DisclosureBody>
    </Disclosure>
  );
}

function PagedRows({
  count,
  earlierLine,
  children,
}: {
  count: number;
  earlierLine: (page: ReplayPage) => string;
  children: (from: number) => ReactNode;
}): React.JSX.Element {
  const finding = useFindOpen();
  const [shown, setShown] = useState(REPLAY_PAGE);
  const list = useRef<HTMLDivElement>(null);
  const page = replayPage(count, finding ? count : shown);

  const drawMore = () => {
    if (page.next === page.from) list.current?.focus({ preventScroll: true });
    setShown(count - page.from + page.next);
  };

  return (
    <div
      ref={list}
      tabIndex={-1}
      className="replay-steps flex flex-col gap-block-gap outline-none"
      data-replay-steps=""
    >
      {page.from === 0 ? null : (
        <Inline>
          <Button
            variant={BUTTON_VARIANT.QUIET}
            icon={<ChevronsUpIcon aria-hidden="true" />}
            onClick={drawMore}
          >
            {earlierLine(page)}
          </Button>
        </Inline>
      )}
      {children(page.from)}
    </div>
  );
}

function ReplaySteps({
  steps,
  place,
}: {
  steps: readonly ReplayStep[];
  place: ReplayPlace;
}): React.JSX.Element {
  const callsServer = useMemo(() => replayCallsServer(steps), [steps]);
  const todos = useMemo(() => replayTaskTodos(steps), [steps]);

  return (
    <PagedRows count={steps.length} earlierLine={earlierStepsLine}>
      {(from) => (
        <ConnectionNames needed={callsServer}>
          {steps.slice(from).map((step, index) => (
            <StepRow key={from + index} step={step} todos={todos.get(from + index)} place={place} />
          ))}
        </ConnectionNames>
      )}
    </PagedRows>
  );
}

const CARRIED_READ = {
  READING: "reading",
  READ: "read",
  UNREAD: "unread",
} as const;

type CarriedRead =
  | { readonly kind: typeof CARRIED_READ.READING }
  | { readonly kind: typeof CARRIED_READ.UNREAD }
  | { readonly kind: typeof CARRIED_READ.READ; readonly transcript: CarriedTranscript };

const CARRIED_UNREAD_LINE = "Couldn't load the source agent's transcript.";

const NO_MESSAGES: readonly AgentTranscriptMessage[] = [];

function useCarried(replay: Replay, place: ReplayPlace): CarriedRead | undefined {
  const carried = replay.carried === true;
  const holds = carried && place.shown;
  const pageReads = useShownWhileKept(place.shown);
  const reads = carried && pageReads;
  const { agentId } = replay;

  const read = useAgentTranscript({
    transcript: useMemo(() => ({ kind: TRANSCRIPT_KIND.AGENT, agentId }), [agentId]),
    shown: holds,
    reads,
  });

  const { messages, pages, hasOlder, loadingOlder, olderFailed, loadOlder, failed } = read;
  const gap = read.gaps[0];
  const whole = pages > 0 && !hasOlder && gap === undefined;

  const gapRead = useMutation({
    mutationFn: (unread: AppTranscriptGap) =>
      read.readGap(unread).then((answer) => {
        if ("failure" in answer) throw new Error(String(answer.failure));

        return answer;
      }),
  });

  useEffect(() => {
    if (holds && hasOlder && !loadingOlder && !olderFailed) loadOlder();
  }, [holds, hasOlder, loadingOlder, olderFailed, loadOlder]);

  const { mutate: readGap, isPending: gapReading } = gapRead;
  const gapFailed = gapRead.isError && gapRead.variables?.before === gap?.before;
  useEffect(() => {
    if (holds && !hasOlder && gap !== undefined && !gapReading && !gapFailed) readGap(gap);
  }, [holds, hasOlder, gap, gapReading, gapFailed, readGap]);

  const transcript = useMemo(
    () => (whole ? carriedTranscript(messages, replay) : undefined),
    [whole, messages, replay],
  );

  if (!carried) return undefined;

  if (failed || olderFailed || gapFailed) return { kind: CARRIED_READ.UNREAD };

  if (!whole) return { kind: CARRIED_READ.READING };

  return transcript === undefined
    ? { kind: CARRIED_READ.UNREAD }
    : { kind: CARRIED_READ.READ, transcript };
}

function CarriedMessages({
  agentId,
  read,
  place,
}: {
  agentId: string;
  read: CarriedRead;
  place: ReplayPlace;
}): React.JSX.Element | null {
  const pictures = useAgentPictureDoor(agentId);
  const wholeParts = useWholePartDoor(agentId);
  const messages = read.kind === CARRIED_READ.READ ? read.transcript.messages : NO_MESSAGES;
  const computerApps = useMemo(() => computerAppsOf(messages), [messages]);

  if (read.kind === CARRIED_READ.READING) return null;

  if (read.kind === CARRIED_READ.UNREAD) {
    return (
      <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED} data-replay-unread="">
        {CARRIED_UNREAD_LINE}
      </Text>
    );
  }

  return (
    <TranscriptAgent value={agentId}>
      <AgentPicturesProvider value={pictures}>
        <ComputerAppsProvider value={computerApps}>
          <WholePartsProvider value={wholeParts}>
            <RewindProvider value={undefined}>
              <ForkProvider value={undefined}>
                <PagedRows count={messages.length} earlierLine={earlierMessagesLine}>
                  {(from) =>
                    messages
                      .slice(from)
                      .map((message) => (
                        <Fragment key={message.id}>{place.message(message)}</Fragment>
                      ))
                  }
                </PagedRows>
              </ForkProvider>
            </RewindProvider>
          </WholePartsProvider>
        </ComputerAppsProvider>
      </AgentPicturesProvider>
    </TranscriptAgent>
  );
}

function ReplayFoot({
  agentId,
  place,
}: {
  agentId: string;
  place: ReplayPlace;
}): React.JSX.Element | null {
  const held = useQuery(pullRequestPublishedQuery(agentId)).data;
  const published = held === undefined || "failure" in held ? undefined : held;
  const doors = useMentionDoors();
  const pullRequest = place.pullRequests.get(agentId) ?? published?.pullRequest;
  const branch = published?.branch ?? undefined;

  const words =
    pullRequest === undefined || pullRequest === null ? undefined : pullRequestLabelOf(pullRequest);

  if (branch === undefined && words === undefined) return null;

  return (
    <div className="flex flex-wrap items-center gap-x-block-gap gap-y-tight-gap border-t border-dashed border-border pt-row-inset text-caption text-muted-foreground *:min-w-0">
      {branch === undefined ? null : (
        <span>
          Builds on <code>{branch}</code>
        </span>
      )}
      {pullRequest === undefined || pullRequest === null || words === undefined ? null : (
        <ChipOrLink
          href={pullRequest.url}
          words={words}
          doors={doors}
          onOpen={place.openGitHub}
          frame={CHIP_OR_LINK_FRAME.ORIGIN}
        />
      )}
    </div>
  );
}

export interface ReplayBrief {
  readonly message: AgentTranscriptMessage;
  readonly sender: Actor | undefined;
}

export function ReplayCard({
  replay,
  brief,
  sentAt,
  place,
  taskId,
}: {
  replay: Replay;
  brief?: ReplayBrief | undefined;
  sentAt?: number | undefined;
  place: ReplayPlace;
  taskId: string | undefined;
}): React.JSX.Element {
  const { agentId } = replay;
  const source = useSource(agentId, place);
  const listed = place.agents.some((each) => each.id === agentId);
  const tile = place.tile(agentId) ?? unlistedActor(agentId, source);
  const name = actorName(tile);
  const { members, former } = useMemberDirectory();

  const starter =
    place.startedBy === undefined
      ? undefined
      : lineSender(
          { kind: AGENT_SENDER.MEMBER, ...place.startedBy },
          place.readerId,
          members,
          former,
        );

  const openPlace = useOpenPlace();
  const open = place.onOpen;

  const openSource =
    listed && open !== undefined
      ? () => open(agentId)
      : openPlace === undefined
        ? undefined
        : () =>
            openPlace(
              taskId === undefined
                ? { kind: LINK_DESTINATION.AGENT, agentId }
                : { kind: LINK_DESTINATION.AGENT, taskId: taskId, agentId },
            );

  const origin = briefOrigin(source, place.agents);

  const briefSender =
    origin === undefined
      ? brief?.sender
      : origin.startedBy === undefined
        ? undefined
        : lineSender(
            { kind: AGENT_SENDER.MEMBER, ...origin.startedBy },
            place.readerId,
            members,
            former,
          );

  const left = leftOutLine(replay);
  const summary = summaryLine(replay);
  const carried = useCarried(replay, place);

  const count =
    carried === undefined
      ? replayCount(replay)
      : carried.kind === CARRIED_READ.READ
        ? carried.transcript.count
        : undefined;

  return (
    <Message from={MESSAGE_ROLE.USER} className="agent-origin">
      <Plan
        data-replay-card=""
        aria-label={replayVerb(replay)}
        actions={
          <span className={ORIGIN_CHIP}>
            <ActorRef actor={tile} card={place.card(agentId)} onOpen={openSource} faceOnly />
          </span>
        }
      >
        <PlanHeader>
          <PlanIcon>
            <SplitIcon />
          </PlanIcon>
          <OneLine
            className="flex min-w-0 flex-1 items-center gap-tight-gap overflow-hidden whitespace-nowrap"
            words={`${replayVerb(replay)} ${name}${count === undefined ? "" : ` · ${count}`}`}
          >
            <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
              {replayVerb(replay)}{" "}
            </Text>
            <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION}>
              {name}
            </Text>
            {count === undefined ? null : (
              <Text as={TEXT_ELEMENT.SPAN} variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
                {" "}
                · {count}
              </Text>
            )}
          </OneLine>
        </PlanHeader>
        <PlanContent layout={PLAN_BODY_LAYOUT.STACK}>
          {brief === undefined ? null : (
            <BriefStep message={brief.message} sender={briefSender} at={origin?.createdAt} />
          )}
          {summary === undefined || replay.summary === undefined ? null : (
            <SummaryRow line={summary} text={replay.summary.text} />
          )}
          {left === undefined ? null : (
            <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
              <em>{left}</em>
            </Text>
          )}
          {carried === undefined ? (
            <ReplaySteps steps={replay.steps} place={place} />
          ) : (
            <CarriedMessages agentId={agentId} read={carried} place={place} />
          )}
          <ReplayFoot agentId={agentId} place={place} />
        </PlanContent>
      </Plan>
      <MessageLine
        sender={starter === undefined ? undefined : <ActorRef actor={starter} />}
        time={sentAt === undefined ? undefined : <Time at={sentAt} look={TIME_LOOK.DAY} />}
        wrap
        actions={<CopyMessageAction words={replayWords(replay)} />}
      />
    </Message>
  );
}

import { messageWords } from "@repo/features/agent-parts";
import { TRANSCRIPT_KIND } from "@repo/features/agent-view";
import {
  AGENT_KIND,
  type AgentSummary,
  type AgentTranscriptMessage,
} from "@repo/features/agent-wire";
import { descriptionSections } from "@repo/features/description-sections";
import type { InboxItem } from "@repo/features/inbox-wire";
import { LIVE_READ } from "@repo/features/live-wire";
import {
  MANAGER_CHAT_AUTHOR,
  type ManagerChatLiveMessage,
  type ManagerChatPageView,
  type ManagerChatThreadView,
} from "@repo/features/manager-chat-live";
import type { ManagerFace } from "@repo/features/manager-face";
import type { ManagerThreadsPageView } from "@repo/features/manager-threads-live";
import { type MessageFileChip, messageFileChips } from "@repo/features/message-files";
import { MESSAGE_PREVIEW_SOURCE, type MessagePreview } from "@repo/features/message-preview-wire";
import type { PagePlace } from "@repo/features/page-wire";
import { namedPlainLinks } from "@repo/features/place-chip-model";
import { plainWords } from "@repo/features/plain-words";
import { sectionAnchors } from "@repo/features/section-anchor";
import { sentMessageWords } from "@repo/features/transcript-copy";
import { countWords, TERM } from "@repo/features/words";
import { HELD_STANDING, type HeldRead, heldValue } from "@repo/host/held-read";
import {
  DocumentIcon,
  HOVER_CARD_ROW_LOOK,
  HoverCard,
  HoverCardHead,
  HoverCardNote,
  HoverCardRow,
  HoverCardRule,
  Time,
  useMinute,
} from "@repo/ui";
import {
  ACTOR_KIND,
  ACTOR_STATE,
  type Actor,
  personActor,
  SOMEONE_REASON,
} from "@repo/ui/actor-model";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import { MESSAGE_ROLE } from "@repo/wire";
import { type QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";
import { HashIcon } from "lucide-react";
import { createContext, type ReactNode, useContext } from "react";
import { ActorGlyph, ActorHead, ActorRef, AutomationCard, actorCard } from "../actor-ref.js";
import {
  AutomationDirectory,
  useAutomation,
  useAutomationsLanded,
} from "../automation-directory.js";
import {
  heldTaskQuery,
  managerChatQuery,
  managerChatThreadQuery,
  pagesQuery,
  transcriptQuery,
  useHeld,
} from "../live-reads.js";
import {
  chatPersonSender,
  type Directory,
  previewPersonActor,
  useMemberDirectory,
  usePerson,
} from "../member-directory.js";
import { useActorDoor } from "../person-door.js";
import { selectWorkspaces, useAppStateSlice } from "../use-app-state.js";
import { agentActor, messageSender } from "./agent-model.js";
import { chatFileChips } from "./chat-file-chips.js";
import { chatMessageBodyText } from "./chat-message-summary.js";
import {
  ElsewhereMark,
  LinkDirectory,
  useElsewhere,
  useLinkWorkspace,
  WorkspaceDirectory,
} from "./link-workspace.js";
import { agentOf, useListedAgent } from "./listed-agent.js";
import { useMentionedReader } from "./mentioned-place.js";
import { LINKED_PREVIEW, useChipPreview } from "./message-preview-read.js";
import { PageCard } from "./page-card.js";
import { useTaskMentions } from "./task-mentions.js";
import { useAgentFace, useKnownNames } from "./use-known-names.js";
import { usePlainLinkNames } from "./use-link-standing.js";

export interface CardMessageWords {
  readonly agentId: string;
  readonly text: string;
  readonly typed: boolean;
  readonly files: readonly MessageFileChip[];
}

interface ChipCardsPlace {
  readonly taskCard: (
    taskId: string,
    now: number,
    focus: TaskFocus | undefined,
  ) => ReactNode | undefined;
  readonly messageWords?: ((message: CardMessageWords) => ReactNode) | undefined;
}

export interface TaskFocus {
  readonly glyph: ReactNode;
  readonly words: ReactNode;
}

const ChipCardsContext = createContext<ChipCardsPlace | undefined>(undefined);

export const ChipCards = ChipCardsContext.Provider;

function versionWords(revision: number): string {
  return `Version ${revision}`;
}

const OPEN_NOTHING = (): void => undefined;

const PAGE_UNREAD = "Can't read this page.";
const MESSAGE_UNREAD = "Can't read this message.";

export function UnreadPageCard({ glyph, name }: { glyph: ReactNode; name: string }): ReactNode {
  return (
    <HoverCard data-page-card="">
      <HoverCardHead glyph={glyph} name={name} />
      <HoverCardNote>{PAGE_UNREAD}</HoverCardNote>
    </HoverCard>
  );
}

export function UnreadMessageCard({ glyph, name }: { glyph: ReactNode; name: string }): ReactNode {
  return (
    <HoverCard data-message-card="">
      <HoverCardHead glyph={glyph} name={name} />
      <HoverCardNote>{MESSAGE_UNREAD}</HoverCardNote>
    </HoverCard>
  );
}

export function useSectionHeading(taskId: string | undefined, anchor: string): string | undefined {
  const page = useTaskMentions();
  const held = useQuery({ ...heldTaskQuery(taskId), enabled: false }).data;

  const text =
    taskId === undefined
      ? undefined
      : page?.holder?.taskId === taskId
        ? page.text()
        : held !== undefined && "task" in held
          ? held.task.description.body
          : undefined;

  if (text === undefined) return undefined;
  const headings = descriptionSections(text).map((section) => section.heading);

  return headings[sectionAnchors(headings).indexOf(anchor)];
}

export function TaskChipCard({
  taskId,
  focus,
  fallback,
}: {
  taskId: string;
  focus?: TaskFocus | undefined;
  fallback: ReactNode;
}): ReactNode {
  return useTaskCard(taskId, focus) ?? fallback;
}

export function useTaskCard(
  taskId: string | undefined,
  focus?: TaskFocus | undefined,
): ReactNode | undefined {
  const place = useContext(ChipCardsContext);
  const now = useMinute();

  return taskId === undefined ? undefined : place?.taskCard(taskId, now, focus);
}

export function SectionChipCard({
  taskId,
  anchor,
  name,
  gone,
  fallback,
}: {
  taskId: string;
  anchor: string;
  name: string;
  gone: string | undefined;
  fallback: ReactNode;
}): ReactNode {
  const heading = useSectionHeading(taskId, anchor) ?? name;
  const words = gone === undefined ? heading : `${heading} · ${gone}`;

  return (
    <TaskChipCard
      taskId={taskId}
      focus={{ glyph: <HashIcon aria-hidden="true" />, words }}
      fallback={fallback}
    />
  );
}

export function VersionChipCard({
  taskId,
  revision,
  fallback,
}: {
  taskId: string;
  revision: number;
  fallback: ReactNode;
}): ReactNode {
  return (
    <TaskChipCard
      taskId={taskId}
      focus={{ glyph: <DocumentIcon />, words: versionWords(revision) }}
      fallback={fallback}
    />
  );
}

export function PageChipCard({
  place,
  pageId,
  reading,
  fallback,
}: {
  place: PagePlace;
  pageId: string;
  reading?: ReactNode;
  fallback: ReactNode;
}): ReactNode {
  const read = useHeld(pagesQuery(place));

  if (read.standing === HELD_STANDING.NEVER) return reading ?? fallback;
  const page = heldValue(read)?.find((each) => each.id === pageId);

  if (page === undefined) return fallback;

  return <PageCard place={place} page={page} />;
}

function MemberCard({
  userId,
  reading,
  fallback,
}: {
  userId: string;
  reading: ReactNode;
  fallback: ReactNode;
}): ReactNode {
  const directory = useMemberDirectory();
  const { members, former } = directory;
  const name = [...(members ?? []), ...(former ?? [])].find((each) => each.userId === userId)?.name;
  const actor = usePerson({ userId, name: name ?? "" });

  if (name === undefined) return directory.reading ? reading : fallback;

  return actorCard(actor) ?? fallback;
}

export function PersonChipCard({
  userId,
  workspace,
  reading,
  fallback,
}: {
  userId: string;
  workspace: string;
  reading: ReactNode;
  fallback: ReactNode;
}): ReactNode {
  const named = useLinkWorkspace(workspace);

  if (named === undefined) return fallback;

  return (
    <WorkspaceDirectory workspace={named}>
      <MemberCard userId={userId} reading={reading} fallback={fallback} />
    </WorkspaceDirectory>
  );
}

function KnownAutomationCard({
  automationId,
  reading,
  fallback,
}: {
  automationId: string;
  reading: ReactNode;
  fallback: ReactNode;
}): ReactNode {
  const known = useAutomation(automationId);
  const landed = useAutomationsLanded();

  if (known === undefined) return landed ? fallback : reading;

  return <AutomationCard automation={known.automation} workspaceName={known.workspaceName} />;
}

export function LinkAutomations({
  workspace: slug,
  children,
}: {
  workspace: string;
  children: ReactNode;
}): ReactNode {
  const workspace = useLinkWorkspace(slug);

  if (workspace === undefined) return children;

  return (
    <AutomationDirectory workspace={workspace} wanted onOpen={OPEN_NOTHING}>
      {children}
    </AutomationDirectory>
  );
}

export function AutomationChipCard({
  automationId,
  workspace: slug,
  wordsWorkspaceId,
  reading,
  fallback,
}: {
  automationId: string;
  workspace: string;
  wordsWorkspaceId: string | undefined;
  reading: ReactNode;
  fallback: ReactNode;
}): ReactNode {
  const named = useLinkWorkspace(slug);

  const words = useAppStateSlice(selectWorkspaces)?.find((each) => each.id === wordsWorkspaceId);

  const workspace = named ?? words;

  if (workspace === undefined) return fallback;

  return (
    <WorkspaceDirectory workspace={workspace}>
      <AutomationDirectory workspace={workspace} wanted onOpen={OPEN_NOTHING}>
        <KnownAutomationCard automationId={automationId} reading={reading} fallback={fallback} />
      </AutomationDirectory>
    </WorkspaceDirectory>
  );
}

const MESSAGE_PLACE_WORDS = {
  IN: "In",
  IN_THREAD: "In a thread in",
} as const;

interface FoundMessage {
  readonly sender: Actor;
  readonly at: number | undefined;
  readonly text: string;
  readonly typed: boolean;
  readonly files: readonly MessageFileChip[];
  readonly inThread: boolean;
  readonly threadTitle?: string | undefined;
  readonly replies: number;
}

interface MessageSeat {
  readonly agent: AgentSummary;
  readonly agentName: string;
  readonly directory: Directory;
  readonly readerId: string | undefined;
}

const FOUND = {
  READING: "reading",
  ABSENT: "absent",
} as const;

type Found = FoundMessage | (typeof FOUND)[keyof typeof FOUND];

function personSender(
  seat: MessageSeat,
  who: { readonly userId: string; readonly name: string },
): Actor {
  const { members, former } = seat.directory;

  return personActor(who, members, seat.readerId, former);
}

function unnamedSender(name: string | undefined): Actor {
  return {
    kind: ACTOR_KIND.SOMEONE,
    reason: SOMEONE_REASON.UNNAMED,
    ...(name === undefined ? undefined : { name }),
  };
}

function chatFound(
  message: ManagerChatLiveMessage,
  seat: MessageSeat,
  asks?: readonly InboxItem[] | undefined,
): FoundMessage {
  const sender =
    message.authorKind === MANAGER_CHAT_AUTHOR.AGENT
      ? agentActor(seat.agent, message.authorName)
      : chatPersonSender(message, seat.directory, seat.readerId);

  return {
    sender,
    at: message.createdAt,
    text: chatMessageBodyText(message, asks),
    typed: message.authorKind !== MANAGER_CHAT_AUTHOR.AGENT,
    files: chatFileChips(message),
    inThread: message.threadRoot !== null && !message.broadcast,
    replies: message.thread?.count ?? 0,
  };
}

function transcriptSender(message: AgentTranscriptMessage, seat: MessageSeat): Actor {
  if (message.role !== MESSAGE_ROLE.USER) return agentActor(seat.agent, seat.agentName);
  const { members, former } = seat.directory;
  const said = messageSender(message, seat.readerId, members, former);
  const { sentBy } = message;

  if (said !== undefined) return said;

  return sentBy?.userId === undefined
    ? unnamedSender(sentBy?.name)
    : personSender(seat, { userId: sentBy.userId, name: sentBy.name });
}

function transcriptFound(message: AgentTranscriptMessage, seat: MessageSeat): FoundMessage {
  return {
    sender: transcriptSender(message, seat),
    at: message.sentAt ?? message.finishedAt ?? message.startedAt,
    text: message.role === MESSAGE_ROLE.USER ? sentMessageWords(message) : messageWords(message),
    typed: message.role === MESSAGE_ROLE.USER,
    files: messageFileChips(message),
    inThread: false,
    replies: 0,
  };
}

function foundIn<Value>(
  read: HeldRead<Value>,
  find: (value: Value) => FoundMessage | undefined,
): Found {
  if (read.standing === HELD_STANDING.NEVER) return FOUND.READING;
  const value = heldValue(read);

  return (value === undefined ? undefined : find(value)) ?? FOUND.ABSENT;
}

function matchesChatMessage(message: ManagerChatLiveMessage, messageId: string): boolean {
  return message.id === messageId || message.inboxMessageId === messageId;
}

function foundInPage(
  held: ManagerChatPageView,
  messageId: string,
  seat: MessageSeat,
): FoundMessage | undefined {
  const message = held.messages.find((each) => matchesChatMessage(each, messageId));

  return message === undefined ? undefined : chatFound(message, seat, held.asks);
}

function foundInThread(
  held: ManagerChatThreadView,
  messageId: string,
  seat: MessageSeat,
): FoundMessage | undefined {
  const message =
    held.messages.find((each) => matchesChatMessage(each, messageId)) ??
    (held.root !== undefined && matchesChatMessage(held.root, messageId) ? held.root : undefined);

  return message === undefined ? undefined : chatFound(message, seat, held.asks);
}

function foundInCachedThreads(
  client: QueryClient,
  agentId: string,
  messageId: string,
  seat: MessageSeat,
): FoundMessage | undefined {
  const threads = client.getQueriesData<ManagerChatThreadView>({
    queryKey: [LIVE_READ.MANAGER_CHAT_THREAD, agentId],
  });

  for (const [, held] of threads) {
    if (held === undefined) continue;
    const found = foundInThread(held, messageId, seat);

    if (found !== undefined) return found;
  }

  const feeds = client.getQueriesData<ManagerThreadsPageView>({
    queryKey: [LIVE_READ.MANAGER_THREADS],
  });

  for (const [, held] of feeds) {
    if (held === undefined) continue;

    for (const thread of held.threads) {
      if (thread.agentId !== agentId) continue;

      const message = [thread.root, ...thread.replies, ...thread.askedEarlier].find((each) =>
        matchesChatMessage(each, messageId),
      );

      if (message !== undefined) return chatFound(message, seat);
    }
  }

  return undefined;
}

function useFoundMessage(
  agentId: string,
  messageId: string,
  seat: MessageSeat | undefined,
  threadRoot?: string | undefined,
): Found {
  const client = useQueryClient();
  const manager = seat?.agent.kind === AGENT_KIND.MANAGER;

  const chat = useHeld(
    managerChatQuery(
      seat !== undefined && manager && threadRoot === undefined ? agentId : undefined,
    ),
  );

  const thread = useHeld(
    managerChatThreadQuery(agentId, seat !== undefined && manager ? threadRoot : undefined),
  );

  const transcript = useHeld(
    transcriptQuery(
      seat !== undefined && !manager ? { kind: TRANSCRIPT_KIND.AGENT, agentId } : undefined,
    ),
  );

  if (seat === undefined) return FOUND.ABSENT;

  if (manager) {
    if (threadRoot !== undefined) {
      return foundIn(thread, (held) => foundInThread(held, messageId, seat));
    }

    const fromChat = foundIn(chat, (held) => foundInPage(held, messageId, seat));

    if (fromChat !== FOUND.ABSENT && fromChat !== FOUND.READING) return fromChat;

    return foundInCachedThreads(client, agentId, messageId, seat) ?? fromChat;
  }

  return foundIn(transcript, (held) => {
    const message = held.messages.find((each) => each.id === messageId);

    return message === undefined ? undefined : transcriptFound(message, seat);
  });
}

type Elsewhere = ReturnType<typeof useElsewhere>;

function previewAgentActor(
  agent: AgentSummary | undefined,
  name: string,
  face: ManagerFace | undefined,
): Actor {
  if (agent !== undefined) return agentActor(agent, name);

  return {
    kind: ACTOR_KIND.AGENT,
    name,
    provider: undefined,
    state: ACTOR_STATE.REST,
    ...(face === undefined ? undefined : { face }),
  };
}

function previewFound(
  preview: MessagePreview,
  agent: AgentSummary | undefined,
  face: ManagerFace | undefined,
  directory: Directory,
  readerId: string | undefined,
): FoundMessage {
  const sender =
    previewPersonActor(preview, directory, readerId) ??
    previewAgentActor(agent, preview.authorName, face);

  return {
    sender,
    at: preview.at,
    text: preview.text,
    typed: preview.authorKind !== MANAGER_CHAT_AUTHOR.AGENT,
    files: [],
    inThread: preview.sourceKind === MESSAGE_PREVIEW_SOURCE.THREAD,
    threadTitle:
      preview.sourceKind === MESSAGE_PREVIEW_SOURCE.THREAD ? preview.sourceName : undefined,
    replies: 0,
  };
}

function saysAnything(found: FoundMessage): boolean {
  return found.text.trim() !== "" || (found.typed && found.files.length > 0);
}

function MessageCard({
  found,
  agentId,
  agent,
  agentName,
  face,
  elsewhere,
}: {
  found: FoundMessage;
  agentId: string;
  agent: AgentSummary | undefined;
  agentName: string;
  face: ManagerFace | undefined;
  elsewhere: Elsewhere;
}): React.JSX.Element {
  const now = useMinute();
  const openSender = useActorDoor(found.sender);
  const time = found.at === undefined ? undefined : <Time at={found.at} now={now} hint={false} />;
  const drawWords = useContext(ChipCardsContext)?.messageWords;
  const links = usePlainLinkNames();
  const excerpt = namedPlainLinks(plainWords(found.text), links);
  const threadTitle = found.threadTitle?.trim();
  const titled = threadTitle !== undefined && threadTitle !== "";
  const lead = found.inThread ? MESSAGE_PLACE_WORDS.IN_THREAD : MESSAGE_PLACE_WORDS.IN;
  const sourceActor = previewAgentActor(agent, agentName, face);

  return (
    <HoverCard data-message-card="">
      <ActorHead
        actor={found.sender}
        onOpen={openSender}
        sub={elsewhere === undefined ? undefined : time}
        corner={elsewhere === undefined ? time : <ElsewhereMark workspace={elsewhere} />}
      />
      {drawWords !== undefined && saysAnything(found) ? (
        <HoverCardNote blocks>
          <ReplayMask>{drawWords({ ...found, agentId })}</ReplayMask>
        </HoverCardNote>
      ) : excerpt === "" ? null : (
        <HoverCardNote>
          <ReplayMask>{excerpt}</ReplayMask>
        </HoverCardNote>
      )}
      <HoverCardRule />
      <HoverCardRow
        look={HOVER_CARD_ROW_LOOK.DETAIL}
        glyph={titled ? <ActorGlyph actor={sourceActor} /> : undefined}
        label={
          titled ? (
            <>
              {MESSAGE_PLACE_WORDS.IN} <ReplayMask>{threadTitle}</ReplayMask>
            </>
          ) : (
            <>
              {lead} <ActorRef actor={sourceActor} chip carded={false} />
            </>
          )
        }
        end={found.replies === 0 ? undefined : countWords(found.replies, TERM.REPLY)}
      />
    </HoverCard>
  );
}

interface MessageChipCardProps {
  agentId: string;
  messageId: string;
  workspace: string;
  threadRoot?: string | undefined;
  reading: ReactNode;
  fallback: ReactNode;
}

export function MessageChipCard(props: MessageChipCardProps): ReactNode {
  const elsewhere = useElsewhere(props.workspace);

  return (
    <LinkDirectory workspace={props.workspace}>
      <LinkedMessageCard {...props} elsewhere={elsewhere} />
    </LinkDirectory>
  );
}

function LinkedMessageCard({
  agentId,
  messageId,
  threadRoot,
  reading,
  fallback,
  elsewhere,
}: MessageChipCardProps & { elsewhere: Elsewhere }): ReactNode {
  const listed = useListedAgent(agentId);
  const agent = agentOf(listed);
  const face = useAgentFace(agentId);
  const directory = useMemberDirectory();
  const me = useMentionedReader();
  const readerId = directory.readerId ?? me;
  const agentName = useKnownNames().agents.get(agentId) ?? agent?.title ?? "";

  const seat = agent === undefined ? undefined : { agent, agentName, directory, readerId };

  const found = useFoundMessage(agentId, messageId, seat, threadRoot);
  const resolved = found !== FOUND.READING && found !== FOUND.ABSENT && agent !== undefined;
  const preview = useChipPreview({ agentId, messageId }, !resolved);

  if (found !== FOUND.READING && found !== FOUND.ABSENT && agent !== undefined) {
    return (
      <MessageCard
        found={found}
        agentId={agentId}
        agent={agent}
        agentName={agentName}
        face={face}
        elsewhere={elsewhere}
      />
    );
  }

  if (preview.state === LINKED_PREVIEW.SHOWN) {
    const placeName = agentName !== "" ? agentName : preview.preview.sourceName;

    return (
      <MessageCard
        found={previewFound(preview.preview, agent, face, directory, readerId)}
        agentId={agentId}
        agent={agent}
        agentName={placeName}
        face={face}
        elsewhere={elsewhere}
      />
    );
  }

  if (found === FOUND.READING || preview.state === LINKED_PREVIEW.READING) {
    return reading;
  }

  return fallback;
}

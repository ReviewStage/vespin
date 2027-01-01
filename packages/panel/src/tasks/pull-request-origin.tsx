import type { FromMessage } from "@repo/features/agent-wire";
import {
  LINK_DESTINATION,
  type LinkDestination,
  linkOf,
  type NumberedAddress,
  pullRequestAddressOf,
} from "@repo/features/link-grammar";
import type { ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import {
  ORIGIN_ROOT,
  ORIGIN_WORDS,
  type OriginAgent,
  type OriginLineStep,
  type OriginRoot,
  type OriginTask,
  type OriginTrail,
  originLineOf,
  originTrailOf,
  slackOriginOf,
  taskOriginTrailOf,
} from "@repo/features/origin-trail-model";
import type { RepositoryPullRequestParams } from "@repo/features/pull-request-view";
import type { ListedPullRequest, TaskSummary } from "@repo/features/task-wire";
import { TIME_LOOK } from "@repo/features/time-look";
import { listenToGroups, rowKeysInGroup } from "@repo/host/task-list-row-readers";
import { FACTS_LOOK, Fact, Facts, MessageQuoteCard, useMinute } from "@repo/ui";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { type ReactNode, useCallback, useMemo, useRef, useSyncExternalStore } from "react";
import { ACTOR_SIZE, ActorRef } from "../actor-ref.js";
import { useCreator } from "../member-directory.js";
import { SlackThreadMark } from "../slack-thread.js";
import {
  useAgentsPending,
  useTaskListCollections,
  useTaskListRow,
} from "../task-list-collections.js";
import { Time } from "../time.js";
import { chatFileChips } from "./chat-file-chips.js";
import { linkChip, type MentionDoors } from "./mention-chip.js";
import { usePersonDoor, usePreviewPerson } from "./message-author.js";
import { Section } from "./pull-request-section.js";
import { SentMessageWords } from "./skill-chip.js";
import { useMentionDoors } from "./task-mentions.js";
import { useChatMessage } from "./thread-from-message.js";
import { AgentFace } from "./transcript-blocks.js";
import { useOpenLink } from "./use-open-link.js";
import { useTaskCreatorAgent } from "./use-task-origin.js";
import { useWorkspaceStepOf } from "./workspace-step.js";

const NO_IDS: readonly string[] = [];

const ORIGIN_ARROW = "→";

type Chip = (place: LinkDestination, name?: string) => ReactNode;

interface Chips {
  readonly chip: Chip;
  readonly hrefOf: (place: LinkDestination) => string;
}

interface HeldTrail {
  readonly trail: OriginTrail;
  readonly workspaceId: string;
}

function sameTrail(a: OriginTrail, b: OriginTrail): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function useOriginTrail(openerId: string): HeldTrail | undefined {
  const { agents } = useTaskListCollections();
  const held = useRef<HeldTrail | undefined>(undefined);

  const subscribe = useCallback(
    (heard: () => void) => {
      const subscription = agents.subscribeChanges(heard, { includeInitialState: false });

      return () => subscription.unsubscribe();
    },
    [agents],
  );

  const read = (): HeldTrail | undefined => {
    const opener = agents.get(openerId);

    if (opener === undefined) return undefined;
    const trail = originTrailOf(opener, (agentId): OriginAgent | undefined => agents.get(agentId));
    const kept = held.current;

    if (
      kept !== undefined &&
      kept.workspaceId === opener.workspaceId &&
      sameTrail(kept.trail, trail)
    )
      return kept;
    held.current = { trail, workspaceId: opener.workspaceId };

    return held.current;
  };

  const shown = useSyncExternalStore(subscribe, read, read);
  const missing = shown?.trail.missing;
  const pendingIds = useMemo(() => (missing === undefined ? NO_IDS : [missing]), [missing]);
  useAgentsPending(pendingIds);

  return shown;
}

function agentPlace(agentId: string): LinkDestination {
  return { kind: LINK_DESTINATION.AGENT, agentId };
}

function useChips(workspaceId: string): Chips {
  const doors: MentionDoors = useMentionDoors();
  const workspace = useWorkspaceStepOf()(workspaceId) ?? workspaceId;
  const hrefOf = (place: LinkDestination) => linkOf(place, workspace);

  return {
    hrefOf,
    chip: (place, name) => {
      const href = hrefOf(place);

      return linkChip(href, name ?? href, doors);
    },
  };
}

function Words({ children }: { children: string }): React.JSX.Element {
  return <span>{children}</span>;
}

function rootPerson(
  root: Exclude<OriginRoot, { kind: typeof ORIGIN_ROOT.MESSAGE }>,
  chip: Chip,
): ReactNode {
  switch (root.kind) {
    case ORIGIN_ROOT.AUTOMATION:
      return chip(
        { kind: LINK_DESTINATION.AUTOMATION, automationId: root.automationId },
        root.name,
      );
    case ORIGIN_ROOT.PERSON:
      return chip({ kind: LINK_DESTINATION.PERSON, userId: root.userId }, root.name);
  }
}

function SlackOriginMark({ from }: { from: FromMessage }): ReactNode {
  const openLink = useOpenLink();
  const message = useChatMessage(from)?.message;
  const { fromSlack, href } = slackOriginOf(from, message);

  return fromSlack ? <SlackThreadMark href={href} onOpen={openLink} /> : null;
}

function addressGroup({ repository, number }: NumberedAddress): string {
  return `${repository.toLowerCase()}#${number}`;
}

function addressOfListed({ pullRequest }: ListedPullRequest): string | undefined {
  const address = pullRequestAddressOf(pullRequest.url);

  return address === undefined ? undefined : addressGroup(address);
}

function useListedOpener(pullRequest: RepositoryPullRequestParams): string | undefined {
  const { agentPullRequests } = useTaskListCollections();
  const group = addressGroup(pullRequest);

  const subscribe = useCallback(
    (heard: () => void) =>
      listenToGroups(agentPullRequests, addressOfListed, (touched) => {
        if (touched.has(group)) heard();
      }),
    [agentPullRequests, group],
  );

  const read = (): string | undefined =>
    [...rowKeysInGroup(agentPullRequests, addressOfListed, group)].sort()[0];

  return useSyncExternalStore(subscribe, read, read);
}

function useTaskOriginTrail(
  task: OriginTask & { readonly workspaceId: string },
): HeldTrail | undefined {
  const { agents } = useTaskListCollections();
  const held = useRef<HeldTrail | undefined>(undefined);

  const subscribe = useCallback(
    (heard: () => void) => {
      const subscription = agents.subscribeChanges(heard, { includeInitialState: false });

      return () => subscription.unsubscribe();
    },
    [agents],
  );

  const read = (): HeldTrail | undefined => {
    const trail = taskOriginTrailOf(task, (agentId): OriginAgent | undefined =>
      agents.get(agentId),
    );

    if (trail === undefined) return undefined;
    const workspaceId = agents.get(trail.opener)?.workspaceId ?? task.workspaceId;
    const kept = held.current;

    if (kept !== undefined && kept.workspaceId === workspaceId && sameTrail(kept.trail, trail))
      return kept;
    held.current = { trail, workspaceId };

    return held.current;
  };

  const shown = useSyncExternalStore(subscribe, read, read);
  const missing = shown?.trail.missing;
  const pendingIds = useMemo(() => (missing === undefined ? NO_IDS : [missing]), [missing]);
  useAgentsPending(pendingIds);

  return shown;
}

export function PullRequestOrigin({
  pullRequest,
  openerId,
  openedAt,
}: {
  pullRequest: RepositoryPullRequestParams;
  openerId: string | undefined;
  openedAt: number | undefined;
}): ReactNode {
  const listed = useListedOpener(pullRequest);

  const opener = openerId ?? listed;

  return opener === undefined ? null : (
    <PullRequestOriginSection openerId={opener} openedAt={openedAt} />
  );
}

function PullRequestOriginSection({
  openerId,
  openedAt,
}: {
  openerId: string;
  openedAt: number | undefined;
}): ReactNode {
  const held = useOriginTrail(openerId);

  return held === undefined ? null : (
    <OriginTrailSection trail={held.trail} workspaceId={held.workspaceId} endedAt={openedAt} />
  );
}

type OriginTaskRead = OriginTask &
  Pick<TaskSummary, "workspaceId" | "createdBy" | "ownerId" | "fromMessage">;

export function TaskOrigin({
  task,
  readerId,
}: {
  task: OriginTaskRead;
  readerId?: string | undefined;
}): ReactNode {
  const held = useTaskOriginTrail(task);
  const root = held?.trail.root;
  const created = <CreatedFact task={task} readerId={readerId} />;

  if (held === undefined || root === undefined) return <OriginFacts>{created}</OriginFacts>;

  if (root.kind === ORIGIN_ROOT.MESSAGE)
    return <MessageTaskOrigin created={created} from={root.from} workspaceId={held.workspaceId} />;

  return (
    <OriginFacts>
      {created}
      <FromFact>
        <RootFrom root={root} workspaceId={held.workspaceId} />
      </FromFact>
    </OriginFacts>
  );
}

function OriginFacts({ card, children }: { card?: ReactNode; children: ReactNode }): ReactNode {
  return (
    <div className="task-origin mb-block-gap" data-task-origin="">
      <div className="text-caption">
        <Facts look={FACTS_LOOK.LEADING}>{children}</Facts>
      </div>
      {card}
    </div>
  );
}

function CreatedFact({
  task,
  readerId,
}: {
  task: OriginTaskRead;
  readerId: string | undefined;
}): ReactNode {
  const creator = useCreator(task, readerId);
  const maker = useTaskCreatorAgent(task);
  const now = useMinute();

  return (
    <Fact label={ORIGIN_WORDS.CREATED}>
      <ReplayPrivate>
        <ActorRef actor={maker ?? creator} />
      </ReplayPrivate>

      <span className="text-muted-foreground">
        {"· "}
        <Time at={task.createdAt} now={now} look={TIME_LOOK.AGO} />
      </span>
    </Fact>
  );
}

function FromFact({ children }: { children: ReactNode }): ReactNode {
  return <Fact label={ORIGIN_WORDS.FROM_LABEL}>{children}</Fact>;
}

function MessageTaskOrigin({
  created,
  from,
  workspaceId,
}: {
  created: ReactNode;
  from: FromMessage;
  workspaceId: string;
}): ReactNode {
  const message = useChatMessage(from)?.message;
  const chips = useChips(workspaceId);

  if (message !== undefined)
    return (
      <OriginFacts card={<OriginMessageCard from={from} message={message} chips={chips} />}>
        {created}
      </OriginFacts>
    );

  return (
    <OriginFacts>
      {created}
      <FromFact>
        <ReplayPrivate>
          <span className="contents">
            {chips.chip(messagePlace(from))}
            <SlackOriginMark from={from} />
          </span>
        </ReplayPrivate>
      </FromFact>
    </OriginFacts>
  );
}

function RootFrom({
  root,
  workspaceId,
}: {
  root: Exclude<OriginRoot, { kind: typeof ORIGIN_ROOT.MESSAGE }>;
  workspaceId: string;
}): ReactNode {
  const { chip } = useChips(workspaceId);

  return <ReplayPrivate>{rootPerson(root, chip)}</ReplayPrivate>;
}

function messagePlace(from: FromMessage): LinkDestination {
  return { kind: LINK_DESTINATION.MESSAGE, agentId: from.agentId, messageId: from.chatId };
}

function OriginMessageCard({
  from,
  message,
  chips,
}: {
  from: FromMessage;
  message: ManagerChatLiveMessage;
  chips: Chips;
}): React.JSX.Element {
  const openLink = useOpenLink();

  const { slackAuthor } = from;
  const userId = slackAuthor === undefined ? message.authorUserId : null;
  const picture = slackAuthor?.picture ?? message.slackAuthorPicture;
  const name = slackAuthor?.name ?? message.authorName;

  const person = usePreviewPerson({
    authorKind: message.authorKind,
    authorName: name,
    ...(userId === null ? undefined : { authorUserId: userId }),
    ...(picture === undefined ? undefined : { authorPicture: picture }),
  });

  const openPerson = usePersonDoor(person);

  return (
    <ReplayPrivate>
      <MessageQuoteCard
        face={
          person === undefined ? (
            <AgentFace agentId={from.agentId} name={message.authorName} />
          ) : (
            <ActorRef actor={person} size={ACTOR_SIZE.CARD} faceOnly />
          )
        }
        name={name}
        time={<Time at={message.createdAt} look={TIME_LOOK.DAY} />}
        source={
          <>
            <Words>
              {from.threadRoot === undefined ? ORIGIN_WORDS.CHAT_WITH : ORIGIN_WORDS.THREAD_WITH}
            </Words>
            {chips.chip(agentPlace(from.agentId))}
            <SlackOriginMark from={from} />
          </>
        }
        words={message.text}
        onOpen={() => openLink(chips.hrefOf(messagePlace(from)))}
        onAuthor={openPerson}
      >
        <SentMessageWords
          agentId={from.agentId}
          messageId={message.id}
          files={chatFileChips(message)}
          words={message.text}
        />
      </MessageQuoteCard>
    </ReplayPrivate>
  );
}

function Arrow(): React.JSX.Element {
  return (
    <span role="img" aria-label={ORIGIN_WORDS.STARTED}>
      {ORIGIN_ARROW}
    </span>
  );
}

function OriginStep({ step, chip }: { step: OriginLineStep; chip: Chip }): ReactNode {
  const { agents, tasks } = useTaskListCollections();
  const agentName = useTaskListRow(agents, step.agentId)?.title ?? undefined;
  const taskName = useTaskListRow(tasks, step.taskId)?.name;
  const sameName = agentName !== undefined && agentName === taskName;

  return (
    <>
      {chip(agentPlace(step.agentId))}
      {step.taskId === undefined || sameName ? null : (
        <>
          <Words>{ORIGIN_WORDS.IN}</Words>
          {chip({ kind: LINK_DESTINATION.TASK, taskId: step.taskId })}
        </>
      )}
    </>
  );
}

function MessageLead({ from, chip }: { from: FromMessage; chip: Chip }): React.JSX.Element {
  return (
    <ReplayPrivate>
      <span className="contents">
        {chip(messagePlace(from))}
        <SlackOriginMark from={from} />
        <Arrow />
        {chip(agentPlace(from.agentId))}
        <Arrow />
      </span>
    </ReplayPrivate>
  );
}

function OriginLead({ root, chip }: { root: OriginRoot | undefined; chip: Chip }): ReactNode {
  if (root === undefined || root.kind === ORIGIN_ROOT.MESSAGE) return null;

  return (
    <>
      {rootPerson(root, chip)}
      <Arrow />
    </>
  );
}

interface OriginLineProps {
  readonly trail: OriginTrail;
  readonly endedAt: number | undefined;
}

function OriginBody({
  trail,
  endedAt,
  chips,
  from,
  message,
}: OriginLineProps & {
  chips: Chips;
  from: FromMessage | undefined;
  message: ManagerChatLiveMessage | undefined;
}): React.JSX.Element {
  const now = useMinute();
  const steps = originLineOf(trail);

  return (
    <Section title={ORIGIN_WORDS.TITLE}>
      <div className="flex flex-col gap-tight-gap px-row-inset pb-section-gap">
        {from === undefined || message === undefined ? null : (
          <OriginMessageCard from={from} message={message} chips={chips} />
        )}
        <p className="m-0 flex min-w-0 flex-wrap items-center gap-x-ui-4 gap-y-tight-gap text-caption text-muted-foreground">
          {from !== undefined && message === undefined ? (
            <MessageLead from={from} chip={chips.chip} />
          ) : (
            <OriginLead root={trail.root} chip={chips.chip} />
          )}
          {steps.map((step, index) => (
            <span key={step.agentId} className="contents">
              {index === 0 ? null : <Arrow />}
              <OriginStep step={step} chip={chips.chip} />
            </span>
          ))}
          <Words>{ORIGIN_WORDS.OPENED}</Words>
          {endedAt === undefined ? null : (
            <>
              <span aria-hidden="true">·</span>
              <Time at={endedAt} now={now} look={TIME_LOOK.SINCE} />
            </>
          )}
        </p>
      </div>
    </Section>
  );
}

function MessageOriginBody(
  props: OriginLineProps & { chips: Chips; from: FromMessage },
): React.JSX.Element {
  const message = useChatMessage(props.from)?.message;

  return <OriginBody {...props} message={message} />;
}

function OriginTrailSection({
  trail,
  workspaceId,
  endedAt,
}: OriginLineProps & { workspaceId: string }): React.JSX.Element {
  const chips = useChips(workspaceId);
  const { root } = trail;
  const line = { trail, endedAt, chips };

  return root?.kind === ORIGIN_ROOT.MESSAGE ? (
    <MessageOriginBody {...line} from={root.from} />
  ) : (
    <OriginBody {...line} from={undefined} message={undefined} />
  );
}

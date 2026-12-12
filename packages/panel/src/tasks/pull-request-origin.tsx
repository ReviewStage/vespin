import type { FromMessage } from "@repo/features/agent-wire";
import {
  LINK_DESTINATION,
  type LinkDestination,
  linkOf,
  pullRequestAddressOf,
} from "@repo/features/link-grammar";
import { MANAGER_CHAT_AUTHOR, type ManagerChatLiveMessage } from "@repo/features/manager-chat-live";
import type { RepositoryPullRequestParams } from "@repo/features/pull-request-view";
import { SlackThreadMark, TIME_LOOK, Time, Timeline, TimelineEntry, useMinute } from "@repo/ui";
import { slackPersonActor } from "@repo/ui/actor-model";
import { ReplayPrivate } from "@repo/ui/session-replay-marks";
import { samePullRequestAddress } from "@repo/ui/tab-strip-model";
import { useLiveQuery } from "@tanstack/react-db";
import {
  type ReactNode,
  useCallback,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { ActorRef } from "../actor-ref.js";
import { useAgentsPending, useTaskListCollections } from "../task-list-collections.js";
import { chatFileChips } from "./chat-file-chips.js";
import { linkChip, type MentionDoors } from "./mention-chip.js";
import {
  ORIGIN_ROOT,
  type OriginAgent,
  type OriginRoot,
  type OriginTask,
  type OriginTrail,
  originTrailOf,
  slackOriginOf,
  taskOriginTrailOf,
} from "./pull-request-origin-model.js";
import { Section } from "./pull-request-section.js";
import { SentMessageWords } from "./skill-chip.js";
import { useMentionDoors } from "./task-mentions.js";
import { useChatMessage } from "./thread-from-message.js";
import { useOpenLink } from "./use-open-link.js";
import { useWorkspaceStepOf } from "./workspace-step.js";

const ORIGIN_WORDS = {
  TITLE: "Origin",
  STEPS: "How this pull request started",
  TASK_STEPS: "How this task started",
  FROM: "from",
  VIA: "via",
  WROTE_TO: "wrote to",
  STARTED: "started",
  IN: "in",
  OPENED: "opened this pull request",
  CREATED_TASK: "created this task",
} as const;

const NO_IDS: readonly string[] = [];

type Chip = (place: LinkDestination, name?: string) => ReactNode;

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

function useChip(workspaceId: string): Chip {
  const doors: MentionDoors = useMentionDoors();
  const workspace = useWorkspaceStepOf()(workspaceId) ?? workspaceId;

  return (place, name) => {
    const href = linkOf(place, workspace);

    return linkChip(href, name ?? href, doors);
  };
}

function Words({ children }: { children: string }): React.JSX.Element {
  return <span>{children}</span>;
}

interface Writer {
  readonly userId: string;
  readonly name: string | undefined;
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

function writerOf(
  from: FromMessage,
  message: ManagerChatLiveMessage | undefined,
): Writer | undefined {
  const name = message?.authorKind === MANAGER_CHAT_AUTHOR.PERSON ? message.authorName : undefined;
  const userId = from.requesterUserId ?? (name === undefined ? undefined : message?.authorUserId);

  return userId === undefined || userId === null ? undefined : { userId, name };
}

function MessageWriter({ from, chip }: { from: FromMessage; chip: Chip }): ReactNode {
  const message = useChatMessage(from)?.message;

  if (from.slackAuthor !== undefined) {
    return <ActorRef actor={slackPersonActor(from.slackAuthor)} />;
  }

  const writer = writerOf(from, message);

  return writer === undefined
    ? null
    : chip({ kind: LINK_DESTINATION.PERSON, userId: writer.userId }, writer.name);
}

function RootActor({ root, chip }: { root: OriginRoot; chip: Chip }): ReactNode {
  return root.kind === ORIGIN_ROOT.MESSAGE ? (
    <MessageWriter from={root.from} chip={chip} />
  ) : (
    rootPerson(root, chip)
  );
}

function SlackOriginMark({ from }: { from: FromMessage }): ReactNode {
  const openLink = useOpenLink();
  const message = useChatMessage(from)?.message;
  const { fromSlack, href } = slackOriginOf(from, message);

  return fromSlack ? <SlackThreadMark href={href} onOpen={openLink} /> : null;
}

function MessageQuote({ from, chip }: { from: FromMessage; chip: Chip }): ReactNode {
  const message = useChatMessage(from)?.message;

  const link = chip({
    kind: LINK_DESTINATION.MESSAGE,
    agentId: from.agentId,
    messageId: from.chatId,
  });

  const slack = <SlackOriginMark from={from} />;

  if (message === undefined) {
    return (
      <ReplayPrivate>
        <div className="flex flex-wrap items-center gap-item-gap text-caption">
          {link}
          {slack}
        </div>
      </ReplayPrivate>
    );
  }

  return (
    <ReplayPrivate>
      <figure className="m-0 flex flex-col items-start gap-ui-6 border-s-2 border-border ps-ui-12">
        <blockquote className="m-0 text-body text-foreground">
          <SentMessageWords
            agentId={from.agentId}
            files={chatFileChips(message)}
            words={message.text}
          />
        </blockquote>
        <figcaption className="flex flex-wrap items-center gap-item-gap text-caption">
          {link}
          {slack}
        </figcaption>
      </figure>
    </ReplayPrivate>
  );
}

function MessageStep({
  from,
  chip,
  now,
}: {
  from: FromMessage;
  chip: Chip;
  now: number;
}): ReactNode {
  const message = useChatMessage(from)?.message;

  return (
    <TimelineEntry
      end={
        message === undefined ? undefined : (
          <Time at={message.createdAt} now={now} look={TIME_LOOK.SINCE} />
        )
      }
    >
      <MessageWriter from={from} chip={chip} />
      <Words>{ORIGIN_WORDS.WROTE_TO}</Words>
      {chip(agentPlace(from.agentId))}
      <SlackOriginMark from={from} />
    </TimelineEntry>
  );
}

function RootStep({ root, chip, now }: { root: OriginRoot; chip: Chip; now: number }): ReactNode {
  if (root.kind === ORIGIN_ROOT.MESSAGE)
    return <MessageStep from={root.from} chip={chip} now={now} />;

  return (
    <TimelineEntry end={<Time at={root.at} now={now} look={TIME_LOOK.SINCE} />}>
      {rootPerson(root, chip)}
      <Words>{ORIGIN_WORDS.STARTED}</Words>
      {chip(agentPlace(root.started))}
    </TimelineEntry>
  );
}

function CollapsedLine({ trail, chip }: { trail: OriginTrail; chip: Chip }): React.JSX.Element {
  const { root } = trail;

  return (
    <p className="m-0 flex min-w-0 flex-wrap items-center gap-x-ui-4 gap-y-tight-gap px-row-inset pb-section-gap text-caption text-muted-foreground">
      {root === undefined ? null : (
        <>
          <Words>{ORIGIN_WORDS.FROM}</Words>
          <RootActor root={root} chip={chip} />
        </>
      )}
      {trail.via === undefined ? null : (
        <>
          <Words>{ORIGIN_WORDS.VIA}</Words>
          {chip(agentPlace(trail.via))}
        </>
      )}
      {root?.kind === ORIGIN_ROOT.MESSAGE ? <SlackOriginMark from={root.from} /> : null}
    </p>
  );
}

function useListedOpener(pullRequest: RepositoryPullRequestParams): string | undefined {
  const { agentPullRequests } = useTaskListCollections();

  const { data } = useLiveQuery((q) =>
    q
      .from({ listed: agentPullRequests })
      .select(({ listed }) => ({ agentId: listed.agentId, url: listed.pullRequest.url })),
  );

  return data?.find((row) => {
    const address = pullRequestAddressOf(row.url);

    return address !== undefined && samePullRequestAddress(address, pullRequest);
  })?.agentId;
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
    <OriginTrailSection
      trail={held.trail}
      workspaceId={held.workspaceId}
      endedAt={openedAt}
      stepsLabel={ORIGIN_WORDS.STEPS}
      endedWords={ORIGIN_WORDS.OPENED}
    />
  );
}

export function TaskOrigin({
  task,
}: {
  task: OriginTask & { readonly workspaceId: string };
}): ReactNode {
  const held = useTaskOriginTrail(task);

  return held === undefined ? null : (
    <div className="task-origin -mx-row-inset mb-block-gap" data-task-origin="">
      <OriginTrailSection
        trail={held.trail}
        workspaceId={held.workspaceId}
        endedAt={task.createdAt}
        stepsLabel={ORIGIN_WORDS.TASK_STEPS}
        endedWords={ORIGIN_WORDS.CREATED_TASK}
      />
    </div>
  );
}

function OriginTrailSection({
  trail,
  workspaceId,
  endedAt,
  stepsLabel,
  endedWords,
}: {
  trail: OriginTrail;
  workspaceId: string;
  endedAt: number | undefined;
  stepsLabel: string;
  endedWords: string;
}): ReactNode {
  const [open, setOpen] = useState(false);
  const now = useMinute();
  const chip = useChip(workspaceId);
  const { root } = trail;

  return (
    <div>
      <Section title={ORIGIN_WORDS.TITLE} fold={{ open, onOpenChange: setOpen }}>
        <div className="flex flex-col gap-block-gap px-row-inset pb-section-gap">
          {root?.kind === ORIGIN_ROOT.MESSAGE ? (
            <MessageQuote from={root.from} chip={chip} />
          ) : null}
          <Timeline label={stepsLabel}>
            {root === undefined ? null : <RootStep root={root} chip={chip} now={now} />}
            {trail.starts.map((start) => (
              <TimelineEntry
                key={start.agentId}
                end={<Time at={start.at} now={now} look={TIME_LOOK.SINCE} />}
              >
                {chip(agentPlace(start.by))}
                <Words>{ORIGIN_WORDS.STARTED}</Words>
                {chip(agentPlace(start.agentId))}
                {start.taskId === undefined ? null : (
                  <>
                    <Words>{ORIGIN_WORDS.IN}</Words>
                    {chip({ kind: LINK_DESTINATION.TASK, taskId: start.taskId })}
                  </>
                )}
              </TimelineEntry>
            ))}
            <TimelineEntry
              end={
                endedAt === undefined ? undefined : (
                  <Time at={endedAt} now={now} look={TIME_LOOK.SINCE} />
                )
              }
            >
              {chip(agentPlace(trail.opener))}
              <Words>{endedWords}</Words>
              {trail.openerTaskId === undefined ? null : (
                <>
                  <Words>{ORIGIN_WORDS.IN}</Words>
                  {chip({ kind: LINK_DESTINATION.TASK, taskId: trail.openerTaskId })}
                </>
              )}
            </TimelineEntry>
          </Timeline>
        </div>
      </Section>
      {open ? null : <CollapsedLine trail={trail} chip={chip} />}
    </div>
  );
}

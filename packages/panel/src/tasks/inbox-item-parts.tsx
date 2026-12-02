import type { ListedAgent } from "@repo/features/agent-wire";
import { GLYPH_STATE } from "@repo/features/glyph-state";
import type { InboxRow } from "@repo/features/inbox-digest";
import {
  holderTask,
  INBOX_LINE,
  type InboxAgentHolder,
  type InboxAnyHolder,
  type InboxHolder,
  type InboxLineKind,
  type InboxListed,
  inboxLineKind,
  inboxSettledStanding,
  NEEDS_YOU,
  needsYou as needsYouOf,
  readersItem,
} from "@repo/features/inbox-list-model";
import { INBOX_STATUS, type InboxPerson, inboxWaitsOn } from "@repo/features/inbox-wire";
import { LINK_DESTINATION } from "@repo/features/link-grammar";
import type { CatalogModel } from "@repo/features/models-wire";
import { cardTitle } from "@repo/features/plain-words";
import { agentStillWriting } from "@repo/features/task-agents-model";
import { TASK_STATUS_WORDS } from "@repo/features/task-standing-words";
import {
  cn,
  DraftMark,
  HOVER_CARD_ROW_LOOK,
  HoverCard,
  HoverCardHead,
  HoverCardRow,
  HoverCardRule,
  INLINE_REF_LOOK,
  InlineRef,
  ReminderDue,
  TaskStatusMark,
  TEXT_TONE,
  TEXT_VARIANT,
  Text,
  Time,
  VisuallyHidden,
} from "@repo/ui";
import { ACTOR_KIND, ACTOR_STATE, type Actor, actorName, personActor } from "@repo/ui/actor-model";
import { CheckIcon, GLYPH, PenLineIcon, SquareCheckIcon } from "@repo/ui/icons";

import type { ReactNode } from "react";
import { ACTOR_SIZE, ActorMark } from "../actor-ref.js";
import { useInboxItemDrafted } from "../composer-drafts.js";
import { HolderGlyph } from "../entities/holder-glyph.js";
import { useMemberDirectory, usePerson } from "../member-directory.js";
import { StateGlyph } from "../state-glyph.js";
import { selectWorkspaces, useAppStateSlice } from "../use-app-state.js";
import { providerOf } from "./agent-model.js";
import { AgentMarkRef, type AgentSubject, lineSubject } from "./agent-ref.js";
import { TaskChipCard } from "./chip-cards.js";
import { HOME_ROW_META } from "./home-row.js";
import { ReadAgentModel } from "./mentioned-agent-card.js";
import { PlanGlyph } from "./tab-look.js";
import { TASK_CARD_STANDING, TaskKey } from "./task-standing.js";
import { useOpenPlace } from "./use-open-link.js";
import { useTaskAgent } from "./use-task-work.js";

function waitingOn(starter: Actor): string {
  return `Waiting on ${actorName(starter, { sentence: true })}`;
}

export function addressedWords(person: Actor): string {
  return `To ${actorName(person, { sentence: true })}`;
}

export function AddressedTo({ to }: { to: InboxPerson | undefined }): React.JSX.Element | null {
  const person = usePerson(to);
  const { readerId } = useMemberDirectory();

  if (to === undefined || to.userId === readerId) return null;

  return (
    <span className="inbox-addressed-to inline-flex min-w-0 items-center gap-tight-gap">
      <Text variant={TEXT_VARIANT.CAPTION} tone={TEXT_TONE.MUTED}>
        To
      </Text>
      <ActorMark actor={person} size={ACTOR_SIZE.INLINE} />
      <Text variant={TEXT_VARIANT.CAPTION}>{actorName(person, { sentence: true })}</Text>
    </span>
  );
}

const UNNAMED_AGENT = {
  kind: ACTOR_KIND.AGENT,
  name: "",
  provider: undefined,
  state: ACTOR_STATE.REST,
} as const;

function itemSubject(
  listed: ListedAgent | undefined,
  models: readonly CatalogModel[] | undefined,
  readerId: string | undefined,
): AgentSubject | undefined {
  return listed === undefined ? undefined : lineSubject(listed, models, readerId);
}

export function ItemMark({
  agentId,
  models,
  readerId,
  plain = false,
}: {
  agentId: string;
  models: readonly CatalogModel[] | undefined;
  readerId: string | undefined;
  plain?: boolean;
}): React.JSX.Element {
  const subject = itemSubject(useTaskAgent(agentId), models, readerId);

  if (subject === undefined) {
    return (
      <ReadAgentModel agentId={agentId}>
        {(model) => (
          <ActorMark
            actor={{
              ...UNNAMED_AGENT,
              provider: model === undefined ? undefined : providerOf(model),
            }}
          />
        )}
      </ReadAgentModel>
    );
  }

  return plain ? (
    <ActorMark actor={subject.tile} />
  ) : (
    <AgentMarkRef subject={subject} models={models} />
  );
}

export function inboxLineGlyph(kind: InboxLineKind): React.JSX.Element | null {
  switch (kind) {
    case INBOX_LINE.DECIDE:
      return <GLYPH.DECIDE />;
    case INBOX_LINE.DO:
      return <SquareCheckIcon aria-hidden="true" />;
    case INBOX_LINE.ANSWER:
      return <PenLineIcon aria-hidden="true" />;
    case INBOX_LINE.SETTLED:
      return <CheckIcon aria-hidden="true" />;
    case INBOX_LINE.RESOLVED:
      return <GLYPH.RESOLVED />;
    case INBOX_LINE.SAID:
      return null;
  }
}

export function inboxItemGlyph(item: InboxRow): React.JSX.Element {
  return inboxLineGlyph(inboxLineKind(item)) ?? <GLYPH.THREAD />;
}

function standingWords(item: InboxRow, needsYou: boolean, starter: Actor | undefined): string {
  if (needsYou) return NEEDS_YOU.LABEL;

  if (item.status === INBOX_STATUS.OPEN) {
    return starter === undefined ? "Waiting" : waitingOn(starter);
  }

  return inboxSettledStanding(item);
}

export function InboxItemCard({
  listed,
  now,
  models,
  readerId,
}: {
  listed: InboxListed<InboxAnyHolder>;
  now?: number | undefined;
  models: readonly CatalogModel[] | undefined;
  readerId: string | undefined;
}): React.JSX.Element {
  const { holder, item } = listed;
  const { needsYou, starter } = useInboxStanding(listed, readerId);
  const listedAgent = useTaskAgent(item.agentId);
  const subject = itemSubject(listedAgent, models, readerId);
  const working = listedAgent !== undefined && agentStillWriting(listedAgent.status);

  return (
    <HoverCard data-inbox-item-card="">
      <HoverCardHead
        name={cardTitle(item.title)}
        sub={<span>{standingWords(item, needsYou, starter)}</span>}
        corner={<Time at={item.updatedAt} now={now} hint={false} />}
      />
      {"task" in holder ? <HolderDetail holder={holder} /> : <AgentHolderDetail holder={holder} />}
      <HoverCardRule />
      <HoverCardRow
        look={HOVER_CARD_ROW_LOOK.DETAIL}
        glyph={<ItemMark agentId={item.agentId} models={models} readerId={readerId} plain />}
        label={subject?.name ?? UNNAMED_AGENT.name}
        end={working ? <StateGlyph state={GLYPH_STATE.WORKING} /> : undefined}
      />
    </HoverCard>
  );
}

function HolderDetail({ holder }: { holder: InboxHolder }): React.JSX.Element {
  const workspaces = useAppStateSlice(selectWorkspaces);
  const workspaceName = workspaces?.find((each) => each.id === holder.task.workspaceId)?.name;

  return (
    <HoverCardRow
      look={HOVER_CARD_ROW_LOOK.DETAIL}
      label={
        <span className={cn(TASK_CARD_STANDING, "flex-nowrap")} data-holder-detail="">
          <TaskKey workspaceName={workspaceName} number={holder.task.number} />
          <HolderRef holder={holder} />
        </span>
      }
    />
  );
}

function AgentHolderDetail({ holder }: { holder: InboxAgentHolder }): React.JSX.Element {
  const openPlace = useOpenPlace();
  const { agent } = holder;
  const glyph = <HolderGlyph holder={holder} />;

  return (
    <HoverCardRow
      look={HOVER_CARD_ROW_LOOK.DETAIL}
      label={
        <span className={cn(TASK_CARD_STANDING, "flex-nowrap")} data-holder-detail="">
          <InlineRef
            look={INLINE_REF_LOOK.PILL}
            glyph={glyph}
            label={agent.name}
            onPress={
              openPlace === undefined
                ? undefined
                : () => openPlace({ kind: LINK_DESTINATION.AGENT, agentId: agent.id })
            }
            data-holder-ref=""
          />
        </span>
      }
    />
  );
}

function HolderRef({ holder }: { holder: InboxHolder }): React.JSX.Element {
  const openPlace = useOpenPlace();
  const glyph = <PlanGlyph status={holder.task.status} />;
  const { task } = holder;
  const head = <HoverCardHead glyph={glyph} name={task.name} />;

  return (
    <InlineRef
      look={INLINE_REF_LOOK.PILL}
      glyph={glyph}
      label={task.name}
      card={
        <TaskChipCard taskId={task.id} fallback={<HoverCard data-task-card="">{head}</HoverCard>} />
      }
      onPress={
        openPlace === undefined
          ? undefined
          : () => openPlace({ kind: LINK_DESTINATION.TASK, taskId: task.id })
      }
      data-holder-ref=""
    />
  );
}

function TaskStatusChip({
  holder,
  drawn = true,
}: {
  holder: InboxAnyHolder;
  drawn?: boolean;
}): React.JSX.Element | null {
  const status = holderTask(holder)?.status;

  if (status === undefined) return null;

  return (
    <span className="inbox-row-task-status inline-flex" data-task-status={status}>
      {drawn ? <TaskStatusMark status={status} /> : null}
      <VisuallyHidden>{TASK_STATUS_WORDS[status]}</VisuallyHidden>
    </span>
  );
}

interface InboxStanding {
  readonly needsYou: boolean;
  readonly starter: Actor | undefined;
  readonly nameOf: (member: Parameters<typeof personActor>[0]) => string;
}

export function useInboxStanding(
  listed: InboxListed<InboxAnyHolder>,
  readerId: string | undefined,
): InboxStanding {
  const { item } = listed;
  const directory = useMemberDirectory();
  const reader = directory.readerId ?? readerId;

  const starter = readersItem(item, reader)
    ? undefined
    : personActor(inboxWaitsOn(item), directory.members, reader, directory.former);

  return {
    needsYou: needsYouOf(listed, reader),
    starter,
    nameOf: (member) => actorName(personActor(member, directory.members, reader, directory.former)),
  };
}

function InboxRowMeta({ children }: { children: ReactNode }): React.JSX.Element {
  return <span className={HOME_ROW_META}>{children}</span>;
}

interface InboxItemEndProps {
  listed: InboxListed<InboxAnyHolder>;
  now?: number | undefined;
  readerId: string | undefined;
  open?: boolean;
  face?: boolean;
  standing?: boolean;
  needsYouSaid?: boolean;
  before?: ReactNode;
  after?: ReactNode;
}

export function InboxItemEnd(props: InboxItemEndProps): React.JSX.Element {
  return <InboxItemMarks {...props} drafted={useInboxItemDrafted(props.listed.item)} />;
}

export function InboxItemMarks({
  listed,
  now,
  readerId,
  open = false,
  face = true,
  standing = true,
  needsYouSaid = true,
  drafted,
  before,
  after,
}: InboxItemEndProps & {
  drafted: boolean;
}): React.JSX.Element {
  const { holder, item } = listed;
  const { needsYou, starter } = useInboxStanding(listed, readerId);

  return (
    <InboxRowMeta>
      {before}
      {starter === undefined || !face ? null : <ActorMark actor={starter} size={ACTOR_SIZE.MARK} />}
      {starter === undefined || item.status !== INBOX_STATUS.OPEN ? null : (
        <VisuallyHidden>{waitingOn(starter)}</VisuallyHidden>
      )}
      {drafted && !open ? <DraftMark /> : null}
      {needsYou && needsYouSaid ? <VisuallyHidden>{NEEDS_YOU.LABEL}</VisuallyHidden> : null}
      <TaskStatusChip holder={holder} drawn={standing} />
      {item.remindAt === undefined ? (
        <Time at={item.updatedAt} now={now} hint={false} />
      ) : (
        <ReminderDue at={item.remindAt} now={now} />
      )}
      {after}
    </InboxRowMeta>
  );
}

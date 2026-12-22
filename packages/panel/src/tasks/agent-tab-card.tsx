import { agentParts, isDelegation } from "@repo/features/agent-parts";
import { agentAtWork, type UsageHold } from "@repo/features/agent-status";
import type {
  AgentPullRequest,
  AgentStatus,
  AgentTranscriptMessage,
} from "@repo/features/agent-wire";
import { GLYPH_STATE, glyphStateWords } from "@repo/features/glyph-state";
import { INTEGRATION_PROVIDER } from "@repo/features/integration-wire";
import type { CatalogModel, ModelChoice } from "@repo/features/models-wire";
import type { DescriptionEditor } from "@repo/features/task-wire";
import { delegationView } from "@repo/features/tool-call-model";
import {
  type CopiedTranscript,
  LATEST_ACTIVITY,
  latestActivity,
} from "@repo/features/transcript-copy";
import { usageHoldResets, usageHoldTitle } from "@repo/features/usage-limit-words";
import {
  AVATAR_SIZE,
  HOVER_CARD_ROW_LOOK,
  HoverCard,
  HoverCardHead,
  HoverCardNote,
  HoverCardRow,
  ProviderMark,
  RepositoryPicture,
  Time,
  useMinute,
  VisuallyHidden,
} from "@repo/ui";
import type { Actor } from "@repo/ui/actor-model";
import { GLYPH } from "@repo/ui/icons";
import { ReplayMask } from "@repo/ui/session-replay-marks";
import {
  ACTOR_SIZE,
  ActorMark,
  AutomationCard,
  automationActor,
  namedAutomationActor,
  PROVENANCE_VERB,
  ProvenanceRow,
} from "../actor-ref.js";
import { useAutomation } from "../automation-directory.js";
import { usePerson } from "../member-directory.js";
import { useRepositoryPictures } from "../repository-pictures.js";
import { type ArchivedByReading, pullRequestNumberLabel } from "./agent-model.js";
import { ModelLabel } from "./model-label.js";
import { PullRequestMark } from "./pull-request-mark.js";
import { useStartingAgent } from "./starting-agent.js";
import { WorkingTime } from "./working-time.js";

export const CARD_CORNER = {
  WORKING: "working",
  HELD: "held",
  ENDED: "ended",
  NONE: "none",
} as const;

export type CardCorner =
  | { readonly kind: typeof CARD_CORNER.WORKING; readonly startedAt: number | undefined }
  | { readonly kind: typeof CARD_CORNER.HELD; readonly hold: UsageHold; readonly own: boolean }
  | {
      readonly kind: typeof CARD_CORNER.ENDED;
      readonly state: string | undefined;
      readonly at: number | undefined;
    }
  | { readonly kind: typeof CARD_CORNER.NONE };

const ENDED_SEPARATOR = " · ";

export interface HeldTranscript {
  readonly messages: readonly AgentTranscriptMessage[];
  readonly status: AgentStatus;
  readonly runStartedAt: number | undefined;
  readonly title: string | undefined;
  readonly subagentTitles: ReadonlyMap<string, string>;
}

export interface CardReading {
  readonly corner: CardCorner;
  readonly choice: ModelChoice | undefined;
  readonly transcript: CopiedTranscript | undefined;
  readonly startedBy?: DescriptionEditor | undefined;
  readonly automationId?: string | undefined;
  readonly automationName?: string | undefined;
  readonly startedByAgentId?: string | undefined;
  readonly startedAt?: number | undefined;
  readonly tile?: Actor | undefined;
  readonly pullRequest?:
    | Pick<AgentPullRequest, "number" | "title" | "state" | "checks">
    | undefined;
  readonly archivedBy?: ArchivedByReading | undefined;
  readonly repository?: string | undefined;
  readonly fromSlack?: boolean | undefined;
}

function Corner({ corner }: { corner: CardCorner }): React.JSX.Element | null {
  const now = useMinute();

  switch (corner.kind) {
    case CARD_CORNER.WORKING:
      return corner.startedAt === undefined ? null : (
        <WorkingTime startedAt={corner.startedAt} className="" />
      );
    case CARD_CORNER.ENDED:
      return (
        <>
          {corner.state}
          {corner.state === undefined || corner.at === undefined ? null : ENDED_SEPARATOR}
          {corner.at === undefined ? null : <Time at={corner.at} now={now} hint={false} />}
        </>
      );
    case CARD_CORNER.HELD:
    case CARD_CORNER.NONE:
      return null;
  }
}

function cornerSays(corner: CardCorner): boolean {
  if (corner.kind === CARD_CORNER.NONE || corner.kind === CARD_CORNER.HELD) return false;

  return corner.kind !== CARD_CORNER.WORKING || corner.startedAt !== undefined;
}

function HeldNote({ hold, own }: { hold: UsageHold; own: boolean }): React.JSX.Element {
  const now = useMinute();

  return (
    <HoverCardNote>
      {`${usageHoldTitle(undefined, hold, own)}. ${usageHoldResets(hold.resetsAt, now)}`}
    </HoverCardNote>
  );
}

export function StartedBy({
  by,
  agentId,
  automationId,
  automationName,
  at,
  models,
}: {
  by: DescriptionEditor | undefined;
  agentId: string | undefined;
  automationId: string | undefined;
  automationName: string | undefined;
  at: number | undefined;
  models: readonly CatalogModel[];
}): React.JSX.Element | null {
  const now = useMinute();
  const person = usePerson(by);
  const starter = useStartingAgent(agentId, models);
  const known = useAutomation(automationId);

  if (starter !== undefined) {
    return (
      <ProvenanceRow
        verb={PROVENANCE_VERB.STARTED}
        actor={starter.actor}
        onOpen={starter.onOpen}
        at={at}
        now={now}
      />
    );
  }

  if (known !== undefined) {
    return (
      <ProvenanceRow
        verb={PROVENANCE_VERB.STARTED}
        actor={automationActor(known.automation)}
        card={<AutomationCard automation={known.automation} workspaceName={known.workspaceName} />}
        onOpen={known.onOpen}
        at={at}
        now={now}
      />
    );
  }

  if (automationId !== undefined || automationName !== undefined) {
    return (
      <ProvenanceRow
        verb={PROVENANCE_VERB.STARTED}
        actor={namedAutomationActor(automationId, automationName)}
        at={at}
        now={now}
      />
    );
  }

  return by === undefined ? null : (
    <ProvenanceRow verb={PROVENANCE_VERB.STARTED} actor={person} at={at} now={now} />
  );
}

const FROM_SLACK_WORDS = "Started from Slack";

function RepositoryLine({ repository }: { repository: string }): React.JSX.Element {
  const pictures = useRepositoryPictures();

  return (
    <HoverCardRow
      look={HOVER_CARD_ROW_LOOK.DETAIL}
      glyph={
        <RepositoryPicture repository={repository} pictures={pictures} size={AVATAR_SIZE.MARK} />
      }
      label={<ReplayMask>{repository}</ReplayMask>}
    />
  );
}

function PullRequestRow({
  pullRequest,
}: {
  pullRequest: NonNullable<CardReading["pullRequest"]>;
}): React.JSX.Element {
  return (
    <HoverCardRow
      look={HOVER_CARD_ROW_LOOK.DETAIL}
      glyph={<PullRequestMark pullRequest={pullRequest} />}
      label={`${pullRequestNumberLabel(pullRequest)} ${pullRequest.title}`}
    />
  );
}

function ArchivedByNote({ archivedBy }: { archivedBy: ArchivedByReading }): React.JSX.Element {
  return (
    <>
      <HoverCardNote oneLine>{archivedBy.words}</HoverCardNote>
      {archivedBy.reason === undefined ? null : <HoverCardNote>{archivedBy.reason}</HoverCardNote>}
    </>
  );
}

function ActivityLine({ transcript }: { transcript: CopiedTranscript }): React.JSX.Element | null {
  const activity = latestActivity(transcript);

  if (activity === undefined) return null;

  return (
    <HoverCardNote oneLine>
      {activity.kind === LATEST_ACTIVITY.WORDS ? (
        activity.text
      ) : (
        <>
          {activity.verb}
          {activity.subject === "" ? null : " "}
          {activity.code ? <code>{activity.subject}</code> : activity.subject}
        </>
      )}
    </HoverCardNote>
  );
}

export function cardCorner(input: {
  writing: boolean;
  startedAt: number | undefined;
  movedAt: number | undefined;
  state: string | undefined;
}): CardCorner {
  const { writing, startedAt, movedAt, state } = input;

  if (writing) return { kind: CARD_CORNER.WORKING, startedAt };

  return movedAt === undefined && state === undefined
    ? { kind: CARD_CORNER.NONE }
    : { kind: CARD_CORNER.ENDED, state, at: movedAt };
}

export function lastFinished(
  messages: readonly AgentTranscriptMessage[] | undefined,
): number | undefined {
  return messages?.findLast((message) => message.finishedAt !== undefined)?.finishedAt;
}

export function delegatedChoice(
  messages: readonly AgentTranscriptMessage[] | undefined,
  callId: string,
  own: ModelChoice,
): ModelChoice | undefined {
  const call = messages
    ?.flatMap(agentParts)
    .find((part) => isDelegation(part) && part.callId === callId);

  return call === undefined || !isDelegation(call) ? undefined : delegationView(call, own).choice;
}

export function heldLatest(
  held: HeldTranscript | undefined,
  now: { writing: boolean; runStartedAt: number | undefined },
  chosen: boolean,
): readonly AgentTranscriptMessage[] | undefined {
  if (held === undefined || held.runStartedAt !== now.runStartedAt) return undefined;

  if (chosen) return held.messages;

  return !agentAtWork(held.status) && !now.writing ? held.messages : undefined;
}

export interface CardFoot {
  readonly glyph: React.ReactNode;
  readonly words: React.ReactNode;
}

export function taskFoot(words: string): CardFoot {
  return { glyph: <GLYPH.DESCRIPTION />, words };
}

export function AgentCardHead({
  name,
  untitled = false,
  models,
  tile,
  choice,
  corner,
}: {
  name: string;
  untitled?: boolean;
  models: readonly CatalogModel[];
  tile: Actor | undefined;
  choice: ModelChoice | undefined;
  corner: CardCorner;
}): React.JSX.Element {
  return (
    <>
      <HoverCardHead
        mark={tile === undefined ? undefined : <ActorMark actor={tile} size={ACTOR_SIZE.CARD} />}
        name={name}
        oneLine={untitled}
        sub={choice === undefined ? undefined : <ModelLabel choice={choice} models={models} />}
        corner={cornerSays(corner) ? <Corner corner={corner} /> : undefined}
      />
      {corner.kind === CARD_CORNER.WORKING ? (
        <VisuallyHidden>{glyphStateWords(GLYPH_STATE.WORKING, false)}</VisuallyHidden>
      ) : null}
      {corner.kind === CARD_CORNER.HELD ? <HeldNote hold={corner.hold} own={corner.own} /> : null}
    </>
  );
}

export function AgentTabCard({
  name,
  untitled = false,
  models,
  read,
  foot,
}: {
  name: string;
  untitled?: boolean;
  models: readonly CatalogModel[];
  read: () => CardReading;
  foot?: CardFoot | undefined;
}): React.JSX.Element {
  const {
    corner,
    choice,
    transcript,
    startedBy,
    startedByAgentId,
    automationId,
    automationName,
    startedAt,
    tile,
    pullRequest,
    archivedBy,
    repository,
    fromSlack,
  } = read();

  return (
    <HoverCard data-agent-card="">
      <AgentCardHead
        name={name}
        untitled={untitled}
        models={models}
        tile={tile}
        choice={choice}
        corner={corner}
      />
      <StartedBy
        by={startedBy}
        agentId={startedByAgentId}
        automationId={automationId}
        automationName={automationName}
        at={startedAt}
        models={models}
      />
      {fromSlack === true ? (
        <HoverCardRow
          look={HOVER_CARD_ROW_LOOK.DETAIL}
          glyph={<ProviderMark provider={INTEGRATION_PROVIDER.SLACK} />}
          label={FROM_SLACK_WORDS}
        />
      ) : null}
      {repository === undefined ? null : <RepositoryLine repository={repository} />}
      {pullRequest === undefined ? null : <PullRequestRow pullRequest={pullRequest} />}
      {archivedBy === undefined ? null : <ArchivedByNote archivedBy={archivedBy} />}
      {transcript === undefined ? null : <ActivityLine transcript={transcript} />}
      {foot === undefined ? null : (
        <HoverCardRow look={HOVER_CARD_ROW_LOOK.DETAIL} glyph={foot.glyph} label={foot.words} />
      )}
    </HoverCard>
  );
}

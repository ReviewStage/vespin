import {
  type AgentChangesPeople,
  type AgentPullRequest,
  CHECK_STATE,
  CHECK_SUMMARY,
  type CheckState,
  type CheckSummary,
  type GitHubPerson,
  PULL_REQUEST_STATE,
  type PullRequestReviewer,
  type PullRequestState,
} from "@repo/features/agent-wire";
import { pullRequestAddressOf } from "@repo/features/link-grammar";
import {
  PULL_REQUEST_MOMENT,
  type PullRequestMoment,
  type StandingPullRequest,
} from "@repo/features/link-standing-model";
import type { CatalogModel } from "@repo/features/models-wire";
import { CHECK_SUMMARY_WORDS, REVIEW_WORDS } from "@repo/features/pull-request-model";
import {
  CheckGlyph,
  GAP,
  HOVER_CARD_ROW_LOOK,
  HoverCard,
  HoverCardHead,
  HoverCardList,
  HoverCardRow,
  HoverCardRule,
  Inline,
  STATUS_TONE,
  type StatusTone,
  TIME_LOOK,
  Time,
  useMinute,
} from "@repo/ui";
import { useEffect } from "react";
import { ACTOR_SIZE, ActorMark, ActorRef, PROVENANCE_VERB, ProvenanceRow } from "../actor-ref.js";
import { prefetchPullRequestTab } from "../desktop/pages-on-demand.js";
import { pullRequestNumberLabel, pullRequestStateLabel } from "./agent-model.js";
import { LinesChanged } from "./agent-published.js";
import { AgentActorRef, type AgentSubject } from "./agent-ref.js";
import { PullRequestBranches } from "./pull-request-branches.js";
import { PullRequestLabels } from "./pull-request-labels.js";
import { PULL_REQUEST_TONE, PullRequestMark } from "./pull-request-mark.js";
import { useNamer } from "./pull-request-people.js";
import type { HeldPeople } from "./use-agents.js";
import { usePlaceStanding } from "./use-link-standing.js";

const MOMENT_OF_STATE = {
  [PULL_REQUEST_STATE.OPEN]: PULL_REQUEST_MOMENT.OPENED,
  [PULL_REQUEST_STATE.DRAFT]: PULL_REQUEST_MOMENT.OPENED,
  [PULL_REQUEST_STATE.MERGED]: PULL_REQUEST_MOMENT.MERGED,
  [PULL_REQUEST_STATE.CLOSED]: PULL_REQUEST_MOMENT.CLOSED,
} as const satisfies Record<PullRequestState, PullRequestMoment>;

const CHECKS_GLYPH = {
  [CHECK_SUMMARY.PASSING]: CHECK_STATE.PASSED,
  [CHECK_SUMMARY.FAILING]: CHECK_STATE.FAILED,
  [CHECK_SUMMARY.PENDING]: CHECK_STATE.PENDING,
  [CHECK_SUMMARY.NONE]: undefined,
} as const satisfies Record<CheckSummary, CheckState | undefined>;

const SEPARATOR = " · ";

const REVIEWERS_LABEL = "Reviewers";

export interface CardedPullRequest {
  readonly number: number;
  readonly title: string;
  readonly state: PullRequestState;
  readonly queued?: true;
  readonly url?: string | undefined;
  readonly checks?: CheckSummary | undefined;
}

export interface PullRequestAgent {
  readonly subject: AgentSubject;
  readonly models: readonly CatalogModel[] | undefined;
  readonly onOpen: () => void;
}

export function peopleOf(
  held: HeldPeople | undefined,
  pullRequest: Pick<AgentPullRequest, "url">,
): AgentChangesPeople | undefined {
  return held?.url === pullRequest.url ? held.people : undefined;
}

function headAge(
  pullRequest: CardedPullRequest,
  when: StandingPullRequest["when"],
): React.JSX.Element | null {
  if (when === undefined || when.moment !== MOMENT_OF_STATE[pullRequest.state]) return null;

  return (
    <>
      {SEPARATOR}
      <Time at={when.at} look={TIME_LOOK.AGO} hint={false} />
    </>
  );
}

function pullRequestKey(pullRequest: CardedPullRequest): string {
  const repository =
    pullRequest.url === undefined ? undefined : pullRequestAddressOf(pullRequest.url)?.repository;

  return `${repository ?? ""}${pullRequestNumberLabel(pullRequest)}`;
}

function standingTone(pullRequest: CardedPullRequest): StatusTone {
  return pullRequest.queued === true ? STATUS_TONE.ATTENTION : PULL_REQUEST_TONE[pullRequest.state];
}

function ChecksRow({ pullRequest }: { pullRequest: CardedPullRequest }): React.JSX.Element | null {
  const { state, checks } = pullRequest;
  const open = state === PULL_REQUEST_STATE.OPEN || state === PULL_REQUEST_STATE.DRAFT;
  const glyph = checks === undefined ? undefined : CHECKS_GLYPH[checks];

  if (!open || checks === undefined || glyph === undefined) return null;

  return (
    <HoverCardRow
      look={HOVER_CARD_ROW_LOOK.DETAIL}
      glyph={<CheckGlyph state={glyph} />}
      label={`Checks ${CHECK_SUMMARY_WORDS[checks]}`}
    />
  );
}

function BranchRow({
  branches,
  lines,
}: {
  branches: StandingPullRequest["branches"];
  lines: StandingPullRequest["lines"];
}): React.JSX.Element | null {
  if (branches === undefined && lines === undefined) return null;

  return (
    <Inline gap={GAP.CONTROL} className="pull-request-card-branches min-w-0">
      {branches === undefined ? null : (
        <span className="inline-flex min-w-0 -ms-chip-lead">
          <PullRequestBranches base={branches.base} head={branches.head} />
        </span>
      )}
      {lines === undefined ? null : (
        <LinesChanged additions={lines.additions} deletions={lines.deletions} />
      )}
    </Inline>
  );
}

export function OpenedByRow({
  opener,
  when,
}: {
  opener: GitHubPerson;
  when?: StandingPullRequest["when"];
}): React.JSX.Element {
  const actor = useNamer()(opener);
  const now = useMinute();

  return (
    <ProvenanceRow
      verb={PROVENANCE_VERB.OPENED}
      actor={actor}
      at={when?.moment === PULL_REQUEST_MOMENT.OPENED ? when.at : undefined}
      now={now}
    />
  );
}

function OpenedFoot({
  opener,
  agent,
}: {
  opener: GitHubPerson | undefined;
  agent: PullRequestAgent | undefined;
}): React.JSX.Element | null {
  const name = useNamer();
  const person = opener === undefined ? undefined : name(opener);

  const agentRef =
    agent === undefined ? null : (
      <AgentActorRef subject={agent.subject} models={agent.models} onOpen={agent.onOpen} nameOnly />
    );

  const agentMark =
    agent === undefined ? null : <ActorMark actor={agent.subject.tile} size={ACTOR_SIZE.INLINE} />;

  if (person === undefined) {
    return agent === undefined ? null : (
      <HoverCardRow
        data-pull-request-opener=""
        look={HOVER_CARD_ROW_LOOK.DETAIL}
        glyph={agentMark}
        label={
          <>
            {"Opened by "}
            {agentRef}
          </>
        }
      />
    );
  }

  return (
    <>
      <HoverCardRow
        data-pull-request-opener=""
        look={HOVER_CARD_ROW_LOOK.DETAIL}
        glyph={<ActorMark actor={person} size={ACTOR_SIZE.INLINE} />}
        label={
          <>
            {"Opened by "}
            <ActorRef actor={person} sentence nameOnly />
          </>
        }
      />
      {agent === undefined ? null : (
        <HoverCardRow
          data-pull-request-agent=""
          look={HOVER_CARD_ROW_LOOK.DETAIL}
          glyph={agentMark}
          label={
            <>
              {"via "}
              {agentRef}
            </>
          }
        />
      )}
    </>
  );
}

function ReviewerRow({ reviewer }: { reviewer: PullRequestReviewer }): React.JSX.Element {
  const actor = useNamer()(reviewer.by);

  return (
    <li>
      <HoverCardRow
        glyph={<ActorMark actor={actor} size={ACTOR_SIZE.INLINE} />}
        label={<ActorRef actor={actor} nameOnly />}
        end={REVIEW_WORDS[reviewer.state]}
      />
    </li>
  );
}

export function PullRequestCard({
  pullRequest,
  place,
  agent,
  reviewers,
  ...given
}: {
  pullRequest: CardedPullRequest;
  place: { readonly taskId: string | null; readonly workspaceId?: string | undefined };
  lines?: StandingPullRequest["lines"];
  when?: StandingPullRequest["when"];
  branches?: StandingPullRequest["branches"];
  labels?: StandingPullRequest["labels"] | undefined;
  opener?: GitHubPerson | undefined;
  agent?: PullRequestAgent | undefined;
  reviewers?: readonly PullRequestReviewer[] | undefined;
}): React.JSX.Element {
  const owned = agent !== undefined;
  useEffect(() => {
    if (owned) prefetchPullRequestTab();
  }, [owned]);
  const standing = usePlaceStanding(place, pullRequest.url);
  const read = standing?.pullRequest;
  const lines = given.lines ?? read?.lines;
  const when = given.when ?? read?.when;
  const branches = given.branches ?? read?.branches;
  const labels = given.labels ?? read?.labels ?? [];
  const opener = given.opener ?? standing?.opener;
  const listed = reviewers ?? [];
  const marked = { ...pullRequest, checks: pullRequest.checks ?? CHECK_SUMMARY.NONE };

  return (
    <HoverCard data-pull-request-card="">
      <HoverCardHead
        glyph={<PullRequestMark pullRequest={marked} />}
        name={pullRequest.title}
        sub={
          <span>
            {pullRequestKey(pullRequest)}
            {headAge(pullRequest, when)}
          </span>
        }
        corner={pullRequestStateLabel(pullRequest)}
        cornerTone={standingTone(pullRequest)}
      />
      <ChecksRow pullRequest={pullRequest} />
      <BranchRow branches={branches} lines={lines} />
      <PullRequestLabels labels={labels} />
      {listed.length === 0 ? null : (
        <>
          <HoverCardRule />
          <HoverCardList label={REVIEWERS_LABEL}>
            {listed.map((reviewer) => (
              <ReviewerRow key={reviewer.by.login} reviewer={reviewer} />
            ))}
          </HoverCardList>
        </>
      )}
      {opener === undefined && agent === undefined ? null : (
        <>
          <HoverCardRule />
          <OpenedFoot opener={opener} agent={agent} />
        </>
      )}
    </HoverCard>
  );
}

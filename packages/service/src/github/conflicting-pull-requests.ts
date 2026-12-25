import type { RedPullRequestCandidate } from "@repo/database/models/red-pull-requests";
import { repositoryParts } from "@repo/wire";
import { Schema } from "effect";

const MERGEABILITY_OPERATION = "PullRequestMergeability";

const OPEN_STATE = "OPEN";

const MERGEABLE = {
  CONFLICTING: "CONFLICTING",
} as const;

const NOTICE_KEY = "conflicting-pull-request";

export function mergeabilityQuery(count: number): string {
  const indices = Array.from({ length: count }, (_, index) => index);
  const variables = indices.map((index) => `$n${index}: Int!`).join(", ");

  const fields = indices
    .map(
      (index) =>
        `    p${index}: pullRequest(number: $n${index}) { number state headRefOid mergeable }`,
    )
    .join("\n");

  return `query ${MERGEABILITY_OPERATION}($owner: String!, $name: String!, ${variables}) {
  repository(owner: $owner, name: $name) {
${fields}
  }
}`;
}

export function mergeabilityVariables(
  fullName: string,
  numbers: readonly number[],
): Readonly<Record<string, string | number>> {
  const { owner, repo: name } = repositoryParts(fullName);

  return Object.fromEntries([
    ["owner", owner],
    ["name", name],
    ...numbers.map((number, index) => [`n${index}`, number] as const),
  ]);
}

const PullRequestStandingSchema = Schema.Struct({
  number: Schema.Int,
  state: Schema.String,
  headRefOid: Schema.String,
  mergeable: Schema.String,
});

export type PullRequestStanding = typeof PullRequestStandingSchema.Type;

export const MergeabilityAnswerSchema = Schema.Struct({
  repository: Schema.NullOr(Schema.Record(Schema.String, Schema.NullOr(PullRequestStandingSchema))),
});

export function standingsOf(
  answer: typeof MergeabilityAnswerSchema.Type | undefined,
): readonly PullRequestStanding[] {
  return Object.values(answer?.repository ?? {}).filter(
    (standing): standing is PullRequestStanding => standing !== null,
  );
}

export interface ConflictingPullRequest {
  readonly candidate: RedPullRequestCandidate;
  readonly headSha: string;
  readonly clientKey: string;
}

export function conflictingPullRequests(
  candidates: readonly RedPullRequestCandidate[],
  standings: readonly PullRequestStanding[],
): readonly ConflictingPullRequest[] {
  const byNumber = new Map(standings.map((standing) => [standing.number, standing]));

  return candidates.flatMap((candidate) => {
    const standing = byNumber.get(candidate.number);

    if (
      standing === undefined ||
      standing.state !== OPEN_STATE ||
      standing.mergeable !== MERGEABLE.CONFLICTING
    ) {
      return [];
    }

    return [
      {
        candidate,
        headSha: standing.headRefOid,
        clientKey: JSON.stringify([
          NOTICE_KEY,
          candidate.organizationId,
          candidate.repository.toLowerCase(),
          candidate.number,
          standing.headRefOid,
        ]),
      },
    ];
  });
}

export function conflictingPullRequestText({ candidate }: ConflictingPullRequest): string {
  const link = `[${candidate.repository}#${candidate.number}](${candidate.url})`;

  return [
    `${link} on your task "${candidate.taskName}" (task id ${candidate.taskId}) conflicts with its base branch on GitHub, so it cannot merge, and no agent is working on it.`,
    `Wake its agent ${candidate.agentId} to bring in its base branch and resolve the conflict, or start an agent on the task to do it, or close the pull request if it is no longer wanted.`,
  ].join("\n\n");
}

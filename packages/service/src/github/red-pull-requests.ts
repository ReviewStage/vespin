import type { RedPullRequestCandidate } from "@repo/database/models/red-pull-requests";
import { CHECK_STATE, PULL_REQUEST_STATE, type PullRequestState } from "@repo/features/agent-wire";
import { Duration } from "effect";

export const RED_PULL_REQUEST = {
  RED_FOR: Duration.hours(24),
  CHECKS_NAMED: 3,
} as const;

const RED_FOR_MS = Duration.toMillis(RED_PULL_REQUEST.RED_FOR);

const DAY_MS = Duration.toMillis(Duration.days(1));

export interface RedPullRequestCheck {
  readonly name: string;
  readonly state: string;
  readonly completedAt: number | null;
}

export interface RedPullRequestRead {
  readonly candidate: RedPullRequestCandidate;
  readonly state: PullRequestState;
  readonly checks: readonly RedPullRequestCheck[];
}

export interface RedPullRequest {
  readonly organizationId: string;
  readonly repository: string;
  readonly number: number;
  readonly title: string;
  readonly url: string;
  readonly agentId: string;
  readonly taskId: string;
  readonly taskName: string;
  readonly redSince: number;
  readonly failing: readonly string[];
}

export interface ManagerRedPullRequests {
  readonly managerAgentId: string;
  readonly managerUserId: string;
  readonly pullRequests: readonly RedPullRequest[];
}

function pullRequestKey(candidate: RedPullRequestCandidate): string {
  return JSON.stringify([
    candidate.organizationId,
    candidate.repository.toLowerCase(),
    candidate.number,
  ]);
}

function redOf(read: RedPullRequestRead, now: number): RedPullRequest | undefined {
  if (read.state !== PULL_REQUEST_STATE.OPEN) return undefined;
  const failed = read.checks.filter((check) => check.state === CHECK_STATE.FAILED);
  const times = failed.flatMap((check) => (check.completedAt === null ? [] : [check.completedAt]));

  if (times.length === 0) return undefined;
  const redSince = Math.min(...times);

  if (now - redSince < RED_FOR_MS) return undefined;
  const { candidate } = read;

  return {
    organizationId: candidate.organizationId,
    repository: candidate.repository,
    number: candidate.number,
    title: candidate.title,
    url: candidate.url,
    agentId: candidate.agentId,
    taskId: candidate.taskId,
    taskName: candidate.taskName,
    redSince,
    failing: [...new Set(failed.map((check) => check.name))],
  };
}

export function redPullRequestsByManager(
  reads: readonly RedPullRequestRead[],
  now: number,
): readonly ManagerRedPullRequests[] {
  const seen = new Set<string>();
  const byManager = new Map<string, ManagerRedPullRequests>();

  for (const read of reads) {
    const key = pullRequestKey(read.candidate);

    if (seen.has(key)) continue;
    const red = redOf(read, now);

    if (red === undefined) continue;
    seen.add(key);
    const { managerAgentId, managerUserId } = read.candidate;
    const kept = byManager.get(managerAgentId);

    byManager.set(managerAgentId, {
      managerAgentId,
      managerUserId,
      pullRequests: [...(kept?.pullRequests ?? []), red],
    });
  }

  return [...byManager.values()].map((each) => ({
    ...each,
    pullRequests: each.pullRequests.toSorted((one, other) => one.redSince - other.redSince),
  }));
}

function redForWords(ms: number): string {
  const days = Math.floor(ms / DAY_MS);

  return days <= 1 ? "over a day" : `${days} days`;
}

function failingWords(failing: readonly string[]): string {
  const named = failing.slice(0, RED_PULL_REQUEST.CHECKS_NAMED).join(", ");
  const more = failing.length - RED_PULL_REQUEST.CHECKS_NAMED;

  return more > 0 ? `${named} and ${more} more` : named;
}

function lineOf(red: RedPullRequest, now: number): string {
  const title = red.title === "" ? "" : ` ${red.title}`;
  const link = `[${red.repository}#${red.number}${title}](${red.url})`;

  return `- ${link}: red for ${redForWords(now - red.redSince)} (${failingWords(red.failing)}). Task "${red.taskName}" (task id ${red.taskId}), agent ${red.agentId}.`;
}

export function redPullRequestsText(pullRequests: readonly RedPullRequest[], now: number): string {
  return [
    "These pull requests on your tasks have had failing checks for over a day, and no agent is working on them. Get each one moving (wake or start an agent on it, or close it), or say why it waits.",
    pullRequests.map((red) => lineOf(red, now)).join("\n"),
  ].join("\n\n");
}

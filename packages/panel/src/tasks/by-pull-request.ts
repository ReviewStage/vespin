import type { NumberedAddress } from "@repo/features/link-grammar";

export type ByPullRequest<V> = ReadonlyMap<string, ReadonlyMap<number, V>>;

export const NO_PULL_REQUESTS_KEPT: ByPullRequest<never> = new Map();

export function ofPullRequest<V>(
  kept: ByPullRequest<V>,
  pullRequest: NumberedAddress,
): V | undefined {
  return kept.get(pullRequest.repository.toLowerCase())?.get(pullRequest.number);
}

export function withPullRequest<V>(
  kept: ByPullRequest<V>,
  pullRequest: NumberedAddress,
  value: V | undefined,
): ByPullRequest<V> {
  const repository = pullRequest.repository.toLowerCase();
  const ofRepository = new Map(kept.get(repository));

  if (value === undefined) ofRepository.delete(pullRequest.number);
  else ofRepository.set(pullRequest.number, value);
  const next = new Map(kept);

  if (ofRepository.size === 0) next.delete(repository);
  else next.set(repository, ofRepository);

  return next;
}

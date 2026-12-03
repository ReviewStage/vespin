import { type NumberedAddress, pullRequestAddressOf } from "@repo/features/link-grammar";
import type { RepositoryChangesAnswerView } from "@repo/features/pull-request-view";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useCallback } from "react";
import { heldChangesQueryOptions } from "./agent-reads.js";
import type { HeldPeople } from "./use-agents.js";

type ChangesRead = Exclude<RepositoryChangesAnswerView, { readonly failure: unknown }>;

function heldPeopleOf(answer: ChangesRead): HeldPeople | undefined {
  if (answer.pullRequest === null) return undefined;
  const { url, files: _files, truncated: _truncated, ...people } = answer.pullRequest;

  return { url, people };
}

export function changesAddressOf(url: string | undefined): NumberedAddress | undefined {
  return url === undefined ? undefined : pullRequestAddressOf(url);
}

export function useChangesPeople(pullRequest: NumberedAddress | undefined): HeldPeople | undefined {
  return useQuery({
    ...heldChangesQueryOptions(pullRequest ?? { repository: "", number: 0 }),
    enabled: false,
    select: heldPeopleOf,
  }).data;
}

export function useChangesPeopleOf<K>(
  pullRequests: readonly (readonly [K, NumberedAddress])[],
): ReadonlyMap<K, HeldPeople> {
  const combine = useCallback(
    (results: readonly { readonly data?: HeldPeople | undefined }[]) => {
      const people = new Map<K, HeldPeople>();
      results.forEach((result, at) => {
        const entry = pullRequests[at];

        if (entry !== undefined && result.data !== undefined) people.set(entry[0], result.data);
      });

      return people;
    },
    [pullRequests],
  );

  return useQueries({
    queries: pullRequests.map(([, pullRequest]) => ({
      ...heldChangesQueryOptions(pullRequest),
      enabled: false,
      select: heldPeopleOf,
    })),
    combine,
  });
}

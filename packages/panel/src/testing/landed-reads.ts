import type { EnsureQueryDataOptions, QueryClient, QueryKey } from "@tanstack/react-query";
import { Effect } from "effect";
import { afterAll } from "vitest";

interface LandedRead {
  readonly queryKey: QueryKey;
  readonly data: unknown;
}

const landed: LandedRead[] = [];

afterAll(() => {
  landed.length = 0;
});

export function landRead<A, Key extends QueryKey>(
  client: QueryClient,
  query: EnsureQueryDataOptions<A, Error, A, Key>,
): Effect.Effect<A, Error> {
  return Effect.tryPromise({
    try: () => client.ensureQueryData(query),
    catch: (cause) =>
      cause instanceof Error ? cause : new Error("The chunk could not be had.", { cause }),
  }).pipe(
    Effect.tap((data) =>
      Effect.sync(() => {
        landed.push({ queryKey: query.queryKey, data });
      }),
    ),
  );
}

export function seedLanded(client: QueryClient): void {
  for (const read of landed) client.setQueryData(read.queryKey, read.data);
}

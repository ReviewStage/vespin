import type { GitHubFailure } from "@repo/github";
import { repositoryParts } from "@repo/wire";
import { Effect, Option, Schema } from "effect";
import { type GitHubBearer, githubRead, readOptional } from "../../github/github-app.js";

const CLOSING_REFERENCE =
  /(?<![\p{L}\p{N}_])(?:close[sd]?|fix(?:e[sd])?|resolve[sd]?)(?::[ \t]*|[ \t]+)(?:([A-Za-z0-9-]+\/[A-Za-z0-9_.-]+))?#(\d+)(?![\p{L}\p{N}_])/giu;

export interface ClosingReference {
  readonly phrase: string;
  readonly repository: string | undefined;
  readonly number: number;
}

export function closingReferences(text: string): readonly ClosingReference[] {
  return [...text.matchAll(CLOSING_REFERENCE)].map((match) => ({
    phrase: match[0],
    repository: match[1],
    number: Number(match[2]),
  }));
}

export function plainReference(reference: ClosingReference): string {
  return `see ${reference.repository ?? ""}#${reference.number}`;
}

const PULL_REQUEST_STATE = { OPEN: "open" } as const;

const StateSchema = Schema.Struct({ state: Schema.String });

const isOpenPullRequest = (bearer: GitHubBearer, fullName: string, number: number) =>
  readOptional(
    githubRead(
      bearer.client.request("GET /repos/{owner}/{repo}/pulls/{pull_number}", {
        ...repositoryParts(fullName),
        pull_number: number,
      }),
      StateSchema,
    ),
  ).pipe(Effect.map(Option.exists((pullRequest) => pullRequest.state === PULL_REQUEST_STATE.OPEN)));

export const closedOpenPullRequest = /* @__PURE__ */ Effect.fn("web/closedOpenPullRequest")(
  function* (
    bearer: GitHubBearer,
    fullName: string,
    body: string,
  ): Effect.fn.Return<ClosingReference | undefined, GitHubFailure> {
    const asked = new Map<string, Set<number>>();

    for (const reference of closingReferences(body)) {
      const repository = reference.repository ?? fullName;
      const numbers = asked.get(repository.toLowerCase()) ?? new Set<number>();

      if (numbers.has(reference.number)) continue;
      asked.set(repository.toLowerCase(), numbers.add(reference.number));

      if (yield* isOpenPullRequest(bearer, repository, reference.number)) return reference;
    }

    return undefined;
  },
);

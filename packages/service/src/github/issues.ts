import {
  type GitHubIssueSummary,
  ISSUE_STATE,
  type IssueState,
} from "@repo/features/github-repositories-wire";
import type { GitHubFailure } from "@repo/github";
import { repositoryParts } from "@repo/wire";
import { Effect, Option, Schema } from "effect";
import { type GitHubBearer, githubRead, readOptional } from "./github-app.js";
import { GitHubOpenerSchema, openerFieldsOf } from "./pull-requests.js";

const GONE = 410;

const GITHUB_CLOSED = "closed";
const NOT_PLANNED_REASONS: ReadonlySet<string> = new Set(["not_planned", "duplicate"]);

const IssueSchema = Schema.Struct({
  number: Schema.Number,
  title: Schema.String,
  html_url: Schema.String,
  state: Schema.String,
  state_reason: Schema.optional(Schema.NullOr(Schema.String)),
  user: Schema.optional(Schema.NullOr(GitHubOpenerSchema)),
  pull_request: Schema.optional(Schema.Unknown),
});

function stateOf(record: typeof IssueSchema.Type): IssueState {
  if (record.state !== GITHUB_CLOSED) return ISSUE_STATE.OPEN;

  return NOT_PLANNED_REASONS.has(record.state_reason ?? "")
    ? ISSUE_STATE.NOT_PLANNED
    : ISSUE_STATE.CLOSED;
}

export function issueByNumber(
  bearer: GitHubBearer,
  fullName: string,
  number: number,
): Effect.Effect<Option.Option<GitHubIssueSummary>, GitHubFailure> {
  const read = githubRead(
    bearer.client.request("GET /repos/{owner}/{repo}/issues/{issue_number}", {
      ...repositoryParts(fullName),
      issue_number: number,
    }),
    IssueSchema,
  );

  return readOptional(read).pipe(
    Effect.catchTag("GitHubRejected", (rejected) =>
      rejected.status === GONE
        ? Effect.succeed(Option.none<typeof IssueSchema.Type>())
        : Effect.fail(rejected),
    ),
    Effect.map(
      Option.flatMap((record) =>
        record.pull_request === undefined
          ? Option.some<GitHubIssueSummary>({
              number: record.number,
              title: record.title,
              url: record.html_url,
              state: stateOf(record),
              ...openerFieldsOf(record.user),
            })
          : Option.none(),
      ),
    ),
  );
}

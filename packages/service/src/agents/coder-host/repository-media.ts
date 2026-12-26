import type { StoreFailure } from "@repo/database/core/query";
import { readAgentRepositories } from "@repo/database/models/agent-repositories";
import {
  hasRepository,
  readAgentOfConversation,
  worksAcrossWorkspace,
} from "@repo/database/models/agent-store";
import type { ConversationTarget } from "@repo/database/models/writer";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { mediaTypeOf } from "@repo/features/conversation-picture-wire";
import { repositoryParts } from "@repo/wire";
import { Effect, Option, Predicate, Result } from "effect";
import { GitHubApp, type GitHubBearer, readStream } from "../../github/github-app.js";
import { GIT_CREDENTIAL_ACCESS } from "../github-credential.js";
import { CODER_REFUSAL } from "./bounds.js";
import { agentRepositoryToken, type CheckoutServices } from "./checkout.js";
import { readImageStream, STREAM_REFUSAL } from "./inbox-image.js";

export const ASSETS_BRANCH = "pr-assets";

const RAW_CONTENTS = "application/vnd.github.raw";

const REPOSITORY_MEDIA_REFUSAL = {
  NOT_WORKED_IN: "Not shown: name repository as one you work in:",
  NOT_ON_ACCOUNT: "Not shown: name repository as one of your workspace's GitHub account,",
  NO_INSTALLATION: "Not shown: your workspace connects no GitHub installation to read from.",
  NO_FILE: "Not shown: no such file in that repository at that ref:",
  UNREADABLE:
    "Not shown: GitHub could not be asked for that file just now. The call may be made again:",
} as const;

export interface RepositoryReach {
  readonly bearer: GitHubBearer;
  readonly fullName: string;
}

export type RepositoryReachDoor = (
  named: string,
) => Effect.Effect<Result.Result<RepositoryReach, string>, StoreFailure, CheckoutServices>;

const sameName = (left: string, right: string) => left.toLowerCase() === right.toLowerCase();

const managerReach = Effect.fnUntraced(function* (organizationId: string, named: string) {
  const app = yield* GitHubApp;
  const minted = yield* Effect.result(app.workspaceReadToken(organizationId));

  if (Result.isFailure(minted)) return Result.fail(CODER_REFUSAL.GITHUB_UNAVAILABLE);

  if (Option.isNone(minted.success)) return Result.fail(REPOSITORY_MEDIA_REFUSAL.NO_INSTALLATION);
  const { bearer, account } = minted.success.value;

  if (account !== undefined && !sameName(repositoryParts(named).owner, account)) {
    return Result.fail(`${REPOSITORY_MEDIA_REFUSAL.NOT_ON_ACCOUNT} \`${account}\`.`);
  }

  return Result.succeed<RepositoryReach>({ bearer, fullName: named });
});

export const repositoryReachOf = /* @__PURE__ */ Effect.fn("web/repositoryMediaReach")(function* (
  target: ConversationTarget,
  named: string,
): Effect.fn.Return<Result.Result<RepositoryReach, string>, StoreFailure, CheckoutServices> {
  const found = yield* readAgentOfConversation(target.userId, target.conversationId);

  if (Option.isNone(found)) return Result.fail(CODER_REFUSAL.NO_AGENT);
  const agent = found.value;

  if (agent.kind === AGENT_KIND.MANAGER) {
    return yield* managerReach(agent.organizationId, named);
  }

  const listed = (yield* readAgentRepositories(target.userId, agent.id)).map(
    (each) => each.repository,
  );

  const worked = listed.length === 0 && hasRepository(agent) ? [agent.repository] : listed;

  const chosen = worksAcrossWorkspace(agent) ? named : worked.find((each) => sameName(each, named));

  if (chosen === undefined) {
    const names = worked.map((each) => `\`${each}\``).join(", ");

    return Result.fail(`${REPOSITORY_MEDIA_REFUSAL.NOT_WORKED_IN} ${names}.`);
  }

  const minted = yield* Effect.result(
    agentRepositoryToken(target, agent, chosen, GIT_CREDENTIAL_ACCESS.READ),
  );

  if (Result.isFailure(minted)) return Result.fail(minted.failure.reason);
  const { bearer, fullName } = minted.success;

  return Result.succeed<RepositoryReach>({ bearer, fullName });
});

export interface RepositoryMediaTerms<Type extends string> {
  readonly maxBytes: number;
  readonly sniff: (head: Uint8Array) => Type | undefined;
  readonly refusals: { readonly NOT_IMAGE: string; readonly TOO_LARGE: string };
}

export interface RepositoryMedia<Type extends string> {
  readonly contentType: Type;
  readonly bytes: Uint8Array;
}

function bytesOnly(body: ReadableStream<unknown>): ReadableStream<Uint8Array> {
  return body.pipeThrough(
    new TransformStream<unknown, Uint8Array>({
      transform: (chunk, controller) => {
        if (Predicate.isUint8Array(chunk)) controller.enqueue(chunk);
      },
    }),
  );
}

export function repositoryFileLabel(reach: RepositoryReach, ref: string, path: string): string {
  return `${path} (in ${reach.fullName} at ${ref})`;
}

export const readRepositoryMedia = /* @__PURE__ */ Effect.fn("web/readRepositoryMedia")(function* <
  Type extends string,
>(
  reach: RepositoryReach,
  ref: string,
  path: string,
  terms: RepositoryMediaTerms<Type>,
): Effect.fn.Return<Result.Result<RepositoryMedia<Type>, string>> {
  const label = repositoryFileLabel(reach, ref, path);
  const refused = (refusal: string) => Result.fail(`${refusal} ${label}`);

  const answered = yield* Effect.result(
    reach.bearer.client.request("GET /repos/{owner}/{repo}/contents/{path}", {
      ...repositoryParts(reach.fullName),
      path: path.replace(/^\/+/u, ""),
      ref,
      headers: { accept: RAW_CONTENTS },
      parseSuccessResponseBody: false,
    }),
  );

  if (Result.isFailure(answered)) {
    return refused(
      Predicate.isTagged(answered.failure, "GitHubNotFound")
        ? REPOSITORY_MEDIA_REFUSAL.NO_FILE
        : REPOSITORY_MEDIA_REFUSAL.UNREADABLE,
    );
  }

  const { headers } = answered.success;

  if (mediaTypeOf(headers["content-type"]) !== RAW_CONTENTS) {
    return refused(REPOSITORY_MEDIA_REFUSAL.NO_FILE);
  }

  if (Number(headers["content-length"] ?? "0") > terms.maxBytes) {
    return refused(terms.refusals.TOO_LARGE);
  }

  const read = yield* readStream(answered.success).pipe(
    Effect.flatMap((body) => readImageStream(bytesOnly(body), terms.maxBytes, terms.sniff)),
    Effect.result,
  );

  if (Result.isFailure(read)) return refused(REPOSITORY_MEDIA_REFUSAL.UNREADABLE);

  if (Result.isFailure(read.success)) {
    return refused(
      read.success.failure === STREAM_REFUSAL.TOO_LARGE
        ? terms.refusals.TOO_LARGE
        : terms.refusals.NOT_IMAGE,
    );
  }

  return Result.succeed(read.success.success);
});

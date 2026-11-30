/**
 * bearer.ts -- the runner's bearer at our MCP server: kept as its digest, and admitting the agent's conversation the digest names.
 *
 * A native harness's runner is handed one bearer for its agent's session,
 * which it presents as `Authorization: Bearer` on every call to the server.
 * The store keeps its SHA-256 alone, on the agent's row
 * (`agent.runner_token_hash`), so a read of the row cannot be replayed
 * as the bearer. A bearer whose digest no standing agent holds, a retired
 * one's among them, admits nothing.
 *
 * A launch is named by its number (`agent.runner_launch`) on every URL the
 * service hands its runner (`launchUrl`), because a bearer alone does not
 * tell launches apart: a sandbox holds one swap of it at its firewall, so a
 * runner a newer launch replaced in the same sandbox posts under the newer
 * bearer once its swap stands. A post that names no launch, or one other
 * than the one its bearer was recorded as, admits nothing.
 */

import { createHash } from "node:crypto";
import type { DatabaseServices } from "@repo/database/core/query";
import {
  type AgentStoreEffect,
  readRunnerTokenConversation,
} from "@repo/database/models/agent-store";
import { Effect, Option } from "effect";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../../http/http-effect.js";
import type { AdmittedConversation } from "../sessions/admitted-conversation.js";

/** What a bearer header leads with before the bearer. */
export const BEARER_PREFIX = "Bearer ";

/** The query parameter a runner's URLs name its launch by. */
const RUNNER_LAUNCH_PARAM = "runnerLaunch";

/** An agent's conversation as its runner's bearer admits it, and the launch that bearer was recorded as (`agent.runner_launch`). */
export interface AdmittedRunner extends AdmittedConversation {
  readonly launch: number;
}

/** The digest the store keeps of a runner's bearer, which a launch records and every call compares: its SHA-256, in hex. */
export function runnerTokenDigest(bearer: string): string {
  return createHash("sha256").update(bearer).digest("hex");
}

/** The bearer a request presents; nothing where it presents none, or an empty one. */
export function presentedBearer(request: Request): string | undefined {
  const authorization = request.headers.get("authorization") ?? "";

  if (!authorization.startsWith(BEARER_PREFIX)) return undefined;
  const bearer = authorization.slice(BEARER_PREFIX.length).trim();

  return bearer.length > 0 ? bearer : undefined;
}

/** A URL handed to a launch's runner, naming the launch, so each of its posts names it. */
export function launchUrl(url: string, launch: number): string {
  const named = new URL(url);
  named.searchParams.set(RUNNER_LAUNCH_PARAM, String(launch));

  return named.href;
}

/** The launch a request names, as its URL spells it; nothing where it names none. */
export function presentedLaunch(request: Request): string | undefined {
  return new URL(request.url).searchParams.get(RUNNER_LAUNCH_PARAM) ?? undefined;
}

/**
 * The agent's conversation the bearer stands for, admitted as its starter:
 * the account that opened it is the caller, so the tools run as the
 * developer who started the agent, with its conversation's context, and
 * the launch the bearer was recorded as; nothing for a bearer no standing
 * agent holds. Our MCP server admits a call on this alone, since the URL
 * it hands a runner names no launch; a native-events request must also
 * name the launch (`admitRunnerRequest`).
 */
export function admitRunnerBearer(bearer: string): AgentStoreEffect<Option.Option<AdmittedRunner>> {
  return Effect.map(
    readRunnerTokenConversation(runnerTokenDigest(bearer)),
    Option.map(
      (row): AdmittedRunner => ({
        caller: row.userId,
        target: { userId: row.userId, conversationId: row.conversationId },
        runtimeSessionId: row.runtimeSessionId ?? undefined,
        timeZone: undefined,
        launch: row.launch,
      }),
    ),
  );
}

/** A native-events request as its bearer admitted it: the bearer, which a held read reads again, and the runner it stands for. */
export interface AdmittedRunnerRequest {
  readonly bearer: string;
  readonly runner: AdmittedRunner;
}

/**
 * The runner a native-events request is admitted as, by the bearer it
 * presents and the launch its URL names: refused as an invalid token where
 * it presents no bearer or names no launch, where the store admits none,
 * or where the launch it names is not the one its bearer was recorded as,
 * and as unavailable where the store could not answer.
 */
export function admitRunnerRequest(
  request: Request,
): Effect.Effect<AdmittedRunnerRequest, HostedRefusal, DatabaseServices> {
  return Effect.gen(function* () {
    const bearer = presentedBearer(request);
    const named = presentedLaunch(request);

    if (bearer === undefined || named === undefined) {
      return yield* Effect.fail(HOSTED_REFUSAL.INVALID_TOKEN);
    }

    const admitted = yield* hostedStoreOrUnavailable(admitRunnerBearer(bearer));

    if (Option.isNone(admitted) || String(admitted.value.launch) !== named) {
      return yield* Effect.fail(HOSTED_REFUSAL.INVALID_TOKEN);
    }

    return { bearer, runner: admitted.value };
  });
}

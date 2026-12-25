import { createHash } from "node:crypto";
import { Database, type DatabaseServices } from "@repo/database/core/query";
import { type ScopedDatabase, scopedDb } from "@repo/database/core/scoped-db";
import {
  type AgentStoreEffect,
  readRunnerTokenConversation,
} from "@repo/database/models/agent-store";
import { Viewer } from "@repo/wire";
import { Effect, Option } from "effect";
import {
  HOSTED_REFUSAL,
  type HostedRefusal,
  hostedStoreOrUnavailable,
} from "../../http/http-effect.js";
import type { AdmittedConversation } from "../sessions/admitted-conversation.js";

const BEARER_PREFIX = "Bearer ";

const RUNNER_LAUNCH_PARAM = "runnerLaunch";

export interface AdmittedRunner extends AdmittedConversation {
  readonly launch: number;
}

export function runnerTokenDigest(bearer: string): string {
  return createHash("sha256").update(bearer).digest("hex");
}

export function presentedBearer(request: Request): string | undefined {
  const authorization = request.headers.get("authorization") ?? "";

  if (!authorization.startsWith(BEARER_PREFIX)) return undefined;
  const bearer = authorization.slice(BEARER_PREFIX.length).trim();

  return bearer.length > 0 ? bearer : undefined;
}

export function launchUrl(url: string, launch: number): string {
  const named = new URL(url);
  named.searchParams.set(RUNNER_LAUNCH_PARAM, String(launch));

  return named.href;
}

function presentedLaunch(request: Request): string | undefined {
  return new URL(request.url).searchParams.get(RUNNER_LAUNCH_PARAM) ?? undefined;
}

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

export interface AdmittedRunnerRequest {
  readonly bearer: string;
  readonly runner: AdmittedRunner;
  readonly viewer: Viewer;
  readonly db: ScopedDatabase;
}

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

    const runner = admitted.value;
    const viewer = Viewer.cases.Runner.make(runner.target);

    return { bearer, runner, viewer, db: scopedDb(yield* Database).for(viewer) };
  });
}

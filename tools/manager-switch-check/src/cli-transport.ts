/**
 * cli-transport.ts -- the hosted API reached through the vespin CLI's own sign-in, each request one `vespin api` run.
 *
 * Where the check holds no token, it asks every procedure as
 * `vespin --json --url <Preview> api <METHOD> <path> -F -` (`apps/cli/src/commands/api.ts`):
 * the body on stdin, the answer's JSON on stdout. The CLI owns its stored
 * sign-in and renews it itself, since a second refresher would leave the
 * CLI's rotated refresh token stale. A run that exits non-zero names the
 * status it was answered with on stderr (`answered <status>.`), which the
 * response carries; one not signed in is a 401; any other failed run has its
 * stderr printed and stands as unanswered.
 */

import { spawn } from "node:child_process";
import { CLI_EXIT } from "@repo/features/cli-exit";
import { Console, Effect, Layer, Option, Schema } from "effect";
import * as HttpClient from "effect/http/HttpClient";
import type * as HttpClientRequest from "effect/http/HttpClientRequest";
import * as HttpClientResponse from "effect/http/HttpClientResponse";

interface CliRun {
  readonly exit: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

const STATUS = {
  OK: 200,
  UNAUTHORIZED: 401,
  UNANSWERED: 502,
} as const;

const ANSWERED_STATUS = /answered (\d{3})\./u;

const JSON_TYPE = "application/json";

const isText = Schema.is(Schema.String);

const BODY_TAG = { RAW: "Raw", BYTES: "Uint8Array" } as const;

const identitySchema = Schema.fromJsonString(
  Schema.Struct({ id: Schema.optionalKey(Schema.String) }),
);

function ran(binary: string, args: readonly string[], input: string): Promise<CliRun> {
  return new Promise((resolve, reject) => {
    const child = spawn(binary, args, { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";

    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      stderr += chunk;
    });
    child.on("error", reject);
    child.on("close", (exit) => resolve({ exit, stdout, stderr }));
    child.stdin.end(input);
  });
}

function runCli(binary: string, args: readonly string[], input = "") {
  return Effect.orDie(
    Effect.tryPromise({
      try: () => ran(binary, args, input),
      catch: (cause) => new Error(`${binary} did not run: ${String(cause)}`),
    }),
  );
}

/** The JSON text a request carries, as the hosted link builds it (`HttpBody.raw` of its text); none for a read. */
function bodyText(request: HttpClientRequest.HttpClientRequest): string | undefined {
  const { body } = request;

  if (body._tag === BODY_TAG.RAW) return isText(body.body) ? body.body : undefined;

  if (body._tag === BODY_TAG.BYTES) return new TextDecoder().decode(body.body);

  return undefined;
}

/** The status a run was answered with: its own where the CLI names it, a 401 where it is not signed in. */
function statusOf(run: CliRun): number | undefined {
  if (run.exit === CLI_EXIT.OK) return STATUS.OK;
  const named = ANSWERED_STATUS.exec(run.stderr)?.[1];

  if (named !== undefined) return Number(named);

  return run.exit === CLI_EXIT.AUTH ? STATUS.UNAUTHORIZED : undefined;
}

/** An HttpClient whose every request to `origin` is one `vespin api` run of `binary`. */
export function cliHttp(binary: string, origin: string): Layer.Layer<HttpClient.HttpClient> {
  return Layer.succeed(
    HttpClient.HttpClient,
    HttpClient.make((request, url) =>
      Effect.gen(function* () {
        const path = `${url.pathname}${url.search}`;
        const body = bodyText(request);
        const flags = ["--json", "--url", origin, "api", request.method, path];
        const args = body === undefined ? flags : [...flags, "-F", "-"];
        const run = yield* runCli(binary, args, body);
        const status = statusOf(run);

        if (status === undefined) {
          yield* Console.error(
            `vespin api ${request.method} ${url.pathname}: ${run.stderr.trim()}`,
          );
        }

        const answer = new Response(run.stdout === "" ? null : run.stdout, {
          status: status ?? STATUS.UNANSWERED,
          headers: { "content-type": JSON_TYPE },
        });

        return HttpClientResponse.fromWeb(request, answer);
      }),
    ),
  );
}

/** The user id of the account the CLI is signed in to on `origin`, as `vespin whoami` reads it; none where it is not signed in. */
export const cliUserId = Effect.fnUntraced(function* (binary: string, origin: string) {
  const run = yield* runCli(binary, ["--json", "--url", origin, "whoami"]);

  if (run.exit !== CLI_EXIT.OK) {
    yield* Console.error(`vespin whoami: ${run.stderr.trim()}`);

    return undefined;
  }

  return Option.getOrUndefined(Schema.decodeUnknownOption(identitySchema)(run.stdout))?.id;
});

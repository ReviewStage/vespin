import assert from "node:assert/strict";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { user } from "@repo/database/schemas/auth";
import { getTestDB } from "@repo/database/testing";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { commandRunStreamed, vercelSandboxOver } from "@repo/sandbox/vercel/testing";
import { temporaryDirectory } from "@repo/wire/testing";
import { Effect, Layer, Logger, Redacted } from "effect";
import { FetchHttpClient } from "effect/http";
import type { TestContext } from "vitest";
import { LOCAL_AGENT_ENVIRONMENT } from "../../testing/local-agent.js";
import {
  type SentToSandbox,
  SOURCE_SANDBOX,
  type SourceCheckout,
  type SourceSandbox,
  sourceCheckout,
  sourceSandbox,
} from "../../testing/source-sandbox.js";
import type { RepositoryCredential } from "../sandbox-firewall.js";
import { SNAPSHOT, SNAPSHOT_MISS, snapshotSource } from "./snapshot.js";

/**
 * The source agent's work copied for an agent started from it, over Vercel
 * Sandbox's REST API answering from a script and the sandbox's shell standing
 * as a real POSIX shell with git, in a checkout and a remote the test made
 * (`testing/source-sandbox.ts`): what it committed, changed, staged, and
 * made, bar what git ignores and files named like credentials, lands as one commit on the branch asked for,
 * and the source's own index and working tree are as they were; a checkout
 * with nothing uncommitted pushes its `HEAD`; a retry pushes over its own
 * branch; a stopped sandbox is woken and left to its own idle stop, and a
 * running one is left running; and a sandbox gone, a failed copy, or one
 * past its bound is a miss, and a failed copy logs the end of its stderr,
 * bounded and redacted. The
 * firewall's record is kept in the test's own database, under the source's
 * account and a key ring of the suite's.
 */

const SESSION = SOURCE_SANDBOX.SESSION;

/** The account whose agent the source is. */
const SOURCE_OWNER = "user-snapshot-source";
const BRANCH = "luke/fix-invites-continued-0a1b2c3d";
const MESSAGE = "Snapshot of Fix invites for continued agent";

/** The repository's credential as the App mints it. */
const CREDENTIAL = {
  APP: {
    token: Redacted.make("ghs_fixture_installation_token"),
    fullName: "Acme/Relay",
    access: { kind: GITHUB_ACCESS.APP },
  },
} as const;

/** A checkout of this test's own. */
const checkoutFor = (t: TestContext) =>
  Effect.promise(async () => sourceCheckout(await temporaryDirectory(t, "snapshot-")));

/** What the source's own checkout stands at, which the copy must leave alone. */
function standing({ checkout, sh }: SourceCheckout) {
  return {
    head: sh(checkout, "git", "rev-parse", "HEAD"),
    status: sh(checkout, "git", "status", "--porcelain"),
    index: readFileSync(join(checkout, ".git", "index")).toString("base64"),
  };
}

/** The copy asked of the sandbox over the responder given, through the credential given. */
function copyOver(
  respond: Parameters<typeof vercelSandboxOver>[0],
  credential: RepositoryCredential = CREDENTIAL.APP,
) {
  return Effect.gen(function* () {
    yield* Effect.flatMap(Database, (db) =>
      db
        .insert(user)
        .values({ id: SOURCE_OWNER, name: "Test User", email: `${SOURCE_OWNER}@app.test` })
        .onConflictDoNothing(),
    );

    return yield* snapshotSource({
      userId: SOURCE_OWNER,
      sessionId: SESSION,
      branch: BRANCH,
      message: MESSAGE,
      credential: Effect.succeed(credential),
    });
  }).pipe(
    Effect.provide(
      Layer.merge(
        vercelSandboxOver(respond).pipe(Layer.provide(FetchHttpClient.layer)),
        LOCAL_AGENT_ENVIRONMENT,
      ),
    ),
  );
}

/** A request as the double reads it. */
async function sentOf(url: string, init: RequestInit): Promise<SentToSandbox> {
  return {
    url,
    method: init.method ?? "GET",
    headers: new Headers(init.headers),
    body: init.body === undefined ? "" : await new Response(init.body).text(),
  };
}

/** The double's answer to a request, failing the test on one it has none for. */
async function answerOf(sandbox: SourceSandbox, url: string, init: RequestInit): Promise<Response> {
  return sandbox.answer(await sentOf(url, init)) ?? assert.fail(`no Vercel answer for ${url}`);
}

/** The copy asked of the double. */
function copy(sandbox: SourceSandbox, credential?: RepositoryCredential) {
  return copyOver((url, init) => answerOf(sandbox, url, init), credential);
}

/** Every warning logged while the effect runs, its words joined, the fibers it forked included. */
function logging(logged: string[]) {
  return Effect.provide(
    Logger.layer([
      Logger.make((options) => {
        logged.push([options.message].flat().map(String).join(" "));
      }),
    ]),
  );
}

/** The pushed branch's commit, as the remote holds it. */
function pushed({ remote, sh }: SourceCheckout): string {
  return sh(remote, "git", "rev-parse", `refs/heads/${BRANCH}`);
}

it.layer(getTestDB())("a source agent's work copied", (it) => {
  it.effect(
    "a running source's committed, changed, staged, and new files land as one commit on the branch, what git ignores and files named like credentials left out, its own index and tree untouched and the sandbox left running",
    (t) =>
      Effect.gen(function* () {
        const source = yield* checkoutFor(t);
        const { checkout, remote, sh } = source;
        writeFileSync(join(checkout, "invites.ts"), "export const ttl = 7;\n");
        writeFileSync(join(checkout, "mailer.ts"), "export const from = 'b';\n");
        sh(checkout, "git", "add", "mailer.ts");
        writeFileSync(join(checkout, "expiry.test.ts"), "test('expires');\n");
        mkdirSync(join(checkout, "dist"));
        writeFileSync(join(checkout, "dist", "bundle.js"), "built\n");
        writeFileSync(join(checkout, ".env"), "SECRET=fixture\n");
        mkdirSync(join(checkout, "certs"));
        writeFileSync(join(checkout, "certs", "dev.pem"), "fixture\n");
        const before = standing(source);
        const sandbox = sourceSandbox(source, "running");

        const outcome = yield* copy(sandbox);

        assert.ok(outcome.copied);
        assert.deepEqual(
          { branch: outcome.branch, uncommitted: outcome.uncommitted },
          { branch: BRANCH, uncommitted: true },
        );
        assert.equal(pushed(source), outcome.commit);
        assert.equal(sh(remote, "git", "rev-parse", `${outcome.commit}^`), before.head);
        assert.equal(sh(remote, "git", "log", "-1", "--format=%s", outcome.commit), MESSAGE);
        assert.deepEqual(
          sh(remote, "git", "ls-tree", "-r", "--name-only", outcome.commit).split("\n"),
          [".gitignore", "expiry.test.ts", "invites.ts", "mailer.ts"],
        );
        assert.equal(
          sh(remote, "git", "show", `${outcome.commit}:invites.ts`),
          "export const ttl = 7;",
        );
        assert.equal(
          sh(remote, "git", "show", `${outcome.commit}:mailer.ts`),
          "export const from = 'b';",
        );
        assert.deepEqual(standing(source), before);
        assert.deepEqual(sandbox.policies, [
          { session: SOURCE_SANDBOX.RUNNING, hosts: ["*", "github.com", "api.github.com"] },
        ]);
        assert.deepEqual([sandbox.state.status, sandbox.stops], ["running", []]);
      }),
  );

  it.effect(
    "a failed copy logs only the end of its stderr, on one line, with a token it printed redacted",
    (t) =>
      Effect.gen(function* () {
        const sandbox = sourceSandbox(yield* checkoutFor(t), "running");
        const token = `ghs_${"A1b2".repeat(9)}`;
        const stderr = `${"remote: noise\n".repeat(400)}fatal: push to https://x-access-token:${token}@github.com refused\nfatal: the end\n`;
        const logged: string[] = [];

        const outcome = yield* copyOver(async (url, init) =>
          new URL(url).pathname.endsWith("/cmd")
            ? commandRunStreamed(
                { id: "cmd_1", sessionId: SOURCE_SANDBOX.RUNNING },
                { exitCode: 1, stdout: "", stderr },
              )
            : answerOf(sandbox, url, init),
        ).pipe(logging(logged));

        assert.deepEqual(outcome, { copied: false, miss: SNAPSHOT_MISS.FAILED });
        const [line] = logged.filter((one) => one.includes("the copy exited 1"));
        assert.ok(line !== undefined, logged.join("\n"));
        assert.ok(line.endsWith("refused / fatal: the end"), line);
        assert.ok(!line.includes(token) && !line.includes("\n"), line);
        assert.ok(line.length < SNAPSHOT.STDERR_TAIL + 100, String(line.length));
      }),
  );
});

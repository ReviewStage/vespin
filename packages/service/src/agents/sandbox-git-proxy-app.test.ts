import { createHash, randomInt, randomUUID } from "node:crypto";
import { deflateSync, gzipSync } from "node:zlib";
import { expect, it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { adoptedSessionSandbox } from "@repo/database/models/agent-session-sandboxes";
import { createAgent } from "@repo/database/models/agent-store";
import { addWorkspaceTokenRepositories } from "@repo/database/models/workspace-token-repository-store";
import { CONVERSATION_RUNTIME } from "@repo/database/storage-vocabulary";
import { createTask, getTestDB, joinWorkspace, openWorkspace } from "@repo/database/testing";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { MEMORY_PROVIDER, memorySandbox } from "@repo/sandbox/testing";
import {
  Array as Arr,
  Clock,
  ConfigProvider,
  Effect,
  ErrorReporter,
  Layer,
  Logger,
  Option,
  Redacted,
} from "effect";
import { HttpRouter } from "effect/http";
import { SqlClient } from "effect/sql";
import {
  connectWorkspaceGitHub,
  GITHUB_APP_WITH_TOKENS,
  GITHUB_FIXTURE_INSTALLATION_TOKEN,
  GITHUB_FIXTURE_MEMBER,
  githubReaching,
  handedRepositoryMint,
  type InstallationFixture,
  openGithubUser,
  openTokenMember,
} from "../testing/github-app-fake.js";
import {
  type BoxClaims,
  boxGitCredentialClaims,
  boxGitCredentialKey,
  boxGitCredentialToken,
  boxGitProxyToken,
  type SeedClaims,
  seedGitProxyToken,
} from "./sandbox-git-credential-token.js";
import { GIT_PROXY_PATH, gitProxyApp } from "./sandbox-git-proxy-app.js";

const ORIGIN = "https://app.test";

const SESSION_SECRET = "fixture-session-secret-for-git-proxy";

const OTHER_SECRET = "another-deployment-session-secret-entirely";

interface CapturedUpstream {
  readonly url: string;
  readonly method: string;
  readonly headers: Headers;
  readonly body: Uint8Array;
  readonly redirect: RequestRedirect | undefined;
}

const configOf = (secret: string) =>
  ConfigProvider.layer(ConfigProvider.fromUnknown({ BETTER_AUTH_SECRET: secret }));

const tokenUnder = (secret: string, claims: BoxClaims) =>
  Effect.provide(
    Effect.flatMap(boxGitCredentialKey, (key) =>
      Option.match(key, {
        onNone: () => Effect.die("no box key"),
        onSome: (held) => Effect.succeed(Redacted.value(boxGitProxyToken(held, claims))),
      }),
    ),
    configOf(secret),
  );

const seedTokenUnder = (secret: string, claims: SeedClaims) =>
  Effect.provide(
    Effect.map(boxGitCredentialKey, (key) =>
      Redacted.value(seedGitProxyToken(Option.getOrThrow(key), claims)),
    ),
    configOf(secret),
  );

const credentialTokenUnder = (secret: string, claims: BoxClaims) =>
  Effect.provide(
    Effect.flatMap(boxGitCredentialKey, (key) =>
      Option.match(key, {
        onNone: () => Effect.die("no box key"),
        onSome: (held) => Effect.succeed(Redacted.value(boxGitCredentialToken(held, claims))),
      }),
    ),
    configOf(secret),
  );

const ZERO_OID = "0".repeat(40);

const TREE_OID = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";

const PUSH_CAPABILITIES = "report-status side-band-64k agent=git/2.47.0";

function pktLine(text: string): string {
  return `${(text.length + 4).toString(16).padStart(4, "0")}${text}`;
}

interface FixtureCommit {
  readonly oid: string;
  readonly content: Buffer;
}

function fixtureCommit(parents: readonly string[], message: string): FixtureCommit {
  return rawCommit([
    `tree ${TREE_OID}`,
    ...parents.map((parent) => `parent ${parent}`),
    "author Agent <agent@example.test> 1765000000 +0000",
    "committer Agent <agent@example.test> 1765000000 +0000",
    "",
    message,
    "",
  ]);
}

function rawCommit(lines: readonly string[]): FixtureCommit {
  const content = Buffer.from(lines.join("\n"));

  const oid = createHash("sha1")
    .update(Buffer.concat([Buffer.from(`commit ${content.length}\0`), content]))
    .digest("hex");

  return { oid, content };
}

function packEntryHeader(type: number, size: number): Buffer {
  const bytes: number[] = [];
  let rest = size >> 4;
  let first = (type << 4) | (size & 0x0f);

  if (rest > 0) first |= 0x80;
  bytes.push(first);

  while (rest > 0) {
    let next = rest & 0x7f;
    rest >>= 7;

    if (rest > 0) next |= 0x80;
    bytes.push(next);
  }

  return Buffer.from(bytes);
}

function fixturePack(commits: readonly FixtureCommit[]): Buffer {
  const header = Buffer.alloc(12);
  header.write("PACK", 0, "latin1");
  header.writeUInt32BE(2, 4);
  header.writeUInt32BE(commits.length + 1, 8);

  const blob = Buffer.from("a picture's bytes");

  const body = Buffer.concat([
    header,
    ...commits.flatMap((commit) => [
      packEntryHeader(1, commit.content.length),
      deflateSync(commit.content),
    ]),
    packEntryHeader(3, blob.length),
    deflateSync(blob),
  ]);

  return Buffer.concat([body, createHash("sha1").update(body).digest()]);
}

function receivePackBody(
  commands: readonly (readonly [string, string, string])[],
  pack?: Buffer,
  shallow: readonly string[] = [],
): Buffer {
  const shallowLines = shallow.map((oid) => pktLine(`shallow ${oid}`)).join("");

  const lines = commands.map(([oldOid, newOid, ref], index) =>
    pktLine(
      index === 0
        ? `${oldOid} ${newOid} ${ref}\0${PUSH_CAPABILITIES}\n`
        : `${oldOid} ${newOid} ${ref}\n`,
    ),
  );

  return Buffer.concat([
    Buffer.from(`${shallowLines}${lines.join("")}0000`, "latin1"),
    pack ?? Buffer.alloc(0),
  ]);
}

function pushHeaders(token: string, gzip: boolean): Headers {
  const headers = new Headers({
    authorization: `Bearer ${token}`,
    "content-type": "application/x-git-receive-pack-request",
  });

  if (gzip) headers.set("content-encoding", "gzip");

  return headers;
}

function expectedBasic(token: string): string {
  return `Basic ${Buffer.from(`x-access-token:${token}`).toString("base64")}`;
}

type ReporterInput = Parameters<Parameters<typeof ErrorReporter.make>[0]>[0];

interface CapturedReport {
  readonly error: ReporterInput["error"];
  readonly severity: ReporterInput["severity"];
  readonly attributes: ReporterInput["attributes"];
}

interface ProxyHarnessOptions {
  readonly sessionId: string;
  readonly name: string;
  readonly repository?: string | null;
  readonly memberToken?: boolean;
  readonly teammateHolds?: string;
  readonly onUpstream?: (sent: CapturedUpstream) => Response | Promise<Response>;
}

const proxyStanding = (options: ProxyHarnessOptions) =>
  Effect.gen(function* () {
    const id = randomInt(100_000, 1_000_000_000);

    const installation: InstallationFixture = {
      id,
      login: "Acme",
      accountId: id + 1,
      repositories: [{ owner: "Acme", name: options.memberToken ? "Api" : "Relay" }],
    };

    const owner = options.memberToken ? yield* openTokenMember() : yield* openGithubUser();
    const workspaceId = yield* openWorkspace(owner);

    const { id: taskId } = yield* createTask(owner, {
      organizationId: workspaceId,
      name: "Git proxy test",
    });

    const created = yield* createAgent(owner, {
      taskId,
      idempotencyKey: randomUUID(),
      model: "anthropic/claude-opus-5.5",
      effort: "high",
      repository: options.repository === undefined ? "Acme/Relay" : options.repository,
      githubAccess: options.memberToken ? GITHUB_ACCESS.TOKEN : GITHUB_ACCESS.APP,
      descriptionSnapshot: null,
      prompt: null,
      runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
      kind: AGENT_KIND.CODER,
    });

    const agent = Option.getOrThrow(created).agent;

    yield* connectWorkspaceGitHub(workspaceId, installation);

    if (options.teammateHolds !== undefined) {
      const teammate = yield* openTokenMember();
      yield* joinWorkspace(workspaceId, teammate);
      yield* addWorkspaceTokenRepositories(
        yield* memberDb(teammate),
        workspaceId,
        [options.teammateHolds],
        new Date(0),
      );
    }

    const sandbox = memorySandbox();

    yield* adoptedSessionSandbox(
      { sessionId: options.sessionId, agentId: agent.id, recordedAt: new Date(0) },
      { provider: MEMORY_PROVIDER, namespace: "", instanceId: options.name },
    );

    const record = sandbox.stand({ name: options.name });

    const github =
      options.memberToken || options.teammateHolds !== undefined
        ? githubReaching([installation], GITHUB_APP_WITH_TOKENS, {}, (sent) => {
            const { pathname } = new URL(sent.url);
            const named = /^\/repos\/([^/]+)\/([^/]+)$/u.exec(pathname);

            if (
              named === null ||
              !sent.headers.get("authorization")?.endsWith(` ${GITHUB_FIXTURE_MEMBER.TOKEN}`)
            ) {
              return undefined;
            }

            const [, login, name] = named;

            return Response.json({
              id: 12_345,
              name,
              full_name: `${login}/${name}`,
              owner: { login, type: "Organization" },
              private: true,
              default_branch: "main",
              updated_at: "2026-10-01T00:00:00Z",
              pushed_at: "2026-10-01T00:00:00Z",
              html_url: `https://github.com/${login}/${name}`,
              permissions: { admin: false, push: true, pull: true },
            });
          })
        : githubReaching([installation]);

    const forwarded: CapturedUpstream[] = [];
    const logs: string[] = [];
    const reports: CapturedReport[] = [];

    const captureReporter = ErrorReporter.make(({ error, severity, attributes }) => {
      reports.push({ error, severity, attributes });
    });

    const captureLogger = Logger.make(({ message }) => {
      logs.push(Arr.isArray(message) ? message.map(String).join(" ") : String(message));
    });

    const upstream: typeof fetch = async (input, init) => {
      const url = new Request(input).url;

      const bodyBytes =
        init?.body === undefined || init.body === null
          ? new Uint8Array()
          : new Uint8Array(await new Response(init.body).arrayBuffer());

      const captured: CapturedUpstream = {
        url,
        method: init?.method ?? "GET",
        headers: new Headers(init?.headers),
        body: bodyBytes,
        redirect: init?.redirect,
      };

      forwarded.push(captured);

      if (options.onUpstream !== undefined) return options.onUpstream(captured);

      return new Response("001e# service=git-upload-pack\n0000", {
        status: 200,
        headers: {
          "content-type": "application/x-git-upload-pack-advertisement",
          "cache-control": "no-cache",
          "content-encoding": "gzip",
          "content-length": "999",
          "set-cookie": "gh_sess=secret",
          connection: "keep-alive, x-custom-hop",
          "x-custom-hop": "drop-me",
        },
      });
    };

    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
      Logger.layer([captureLogger]),
      ErrorReporter.layer([captureReporter]),
      sandbox.layer,
      github.layer,
      configOf(SESSION_SECRET),
    );

    const web = HttpRouter.toWebHandler(
      gitProxyApp({ upstream }).pipe(HttpRouter.provideRequest(services)),
    );

    yield* Effect.addFinalizer(() => Effect.promise(() => web.dispose()));

    const send = (path: string, init?: RequestInit) =>
      Effect.promise(async () => {
        const response = await web.handler(new Request(`${ORIGIN}${path}`, init));

        return {
          status: response.status,
          headers: response.headers,
          body: await response.text(),
        };
      });

    const mints = () => github.sent.filter((sent) => sent.url.endsWith("/access_tokens")).length;

    const mintedRepositories = () =>
      github.sent.filter(handedRepositoryMint).map((sent) => JSON.parse(sent.body).repositories);

    return {
      send,
      mintedRepositories,
      forwarded,
      logs,
      reports,
      mints,
      installationToken: GITHUB_FIXTURE_INSTALLATION_TOKEN,
      running: record.running,
      workspaceId,
      agentId: agent.id,
      conversationId: agent.conversationId,
      userId: owner,
    };
  });

it.layer(getTestDB())("a sandbox's git Smart HTTP proxy", (it) => {
  it.effect("refuses missing or invalid bearer tokens without touching GitHub", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const box = yield* proxyStanding({
          sessionId: "wrun_proxy_unauth",
          name: "agent-sandbox-proxy-unauth",
        });

        const path = `${GIT_PROXY_PATH}/Acme/Relay.git/info/refs?service=git-upload-pack`;
        const missing = yield* box.send(path);
        const malformed = yield* box.send(path, { headers: { authorization: "Bearer not-a-jwt" } });
        const basic = yield* box.send(path, { headers: { authorization: "Basic dXNlcjpwYXNz" } });

        for (const answer of [missing, malformed, basic]) {
          expect(answer.status).toBe(401);
        }

        expect(box.forwarded).toHaveLength(0);
        expect(box.mints()).toBe(0);
      }),
    ),
  );

  it.effect.each([
    {
      case: "another session's box",
      secret: SESSION_SECRET,
      claims: (running: string) => ({
        session: "wrun_proxy_other",
        name: "agent-sandbox-proxy-held",
        running,
      }),
    },
    {
      case: "an earlier boot of the same box",
      secret: SESSION_SECRET,
      claims: () => ({
        session: "wrun_proxy_held",
        name: "agent-sandbox-proxy-held",
        running: "1",
      }),
    },
    {
      case: "a token signed by another deployment's secret",
      secret: OTHER_SECRET,
      claims: (running: string) => ({
        session: "wrun_proxy_held",
        name: "agent-sandbox-proxy-held",
        running,
      }),
    },
  ])("refuses $case with 401 and forwards nothing", (row) =>
    Effect.scoped(
      Effect.gen(function* () {
        const box = yield* proxyStanding({
          sessionId: "wrun_proxy_held",
          name: "agent-sandbox-proxy-held",
        });

        const token = yield* tokenUnder(row.secret, row.claims(box.running));

        const answer = yield* box.send(
          `${GIT_PROXY_PATH}/Acme/Relay.git/info/refs?service=git-upload-pack`,
          { headers: { authorization: `Bearer ${token}` } },
        );

        expect(answer.status).toBe(401);
        expect(box.forwarded).toHaveLength(0);
        expect(box.mints()).toBe(0);
      }),
    ),
  );

  it.effect.each([
    {
      case: "path traversal in owner",
      method: "GET",
      path: `${GIT_PROXY_PATH}/%2e%2e/Relay/info/refs?service=git-upload-pack`,
      status: 404,
    },
    {
      case: "path traversal in repo",
      method: "GET",
      path: `${GIT_PROXY_PATH}/Acme/%2e%2e/info/refs?service=git-upload-pack`,
      status: 404,
    },
    {
      case: "leading hyphen in owner",
      method: "GET",
      path: `${GIT_PROXY_PATH}/-Acme/Relay/info/refs?service=git-upload-pack`,
      status: 400,
    },
    {
      case: "port injection in owner",
      method: "GET",
      path: `${GIT_PROXY_PATH}/Acme:8080/Relay/info/refs?service=git-upload-pack`,
      status: 400,
    },
    {
      case: "host injection in owner",
      method: "GET",
      path: `${GIT_PROXY_PATH}/Acme@evil.test/Relay/info/refs?service=git-upload-pack`,
      status: 400,
    },
    {
      case: "encoded slash in repo",
      method: "GET",
      path: `${GIT_PROXY_PATH}/Acme/Relay%2fevil/info/refs?service=git-upload-pack`,
      status: 400,
    },
    {
      case: "empty repo name with .git suffix only",
      method: "GET",
      path: `${GIT_PROXY_PATH}/Acme/.git/info/refs?service=git-upload-pack`,
      status: 400,
    },
    {
      case: "missing service query on info/refs",
      method: "GET",
      path: `${GIT_PROXY_PATH}/Acme/Relay/info/refs`,
      status: 400,
    },
    {
      case: "disallowed service query on info/refs",
      method: "GET",
      path: `${GIT_PROXY_PATH}/Acme/Relay/info/refs?service=git-daemon`,
      status: 400,
    },
    {
      case: "disallowed archive path",
      method: "GET",
      path: `${GIT_PROXY_PATH}/Acme/Relay/archive/main.tar.gz`,
      status: 404,
    },
    {
      case: "extra trailing segment after info/refs",
      method: "GET",
      path: `${GIT_PROXY_PATH}/Acme/Relay/info/refs/extra?service=git-upload-pack`,
      status: 404,
    },
    {
      case: "POST to info/refs",
      method: "POST",
      path: `${GIT_PROXY_PATH}/Acme/Relay/info/refs?service=git-upload-pack`,
      status: 405,
    },
    {
      case: "GET to git-upload-pack",
      method: "GET",
      path: `${GIT_PROXY_PATH}/Acme/Relay/git-upload-pack`,
      status: 405,
    },
    {
      case: "GET to git-receive-pack",
      method: "GET",
      path: `${GIT_PROXY_PATH}/Acme/Relay/git-receive-pack`,
      status: 405,
    },
  ])("rejects $case with $status and mints nothing", (row) =>
    Effect.scoped(
      Effect.gen(function* () {
        const box = yield* proxyStanding({
          sessionId: "wrun_proxy_reject",
          name: "agent-sandbox-proxy-reject",
        });

        const token = yield* tokenUnder(SESSION_SECRET, {
          session: "wrun_proxy_reject",
          name: "agent-sandbox-proxy-reject",
          running: box.running,
        });

        const answer = yield* box.send(row.path, {
          method: row.method,
          headers: { authorization: `Bearer ${token}` },
        });

        expect(answer.status).toBe(row.status);
        expect(box.forwarded).toHaveLength(0);
        expect(box.mints()).toBe(0);
      }),
    ),
  );

  it.effect(
    "forwards GET info/refs with and without .git suffix, injects x-access-token Basic auth, and strips hop-by-hop headers",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const box = yield* proxyStanding({
            sessionId: "wrun_proxy_refs",
            name: "agent-sandbox-proxy-refs",
          });

          const token = yield* tokenUnder(SESSION_SECRET, {
            session: "wrun_proxy_refs",
            name: "agent-sandbox-proxy-refs",
            running: box.running,
          });

          const withoutSuffix = yield* box.send(
            `${GIT_PROXY_PATH}/Acme/Relay/info/refs?service=git-upload-pack`,
            {
              headers: {
                authorization: `Bearer ${token}`,
                "git-protocol": "version=2",
                "user-agent": "git/2.47.0",
                cookie: "session=must-not-forward",
              },
            },
          );

          const withSuffix = yield* box.send(
            `${GIT_PROXY_PATH}/Acme/Relay.git/info/refs?service=git-receive-pack`,
            {
              headers: {
                authorization: `Bearer ${token}`,
              },
            },
          );

          expect(withoutSuffix.status).toBe(200);
          expect(withoutSuffix.body).toBe("001e# service=git-upload-pack\n0000");
          expect(withoutSuffix.headers.get("content-type")).toBe(
            "application/x-git-upload-pack-advertisement",
          );
          expect(withoutSuffix.headers.get("content-encoding")).toBeNull();
          expect(withoutSuffix.headers.get("content-length")).toBeNull();
          expect(withoutSuffix.headers.get("set-cookie")).toBeNull();
          expect(withoutSuffix.headers.get("x-custom-hop")).toBeNull();
          expect(withoutSuffix.headers.get("vercel-cdn-cache-control")).toBe("no-store");

          expect(withSuffix.status).toBe(200);
          expect(box.forwarded).toHaveLength(2);

          const [first, second] = box.forwarded;
          expect(first?.url).toBe(
            "https://github.com/Acme/Relay.git/info/refs?service=git-upload-pack",
          );
          expect(first?.method).toBe("GET");
          expect(first?.redirect).toBe("manual");
          expect(first?.headers.get("authorization")).toBe(expectedBasic(box.installationToken));
          expect(first?.headers.get("git-protocol")).toBe("version=2");
          expect(first?.headers.get("user-agent")).toBe("git/2.47.0");
          expect(first?.headers.get("cookie")).toBeNull();

          expect(second?.url).toBe(
            "https://github.com/Acme/Relay.git/info/refs?service=git-receive-pack",
          );
          expect(second?.headers.get("authorization")).toBe(expectedBasic(box.installationToken));
        }),
      ),
  );

  it.effect(
    "forwards POST git-upload-pack and git-receive-pack bodies and Git headers to GitHub",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const box = yield* proxyStanding({
            sessionId: "wrun_proxy_post",
            name: "agent-sandbox-proxy-post",
            onUpstream: (sent) =>
              new Response(`ok:${sent.method}:${new TextDecoder().decode(sent.body)}`, {
                status: 200,
                headers: {
                  "content-type": sent.url.endsWith("git-upload-pack")
                    ? "application/x-git-upload-pack-result"
                    : "application/x-git-receive-pack-result",
                },
              }),
          });

          const token = yield* tokenUnder(SESSION_SECRET, {
            session: "wrun_proxy_post",
            name: "agent-sandbox-proxy-post",
            running: box.running,
          });

          const receivePayload = receivePackBody([
            [fixtureCommit([], "feature").oid, ZERO_OID, "refs/heads/feature"],
          ]).toString("latin1");

          const upload = yield* box.send(`${GIT_PROXY_PATH}/Acme/Relay.git/git-upload-pack`, {
            method: "POST",
            headers: {
              authorization: `Bearer ${token}`,
              "content-type": "application/x-git-upload-pack-request",
              "content-encoding": "gzip",
              "git-protocol": "version=2",
            },
            body: "upload-pack-payload",
          });

          const receive = yield* box.send(`${GIT_PROXY_PATH}/Acme/Relay/git-receive-pack`, {
            method: "POST",
            headers: {
              authorization: `Bearer ${token}`,
              "content-type": "application/x-git-receive-pack-request",
            },
            body: receivePayload,
          });

          expect(upload.status).toBe(200);
          expect(upload.body).toBe("ok:POST:upload-pack-payload");
          expect(upload.headers.get("content-type")).toBe("application/x-git-upload-pack-result");

          expect(receive.status).toBe(200);
          expect(receive.body).toBe(`ok:POST:${receivePayload}`);
          expect(receive.headers.get("content-type")).toBe("application/x-git-receive-pack-result");

          const [first, second] = box.forwarded;
          expect(first?.url).toBe("https://github.com/Acme/Relay.git/git-upload-pack");
          expect(first?.headers.get("content-type")).toBe("application/x-git-upload-pack-request");
          expect(first?.headers.get("content-encoding")).toBe("gzip");
          expect(first?.headers.get("git-protocol")).toBe("version=2");
          expect(first?.headers.get("authorization")).toBe(expectedBasic(box.installationToken));

          expect(second?.url).toBe("https://github.com/Acme/Relay.git/git-receive-pack");
          expect(second?.headers.get("content-type")).toBe(
            "application/x-git-receive-pack-request",
          );
        }),
      ),
  );

  it.effect.each([
    {
      case: "git's probe before an oversized push",
      body: () => Buffer.from("0000", "latin1"),
      contentLength: "4",
      logged: "a sandbox's git push is over the function body limit",
      reported: true,
      status: 200,
    },
    {
      case: "a malformed four-byte body",
      body: () => Buffer.from("zzzz", "latin1"),
      contentLength: "4",
      logged: undefined,
      reported: false,
      status: 400,
    },
    {
      case: "an oversized push that reached the function",
      body: () =>
        receivePackBody([[ZERO_OID, fixtureCommit([], "feature").oid, "refs/heads/feature"]]),
      contentLength: undefined,
      logged: "a sandbox's git push over the function body limit reached the proxy",
      reported: false,
      status: 200,
    },
    {
      case: "a push within the limit",
      body: () =>
        receivePackBody([[ZERO_OID, fixtureCommit([], "feature").oid, "refs/heads/feature"]]),
      contentLength: "length",
      logged: undefined,
      reported: false,
      status: 200,
    },
  ])("answers $case and reports only a valid probe as over the body limit", (row) =>
    Effect.scoped(
      Effect.gen(function* () {
        const box = yield* proxyStanding({
          sessionId: "wrun_proxy_size",
          name: "agent-sandbox-proxy-size",
          onUpstream: () => new Response("0000", { status: 200 }),
        });

        const token = yield* tokenUnder(SESSION_SECRET, {
          session: "wrun_proxy_size",
          name: "agent-sandbox-proxy-size",
          running: box.running,
        });

        const body = row.body();
        const headers = pushHeaders(token, false);

        if (row.contentLength !== undefined) {
          headers.set(
            "content-length",
            row.contentLength === "length" ? String(body.length) : row.contentLength,
          );
        }

        const answer = yield* box.send(`${GIT_PROXY_PATH}/Acme/Relay.git/git-receive-pack`, {
          method: "POST",
          headers,
          body: new Uint8Array(body),
        });

        const sizeLogs = box.logs.filter((line) => line.includes("function body limit"));
        const [report] = box.reports;

        expect({
          status: answer.status,
          forwarded: box.forwarded.length,
          sizeLogs,
          reports: box.reports.length,
        }).toEqual({
          status: row.status,
          forwarded: row.status === 200 ? 1 : 0,
          sizeLogs: row.logged === undefined ? [] : [row.logged],
          reports: row.reported ? 1 : 0,
        });

        if (row.reported) {
          expect({
            message: report?.error.message,
            severity: report?.severity,
            attributes: report?.attributes,
          }).toEqual({
            message: "a sandbox git push is over the 4500000-byte function body limit",
            severity: "Warn",
            attributes: {
              agentId: box.agentId,
              conversationId: box.conversationId,
              userId: box.userId,
              repository: "Acme/Relay",
              reason: "SandboxPushOverBodyLimit",
              limitBytes: 4_500_000,
            },
          });

          expect(JSON.stringify(report?.attributes)).not.toContain(token);
        }
      }),
    ),
  );

  it.effect.each([
    {
      case: "deleting refs/heads/pr-assets",
      body: () =>
        receivePackBody([[fixtureCommit([], "pictures").oid, ZERO_OID, "refs/heads/pr-assets"]]),
      gzip: false,
      reason: "may not be deleted",
    },
    {
      case: "deleting refs/heads/pr-assets in a gzipped body",
      body: () =>
        receivePackBody([[fixtureCommit([], "pictures").oid, ZERO_OID, "refs/heads/pr-assets"]]),
      gzip: true,
      reason: "may not be deleted",
    },
    {
      case: "deleting refs/heads/pr-assets beside another ref's update",
      body: () => {
        const feature = fixtureCommit([], "feature");

        return receivePackBody(
          [
            [ZERO_OID, feature.oid, "refs/heads/feature"],
            [fixtureCommit([], "pictures").oid, ZERO_OID, "refs/heads/pr-assets"],
          ],
          fixturePack([feature]),
        );
      },
      gzip: false,
      reason: "may not be deleted",
    },
    {
      case: "rewinding refs/heads/pr-assets to a commit GitHub already holds",
      body: () => {
        const earlier = fixtureCommit([], "earlier pictures");
        const tip = fixtureCommit([earlier.oid], "latest pictures");

        return receivePackBody([[tip.oid, earlier.oid, "refs/heads/pr-assets"]]);
      },
      gzip: false,
      reason: "fast-forward",
    },
    {
      case: "replacing refs/heads/pr-assets with an unrelated commit",
      body: () => {
        const tip = fixtureCommit([], "latest pictures");
        const orphan = fixtureCommit([], "orphan pictures");

        return receivePackBody(
          [[tip.oid, orphan.oid, "refs/heads/pr-assets"]],
          fixturePack([orphan]),
        );
      },
      gzip: false,
      reason: "fast-forward",
    },
    {
      case: "replacing refs/heads/pr-assets with an unrelated commit in a gzipped body",
      body: () => {
        const tip = fixtureCommit([], "latest pictures");
        const orphan = fixtureCommit([], "orphan pictures");

        return receivePackBody(
          [[tip.oid, orphan.oid, "refs/heads/pr-assets"]],
          fixturePack([orphan]),
        );
      },
      gzip: true,
      reason: "fast-forward",
    },
    {
      case: "deleting refs/heads/pr-assets from a shallow clone",
      body: () => {
        const tip = fixtureCommit([], "pictures");

        return receivePackBody([[tip.oid, ZERO_OID, "refs/heads/pr-assets"]], undefined, [tip.oid]);
      },
      gzip: false,
      reason: "may not be deleted",
    },
    {
      case: "deleting refs/heads/pr-assets from a zero old OID",
      body: () => receivePackBody([[ZERO_OID, ZERO_OID, "refs/heads/pr-assets"]]),
      gzip: false,
      reason: "may not be deleted",
    },
    {
      case: "deleting refs/heads/pr-assets named before a NUL in a later command",
      body: () =>
        receivePackBody([
          [ZERO_OID, fixtureCommit([], "feature").oid, "refs/heads/feature"],
          [fixtureCommit([], "pictures").oid, ZERO_OID, "refs/heads/pr-assets\0trailing"],
        ]),
      gzip: false,
      reason: "may not be deleted",
    },
    {
      case: "moving refs/heads/pr-assets to a commit naming the tip only after its author",
      body: () => {
        const tip = fixtureCommit([], "latest pictures");

        const disguised = rawCommit([
          `tree ${TREE_OID}`,
          "author Agent <agent@example.test> 1765000000 +0000",
          `parent ${tip.oid}`,
          "committer Agent <agent@example.test> 1765000000 +0000",
          "",
          "disguised pictures",
          "",
        ]);

        return receivePackBody(
          [[tip.oid, disguised.oid, "refs/heads/pr-assets"]],
          fixturePack([disguised]),
        );
      },
      gzip: false,
      reason: "fast-forward",
    },
    {
      case: "a fast-forward of refs/heads/pr-assets whose commit inflates past the inspection budget",
      body: () => {
        const tip = fixtureCommit([], "latest pictures");
        const bloated = fixtureCommit([tip.oid], "x".repeat(2 * 1024 * 1024));

        return receivePackBody(
          [[tip.oid, bloated.oid, "refs/heads/pr-assets"]],
          fixturePack([bloated]),
        );
      },
      gzip: false,
      reason: "fast-forward",
    },
  ])("refuses $case and forwards nothing", (row) =>
    Effect.scoped(
      Effect.gen(function* () {
        const box = yield* proxyStanding({
          sessionId: "wrun_proxy_assets_refused",
          name: "agent-sandbox-proxy-assets-refused",
        });

        const token = yield* tokenUnder(SESSION_SECRET, {
          session: "wrun_proxy_assets_refused",
          name: "agent-sandbox-proxy-assets-refused",
          running: box.running,
        });

        const plain = row.body();

        const answer = yield* box.send(`${GIT_PROXY_PATH}/Acme/Relay.git/git-receive-pack`, {
          method: "POST",
          headers: pushHeaders(token, row.gzip),
          body: new Uint8Array(row.gzip ? gzipSync(plain) : plain),
        });

        expect(answer.status).toBe(200);
        expect(answer.headers.get("content-type")).toBe("application/x-git-receive-pack-result");
        expect(answer.body).toContain("unpack ok");
        expect(answer.body).toContain(`ng refs/heads/pr-assets`);
        expect(answer.body).toContain(row.reason);
        expect(box.forwarded).toHaveLength(0);
      }),
    ),
  );

  it.effect.each([
    {
      case: "a fast-forward of refs/heads/pr-assets",
      gzip: false,
      body: () => {
        const tip = fixtureCommit([], "latest pictures");
        const next = fixtureCommit([tip.oid], "new pictures");

        return receivePackBody([[tip.oid, next.oid, "refs/heads/pr-assets"]], fixturePack([next]));
      },
    },
    {
      case: "a gzipped fast-forward of refs/heads/pr-assets across several commits",
      gzip: true,
      body: () => {
        const tip = fixtureCommit([], "latest pictures");
        const middle = fixtureCommit([tip.oid], "middle pictures");
        const next = fixtureCommit([middle.oid], "new pictures");

        return receivePackBody(
          [[tip.oid, next.oid, "refs/heads/pr-assets"]],
          fixturePack([next, middle]),
        );
      },
    },
    {
      case: "creating refs/heads/pr-assets",
      gzip: false,
      body: () => {
        const first = fixtureCommit([], "first pictures");

        return receivePackBody(
          [[ZERO_OID, first.oid, "refs/heads/pr-assets"]],
          fixturePack([first]),
        );
      },
    },
    {
      case: "the flush-only probe git sends before a large push",
      gzip: false,
      body: () => Buffer.from("0000", "latin1"),
    },
    {
      case: "a push from a shallow clone to another branch",
      gzip: false,
      body: () => {
        const grafted = fixtureCommit([], "grafted");
        const next = fixtureCommit([grafted.oid], "feature");

        return receivePackBody(
          [[grafted.oid, next.oid, "refs/heads/feature"]],
          fixturePack([next]),
          [grafted.oid],
        );
      },
    },
    {
      case: "deleting a branch whose name is not ASCII",
      gzip: false,
      body: () =>
        receivePackBody([
          [
            fixtureCommit([], "old").oid,
            ZERO_OID,
            Buffer.from("refs/heads/caf\u00e0-pictures").toString("latin1"),
          ],
        ]),
    },
    {
      case: "deleting and force-pushing other branches",
      gzip: false,
      body: () => {
        const orphan = fixtureCommit([], "orphan");

        return receivePackBody(
          [
            [fixtureCommit([], "old").oid, ZERO_OID, "refs/heads/feature"],
            [fixtureCommit([], "older").oid, orphan.oid, "refs/heads/pr-assets-old"],
          ],
          fixturePack([orphan]),
        );
      },
    },
  ])("forwards $case byte for byte", (row) =>
    Effect.scoped(
      Effect.gen(function* () {
        const box = yield* proxyStanding({
          sessionId: "wrun_proxy_assets_allowed",
          name: "agent-sandbox-proxy-assets-allowed",
          onUpstream: () =>
            new Response("0000", {
              status: 200,
              headers: { "content-type": "application/x-git-receive-pack-result" },
            }),
        });

        const token = yield* tokenUnder(SESSION_SECRET, {
          session: "wrun_proxy_assets_allowed",
          name: "agent-sandbox-proxy-assets-allowed",
          running: box.running,
        });

        const plain = row.body();
        const sent = row.gzip ? gzipSync(plain) : plain;

        const answer = yield* box.send(`${GIT_PROXY_PATH}/Acme/Relay.git/git-receive-pack`, {
          method: "POST",
          headers: pushHeaders(token, row.gzip),
          body: new Uint8Array(sent),
        });

        expect(answer.status).toBe(200);
        expect(box.forwarded).toHaveLength(1);
        expect(Buffer.from(box.forwarded[0]?.body ?? new Uint8Array()).equals(sent)).toBe(true);
      }),
    ),
  );

  it.effect(
    "injects the workspace-wide GitHub App write token for a repo-less coding agent and for another workspace repository",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const box = yield* proxyStanding({
            sessionId: "wrun_proxy_repoless",
            name: "agent-sandbox-proxy-repoless",
            repository: null,
          });

          const token = yield* tokenUnder(SESSION_SECRET, {
            session: "wrun_proxy_repoless",
            name: "agent-sandbox-proxy-repoless",
            running: box.running,
          });

          const answer = yield* box.send(
            `${GIT_PROXY_PATH}/Acme/Other.git/info/refs?service=git-receive-pack`,
            { headers: { authorization: `Bearer ${token}` } },
          );

          expect(answer.status).toBe(200);
          expect(box.forwarded).toHaveLength(1);
          expect(box.forwarded[0]?.headers.get("authorization")).toBe(
            expectedBasic(box.installationToken),
          );
        }),
      ),
  );

  it.effect(
    "scopes a member's own token to its agent's repository, reaches the workspace's other repositories on the App's token, and hands a repository outside the workspace no token that reaches it, though the member's own would",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const box = yield* proxyStanding({
            sessionId: "wrun_proxy_member",
            name: "agent-sandbox-proxy-member",
            memberToken: true,
          });

          const token = yield* tokenUnder(SESSION_SECRET, {
            session: "wrun_proxy_member",
            name: "agent-sandbox-proxy-member",
            running: box.running,
          });

          const allowed = yield* box.send(
            `${GIT_PROXY_PATH}/acme/relay.git/info/refs?service=git-upload-pack`,
            { headers: { authorization: `Bearer ${token}` } },
          );

          const others = yield* Effect.forEach(["Acme/Api", "Outside/Secret"], (repository) =>
            box.send(`${GIT_PROXY_PATH}/${repository}.git/info/refs?service=git-upload-pack`, {
              headers: { authorization: `Bearer ${token}` },
            }),
          );

          expect({
            statuses: [allowed, ...others].map((each) => each.status),
            authorizations: box.forwarded.map((each) => each.headers.get("authorization")),
            appTokenNames: [...new Set(box.mintedRepositories().flat())],
          }).toEqual({
            statuses: [200, 200, 200],
            authorizations: [
              expectedBasic(GITHUB_FIXTURE_MEMBER.TOKEN),
              expectedBasic(box.installationToken),
              expectedBasic(box.installationToken),
            ],
            appTokenNames: ["Api"],
          });
        }),
      ),
  );

  it.effect(
    "fetches a repository a teammate's token holds for the workspace's agents and its seed builds, and pushes to none on it",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          const name = "agent-sandbox-proxy-teammate";
          const session = "wrun_proxy_teammate";

          const box = yield* proxyStanding({
            sessionId: session,
            name,
            teammateHolds: "Acme/Held",
          });

          const { running, workspaceId } = box;
          const seed = { workspaceId, provider: MEMORY_PROVIDER, name, running };

          const bearers = {
            agent: yield* tokenUnder(SESSION_SECRET, { session, name, running }),
            seed: yield* seedTokenUnder(SESSION_SECRET, seed),
            endedSeed: yield* seedTokenUnder(SESSION_SECRET, { ...seed, running: "1" }),
          };

          const asked = (bearer: string, repository: string, service: string) =>
            Effect.gen(function* () {
              const before = box.forwarded.length;

              const { status } = yield* box.send(
                `${GIT_PROXY_PATH}/${repository}.git/info/refs?service=${service}`,
                { headers: { authorization: `Bearer ${bearer}` } },
              );

              const sent = box.forwarded.slice(before);

              return {
                status,
                onMemberToken: sent.some(
                  (each) =>
                    each.headers.get("authorization") ===
                    expectedBasic(GITHUB_FIXTURE_MEMBER.TOKEN),
                ),
              };
            });

          expect({
            agentFetches: yield* asked(bearers.agent, "Acme/Held", "git-upload-pack"),
            agentPushes: yield* asked(bearers.agent, "Acme/Held", "git-receive-pack"),
            agentFetchesUnlisted: yield* asked(bearers.agent, "Outside/Secret", "git-upload-pack"),
            seedFetches: yield* asked(bearers.seed, "Acme/Held", "git-upload-pack"),
            seedPushes: yield* asked(bearers.seed, "Acme/Held", "git-receive-pack"),
            seedFetchesUnlisted: yield* asked(bearers.seed, "Outside/Secret", "git-upload-pack"),
            endedSeedFetches: yield* asked(bearers.endedSeed, "Acme/Held", "git-upload-pack"),
          }).toEqual({
            agentFetches: { status: 200, onMemberToken: true },
            agentPushes: { status: 200, onMemberToken: false },
            agentFetchesUnlisted: { status: 200, onMemberToken: false },
            seedFetches: { status: 200, onMemberToken: true },
            seedPushes: { status: 404, onMemberToken: false },
            seedFetchesUnlisted: { status: 200, onMemberToken: false },
            endedSeedFetches: { status: 401, onMemberToken: false },
          });
        }),
      ),
  );

  it.effect("leaks neither the GitHub token nor the box token in errors or logs", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const box = yield* proxyStanding({
          sessionId: "wrun_proxy_leak",
          name: "agent-sandbox-proxy-leak",
          onUpstream: (sent) =>
            Promise.reject(new Error(`boom ${sent.headers.get("authorization") ?? ""}`)),
        });

        const token = yield* tokenUnder(SESSION_SECRET, {
          session: "wrun_proxy_leak",
          name: "agent-sandbox-proxy-leak",
          running: box.running,
        });

        const answer = yield* box.send(
          `${GIT_PROXY_PATH}/Acme/Relay.git/info/refs?service=git-upload-pack`,
          { headers: { authorization: `Bearer ${token}` } },
        );

        expect(answer.status).toBe(502);
        const joinedLogs = box.logs.join("\n");
        const encodedBasic = expectedBasic(box.installationToken);

        for (const secret of [box.installationToken, encodedBasic, token]) {
          expect(answer.body).not.toContain(secret);
          expect(joinedLogs).not.toContain(secret);
        }
      }),
    ),
  );

  it.effect("separates proxy bearers from legacy git-credential bearers", () =>
    Effect.scoped(
      Effect.gen(function* () {
        const box = yield* proxyStanding({
          sessionId: "wrun_proxy_scope",
          name: "agent-sandbox-proxy-scope",
        });

        const claims = {
          session: "wrun_proxy_scope",
          name: "agent-sandbox-proxy-scope",
          running: box.running,
        };

        const legacyToken = yield* credentialTokenUnder(SESSION_SECRET, claims);
        const proxyToken = yield* tokenUnder(SESSION_SECRET, claims);

        const refusedByProxy = yield* box.send(
          `${GIT_PROXY_PATH}/Acme/Relay.git/info/refs?service=git-upload-pack`,
          { headers: { authorization: `Bearer ${legacyToken}` } },
        );

        const acceptedByCredential = yield* Effect.provide(
          Effect.map(boxGitCredentialKey, (key) =>
            Option.match(key, {
              onNone: () => undefined,
              onSome: (held) => boxGitCredentialClaims(held, proxyToken),
            }),
          ),
          configOf(SESSION_SECRET),
        );

        expect(refusedByProxy.status).toBe(401);
        expect(acceptedByCredential).toBeUndefined();
        expect(box.forwarded).toHaveLength(0);
        expect(box.mints()).toBe(0);
      }),
    ),
  );

  it.effect(
    "rewrites GitHub renamed-repo redirects onto the proxy and rejects foreign redirects",
    () =>
      Effect.scoped(
        Effect.gen(function* () {
          let nextLocation =
            "https://github.com/Acme/RelayRenamed.git/info/refs?service=git-upload-pack";

          const box = yield* proxyStanding({
            sessionId: "wrun_proxy_redirect",
            name: "agent-sandbox-proxy-redirect",
            onUpstream: () =>
              new Response(null, {
                status: 301,
                headers: { location: nextLocation },
              }),
          });

          const token = yield* tokenUnder(SESSION_SECRET, {
            session: "wrun_proxy_redirect",
            name: "agent-sandbox-proxy-redirect",
            running: box.running,
          });

          const renamed = yield* box.send(
            `${GIT_PROXY_PATH}/Acme/Relay.git/info/refs?service=git-upload-pack`,
            { headers: { authorization: `Bearer ${token}` } },
          );

          expect(renamed.status).toBe(301);
          expect(renamed.headers.get("location")).toBe(
            `${ORIGIN}${GIT_PROXY_PATH}/Acme/RelayRenamed.git/info/refs?service=git-upload-pack`,
          );

          nextLocation = "https://evil.test/Acme/Relay.git/info/refs?service=git-upload-pack";

          const foreign = yield* box.send(
            `${GIT_PROXY_PATH}/Acme/Relay.git/info/refs?service=git-upload-pack`,
            { headers: { authorization: `Bearer ${token}` } },
          );

          expect(foreign.status).toBe(502);
          expect(foreign.headers.get("location")).toBeNull();
        }),
      ),
  );
});

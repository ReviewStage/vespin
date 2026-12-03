import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { it } from "@effect/vitest";
import { Database } from "@repo/database/core/query";
import { DESCRIPTION_REVISION } from "@repo/database/models/description-revisions";
import { writePage } from "@repo/database/models/task-pages";
import { createTask } from "@repo/database/models/task-store";
import { setWorkspaceAppRepositoryChecked } from "@repo/database/models/workspace-unchecked-app-repository-store";
import { user } from "@repo/database/schemas/auth";
import {
  fakeWorkspaceSeams,
  getTestDB,
  joinWorkspace,
  openTaskAgent,
  openWorkspace,
} from "@repo/database/testing";
import {
  DESCRIPTION_EDIT_REFUSAL,
  descriptionEditAnswerSchema,
} from "@repo/features/description-edit";
import { PAGE_SHOWER, taskPageOwner } from "@repo/features/page-wire";
import {
  REPOSITORY_UNREACHED,
  type RepositoryUnreached,
} from "@repo/features/repository-reach-wire";
import {
  DESCRIPTION_ACTOR,
  descriptionRevisionsAnswerSchema,
  heldTaskListAnswerSchema,
  TASK_BOUNDS,
  TASK_FILE_REFUSAL,
  taskAnswerSchema,
  taskDeleteAnswerSchema,
  taskFileAnswerSchema,
} from "@repo/features/task-wire";
import { messagesProcedures } from "@repo/service/agents/messages-procedures";
import { sessionSandboxesLayer } from "@repo/service/agents/session-sandboxes";
import {
  requestUserId,
  type SessionEndpoint,
  type UserInfoEndpoint,
} from "@repo/service/auth/bearer";
import { recordingProductAnalytics } from "@repo/service/events/server-events";
import { LINK_OUTCOME } from "@repo/service/github/github-installations";
import { HOSTED_API_ERROR, HOSTED_HTTP_STATUS } from "@repo/service/http/http";
import { modelCatalogOf } from "@repo/service/providers/model-catalog";
import type { WebServices } from "@repo/service/runtime";
import { saveNotes } from "@repo/service/tasks/description-notes";
import { taskFilesProcedures } from "@repo/service/tasks/task-files-procedures";
import { tasksApp } from "@repo/service/tasks/tasks-app";
import { tasksProcedures } from "@repo/service/tasks/tasks-procedures";
import { INVITATIONS_TEXT, makeDescriptionTask } from "@repo/service/testing/descriptions";
import {
  connectWorkspaceGitHub,
  type FakeGitHub,
  githubReaching,
  type InstallationFixture,
  NO_GITHUB,
  openGithubUser,
  type SentToGitHub,
} from "@repo/service/testing/github-app-fake";
import { hostedFetchAsClient } from "@repo/service/testing/hosted-client";
import { integrationConnectOver } from "@repo/service/testing/integration-connect";
import { keepAwakeDetached } from "@repo/service/testing/session-sandboxes-fake";
import { added } from "@repo/service/testing/task-contents";
import { unparsedWire, type WireBoundaryInput } from "@repo/wire";
import { readEither } from "@repo/wire/effect";
import { Clock, type Context, Duration, Effect, Layer, Option, Result, type Schema } from "effect";
import { HttpRouter } from "effect/http";
import { SqlClient } from "effect/sql";
import { TestClock } from "effect/testing";
import { DISPATCH_QUERY, ORPC_ROUTE_KEY } from "../server/function-dispatch.js";
import { dispatched } from "./support/platform-landing";

/**
 * The Tasks tab's task routes, answered by the group the way a
 * function answers them, over a real dialect: the bearer names the account
 * and nothing else does, and a task another account owns answers exactly as
 * one that does not exist.
 * A plan's own routes are asked at the path a client sends, landed through
 * the committed rewrites on the hosted oRPC router; the old group's at the
 * path the rewrite hands it, the task id moved from the path into the `id`
 * query. A task's repository is kept only once our
 * GitHub App, over a GitHub the test scripts, confirms the
 * installation connected to the task's workspace reaches it.
 *
 * Synthetic accounts, bearers, tokens, and repositories throughout.
 */

const ORIGIN = "https://app.test";

/** The member writing a description by hand, as the window's edits are written. */
const DEVELOPER = { actor: DESCRIPTION_ACTOR.DEVELOPER } as const;
const TASKS = "/api/tasks";
const ONE_TASK = (taskId: string) => `${TASKS}/${taskId}`;
const FILE = (taskId: string) => `${ONE_TASK(taskId)}/file`;
const SKILLS = (taskId: string) => `${ONE_TASK(taskId)}/skills`;
const TREE = (taskId: string) => `${ONE_TASK(taskId)}/tree`;

/** A window of a file the File tab asks for. */
const README_WINDOW = { path: "README.md", first: "1", last: "10" } as const;
const PAGES = (taskId: string) => `${ONE_TASK(taskId)}/pages`;
const REVISIONS = (taskId: string) => `${ONE_TASK(taskId)}/description/revisions`;
const REVISION = (taskId: string, seq: number) => `${REVISIONS(taskId)}/${seq}`;
const RESTORE = (taskId: string, seq: number) => `${REVISION(taskId, seq)}/restore`;
const EDIT = (taskId: string) => `${ONE_TASK(taskId)}/description`;

const PAGE = (taskId: string, pageId: string, version: string) =>
  `${PAGES(taskId)}/${pageId}/versions/${version}`;

const RELAY = {
  name: "Teammate invitations",
} as const;

const LEDGER = {
  name: "Billing export",
} as const;

interface Answer {
  readonly status: number;
  readonly body: WireBoundaryInput;
}

/** The Linear connector the deployment names, the accounts' own. */
const LINEAR_CONNECTORS = { LINEAR_CONNECTOR_UID: "oauth/linear" } as const;

/** A GitHub on which nobody reaches anything; the routes that read no repository never ask it. */
const UNREACHED_GITHUB: FakeGitHub = {
  layer: NO_GITHUB,
  sent: [],
  respond: () => Promise.reject(new Error("this test reaches no GitHub")),
};

/**
 * Two accounts, each behind its own bearer. The owner signed in with GitHub
 * through the App; the other signed in with Google alone, and reaches
 * nothing on GitHub.
 */
const openAccounts = (github: FakeGitHub = UNREACHED_GITHUB) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const owner = yield* openGithubUser();
    const other = `user-${randomUUID()}`;
    yield* db.insert(user).values({ id: other, name: "Test User", email: `${other}@app.test` });

    const signedIn: SignedIn = {
      bearers: new Map([
        [`Bearer ${owner}`, owner],
        [`Bearer ${other}`, other],
      ]),
      sessions: new Map([
        [sessionCookieOf(owner), owner],
        [sessionCookieOf(other), other],
      ]),
    };

    const ask = (request: Request, landedAs?: string) =>
      answer(signedIn, github, request, landedAs);

    return { owner, other, ask };
  });

/** How the suite's accounts sign in: each one's OAuth bearer, and the session cookie of a browser signed in to it. */
interface SignedIn {
  readonly bearers: ReadonlyMap<string, string>;
  readonly sessions: ReadonlyMap<string, string>;
}

/** The cookie a browser signed in to the account sends, as the faked auth service reads it. */
function sessionCookieOf(userId: string): string {
  return `better-auth.session_token=${userId}`;
}

/** The auth service's userinfo over the suite's bearers. */
function userInfoOf(bearers: ReadonlyMap<string, string>): UserInfoEndpoint {
  return (input) => {
    const sub = bearers.get(input.headers.get("authorization") ?? "");

    return Effect.succeed(sub === undefined ? undefined : { sub });
  };
}

/** The auth service's session read over the suite's session cookies. */
function sessionOf(sessions: ReadonlyMap<string, string>): SessionEndpoint {
  return (input) =>
    Effect.succeed(Option.fromNullishOr(sessions.get(input.headers.get("cookie") ?? "")));
}

/**
 * The routes over the test's own database and the GitHub given, answering
 * one request: a plan's own routes as a client sends them, landed by the
 * platform through the committed rewrites and the grouped function's
 * dispatcher on the hosted oRPC router; or, where a route key is named,
 * landed on a function holding the old group under that key.
 */
/** What the routes counted, across the file; a case reads its own account's. */
const ANALYTICS = recordingProductAnalytics();

const answer = (signedIn: SignedIn, github: FakeGitHub, request: Request, landedAs?: string) =>
  Effect.gen(function* () {
    const client = yield* SqlClient.SqlClient;

    // The handler runs on the router's own fiber, so it is handed the test's clock: the account rows hang off it.
    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, client),
      Layer.succeed(Database, yield* Database),
      Layer.succeed(Clock.Clock, yield* Clock.Clock),
      github.layer,
      ANALYTICS.layer,
      modelCatalogOf([]),
      integrationConnectOver(LINEAR_CONNECTORS),
    );

    const seams = {
      // The account read as `resolveHostedUserId` reads it: the bearer where one is carried, else the session cookie.
      resolveUserId: (incoming: Request) =>
        requestUserId(incoming, userInfoOf(signedIn.bearers), sessionOf(signedIn.sessions)),
      workspaces: yield* fakeWorkspaceSeams,
      sessionSandboxes: sessionSandboxesLayer,
      keepAwake: keepAwakeDetached,
    };

    const { handler, dispose } = HttpRouter.toWebHandler(
      tasksApp(seams).pipe(HttpRouter.provideRequest(services)),
      { disableLogger: true },
    );

    // SAFETY: the plans and transcript procedures yield the services above alone, which is all a test provides of the web runtime's services.
    const webServices = (yield* Effect.context<never>().pipe(
      Effect.provide(services),
    )) as Context.Context<WebServices>;

    const routed = hostedFetchAsClient({
      messages: messagesProcedures(seams),
      tasks: tasksProcedures(seams),
      taskFiles: taskFilesProcedures(seams),
    });

    const tasksRoute = { fetch: (each: Request) => routed(each, webServices) };

    const response = yield* Effect.promise(() => {
      if (landedAs !== undefined) {
        return dispatched(request, new Map([[landedAs, { fetch: (each) => handler(each) }]]));
      }

      return dispatched(request, new Map([[ORPC_ROUTE_KEY, tasksRoute]]));
    });

    // SAFETY: the group answers JSON; the test compares it as the wire value it is.
    const body = (yield* Effect.promise(() => response.json())) as WireBoundaryInput;
    yield* Effect.promise(() => dispose());

    return { status: response.status, body } satisfies Answer;
  });

function request(
  path: string,
  userId: string | undefined,
  init: {
    method?: string;
    body?: WireBoundaryInput;
    id?: string;
    command?: string;
    query?: Readonly<Record<string, string>>;
    /** A browser's session cookie, sent beside the bearer or, with no account named, in its place. */
    cookie?: string;
  } = {},
): Request {
  const url = new URL(path, ORIGIN);

  if (init.id !== undefined) url.searchParams.set("id", init.id);

  for (const [name, value] of Object.entries(init.query ?? {})) url.searchParams.set(name, value);

  if (init.command !== undefined) url.searchParams.set("command", init.command);
  const headers = new Headers();

  if (userId !== undefined) headers.set("authorization", `Bearer ${userId}`);

  if (init.cookie !== undefined) headers.set("cookie", init.cookie);

  // Every client sends its JSON body as JSON, which the oRPC routes read the body by.
  if (init.body !== undefined) headers.set("content-type", "application/json");

  return new Request(url, {
    method: init.method ?? "GET",
    headers,
    ...(init.body === undefined ? undefined : { body: JSON.stringify(init.body) }),
  });
}

/** An answer read as the wire declares it, failing the test where it is not one. */
function readAnswer<S extends Schema.ConstraintDecoder<unknown>>(
  schema: S,
  status: number,
  answered: Answer,
): S["Type"] {
  assert.equal(answered.status, status);
  const read = readEither(schema)(unparsedWire(answered.body));

  if (Result.isFailure(read))
    return assert.fail(`the answer is not the wire's: ${read.failure.refusal}`);

  return read.success;
}

/** The started task's id, failing the test where the answer is not a started task. */
function startedId(started: Answer): string {
  return readAnswer(taskAnswerSchema, HOSTED_HTTP_STATUS.CREATED, started).task.id;
}

const refusal = (status: number, error: string): Answer => ({ status, body: { error } });

/** The repository out of reach, with why, as the routes refuse it. */
const unreachable = (unreached: RepositoryUnreached): Answer => ({
  status: HOSTED_HTTP_STATUS.FORBIDDEN,
  body: { error: HOSTED_API_ERROR.REPOSITORY_NOT_REACHABLE, unreached },
});

/** What the contents API holds of the fixture repository, by path: a file's text, a directory, a link, or a file past the bound. */
const CONTENTS = new Map([
  ["src/invite.ts", () => fileContents(`one\ntwo\n${"x".repeat(500)}\nfour`)],
  ["src/marked.ts", () => fileContents("\uFEFFa\r\nb")],
  [
    "src/latin1.txt",
    () =>
      Response.json({
        type: "file",
        size: 3,
        encoding: "base64",
        content: Buffer.from([0x61, 0xe9, 0x62]).toString("base64"),
      }),
  ],
  ["assets/logo.png", () => fileContents("\u0089PNG\u0000\u0000")],
  [
    "big.json",
    () => Response.json({ type: "file", size: 2 * 1024 * 1024, encoding: "none", content: "" }),
  ],
  ["src", () => Response.json([{ type: "file", name: "invite.ts" }])],
  ["linked.ts", () => Response.json({ type: "symlink", target: "../outside.ts" })],
]);

/** The contents API's answer for a regular file of the text given. */
function fileContents(text: string): Response {
  const bytes = Buffer.from(text);

  return Response.json({
    type: "file",
    size: bytes.length,
    encoding: "base64",
    content: bytes.toString("base64"),
  });
}

const CONTENTS_PATH = /^\/repos\/Acme\/Relay\/contents\/(.+)$/u;

/** The fixture repository's contents, as GitHub answers them on the repository's own paths. */
function contentsOf(sent: SentToGitHub): Response | undefined {
  const named = CONTENTS_PATH.exec(new URL(sent.url).pathname);

  if (named === null) return undefined;
  const contents = CONTENTS.get(decodeURIComponent(named[1] ?? ""));

  return contents === undefined
    ? Response.json({ message: "Not Found" }, { status: 404 })
    : contents();
}

/** The installation reaching the fixture repository, under the id given: every test sharing the database connects its own, since one installation stands for one workspace. */
const relayInstallation = (id: number): InstallationFixture => ({
  id,
  login: "Acme",
  repositories: [{ owner: "Acme", name: "Relay" }],
});

/** A workspace the account owns with the installation connected to it, as a finished connect leaves it; its id. */
const openConnectedWorkspace = (ownerId: string, installation: InstallationFixture) =>
  Effect.gen(function* () {
    const workspaceId = yield* openWorkspace(ownerId);
    assert.equal(yield* connectWorkspaceGitHub(workspaceId, installation), LINK_OUTCOME.LINKED);

    return workspaceId;
  });

it.layer(getTestDB())("the plan routes", (it) => {
  it.effect(
    "a start in a workspace the account is not in answers as none, and starts nothing",
    () =>
      Effect.gen(function* () {
        const { owner, other, ask } = yield* openAccounts();
        const theirs = yield* openWorkspace(other);

        const refused = yield* ask(
          request(TASKS, owner, { method: "POST", body: { ...RELAY, workspaceId: theirs } }),
        );

        const unknown = yield* ask(
          request(TASKS, owner, { method: "POST", body: { ...RELAY, workspaceId: "nowhere" } }),
        );

        const notFound = refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND);
        assert.deepEqual(refused, notFound);
        assert.deepEqual(unknown, notFound);
        const listed = yield* ask(request(TASKS, owner));
        assert.deepEqual(
          readAnswer(heldTaskListAnswerSchema, HOSTED_HTTP_STATUS.OK, listed).tasks,
          [],
        );
      }),
  );

  it.effect("another account's plan answers as none on every route", () =>
    Effect.gen(function* () {
      const { owner, other, ask } = yield* openAccounts();
      const taskId = startedId(yield* ask(request(TASKS, owner, { method: "POST", body: RELAY })));
      const notFound = refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND);

      assert.deepEqual(yield* ask(request(ONE_TASK(taskId), other)), notFound);
      assert.deepEqual(
        yield* ask(request(ONE_TASK(taskId), other, { method: "DELETE" })),
        notFound,
      );
      assert.deepEqual(yield* ask(request(TASKS, other)), {
        status: HOSTED_HTTP_STATUS.OK,
        body: { tasks: [] },
      });
      assert.equal((yield* ask(request(ONE_TASK(taskId), owner))).status, HOSTED_HTTP_STATUS.OK);

      // The reads that need only where the plan stands, not its document, refuse it as the open does, and a plan that is none alike.
      for (const id of [taskId, randomUUID()]) {
        const bearer = id === taskId ? other : owner;

        for (const read of [
          request(FILE(id), bearer, { query: README_WINDOW }),
          request(TREE(id), bearer),
          request(SKILLS(id), bearer),
        ]) {
          assert.deepEqual(yield* ask(read), notFound, read.url);
        }
      }
    }),
  );

  it.effect(
    "a session cookie starts, reads, and deletes its account's task however the delete lands, while another account's cookie deletes and retires nothing",
    () =>
      Effect.gen(function* () {
        const { owner, other, ask } = yield* openAccounts();
        const cookie = sessionCookieOf(owner);

        const started = (body: typeof RELAY | typeof LEDGER) =>
          Effect.map(ask(request(TASKS, undefined, { method: "POST", body, cookie })), startedId);

        const relay = yield* started(RELAY);
        const ledger = yield* started(LEDGER);

        const deletedBy = (taskId: string, by: string) =>
          ask(request(ONE_TASK(taskId), undefined, { method: "DELETE", cookie: by }));

        const notFound = refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND);

        // A delete is answered with the transaction it committed in, whichever that is.
        const deletedAs = (taskId: string, by: string) =>
          Effect.map(
            deletedBy(taskId, by),
            (answer) => readAnswer(taskDeleteAnswerSchema, HOSTED_HTTP_STATUS.OK, answer).deleted,
          );

        assert.equal(
          (yield* ask(request(ONE_TASK(relay), undefined, { cookie }))).status,
          HOSTED_HTTP_STATUS.OK,
          "the cookie names the account on a read",
        );
        assert.deepEqual(yield* deletedBy(relay, sessionCookieOf(other)), notFound);
        assert.deepEqual(yield* deletedBy(ledger, sessionCookieOf(other)), notFound);

        assert.equal(yield* deletedAs(relay, cookie), true);
        assert.equal(yield* deletedAs(ledger, cookie), true);
        assert.deepEqual(
          readAnswer(
            heldTaskListAnswerSchema,
            HOSTED_HTTP_STATUS.OK,
            yield* ask(request(TASKS, owner)),
          ).tasks,
          [],
        );
      }),
  );

  it.effect(
    "an edit of another account's plan answers as none, and one that does not read is refused",
    () =>
      Effect.gen(function* () {
        const { owner, other, ask } = yield* openAccounts();

        const taskId = startedId(
          yield* ask(request(TASKS, owner, { method: "POST", body: RELAY })),
        );

        const body = {
          description: { base: "", value: "Mine now.\n" },
        };

        assert.deepEqual(
          yield* ask(request(EDIT(taskId), other, { method: "POST", body })),
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );
        assert.deepEqual(
          yield* ask(
            request(EDIT(taskId), owner, {
              method: "POST",
              body: { field: "openQuestions", base: [], value: "Not a list." },
            }),
          ),
          refusal(HOSTED_HTTP_STATUS.BAD_REQUEST, HOSTED_API_ERROR.INVALID_REQUEST),
        );
        assert.deepEqual(
          yield* ask(request(EDIT(taskId), owner, { method: "GET" })),
          refusal(HOSTED_HTTP_STATUS.METHOD_NOT_ALLOWED, HOSTED_API_ERROR.METHOD_NOT_ALLOWED),
        );
      }),
  );

  it.effect(
    "a repository the App reaches no installation of for the account is refused, and nothing is written",
    () =>
      Effect.gen(function* () {
        const github = githubReaching([
          { id: 1, login: "acme", repositories: [{ owner: "acme", name: "relay" }] },
        ]);

        const { owner, ask } = yield* openAccounts(github);

        const taskId = startedId(
          yield* ask(request(TASKS, owner, { method: "POST", body: RELAY })),
        );

        const unchosen = yield* ask(
          request(TASKS, owner, { method: "POST", body: { ...RELAY, repository: "acme/ledger" } }),
        );

        const elsewhere = yield* ask(
          request(ONE_TASK(taskId), owner, {
            method: "PATCH",
            body: { name: "Team invites", repository: "octocat/relay" },
          }),
        );

        assert.deepEqual(
          [unchosen, elsewhere],
          [
            unreachable({ reason: REPOSITORY_UNREACHED.NOT_CONNECTED, repository: "acme/ledger" }),
            unreachable({
              reason: REPOSITORY_UNREACHED.NOT_CONNECTED,
              repository: "octocat/relay",
            }),
          ],
        );

        const opened = readAnswer(
          taskAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(request(ONE_TASK(taskId), owner)),
        );

        assert.deepEqual([opened.task.name, opened.task.repository], [RELAY.name, null]);
        assert.equal(
          readAnswer(
            heldTaskListAnswerSchema,
            HOSTED_HTTP_STATUS.OK,
            yield* ask(request(TASKS, owner)),
          ).tasks.length,
          1,
        );
      }),
  );

  it.effect(
    "a file is refused by the rule show_code keeps: a secret file and a path leaving the tree before GitHub is asked, and a missing file, a directory, a link, and a file too large or not text by name, one GitHub found nothing at naming the branch it was looked for on",
    () =>
      Effect.gen(function* () {
        const relay = relayInstallation(7002);
        const github = githubReaching([relay], undefined, {}, contentsOf);
        const { owner, ask } = yield* openAccounts(github);
        const workspaceId = yield* openConnectedWorkspace(owner, relay);

        const taskId = startedId(
          yield* ask(
            request(TASKS, owner, {
              method: "POST",
              body: { ...RELAY, workspaceId, repository: "acme/relay" },
            }),
          ),
        );

        const refusalOf = (path: string) =>
          Effect.map(
            ask(request(FILE(taskId), owner, { query: { path, first: "1", last: "10" } })),
            (answered) => readAnswer(taskFileAnswerSchema, HOSTED_HTTP_STATUS.OK, answered),
          );

        const asked = () =>
          github.sent.filter((sent) => CONTENTS_PATH.test(new URL(sent.url).pathname)).length;

        assert.deepEqual(yield* refusalOf("config/.env.local"), {
          refusal: TASK_FILE_REFUSAL.SECRET,
        });
        const missing = { refusal: TASK_FILE_REFUSAL.MISSING };
        assert.deepEqual(yield* refusalOf("src/../../other/secret.ts"), missing);
        assert.equal(asked(), 0, "neither is asked of GitHub");
        assert.deepEqual(
          yield* refusalOf("gone.ts"),
          { ...missing, branch: "main" },
          "nothing at the path names the branch it was looked for on",
        );
        assert.deepEqual(yield* refusalOf("src"), missing, "a directory is on the branch");
        assert.deepEqual(yield* refusalOf("linked.ts"), missing, "a link is on the branch");
        assert.deepEqual(yield* refusalOf("big.json"), { refusal: TASK_FILE_REFUSAL.NOT_TEXT });
        assert.deepEqual(yield* refusalOf("assets/logo.png"), {
          refusal: TASK_FILE_REFUSAL.NOT_TEXT,
        });
      }),
  );

  /**
   * The owner's description written twice, far enough apart to be two revisions:
   * the context first, then the goal.
   */
  const twoRevisions = (userId: string, taskId: string) =>
    Effect.gen(function* () {
      yield* saveNotes(
        { userId, taskId: taskId },
        [added("Context", "Only admins can invite.")],
        DEVELOPER,
      );
      yield* TestClock.adjust(Duration.millis(DESCRIPTION_REVISION.JOIN_WITHIN_MS + 1));
      yield* saveNotes(
        { userId, taskId: taskId },
        [added("Goal", "Members invite by email.")],
        DEVELOPER,
      );
    });

  it.effect(
    "another account reads no history of the description, no revision of it, and restores none",
    () =>
      Effect.gen(function* () {
        const { owner, other, ask } = yield* openAccounts();

        const taskId = startedId(
          yield* ask(request(TASKS, owner, { method: "POST", body: RELAY })),
        );

        yield* twoRevisions(owner, taskId);
        const notFound = refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND);

        assert.deepEqual(yield* ask(request(REVISIONS(taskId), other)), {
          status: HOSTED_HTTP_STATUS.OK,
          body: { revisions: [] },
        });
        assert.deepEqual(yield* ask(request(REVISION(taskId, 1), other)), notFound);
        assert.deepEqual(
          yield* ask(request(RESTORE(taskId, 1), other, { method: "POST" })),
          notFound,
        );

        const page = readAnswer(
          descriptionRevisionsAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(request(REVISIONS(taskId), owner)),
        );

        assert.deepEqual(
          page.revisions.map(({ seq }) => seq),
          [2, 1],
        );
      }),
  );

  it.effect(
    "another account reads no page of the plan, and a version that names none answers as none or is refused",
    () =>
      Effect.gen(function* () {
        const { owner, other, ask } = yield* openAccounts();

        const started = readAnswer(
          taskAnswerSchema,
          HOSTED_HTTP_STATUS.CREATED,
          yield* ask(request(TASKS, owner, { method: "POST", body: RELAY })),
        ).task;

        const taskId = started.id;

        const shownBy = {
          kind: PAGE_SHOWER.AGENT,
          agentId: yield* openTaskAgent(owner, started.workspaceId, taskId),
        } as const;

        const page = Option.getOrThrow(
          yield* writePage(
            owner,
            taskPageOwner(taskId),
            { title: "Invite funnel", html: "<p>v1</p>" },
            shownBy,
          ),
        );

        const version = (asker: string, pageId: string, number: string, method?: string) =>
          ask(request(PAGE(taskId, pageId, number), asker, method === undefined ? {} : { method }));

        const notFound = refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND);

        assert.deepEqual(yield* ask(request(PAGES(taskId), other)), {
          status: HOSTED_HTTP_STATUS.OK,
          body: { pages: [] },
        });
        assert.deepEqual(yield* ask(request(PAGE(taskId, page.id, "1"), owner)), {
          status: HOSTED_HTTP_STATUS.OK,
          body: {
            page: {
              id: page.id,
              title: "Invite funnel",
              version: 1,
              at: page.at,
              shownBy,
              html: "<p>v1</p>",
            },
          },
        });
        assert.deepEqual(yield* version(other, page.id, "1"), notFound);
        assert.deepEqual(yield* version(owner, page.id, "2"), notFound);
        assert.deepEqual(yield* version(owner, "not-a-page", "1"), notFound);
        assert.deepEqual(
          yield* version(owner, page.id, "0"),
          refusal(HOSTED_HTTP_STATUS.BAD_REQUEST, HOSTED_API_ERROR.INVALID_REQUEST),
        );
        assert.deepEqual(
          yield* version(owner, page.id, "1", "POST"),
          refusal(HOSTED_HTTP_STATUS.METHOD_NOT_ALLOWED, HOSTED_API_ERROR.METHOD_NOT_ALLOWED),
        );
      }),
  );

  it.effect(
    "a route-path a client names on a plan's pages cannot steer the read to another procedure: it answers as the pages, and a delete there deletes nothing",
    () =>
      Effect.gen(function* () {
        const { owner, ask } = yield* openAccounts();

        const taskId = startedId(
          yield* ask(request(TASKS, owner, { method: "POST", body: RELAY })),
        );

        const steered = (method?: string) =>
          ask(
            request(PAGES(taskId), owner, {
              query: { [DISPATCH_QUERY.PATH]: "tasks/plan" },
              ...(method === undefined ? undefined : { method }),
            }),
          );

        assert.deepEqual(yield* steered(), { status: HOSTED_HTTP_STATUS.OK, body: { pages: [] } });
        assert.deepEqual(
          yield* steered("DELETE"),
          refusal(HOSTED_HTTP_STATUS.METHOD_NOT_ALLOWED, HOSTED_API_ERROR.METHOD_NOT_ALLOWED),
        );
        assert.equal(
          (yield* ask(request(ONE_TASK(taskId), owner))).status,
          HOSTED_HTTP_STATUS.OK,
          "the plan stands",
        );
      }),
  );

  it.effect(
    "a document edit keeps what Vespin wrote meanwhile, answers a line it changed as the text stands, and refuses a text past the bound",
    () =>
      Effect.gen(function* () {
        const { owner, ask } = yield* openAccounts();

        const taskId = startedId(
          yield* ask(request(TASKS, owner, { method: "POST", body: RELAY })),
        );

        const appText = `${INVITATIONS_TEXT}- An accepted invite is never reused.\n`;
        yield* makeDescriptionTask(taskId, appText);

        const edit = (id: string, value: string) =>
          ask(
            request(EDIT(id), owner, {
              method: "POST",
              body: { description: { base: INVITATIONS_TEXT, value } },
            }),
          );

        // At the bound alone, but past it once laid over the line we added.
        const padding = "x".repeat(TASK_BOUNDS.MAX_BODY_CHARS - INVITATIONS_TEXT.length);

        const oversized = yield* edit(
          taskId,
          INVITATIONS_TEXT.replace("Only an admin", `Only an admin${padding}`),
        );

        const merged = readAnswer(
          descriptionEditAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* edit(taskId, INVITATIONS_TEXT.replace("Only an admin", "Only an owner")),
        );

        const conflicted = yield* edit(
          taskId,
          INVITATIONS_TEXT.replace("Only an admin", "Only a workspace admin"),
        );

        assert.ok("task" in merged);
        const mergedText = appText.replace("Only an admin", "Only an owner");
        assert.equal(merged.task.description.body, mergedText);
        assert.deepEqual(conflicted, {
          status: HOSTED_HTTP_STATUS.OK,
          body: { conflict: { current: mergedText, by: merged.task.lastEdit } },
        });
        assert.deepEqual(oversized, {
          status: HOSTED_HTTP_STATUS.OK,
          body: { refused: DESCRIPTION_EDIT_REFUSAL.TOO_LONG },
        });
      }),
  );

  it.effect(
    "a repository the workspace's installation reaches that a member unchecked is refused as unchecked, and a check lets the task start on it again",
    () =>
      Effect.gen(function* () {
        const relay = relayInstallation(7021);
        const { owner, ask } = yield* openAccounts(githubReaching([relay]));
        const workspaceId = yield* openConnectedWorkspace(owner, relay);

        const start = () =>
          ask(
            request(TASKS, owner, {
              method: "POST",
              body: { ...RELAY, workspaceId, repository: "acme/relay" },
            }),
          );

        yield* setWorkspaceAppRepositoryChecked(
          owner,
          workspaceId,
          "Acme/Relay",
          false,
          new Date(),
        );
        const unchecked = yield* start();
        yield* setWorkspaceAppRepositoryChecked(owner, workspaceId, "Acme/Relay", true, new Date());
        const checked = yield* start();

        assert.deepEqual(
          unchecked,
          unreachable({ reason: REPOSITORY_UNREACHED.UNCHECKED, repository: "acme/relay" }),
        );
        assert.equal(checked.status, HOSTED_HTTP_STATUS.CREATED);
      }),
  );

  it.effect(
    "a plan takes only its workspace installation's repositories, at its start and in a change, and a personal workspace with nothing connected takes none",
    () =>
      Effect.gen(function* () {
        const acmeInstallation = {
          id: 7101,
          login: "acme",
          accountId: 9101,
          repositories: [{ owner: "acme", name: "relay" }],
        };

        const github = githubReaching([
          acmeInstallation,
          { id: 7102, login: "octocat", repositories: [{ owner: "octocat", name: "dotfiles" }] },
        ]);

        const { owner, ask } = yield* openAccounts(github);
        const acme = yield* openConnectedWorkspace(owner, acmeInstallation);

        const start = (body: WireBoundaryInput) =>
          ask(request(TASKS, owner, { method: "POST", body }));

        const change = (taskId: string, repository: string) =>
          ask(request(ONE_TASK(taskId), owner, { method: "PATCH", body: { repository } }));

        const repositoryOf = (status: number, answered: Answer) =>
          readAnswer(taskAnswerSchema, status, answered).task.repository;

        const ofOtherOwner = unreachable({
          reason: REPOSITORY_UNREACHED.OTHER_OWNER,
          repository: "octocat/dotfiles",
          connectedTo: "acme",
        });

        const notConnected = (repository: string) =>
          unreachable({ reason: REPOSITORY_UNREACHED.NOT_CONNECTED, repository });

        const relay = yield* start({ ...RELAY, workspaceId: acme, repository: "acme/relay" });

        const otherStart = yield* start({
          ...LEDGER,
          workspaceId: acme,
          repository: "octocat/dotfiles",
        });

        const unnamed = startedId(yield* start({ ...LEDGER, workspaceId: acme }));
        const otherChange = yield* change(unnamed, "octocat/dotfiles");
        const ownChange = yield* change(unnamed, "acme/relay");
        // The personal workspace has nothing connected, so even the repository the account's own workspace reaches is refused there.
        const personalStart = yield* start({ ...LEDGER, repository: "acme/relay" });
        const personal = startedId(yield* start(LEDGER));

        const personalChanges = [
          yield* change(personal, "octocat/dotfiles"),
          yield* change(personal, "acme/relay"),
        ];

        assert.equal(repositoryOf(HOSTED_HTTP_STATUS.CREATED, relay), "acme/relay");
        assert.deepEqual([otherStart, otherChange], [ofOtherOwner, ofOtherOwner]);
        assert.equal(repositoryOf(HOSTED_HTTP_STATUS.OK, ownChange), "acme/relay");
        assert.deepEqual(
          [personalStart, ...personalChanges],
          [
            notConnected("acme/relay"),
            notConnected("octocat/dotfiles"),
            notConnected("acme/relay"),
          ],
        );

        const opened = readAnswer(
          taskAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(request(ONE_TASK(personal), owner)),
        );

        assert.equal(opened.task.repository, null);

        const listed = readAnswer(
          heldTaskListAnswerSchema,
          HOSTED_HTTP_STATUS.OK,
          yield* ask(request(TASKS, owner)),
        );

        assert.equal(listed.tasks.length, 3);
      }),
  );

  it.effect(
    "a plan's owner moves it to a workspace of theirs whose GitHub reaches its repository; a teammate may not, a workspace the owner is not in answers as none, and one that does not reach the repository says why",
    () =>
      Effect.gen(function* () {
        const acmeInstallation = {
          id: 7201,
          login: "acme",
          accountId: 9201,
          repositories: [{ owner: "acme", name: "relay" }],
        };

        const octocatInstallation = {
          id: 7202,
          login: "octocat",
          accountId: 9202,
          repositories: [{ owner: "octocat", name: "dotfiles" }],
        };

        const github = githubReaching([acmeInstallation, octocatInstallation]);
        const { owner, other, ask } = yield* openAccounts(github);
        const bare = yield* openWorkspace(owner);
        const acme = yield* openConnectedWorkspace(owner, acmeInstallation);
        const octocat = yield* openConnectedWorkspace(owner, octocatInstallation);
        const strangers = yield* openWorkspace(other);
        yield* joinWorkspace(bare, other);

        const task = yield* createTask(owner, {
          organizationId: bare,
          name: RELAY.name,
          repository: "acme/relay",
        });

        const move = (bearer: string, workspaceId: string) =>
          ask(request(ONE_TASK(task.id), bearer, { method: "PATCH", body: { workspaceId } }));

        const byTeammate = yield* move(other, acme);
        const toStrangers = yield* move(owner, strangers);
        const toOctocat = yield* move(owner, octocat);
        const toAcme = yield* move(owner, acme);

        assert.deepEqual(
          byTeammate,
          refusal(HOSTED_HTTP_STATUS.FORBIDDEN, HOSTED_API_ERROR.NOT_PERMITTED),
        );
        assert.deepEqual(
          toStrangers,
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );
        assert.deepEqual(
          toOctocat,
          unreachable({
            reason: REPOSITORY_UNREACHED.OTHER_OWNER,
            repository: "acme/relay",
            connectedTo: "octocat",
          }),
        );
        const moved = readAnswer(taskAnswerSchema, HOSTED_HTTP_STATUS.OK, toAcme).task;
        assert.deepEqual([moved.workspaceId, moved.repository], [acme, "acme/relay"]);
        // The teammate was in the workspace the task left, not the one it moved to.
        assert.deepEqual(
          yield* ask(request(ONE_TASK(task.id), other)),
          refusal(HOSTED_HTTP_STATUS.NOT_FOUND, HOSTED_API_ERROR.NOT_FOUND),
        );
      }),
  );
});

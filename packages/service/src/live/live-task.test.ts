import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { expect, it } from "@effect/vitest";
import { RUNNER_HARNESS } from "@repo/agent-runner/protocol";
import type { LiveStatement } from "@repo/database/core/live-statement";
import { Database } from "@repo/database/core/query";
import { memberDb } from "@repo/database/core/scoped-db";
import { writeViewChoice } from "@repo/database/models/account-view-choices";
import { pointBrowserTab, upsertBrowserTab } from "@repo/database/models/agent-browser-tabs";
import { followAgent } from "@repo/database/models/agent-follower-store";
import {
  createAgent,
  pinAgentCommitted,
  readAgent,
  recordPendingSwitch,
  renameAgentCommitted,
} from "@repo/database/models/agent-store";
import {
  DESCRIPTION_COMMENT_OUTCOME,
  type DescriptionCommentOutcome,
} from "@repo/database/models/comment-thread-writes";
import {
  actOnDescriptionCommentThread,
  startDescriptionCommentThread,
} from "@repo/database/models/description-comments";
import {
  editManagerSaid,
  writeManagerChatMessage,
} from "@repo/database/models/manager-chat-messages";
import { startMediaCommentThread } from "@repo/database/models/media-comments";
import { writePage } from "@repo/database/models/task-pages";
import { setWorkspaceSandboxVcpus } from "@repo/database/models/workspace-sandbox-size-store";
import { agentTable } from "@repo/database/schemas/agent";
import { attachment } from "@repo/database/schemas/attachment";
import { descriptionRevision } from "@repo/database/schemas/description-revision";
import { inboxItem } from "@repo/database/schemas/inbox";
import { managerMember } from "@repo/database/schemas/manager-member";
import { turns } from "@repo/database/schemas/storage";
import { task } from "@repo/database/schemas/task";
import { taskBlock } from "@repo/database/schemas/task-block";
import { sectionEntry, taskSection } from "@repo/database/schemas/task-section";
import {
  CONVERSATION_RUNTIME,
  SECTION_ENTRY_TARGET,
  type SectionEntryTargetKind,
} from "@repo/database/storage-vocabulary";
import { TOPIC } from "@repo/database/sync/notification";
import { inboxItemSync } from "@repo/database/sync/tables";
import {
  createTask,
  deleteTask,
  expectTopicsFire,
  fakeWorkspaceSeams,
  getTestDB,
  joinManager,
  joinWorkspace,
  leaveWorkspace,
  madeChiefOfStaffInPlace,
  openChiefOfStaff,
  openManagerAgent,
  openPrivateManager,
  openPrivateTask,
  openTaskAgent,
  openWorkspace,
  startTask,
  updateTask,
  workspaceDb,
} from "@repo/database/testing";
import { AGENT_BROWSER_TAB_OPENER } from "@repo/features/agent-browser-tab-wire";
import { AGENT_FOLLOWERS_READ } from "@repo/features/agent-followers-live";
import { AGENT_ORIGIN_READ, agentOriginOfLive } from "@repo/features/agent-origin-live";
import { AGENT_SUGGESTION_READ, agentSuggestionOfLive } from "@repo/features/agent-suggestion-live";
import { AGENT_KIND } from "@repo/features/agent-wire";
import { AUTOMATION_FIRING } from "@repo/features/automation-wire";
import { BROWSER_CURSOR_KIND } from "@repo/features/browser-agent-actions";
import { TASK_BROWSER_TABS_READ } from "@repo/features/browser-tabs-live";
import { MEDIA_COMMENTS_READ, TASK_COMMENTS_READ } from "@repo/features/description-comment-live";
import {
  DESCRIPTION_COMMENT_ACTION,
  DESCRIPTION_COMMENT_ACTOR,
} from "@repo/features/description-comment-wire";
import { GITHUB_ACCESS } from "@repo/features/github-repositories-wire";
import { TASK_INBOX_READ } from "@repo/features/inbox-live";
import {
  LIVE_FIRST_PAGE,
  LIVE_POLL,
  LIVE_POLL_URL,
  LIVE_READ_HOLD,
  LIVE_USER_QUERY,
  liveDigestOf,
  type SealedLiveQueryWire,
} from "@repo/features/live-wire";
import { MANAGER_CHAT_AUTHOR, MANAGER_CHAT_READ } from "@repo/features/manager-chat-live";
import { agentPageOwner, PAGE_SHOWER, taskPageOwner } from "@repo/features/page-wire";
import { SIDEBAR_READ } from "@repo/features/sidebar-live";
import { TASK_HISTORY_READ } from "@repo/features/task-history-live";
import {
  PERSON_PAGE_READ,
  TASK_LIST_READ,
  TASK_PAGE_READ,
  TASK_RELATIONS_READ,
  TASK_ROWS_READ,
} from "@repo/features/task-list-live";
import { AGENT_PAGES_READ, TASK_PAGES_READ } from "@repo/features/task-pages-live";
import { TASK_RECORD_READ } from "@repo/features/task-record-live";
import { DESCRIPTION_ACTOR, TASK_STATUS, type TaskStatus } from "@repo/features/task-wire";
import { VIEW_CHOICES_READ } from "@repo/features/view-choice-live";
import { VIEW_CHOICE_KEY, type ViewChoiceKey } from "@repo/features/view-choice-wire";
import { WORKSPACE_ROLE } from "@repo/features/workspace-wire";
import { TURN_ORIGIN, TURN_STATUS, type WireBoundaryInput } from "@repo/wire";
import { MockLanguageModelV4 } from "ai/test";
import { and, eq } from "drizzle-orm";
import {
  Clock,
  Deferred,
  Duration,
  Effect,
  Record as EffectRecord,
  Fiber,
  Layer,
  Logger,
  Option,
  Queue,
  Redacted,
  Result,
  Schema,
} from "effect";
import { SqlClient } from "effect/sql";
import { SqlError, UnknownError } from "effect/sql/SqlError";
import { TestClock } from "effect/testing";
import { listAgentFollowersAsked } from "../agents/agent-following.js";
import { startThreadSuggestion } from "../agents/coder-host/suggestion.js";
import { HostedEnvironment } from "../environment.js";
import { HOSTED_API_ERROR, HOSTED_HTTP_STATUS } from "../http/http.js";
import { HOSTED_REFUSAL } from "../http/http-effect.js";
import {
  markInboxItemRead,
  postInboxMessage,
  postInboxThread,
  withdrawInboxMessage,
} from "../inbox/inbox-store.js";
import type { SyncMoved } from "../sync/live-query.js";
import type { SyncService } from "../sync/watch.js";
import { hostedAnswer } from "../testing/hosted-route.js";
import {
  askHeld,
  askParts,
  askTask,
  clientKeysOf,
  conversationOf,
  idsOf,
  KEYED_ENVIRONMENT,
  keysOf,
  ORIGIN,
  openItem,
  openUser,
} from "../testing/live-asks.js";
import { mostLoopsOf } from "../testing/live-statement.js";
import { liveProcedures } from "./live-procedures.js";
import { rowsSql } from "./poll-sealer.js";
import { agentOriginRead } from "./reads/agent-origin.js";
import { taskInboxRead } from "./reads/scope-inbox.js";
import { tasksRead } from "./reads/tasks.js";

it.layer(getTestDB())("a task's live reads", (it) => {
  it.effect(
    "a task's pages and calls are answered polled a part each for an account that reaches it, and not found for one that does not",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const started = yield* startTask(dana, { name: "Teammate invitations" });
        const ask = (bearer: string) => askTask({ bearer, taskId: started.id });

        const own = yield* ask(dana);
        assert.equal(own.status, HOSTED_HTTP_STATUS.OK);
        const answer = Schema.decodeUnknownSync(TASK_RECORD_READ.answer)(own.body);
        assert.equal(answer.url, LIVE_POLL_URL);

        for (const query of [answer.queries.pages, answer.queries.calls]) {
          assert.deepEqual(query.rows, [], "the task holds no pages or calls yet");
        }

        const notFound = {
          status: HOSTED_HTTP_STATUS.NOT_FOUND,
          body: { error: HOSTED_API_ERROR.NOT_FOUND },
        };

        assert.deepEqual(yield* ask(eli), notFound);
        assert.deepEqual(yield* askTask({ bearer: dana, taskId: "not-a-task" }), notFound);
      }),
  );

  it.effect("a live statement that fails logs its cause once and is answered unavailable", () =>
    Effect.gen(function* () {
      const dana = yield* openUser;
      const started = yield* startTask(dana, { name: "Teammate invitations" });
      const client = yield* SqlClient.SqlClient;
      const logged: string[] = [];
      let broken = false;

      const breaking = new Proxy(client, {
        get: (target, key) => {
          if (key !== "unsafe" || broken) {
            // SAFETY: a proxy is asked only for the client's own keys.
            return target[key as keyof SqlClient.SqlClient];
          }

          broken = true;

          return () => target.unsafe("select 1 / 0");
        },
      });

      const answered = yield* askTask({ bearer: dana, taskId: started.id, sql: breaking }).pipe(
        Effect.provide(
          Logger.layer([
            Logger.make(({ message }) => {
              logged.push([message].flat().map(String).join(" "));
            }),
          ]),
        ),
      );

      expect(answered).toEqual({
        status: HOSTED_HTTP_STATUS.SERVICE_UNAVAILABLE,
        body: { error: HOSTED_API_ERROR.UNAVAILABLE },
      });
      expect(logged).toEqual([
        "Hosted store unavailable: SqlError: UnknownError (code 22012)",
        "request finished",
      ]);
    }),
  );

  it.effect(
    "a held reader no notice wakes is answered the hold's last reading at its end, and a change made unannounced meanwhile by its next ask at once",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const started = yield* startTask(dana, { name: "Teammate invitations" });
        const waiting = yield* Queue.unbounded<void>();

        const hub: SyncService = {
          watch: () =>
            Effect.succeed({
              next: Effect.andThen(Queue.offer(waiting, undefined), Effect.never),
              nextOfAny: Effect.succeed(Effect.never),
              heardAt: Effect.succeed(Option.none()),
            }),
        };

        const ask = (after?: string) =>
          Effect.map(
            askTask({
              bearer: dana,
              taskId: started.id,
              poll: true,
              hub,
              ...(after === undefined ? undefined : { after }),
            }),
            ({ body }) => Schema.decodeUnknownSync(TASK_RECORD_READ.answer)(body).queries,
          );

        const first = yield* ask();
        const after = liveDigestOf(first);
        assert.ok(after !== undefined);
        const held = yield* Effect.forkChild(ask(after));
        yield* Queue.take(waiting);
        const db = yield* Database;
        const savedAt = new Date(Date.UTC(2026, 11, 4, 10, 30));
        yield* db.update(task).set({ updatedAt: savedAt }).where(eq(task.id, started.id));
        yield* TestClock.adjust(LIVE_READ_HOLD);
        const ended = yield* Fiber.join(held);
        assert.equal(liveDigestOf(ended), after, "the hold's last reading, unmoved");
        assert.equal(ended.description.rows, undefined);

        const next = yield* ask(after);
        assert.deepEqual(
          next.description.rows?.map((row) =>
            Schema.decodeUnknownSync(
              Schema.Struct({ taskId: Schema.String, savedAt: Schema.Number }),
            )(row),
          ),
          [{ taskId: started.id, savedAt: savedAt.getTime() }],
        );
      }),
  );

  it.effect(
    "an agent's pages on no task are answered polled to every member of its workspace who reaches the agent, and a Chief of Staff's are not found for a teammate or an outsider",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const outsider = yield* openUser;
        const workspace = yield* openWorkspace(dana);
        yield* joinWorkspace(workspace, eli);
        yield* openWorkspace(outsider);
        const chief = yield* openChiefOfStaff(dana, workspace);

        const shown = Option.getOrThrow(
          yield* writePage(
            dana,
            agentPageOwner(chief.id),
            { title: "Week ahead", html: "<p>Week</p>" },
            { kind: PAGE_SHOWER.AGENT, agentId: chief.id },
          ),
        );

        const path = "/api/live/agent-pages";

        for (const bearer of [outsider, eli]) {
          expect(yield* askTask({ bearer, taskId: chief.id, path })).toEqual({
            status: HOSTED_HTTP_STATUS.NOT_FOUND,
            body: { error: HOSTED_API_ERROR.NOT_FOUND },
          });
        }

        const polled = yield* askTask({ bearer: dana, taskId: chief.id, path });
        assert.equal(polled.status, HOSTED_HTTP_STATUS.OK, JSON.stringify(polled.body));
        const rows = Schema.decodeUnknownSync(AGENT_PAGES_READ.answer)(polled.body);
        assert.deepEqual(
          Schema.decodeUnknownSync(AGENT_PAGES_READ.rows)({
            pages: rows.queries.pages.rows,
          }).pages.map((page) => [page.id, page.title]),
          [[shown.id, "Week ahead"]],
        );
      }),
  );

  it.effect(
    "a task's pages are answered polled with their rows inline for an account that reaches the task, and not found for one that does not",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const started = yield* startTask(dana, { name: "Teammate invitations" });
        const agentId = yield* openTaskAgent(dana, started.workspaceId, started.id);

        const shown = Option.getOrThrow(
          yield* writePage(
            dana,
            taskPageOwner(started.id),
            { title: "Invite funnel", html: "<p>One</p>" },
            { kind: PAGE_SHOWER.AGENT, agentId },
          ),
        );

        const path = "/api/live/task-pages";

        assert.deepEqual(
          yield* askTask({
            bearer: eli,
            taskId: started.id,
            path,
          }),
          { status: HOSTED_HTTP_STATUS.NOT_FOUND, body: { error: HOSTED_API_ERROR.NOT_FOUND } },
        );
        assert.deepEqual(
          yield* askTask({
            bearer: dana,
            forUser: eli,
            taskId: started.id,
            path,
          }),
          {
            status: HOSTED_HTTP_STATUS.UNAUTHORIZED,
            body: { error: HOSTED_API_ERROR.INVALID_TOKEN },
          },
          "a read started for another account is signed out",
        );

        const polled = yield* askTask({ bearer: dana, taskId: started.id, path });
        assert.equal(polled.status, HOSTED_HTTP_STATUS.OK);
        const rows = Schema.decodeUnknownSync(TASK_PAGES_READ.answer)(polled.body);
        assert.equal(rows.url, LIVE_POLL_URL);
        assert.deepEqual(
          Schema.decodeUnknownSync(TASK_PAGES_READ.rows)({
            pages: rows.queries.pages.rows,
          }).pages.map((page) => [page.id, page.version]),
          [[shown.id, 1]],
        );
      }),
  );

  it.effect(
    "a task's Browser tabs are answered polled with each tab's pointer inline for an account that reaches the task, and not found for one that does not",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const started = yield* startTask(dana, { name: "Teammate invitations" });

        const coder = yield* createAgent(dana, {
          taskId: started.id,
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          repository: "acme/relay",
          descriptionSnapshot: "# Teammate invitations\n",
          prompt: null,
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        });

        const { agent } = Option.getOrThrow(coder);

        const tab = yield* upsertBrowserTab({
          conversationId: agent.conversationId,
          targetId: "target-1",
          address: "http://localhost:3000/",
          title: "Invites",
          openedBy: { kind: AGENT_BROWSER_TAB_OPENER.AGENT },
        });

        const at = yield* Clock.currentTimeMillis;
        yield* pointBrowserTab(agent.conversationId, {
          tab: "target-1",
          x: 12,
          y: 34,
          kind: BROWSER_CURSOR_KIND.TYPE,
          viewport: { width: 1280, height: 800 },
          at,
        });
        const path = "/api/live/task-browser-tabs";

        assert.deepEqual(
          yield* askTask({
            bearer: eli,
            taskId: started.id,
            path,
          }),
          { status: HOSTED_HTTP_STATUS.NOT_FOUND, body: { error: HOSTED_API_ERROR.NOT_FOUND } },
        );

        const polled = yield* askTask({ bearer: dana, taskId: started.id, path });
        assert.equal(polled.status, HOSTED_HTTP_STATUS.OK);
        const rows = Schema.decodeUnknownSync(TASK_BROWSER_TABS_READ.answer)(polled.body);
        assert.equal(rows.url, LIVE_POLL_URL);

        const [line] = Schema.decodeUnknownSync(TASK_BROWSER_TABS_READ.rows)({
          tabs: rows.queries.tabs.rows,
        }).tabs;

        assert.deepEqual(
          line && [
            line.id,
            line.agentId,
            line.cursorX,
            line.cursorY,
            line.cursorKind,
            line.cursorAt,
          ],
          [tab.id, agent.id, 12, 34, BROWSER_CURSOR_KIND.TYPE, at],
        );
      }),
  );

  it.effect(
    "a task's newest page of history is answered polled for an account that reaches the task, and not found for one that does not",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const started = yield* startTask(dana, { name: "Teammate invitations" });
        const path = "/api/live/task-history";

        const own = yield* askTask({ bearer: dana, taskId: started.id, path });
        assert.equal(own.status, HOSTED_HTTP_STATUS.OK);
        const answer = Schema.decodeUnknownSync(TASK_HISTORY_READ.answer)(own.body);
        assert.equal(answer.url, LIVE_POLL_URL);
        assert.deepEqual(answer.queries.revisions.rows, [], "the description is not saved yet");
        assert.deepEqual(
          yield* askTask({
            bearer: eli,
            taskId: started.id,
            path,
          }),
          { status: HOSTED_HTTP_STATUS.NOT_FOUND, body: { error: HOSTED_API_ERROR.NOT_FOUND } },
        );
      }),
  );

  it.effect(
    "an automation's agent's origin is answered polled to a member, with who asked for the run, not found for a stranger, and no row of the statement reaches one",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const teammate = yield* openUser;
        const stranger = yield* openUser;
        const workspaceId = yield* openWorkspace(dana);
        yield* joinWorkspace(workspaceId, teammate);

        const { id: taskId } = yield* createTask(dana, {
          organizationId: workspaceId,
          name: "Triage",
        });

        const started = yield* createAgent(dana, {
          taskId,
          descriptionSnapshot: null,
          prompt: "Triage the inbox.",
          idempotencyKey: randomUUID(),
          model: "anthropic/claude-opus-5.5",
          effort: "high",
          repository: "acme/relay",
          automationOrigin: {
            name: "Daily triage",
            firing: { kind: AUTOMATION_FIRING.MANUAL, userId: dana },
            prompt: "Triage the inbox.",
          },
          runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
        });

        const agentId = Option.getOrThrow(started).agent.id;
        const path = "/api/live/agent-origin";

        const polled = yield* askTask({ bearer: teammate, taskId: agentId, path });
        assert.equal(polled.status, HOSTED_HTTP_STATUS.OK);
        const answer = Schema.decodeUnknownSync(AGENT_ORIGIN_READ.answer)(polled.body);
        assert.equal(answer.url, LIVE_POLL_URL);
        assert.deepEqual(agentOriginOfLive(answer.queries.origin.rows ?? []), {
          prompt: "Triage the inbox.",
          runBy: { userId: dana, name: "Test User" },
        });
        assert.deepEqual(yield* askTask({ bearer: stranger, taskId: agentId, path }), {
          status: HOSTED_HTTP_STATUS.NOT_FOUND,
          body: { error: HOSTED_API_ERROR.NOT_FOUND },
        });

        const statement = Option.getOrThrow(
          agentOriginRead.statements({ userId: stranger, id: agentId }),
        ).origin;

        const sql = yield* SqlClient.SqlClient;
        assert.deepEqual(yield* sql.unsafe(statement.sql, [...statement.params]), []);
      }),
  );

  it.effect(
    "opening a Manager's thread with the experiment on suggests the next reply to its newest message once, only where the Manager wrote it, which members read until a newer message lands or that one is edited",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const teammate = yield* openUser;
        const stranger = yield* openUser;
        const workspaceId = yield* openWorkspace(dana);
        yield* joinWorkspace(workspaceId, teammate);
        yield* openWorkspace(stranger);

        const { agent: manager } = Option.getOrThrow(
          yield* createAgent(dana, {
            taskId: null,
            workspaceId,
            idempotencyKey: randomUUID(),
            model: "anthropic/claude-opus-5.5",
            effort: "high",
            repository: null,
            descriptionSnapshot: null,
            prompt: null,
            runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
            kind: AGENT_KIND.MANAGER,
          }),
        );

        const task = yield* startTask(dana, { name: "Relay invitations" });

        const { agent: coder } = Option.getOrThrow(
          yield* createAgent(dana, {
            taskId: task.id,
            descriptionSnapshot: null,
            prompt: "Fix the invitations.",
            idempotencyKey: randomUUID(),
            model: "anthropic/claude-opus-5.5",
            effort: "high",
            repository: "acme/relay",
            runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
          }),
        );

        const now = yield* Clock.currentTimeMillis;

        const say = (
          id: string,
          text: string,
          inReplyTo: string | null,
          person: boolean,
          at: number,
        ) =>
          Effect.flatMap(memberDb(dana), (db) =>
            writeManagerChatMessage(db, {
              agentId: manager.id,
              id,
              clientKey: randomUUID(),
              authorKind: person ? MANAGER_CHAT_AUTHOR.PERSON : MANAGER_CHAT_AUTHOR.AGENT,
              authorUserId: person ? dana : null,
              authorName: person ? "Dana" : "Product",
              text,
              attachments: [],
              inReplyTo,
              broadcast: false,
              turnId: null,
              lineId: null,
              now: new Date(now + at),
            }),
          );

        yield* say("root0001", "Ship the invitations fix tonight.", null, true, 0);
        yield* say("reply001", "The fix is pushed. Open the pull request?", "root0001", false, 1);
        yield* say("top00001", "I also started a coding agent on the docs.", null, false, 2);

        const prompts: { readonly role: string; readonly text: string }[][] = [];
        let answer = '"Yes, open it as ready for review."';

        const model = new MockLanguageModelV4({
          doGenerate: async (options) => {
            prompts.push(
              options.prompt.map((message) =>
                message.role === "system"
                  ? { role: message.role, text: message.content }
                  : {
                      role: message.role,
                      text: message.content
                        .flatMap((part) => (part.type === "text" ? [part.text] : []))
                        .join(""),
                    },
              ),
            );

            return {
              content: [{ type: "text" as const, text: answer }],
              finishReason: { unified: "stop" as const, raw: "end_turn" },
              usage: {
                inputTokens: { total: 1, noCache: 1, cacheRead: 0, cacheWrite: 0 },
                outputTokens: { total: 1, text: 1, reasoning: 0 },
              },
              warnings: [],
            };
          },
        });

        const claim = (agent: typeof manager, root: string) =>
          startThreadSuggestion(agent, root, () => model).pipe(
            Effect.provideService(HostedEnvironment, {
              ...KEYED_ENVIRONMENT,
              suggestionsOpenAiApiKey: Redacted.make("suggestions-test-key"),
            }),
          );

        const open = (root: string) =>
          Effect.flatMap(claim(manager, root), (started) =>
            Option.isSome(started) ? Effect.as(started.value, true) : Effect.succeed(false),
          );

        expect(Option.isNone(yield* claim(coder, "root0001"))).toBe(true);
        expect(yield* open("reply001")).toBe(false);
        expect(prompts).toHaveLength(0);

        const first = yield* claim(manager, "root0001");
        const second = yield* claim(manager, "root0001");
        expect(Option.isSome(first) && Option.isNone(second)).toBe(true);
        yield* Option.getOrThrow(first);

        const system = {
          role: "system",
          text: "You are ghostwriting as the User, never the Manager. Predict the next short one-sentence message the User would send to the Manager. Plain text only, no quotes.",
        };

        expect(prompts).toEqual([
          [
            system,
            {
              role: "user",
              text: "User: Ship the invitations fix tonight.\n\nManager: The fix is pushed. Open the pull request?\n\nUser:",
            },
          ],
        ]);

        expect(yield* open("root0001")).toBe(false);
        expect(prompts).toHaveLength(1);

        const path = "/api/live/agent-suggestion";

        const suggestionFor = (bearer: string, root: string) =>
          Effect.map(askTask({ bearer, taskId: manager.id, path }), ({ body }) =>
            agentSuggestionOfLive(
              Schema.decodeUnknownSync(AGENT_SUGGESTION_READ.answer)(body).queries.suggestion
                .rows ?? [],
              root,
            ),
          );

        expect(yield* suggestionFor(teammate, "root0001")).toEqual({
          threadRoot: "root0001",
          text: "Yes, open it as ready for review.",
        });

        expect(yield* suggestionFor(teammate, "top00001")).toBeNull();

        for (const refused of [
          { bearer: stranger, taskId: manager.id, path },
          { bearer: dana, taskId: coder.id, path },
        ]) {
          expect(yield* askTask(refused)).toEqual({
            status: HOSTED_HTTP_STATUS.NOT_FOUND,
            body: { error: HOSTED_API_ERROR.NOT_FOUND },
          });
        }

        const edit = (text: string, at: number) =>
          editManagerSaid({
            userId: dana,
            managerId: manager.id,
            messageId: "reply001",
            text,
            now: new Date(now + at),
          });

        yield* edit("The fix is pushed and the pull request is open.", 4);
        expect(yield* suggestionFor(dana, "root0001")).toBeNull();

        const late = yield* claim(manager, "root0001");
        yield* edit("The fix is pushed and the pull request is merged.", 5);
        yield* Option.getOrThrow(late);
        expect(yield* suggestionFor(dana, "root0001")).toBeNull();

        yield* TestClock.adjust(Duration.seconds(1));
        expect(yield* open("root0001")).toBe(true);
        expect(yield* suggestionFor(dana, "root0001")).toEqual({
          threadRoot: "root0001",
          text: "Yes, open it as ready for review.",
        });

        expect(yield* open("top00001")).toBe(true);
        expect(yield* suggestionFor(teammate, "top00001")).toEqual({
          threadRoot: "top00001",
          text: "Yes, open it as ready for review.",
        });

        const askSuggestions = (sync: string) =>
          Effect.map(
            askHeld(dana, `${path}?id=${manager.id}`, sync),
            (body) =>
              Schema.decodeUnknownSync(AGENT_SUGGESTION_READ.answer)(body).queries.suggestion,
          );

        const whole = yield* askSuggestions("");
        expect(keysOf(whole, "threadRoot")).toEqual(["root0001", "top00001"]);

        yield* say("reply002", "Ok nice thank you", "root0001", true, 6);
        expect(yield* suggestionFor(dana, "root0001")).toBeNull();

        const replied = yield* askSuggestions(whole.sync?.next ?? "");
        expect(replied.sync?.past).toBe(whole.sync?.next);
        expect(replied.rows).toEqual([]);
        expect(replied.gone).toContain("root0001");
        expect(replied.gone).not.toContain("top00001");

        const asked = prompts.length;
        yield* open("root0001");
        expect(prompts).toHaveLength(asked);
        expect(yield* suggestionFor(dana, "root0001")).toBeNull();

        answer = "User: Keep it to the one fix.";
        yield* say("reply003", "I'll add a cache layer and a retry queue.", "root0001", false, 7);
        expect(yield* open("root0001")).toBe(true);
        expect(prompts.at(-1)).toEqual([
          system,
          {
            role: "user",
            text: "User: Ship the invitations fix tonight.\n\nManager: The fix is pushed and the pull request is merged.\n\nUser: Ok nice thank you\n\nManager: I'll add a cache layer and a retry queue.\n\nUser:",
          },
        ]);
        expect(yield* suggestionFor(dana, "root0001")).toEqual({
          threadRoot: "root0001",
          text: "Keep it to the one fix.",
        });

        const suggested = yield* askSuggestions(replied.sync?.next ?? "");
        expect(suggested.rows).toEqual([
          { threadRoot: "root0001", text: "Keep it to the one fix." },
        ]);
        expect(suggested.gone ?? []).not.toContain("root0001");
      }),
  );

  it.effect(
    "a task's comments, its description's own or one page's, are answered polled for an account that reaches the task, and not found for one that does not",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const started = yield* startTask(dana, { name: "Teammate invitations" });
        const agentId = yield* openTaskAgent(dana, started.workspaceId, started.id);

        const shown = Option.getOrThrow(
          yield* writePage(
            dana,
            taskPageOwner(started.id),
            { title: "Invite funnel", html: "<p>12 sent</p>" },
            { kind: PAGE_SHOWER.AGENT, agentId },
          ),
        );

        yield* startDescriptionCommentThread(
          { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId: dana },
          started.id,
          {
            clientKey: randomUUID(),
            page: { id: shown.id, version: 1 },
            words: "Add a chart.",
          },
        );
        const path = "/api/live/task-comments";

        const threadsOf = <Body>(body: Body) => {
          const answer = Schema.decodeUnknownSync(TASK_COMMENTS_READ.answer)(body);
          assert.equal(answer.url, LIVE_POLL_URL);

          return answer.queries.threads.rows;
        };

        const onPage = yield* askTask({ bearer: dana, taskId: started.id, path, page: shown.id });
        assert.equal(onPage.status, HOSTED_HTTP_STATUS.OK);
        assert.equal(threadsOf(onPage.body)?.length, 1);
        const onDescription = yield* askTask({ bearer: dana, taskId: started.id, path });
        assert.deepEqual(
          threadsOf(onDescription.body),
          [],
          "the page's thread is not the description's",
        );
        assert.deepEqual(
          yield* askTask({ bearer: eli, taskId: started.id, path, page: shown.id }),
          { status: HOSTED_HTTP_STATUS.NOT_FOUND, body: { error: HOSTED_API_ERROR.NOT_FOUND } },
        );
      }),
  );

  it.effect(
    "a Manager's chat is answered polled for a member of its workspace, and not found for one of another workspace or for an agent that is no Manager",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const workspaceId = yield* openWorkspace(dana);
        yield* openWorkspace(eli);

        const manager = Option.getOrThrow(
          yield* createAgent(dana, {
            taskId: null,
            workspaceId,
            idempotencyKey: randomUUID(),
            model: "anthropic/claude-opus-5.5",
            effort: "high",
            repository: null,
            descriptionSnapshot: null,
            prompt: null,
            runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
            kind: AGENT_KIND.MANAGER,
          }),
        ).agent.id;

        yield* writeManagerChatMessage(yield* memberDb(dana), {
          agentId: manager,
          id: "a1b2c3d4",
          clientKey: randomUUID(),
          authorKind: MANAGER_CHAT_AUTHOR.PERSON,
          authorUserId: dana,
          authorName: "Test User",
          text: "Ship the table?",
          attachments: [],
          inReplyTo: null,
          broadcast: false,
          turnId: null,
          lineId: null,
          now: new Date("2026-11-24T12:00:00Z"),
        });
        const started = yield* startTask(dana, { name: "Teammate invitations" });
        const coder = yield* openTaskAgent(dana, started.workspaceId, started.id);
        const path = "/api/live/manager-chat";
        const answered = yield* askTask({ bearer: dana, taskId: manager, path });
        assert.equal(answered.status, HOSTED_HTTP_STATUS.OK);

        const { rows } = Schema.decodeUnknownSync(MANAGER_CHAT_READ.answer)(answered.body).queries
          .messages;

        assert.deepEqual(
          Schema.decodeUnknownSync(MANAGER_CHAT_READ.rows)({ messages: rows }).messages.map(
            (message) => message.text,
          ),
          ["Ship the table?"],
        );

        const down: SqlClient.SqlClient = Object.assign(Object.create(yield* SqlClient.SqlClient), {
          unsafe: () =>
            Effect.fail(
              new SqlError({
                reason: new UnknownError({ cause: new Error("down"), message: "down" }),
              }),
            ),
        });

        for (const refused of [
          { bearer: eli, taskId: manager, path },
          { bearer: eli, taskId: manager, path, sql: down },
          { bearer: dana, taskId: coder, path },
        ]) {
          assert.deepEqual(yield* askTask(refused), {
            status: HOSTED_HTTP_STATUS.NOT_FOUND,
            body: { error: HOSTED_API_ERROR.NOT_FOUND },
          });
        }
      }),
  );

  it.effect(
    "a Manager's followers are answered polled to a member of its workspace, its owner and each other follower with their switch, and not found for one of another workspace or for an agent on a task",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const ben = yield* openUser;
        const eli = yield* openUser;
        const workspaceId = yield* openWorkspace(dana);
        yield* joinWorkspace(workspaceId, ben);
        yield* openWorkspace(eli);

        const manager = Option.getOrThrow(
          yield* createAgent(dana, {
            taskId: null,
            workspaceId,
            idempotencyKey: randomUUID(),
            model: "anthropic/claude-opus-5.5",
            effort: "high",
            repository: null,
            descriptionSnapshot: null,
            prompt: null,
            runtime: CONVERSATION_RUNTIME.CLAUDE_CODE,
            kind: AGENT_KIND.MANAGER,
          }),
        ).agent.id;

        yield* followAgent(yield* memberDb(dana), {
          agentId: manager,
          followerId: ben,
          machines: true,
        });
        const started = yield* startTask(dana, { name: "Teammate invitations" });
        const coder = yield* openTaskAgent(dana, started.workspaceId, started.id);
        const path = "/api/live/agent-followers";
        const answered = yield* askTask({ bearer: ben, taskId: manager, path });
        assert.equal(answered.status, HOSTED_HTTP_STATUS.OK);

        const { queries } = Schema.decodeUnknownSync(AGENT_FOLLOWERS_READ.answer)(answered.body);

        const rows = Schema.decodeUnknownSync(AGENT_FOLLOWERS_READ.rows)({
          owner: queries.owner.rows,
          followers: queries.followers.rows,
        });

        assert.deepEqual(
          {
            owner: rows.owner.map((row) => row.userId),
            followers: rows.followers.map(({ userId, machines }) => ({ userId, machines })),
          },
          { owner: [dana], followers: [{ userId: ben, machines: true }] },
        );
        assert.deepEqual(yield* listAgentFollowersAsked(yield* memberDb(ben), manager), {
          agentId: manager,
          followers: [
            { userId: dana, owner: true, machines: true },
            { userId: ben, owner: false, machines: true },
          ],
        });

        for (const refused of [
          { bearer: eli, taskId: manager, path },
          { bearer: dana, taskId: coder, path },
        ]) {
          assert.deepEqual(yield* askTask(refused), {
            status: HOSTED_HTTP_STATUS.NOT_FOUND,
            body: { error: HOSTED_API_ERROR.NOT_FOUND },
          });
          assert.deepEqual(
            yield* Effect.flip(
              listAgentFollowersAsked(yield* memberDb(refused.bearer), refused.taskId),
            ),
            HOSTED_REFUSAL.NOT_FOUND,
          );
        }

        yield* leaveWorkspace(workspaceId, ben);
        assert.deepEqual(
          (yield* listAgentFollowersAsked(yield* memberDb(dana), manager)).followers,
          [{ userId: dana, owner: true, machines: true }],
        );
      }),
  );
});

const askScope = (options: {
  readonly bearer: string;
  readonly path: string;
  readonly id: string;
  readonly userId?: string;
}) =>
  Effect.gen(function* () {
    const services = Layer.mergeAll(
      Layer.succeed(SqlClient.SqlClient, yield* SqlClient.SqlClient),
      Layer.succeed(Database, yield* Database),
    );

    const procedures = liveProcedures({
      resolveUserId: () => Effect.succeed(Option.some(options.bearer)),
      workspaces: yield* fakeWorkspaceSeams,
    });

    const url = new URL(options.path, ORIGIN);
    url.searchParams.set("id", options.id);
    url.searchParams.set(LIVE_USER_QUERY, options.userId ?? options.bearer);

    const response = yield* hostedAnswer(
      { live: procedures },
      services,
      new Request(url, { headers: { authorization: `Bearer ${options.bearer}` } }),
    );

    const text = yield* Effect.promise(() => response.text());
    // SAFETY: the route answers JSON; the test compares it as the wire value it is.
    const body = JSON.parse(text) as WireBoundaryInput;

    return { status: response.status, body };
  });

it.layer(getTestDB())("a task's inbox live read", (it) => {
  it.effect(
    "a task's inbox is answered polled as its items, threads, and files for an account that reaches it, and not found for one that does not",
    () =>
      Effect.gen(function* () {
        const owner = yield* openUser;
        const stranger = yield* openUser;
        const task = yield* startTask(owner, { name: "Teammate invitations" });
        const scope = { path: "/api/live/task-inbox", id: task.id };

        const polled = yield* askScope({ bearer: owner, ...scope });
        assert.equal(polled.status, HOSTED_HTTP_STATUS.OK);
        const answer = Schema.decodeUnknownSync(TASK_INBOX_READ.answer)(polled.body);
        assert.equal(answer.url, LIVE_POLL_URL);
        assert.deepEqual(Object.keys(answer.queries).toSorted(), ["files", "items", "messages"]);

        for (const [part, query] of Object.entries(answer.queries)) {
          assert.deepEqual(query.rows, [], `${part} holds nothing yet`);
        }

        assert.deepEqual(yield* askScope({ bearer: stranger, ...scope }), {
          status: HOSTED_HTTP_STATUS.NOT_FOUND,
          body: { error: HOSTED_API_ERROR.NOT_FOUND },
        });
        assert.deepEqual(
          yield* askScope({ bearer: owner, userId: stranger, ...scope }),
          {
            status: HOSTED_HTTP_STATUS.UNAUTHORIZED,
            body: { error: HOSTED_API_ERROR.INVALID_TOKEN },
          },
          "a read naming another account is signed out",
        );
        assert.deepEqual(
          yield* askScope({
            bearer: owner,
            path: "/api/live/task-inbox",
            id: "not-a-plan",
          }),
          { status: HOSTED_HTTP_STATUS.NOT_FOUND, body: { error: HOSTED_API_ERROR.NOT_FOUND } },
        );
      }),
  );
});

const askTaskPage = (bearer: string, sync: string, page: string = LIVE_FIRST_PAGE) =>
  Effect.map(
    askHeld(bearer, "/api/live/tasks", sync, undefined, { page }),
    (body) => Schema.decodeUnknownSync(TASK_LIST_READ.answer)(body).queries,
  );

const writeTasks = (userId: string, made: readonly (readonly [string, Date])[]) =>
  Effect.gen(function* () {
    const db = yield* Database;
    const first = yield* startTask(userId, { name: "Seed" });

    const written = yield* db
      .insert(task)
      .values(
        made.map(([name, createdAt], at) => ({
          userId,
          organizationId: first.workspaceId,
          name,
          number: 1_000 + at,
          description: "",
          createdAt,
        })),
      )
      .returning({ id: task.id });

    return { seed: first.id, workspaceId: first.workspaceId, ids: written.map(({ id }) => id) };
  });

const askTasks = (bearer: string, sync?: string, hub?: SyncService) =>
  Effect.map(
    askHeld(bearer, "/api/live/tasks", sync, hub),
    (body) => Schema.decodeUnknownSync(TASK_LIST_READ.answer)(body).queries,
  );

const startTurn = (userId: string, agentId: string) =>
  Effect.gen(function* () {
    const db = yield* Database;
    yield* db.insert(turns).values({
      userId,
      conversationId: yield* conversationOf(agentId),
      origin: TURN_ORIGIN.TYPED,
      status: TURN_STATUS.RUNNING,
      startedAt: new Date(yield* Clock.currentTimeMillis),
    });
  });

it.layer(getTestDB())("the task list's live read in delta mode", (it) => {
  it.effect("a page of tasks works out its own rows alone, among many more", () =>
    Effect.gen(function* () {
      const sql = yield* SqlClient.SqlClient;
      const dana = yield* openUser;
      const started = yield* startTask(dana, { name: "Teammate invitations" });
      const agentId = yield* openTaskAgent(dana, started.workspaceId, started.id);
      const others = 2_000;

      yield* sql.unsafe(
        `insert into task (user_id, organization_id, name, number, description)
         select $1, $2, 'Task ' || n, 1000 + n, '' from generate_series(1, $3::int) as n`,
        [dana, started.workspaceId, others],
      );
      yield* sql.unsafe(
        `with opened as (
           insert into conversations (user_id, kind, runtime)
           select $1, conversations.kind, conversations.runtime
           from conversations join agent on agent.conversation_id = conversations.id, generate_series(1, $3::int)
           where agent.id = $2::uuid returning conversations.id
         )
         insert into agent (user_id, organization_id, task_id, model, effort, conversation_id, idempotency_key)
         select $1, made.organization_id, made.id, source.model, source.effort, opened.id, gen_random_uuid()
         from (select *, row_number() over () as n from task where user_id = $1 and number > 1000) as made
         join (select id, row_number() over () as n from opened) as opened using (n)
         join agent as source on source.id = $2::uuid`,
        [dana, agentId, others],
      );
      yield* sql.unsafe("analyze task, agent");

      const page = tasksRead.delta?.page?.statements(
        { userId: dana, liveSince: "0" },
        { keys: [started.id], first: false },
      );

      assert.ok(page !== undefined);
      const { tasks, agents } = Option.getOrThrow(page);

      const loops = yield* Effect.all(
        EffectRecord.map({ tasks, agents }, (statement) =>
          mostLoopsOf({ ...statement, sql: rowsSql(statement) }),
        ),
      );

      assert.deepEqual(
        EffectRecord.filter(loops, (most) => most >= 100),
        {},
        "no step of a page of one runs once for each row beside it",
      );
    }),
  );

  it.effect(
    "a page named by another reader's answer reads the asker's own tasks past it and none of the other's",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const erin = yield* openUser;
        const base = (yield* Clock.currentTimeMillis) + 86_400_000;

        const { ids } = yield* writeTasks(
          dana,
          Array.from(
            { length: 80 },
            (_, at) => [`Task ${at}`, new Date(base + at * 1_000)] as const,
          ),
        );

        const erins = yield* writeTasks(erin, [["Billing", new Date(base - 60_000)]]);
        const page = (yield* askTaskPage(dana, "")).tasks.sync?.page;
        assert.ok(page !== undefined);

        const asked = yield* askTaskPage(erin, "", page);
        assert.deepEqual(idsOf(asked.tasks), [erins.seed, ...erins.ids].toSorted());
        assert.ok(!idsOf(asked.tasks).some((id) => ids.includes(id)));
      }),
  );

  it.effect(
    "a member's Chief of Staff is listed for that member alone, whole and past a sync id",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const { workspaceId } = yield* startTask(dana, { name: "Teammate invitations" });
        yield* joinWorkspace(workspaceId, eli);
        const danas = yield* openChiefOfStaff(dana, workspaceId);
        const whole = yield* askTasks(dana, "");
        const past = whole.tasks.sync?.next;
        assert.ok(past !== undefined);

        const elis = yield* openChiefOfStaff(eli, workspaceId);
        yield* renameAgentCommitted(yield* memberDb(eli), elis.id, "Eli's own");
        yield* startTurn(dana, danas.id);
        yield* startTurn(eli, elis.id);
        const moved = yield* askTasks(dana, past);

        assert.deepEqual(
          [idsOf(whole.agents), idsOf(moved.agents), moved.agents.gone],
          [[danas.id], [danas.id], undefined],
        );
      }),
  );

  it.effect("a workspace's new sandbox size reaches its own agents alone, past a sync id", () =>
    Effect.gen(function* () {
      const dana = yield* openUser;
      const resized = yield* startTask(dana, { name: "Teammate invitations" });
      const agentId = yield* openTaskAgent(dana, resized.workspaceId, resized.id);
      const elsewhere = yield* openWorkspace(dana);
      yield* openManagerAgent(dana, elsewhere);
      const past = (yield* askTasks(dana, "")).agents.sync?.next;
      assert.ok(past !== undefined);

      const owned = yield* workspaceDb(dana, resized.workspaceId, WORKSPACE_ROLE.OWNER);
      yield* setWorkspaceSandboxVcpus(owned, 8, new Date(yield* Clock.currentTimeMillis));
      const moved = yield* askTasks(dana, past);

      assert.deepEqual(
        (moved.agents.rows ?? [])
          .map((row) => Schema.decodeUnknownSync(TASK_LIST_READ.parts.agents.row)(row))
          .map((row) => [row.id, row.sandboxVcpus]),
        [[agentId, 8]],
      );
    }),
  );

  it.effect(
    "a private Manager's task and agents reach a teammate in no row and no gone id, a member once invited, and no longer once taken off",
    () =>
      Effect.gen(function* () {
        const db = yield* Database;
        const dana = yield* openUser;
        const eli = yield* openUser;
        const shared = yield* startTask(dana, { name: "Teammate invitations" });
        yield* joinWorkspace(shared.workspaceId, eli);
        const past = (yield* askTasks(eli, "")).tasks.sync?.next;
        assert.ok(past !== undefined);

        const manager = yield* openPrivateManager(dana, shared.workspaceId);
        const raise = yield* openPrivateTask(dana, shared.workspaceId, manager.id, "Raise");
        const coder = yield* openTaskAgent(dana, shared.workspaceId, raise.id);
        yield* db.update(task).set({ name: "Invitations" }).where(eq(task.id, shared.id));
        const apart = yield* askTasks(eli, past);

        expect([
          idsOf(apart.tasks),
          idsOf(apart.agents),
          apart.tasks.gone,
          apart.agents.gone,
        ]).toEqual([[shared.id], [], undefined, undefined]);

        yield* joinManager(manager.id, eli);
        const joined = yield* askTasks(eli, apart.tasks.sync?.next);

        expect([idsOf(joined.tasks), idsOf(joined.agents)]).toEqual([
          [shared.id, raise.id].toSorted(),
          [manager.id, coder].toSorted(),
        ]);

        yield* db.delete(managerMember).where(eq(managerMember.userId, eli));
        const left = yield* askTasks(eli, joined.tasks.sync?.next);

        expect([left.tasks.sync?.past, idsOf(left.tasks), idsOf(left.agents)]).toEqual([
          undefined,
          [shared.id],
          [],
        ]);
      }),
  );

  it.effect(
    "the list answers a settled task for seven days, open and pinned ones at any age, and an older one by its id, each only to who reaches it",
    () =>
      Effect.gen(function* () {
        yield* TestClock.setTime(Date.UTC(2026, 11, 27));
        const db = yield* Database;
        const dana = yield* openUser;
        const eli = yield* openUser;
        const erin = yield* openUser;
        const open = yield* startTask(dana, { name: "Teammate invitations" });
        const { workspaceId } = open;
        yield* joinWorkspace(workspaceId, eli);
        const recent = yield* startTask(dana, { name: "Billing export" });
        const older = yield* startTask(dana, { name: "Audit log" });
        const pinned = yield* startTask(dana, { name: "Onboarding" });
        const manager = yield* openPrivateManager(dana, workspaceId);
        const raise = yield* openPrivateTask(dana, workspaceId, manager.id, "Raise");
        const olderRaise = yield* openPrivateTask(dana, workspaceId, manager.id, "Old raise");
        const olderAgent = yield* openTaskAgent(dana, workspaceId, older.id);
        yield* updateTask(dana, pinned.id, { pinned: true });

        const edge = (yield* Clock.currentTimeMillis) - 7 * 24 * 60 * 60 * 1_000;

        const touched = (id: string, status: TaskStatus, at: number) =>
          db
            .update(task)
            .set({ status, updatedAt: new Date(at) })
            .where(eq(task.id, id));

        yield* touched(open.id, TASK_STATUS.TODO, edge - 60_000);
        yield* touched(recent.id, TASK_STATUS.DONE, edge + 60_000);
        yield* touched(older.id, TASK_STATUS.DONE, edge - 60_000);
        yield* touched(pinned.id, TASK_STATUS.DONE, edge - 60_000);
        yield* touched(raise.id, TASK_STATUS.CANCELED, edge + 60_000);
        yield* touched(olderRaise.id, TASK_STATUS.DONE, edge - 60_000);

        const danas = yield* askTasks(dana, "");
        const elis = yield* askTasks(eli, "");
        assert.deepEqual(
          idsOf(danas.tasks).toSorted(),
          [open.id, recent.id, pinned.id, raise.id].toSorted(),
        );
        assert.ok(!idsOf(danas.agents).includes(olderAgent));
        assert.deepEqual(idsOf(elis.tasks).toSorted(), [open.id, recent.id].toSorted());
        assert.deepEqual(idsOf((yield* askTasks(erin, "")).tasks), []);

        const byId = (reader: string, id: string) =>
          Effect.map(askParts(TASK_ROWS_READ, reader, `/api/live/task-rows?id=${id}`, ""), (rows) =>
            keysOf(rows.tasks, "id"),
          );

        assert.deepEqual(yield* byId(dana, older.id), [older.id]);
        assert.deepEqual(yield* byId(eli, older.id), [older.id]);
        assert.deepEqual(yield* byId(dana, olderRaise.id), [olderRaise.id]);
        assert.deepEqual(yield* byId(eli, olderRaise.id), []);
        assert.deepEqual(yield* byId(erin, older.id), []);
      }),
  );

  it.effect(
    "a shared Manager a teammate held, made another member's Chief of Staff in place, is let go from the teammate's list once healed",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const { workspaceId } = yield* startTask(dana, { name: "Teammate invitations" });
        yield* joinWorkspace(workspaceId, eli);
        const elis = yield* openManagerAgent(eli, workspaceId);
        const whole = yield* askTasks(dana, "");
        const past = whole.agents.sync?.next;
        assert.ok(past !== undefined && idsOf(whole.agents).includes(elis.id));

        yield* madeChiefOfStaffInPlace(elis.id);

        const asked = yield* Effect.forkChild(
          askHeld(dana, "/api/live/tasks", past, undefined, undefined, Number(past) + 1),
        );

        yield* TestClock.adjust(Duration.seconds(25));
        const answered = yield* Fiber.join(asked);
        const moved = Schema.decodeUnknownSync(TASK_LIST_READ.answer)(answered).queries;

        assert.deepEqual(
          [moved.agents.sync?.past, idsOf(moved.agents)],
          [undefined, []],
          "answered whole, which lets go every agent it leaves out",
        );
      }),
  );

  it.effect(
    "a reader past its sync id is answered what moved alone: a task added, one deleted gone, an agent whose turn started, and nothing of another workspace's",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const erin = yield* openUser;
        const deleted = yield* startTask(dana, { name: "Old invitations" });
        const kept = yield* startTask(dana, { name: "Teammate invitations" });
        const agentId = yield* openTaskAgent(dana, kept.workspaceId, kept.id);
        const erinsGone = yield* startTask(erin, { name: "Billing" });
        const whole = yield* askTasks(dana, "");
        const past = whole.tasks.sync?.next;
        assert.ok(past !== undefined && whole.tasks.sync?.past === undefined);

        const added = yield* startTask(dana, { name: "Onboarding" });
        yield* deleteTask(dana, deleted.id);
        yield* startTurn(dana, agentId);
        const erinsAdded = yield* startTask(erin, { name: "Payroll" });
        yield* deleteTask(erin, erinsGone.id);
        const moved = yield* askTasks(dana, past);

        assert.deepEqual(idsOf(moved.tasks), [added.id]);
        assert.deepEqual(moved.tasks.gone, [deleted.id]);
        assert.deepEqual(idsOf(moved.agents), [agentId]);
        assert.equal(moved.tasks.sync?.past, past);
        const erins = new Set([erinsGone.id, erinsAdded.id]);

        for (const part of Object.values(moved)) {
          assert.ok(![...idsOf(part), ...(part.gone ?? [])].some((id) => erins.has(id)));
        }

        yield* pinAgentCommitted(yield* memberDb(dana), agentId, true, "a1");
        const pinned = yield* askTasks(dana, moved.tasks.sync?.next ?? assert.fail("no sync id"));
        assert.deepEqual(idsOf(pinned.agents), [agentId]);
        assert.deepEqual(pinned.tasks.gone ?? [], [], "a pinned agent names no task gone");

        const next = pinned.tasks.sync?.next;
        assert.ok(next !== undefined);
        const quiet = yield* Effect.forkChild(askTasks(dana, next));
        yield* TestClock.adjust(Duration.seconds(55));
        const held = yield* Fiber.join(quiet);
        assert.deepEqual(
          Object.values(held).flatMap((part) => idsOf(part)),
          [],
          "a hold nothing moved ends with nothing",
        );
        assert.equal(held.tasks.sync?.past, next);
      }),
  );

  it.effect(
    "a teammate past its sync id is answered the model a Manager will switch to once its turn ends, and the model it keeps once that switch is dropped",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const erin = yield* openUser;

        const { id: taskId, workspaceId } = yield* startTask(dana, {
          name: "Teammate invitations",
        });

        yield* joinWorkspace(workspaceId, eli);
        yield* openWorkspace(erin);
        const coderId = yield* openTaskAgent(dana, workspaceId, taskId);
        const coderConversation = yield* conversationOf(coderId);
        const manager = yield* openManagerAgent(dana, workspaceId);
        const agent = Option.getOrThrow(yield* readAgent(dana, manager.id));
        const target = { userId: dana, conversationId: agent.conversationId };
        const past = (yield* askTasks(eli, "")).agents.sync?.next;
        const erinsPast = (yield* askTasks(erin, "")).agents.sync?.next;
        assert.ok(past !== undefined && erinsPast !== undefined);

        const choicesOf = (part: SealedLiveQueryWire) =>
          Schema.decodeUnknownSync(
            Schema.Array(
              Schema.Struct({ id: Schema.String, model: Schema.String, effort: Schema.String }),
            ),
          )(part.rows);

        const picked = { model: "openai/gpt-6.1-sol", effort: "low" };
        const pending = { to: RUNNER_HARNESS.CODEX, choice: picked, account: dana };

        yield* expectTopicsFire(recordPendingSwitch(target, pending), [
          [TOPIC.AGENT, agent.id],
          [TOPIC.CONVERSATION, agent.conversationId],
          [TOPIC.WORKSPACE, workspaceId],
        ]);

        const switching = yield* askTasks(eli, past);
        assert.deepEqual(choicesOf(switching.agents), [{ id: agent.id, ...picked }]);

        yield* recordPendingSwitch(target, null);
        const next = switching.agents.sync?.next;
        assert.ok(next !== undefined);
        assert.deepEqual(choicesOf((yield* askTasks(eli, next)).agents), [
          { id: agent.id, model: agent.model, effort: agent.effort },
        ]);

        const erins = yield* Effect.forkChild(askTasks(erin, erinsPast));
        yield* TestClock.adjust(Duration.seconds(55));
        assert.deepEqual(idsOf((yield* Fiber.join(erins)).agents), []);

        yield* expectTopicsFire(
          recordPendingSwitch({ userId: dana, conversationId: coderConversation }, pending),
          [
            [TOPIC.AGENT, coderId],
            [TOPIC.CONVERSATION, coderConversation],
            [TOPIC.TASK, taskId],
            [TOPIC.WORKSPACE, workspaceId],
          ],
        );
      }),
  );
});

const askComments = (
  bearer: string,
  taskId: string,
  pageId: string,
  sync?: string,
  hub?: SyncService,
) =>
  Effect.map(
    askHeld(bearer, `/api/live/task-comments?id=${taskId}&page=${pageId}`, sync, hub),
    (body) => Schema.decodeUnknownSync(TASK_COMMENTS_READ.answer)(body).queries,
  );

function commentThreadOf(outcome: DescriptionCommentOutcome) {
  assert.ok(
    outcome.status === DESCRIPTION_COMMENT_OUTCOME.DONE && "thread" in outcome.answer,
    JSON.stringify(outcome),
  );

  return outcome.answer.thread;
}

const taskWithPages = (userId: string, titles: readonly string[]) =>
  Effect.gen(function* () {
    const started = yield* startTask(userId, { name: "Teammate invitations" });
    const agentId = yield* openTaskAgent(userId, started.workspaceId, started.id);

    const pages = yield* Effect.forEach(titles, (title) =>
      Effect.map(
        writePage(
          userId,
          taskPageOwner(started.id),
          { title, html: "<p>12 sent</p>" },
          { kind: PAGE_SHOWER.AGENT, agentId },
        ),
        (shown) => Option.getOrThrow(shown).id,
      ),
    );

    return { taskId: started.id, workspaceId: started.workspaceId, pages };
  });

const startOnPage = (userId: string, taskId: string, pageId: string, words: string) =>
  Effect.map(
    startDescriptionCommentThread({ actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId }, taskId, {
      clientKey: randomUUID(),
      page: { id: pageId, version: 1 },
      words,
    }),
    (outcome) => commentThreadOf(outcome).id,
  );

it.layer(getTestDB())("a task's comments' live read in delta mode", (it) => {
  it.effect(
    "a reader past its sync id is answered the thread a reply moved and a deleted thread gone, nothing of another page's, while one naming no sync id is answered every thread whole as before",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;

        const {
          taskId,
          pages: [shown, other],
        } = yield* taskWithPages(dana, ["Invite funnel", "Expiry"]);

        assert.ok(shown !== undefined && other !== undefined);
        const answered = yield* startOnPage(dana, taskId, shown, "Add a chart.");
        const deleted = yield* startOnPage(dana, taskId, shown, "Drop the footer.");

        const path = "/api/live/task-comments";

        const askReleased = (after?: string) =>
          Effect.gen(function* () {
            const asked = yield* askTask({
              bearer: dana,
              taskId,
              path,
              page: shown,
              poll: true,
              ...(after === undefined ? undefined : { after }),
            });

            assert.equal(asked.status, HOSTED_HTTP_STATUS.OK, JSON.stringify(asked.body));
            const { queries } = Schema.decodeUnknownSync(TASK_COMMENTS_READ.answer)(asked.body);

            for (const part of Object.values(queries)) {
              assert.equal(part.sync, undefined, "a released build is answered no sync id");
              assert.equal(part.gone, undefined, "nor any row gone");
            }

            return queries;
          });

        const released = yield* askReleased();
        assert.deepEqual(idsOf(released.threads), [answered, deleted].toSorted());

        const db = yield* Database;

        const [picture] = yield* db
          .insert(attachment)
          .values({
            taskId,
            contentType: "image/png",
            blobKey: "attachments/live-procedures-test",
            byteCount: 3,
            createdAt: new Date(),
          })
          .returning({ id: attachment.id });

        assert.ok(picture !== undefined);
        const whole = yield* askComments(dana, taskId, shown, "");
        assert.deepEqual(idsOf(whole.threads), [answered, deleted].toSorted());
        const past = whole.threads.sync?.next;
        assert.ok(past !== undefined && whole.threads.sync?.past === undefined);

        const reply = commentThreadOf(
          yield* actOnDescriptionCommentThread(
            { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId: dana },
            taskId,
            answered,
            {
              action: DESCRIPTION_COMMENT_ACTION.REPLY,
              clientKey: randomUUID(),
              words: "Weekly, please.",
            },
          ),
        ).entries.at(-1);

        yield* actOnDescriptionCommentThread(
          { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId: dana },
          taskId,
          deleted,
          { action: DESCRIPTION_COMMENT_ACTION.DELETE_THREAD },
        );
        const elsewhere = yield* startOnPage(dana, taskId, other, "Seven days?");
        yield* db.delete(attachment).where(eq(attachment.id, picture.id));
        const moved = yield* askComments(dana, taskId, shown, past);
        assert.equal(moved.files.gone, undefined, "no file is answered gone, whosever it was");
        const releasedAgain = yield* askReleased(liveDigestOf(released));
        assert.deepEqual(idsOf(releasedAgain.threads), [answered], "answered every thread whole");
        assert.equal(releasedAgain.entries.rows?.length, 2, "the first comment and the reply");

        assert.equal(moved.threads.sync?.past, past);
        assert.deepEqual(idsOf(moved.threads), [answered]);
        assert.deepEqual(idsOf(moved.entries), [reply?.id]);
        assert.deepEqual(moved.threads.gone, [deleted]);
        assert.equal(moved.entries.gone?.length, 1, "the deleted thread's one comment is gone");
        assert.ok(
          !Object.values(moved).some((part) =>
            [...idsOf(part), ...(part.gone ?? [])].includes(elsewhere),
          ),
        );
      }),
  );

  it.effect(
    "a reader past its sync id who left the workspace, or whom the task's GitHub access shuts out, is refused rather than answered the comments, while the task's owner is answered past its id",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const fay = yield* openUser;

        const {
          taskId,
          workspaceId,
          pages: [shown],
        } = yield* taskWithPages(dana, ["Invite funnel"]);

        assert.ok(shown !== undefined);
        yield* joinWorkspace(workspaceId, eli);
        yield* joinWorkspace(workspaceId, fay);
        const thread = yield* startOnPage(dana, taskId, shown, "Add a chart.");

        const pastOf = (bearer: string) =>
          Effect.gen(function* () {
            const whole = yield* askComments(bearer, taskId, shown, "");
            assert.deepEqual(idsOf(whole.threads), [thread]);

            return whole.threads.sync?.next ?? assert.fail("no sync id");
          });

        const danaPast = yield* pastOf(dana);
        const eliPast = yield* pastOf(eli);
        const fayPast = yield* pastOf(fay);
        yield* leaveWorkspace(workspaceId, fay);
        const db = yield* Database;
        yield* db
          .update(task)
          .set({ githubAccess: GITHUB_ACCESS.TOKEN })
          .where(eq(task.id, taskId));
        const path = "/api/live/task-comments";

        for (const [bearer, sync] of [
          [fay, fayPast],
          [eli, eliPast],
        ] as const) {
          assert.deepEqual(
            yield* askTask({ bearer, taskId, path, page: shown, poll: true, sync }),
            { status: HOSTED_HTTP_STATUS.NOT_FOUND, body: { error: HOSTED_API_ERROR.NOT_FOUND } },
          );
        }

        const owner = yield* Effect.forkChild(askComments(dana, taskId, shown, danaPast));
        yield* TestClock.adjust(Duration.seconds(55));
        const kept = yield* Fiber.join(owner);
        assert.equal(kept.threads.sync?.past, danaPast, "answered past its id, not whole");
        assert.deepEqual(idsOf(kept.threads), []);
      }),
  );

  it.effect(
    "a held reader whom the task's GitHub access shuts out in the window its threads move is answered whole, with no thread, comment, or id gone",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;

        const {
          taskId,
          workspaceId,
          pages: [shown],
        } = yield* taskWithPages(dana, ["Invite funnel"]);

        assert.ok(shown !== undefined);
        yield* joinWorkspace(workspaceId, eli);
        const deleted = yield* startOnPage(dana, taskId, shown, "Drop the footer.");
        const whole = yield* askComments(eli, taskId, shown, "");
        const past = whole.threads.sync?.next ?? assert.fail("no sync id");
        const waiting = yield* Queue.unbounded<void>();
        const wake = yield* Deferred.make<void>();

        const hub: SyncService = {
          watch: () =>
            Effect.succeed({
              next: Effect.andThen(
                Queue.offer(waiting, undefined),
                Effect.as(Deferred.await(wake), []),
              ),
              nextOfAny: Effect.succeed(Effect.never),
              heardAt: Effect.succeed(Option.none()),
            }),
        };

        const held = yield* Effect.forkChild(askComments(eli, taskId, shown, past, hub));
        yield* Queue.take(waiting);
        const db = yield* Database;
        yield* db
          .update(task)
          .set({ githubAccess: GITHUB_ACCESS.TOKEN })
          .where(eq(task.id, taskId));
        const added = yield* startOnPage(dana, taskId, shown, "Add a chart.");

        yield* actOnDescriptionCommentThread(
          { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId: dana },
          taskId,
          deleted,
          { action: DESCRIPTION_COMMENT_ACTION.DELETE_THREAD },
        );
        yield* Deferred.succeed(wake, undefined);
        const answered = yield* Fiber.join(held);

        assert.equal(answered.threads.sync?.past, undefined, "answered whole");

        for (const part of Object.values(answered)) {
          assert.deepEqual([...idsOf(part), ...(part.gone ?? [])], [], JSON.stringify(part));
        }

        assert.ok(!JSON.stringify(answered).includes(added));
      }),
  );
});

it.layer(getTestDB())("a picture's comments' live read in delta mode", (it) => {
  it.effect(
    "a held reader whose Inbox picture's item moves out of reach is answered whole, with no thread or comment",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const erin = yield* openUser;
        const started = yield* startTask(dana, { name: "Teammate invitations" });
        const elsewhere = yield* startTask(erin, { name: "Billing" });
        const agentId = yield* openTaskAgent(dana, started.workspaceId, started.id);

        const posted = yield* postInboxThread(
          { userId: dana, taskId: started.id, agentId },
          { key: "review", title: "Review the invite flow", body: "It is up." },
        );

        const itemId = Result.getOrThrow(posted).id;
        const db = yield* Database;

        const [picture] = yield* db
          .insert(attachment)
          .values({
            organizationId: started.workspaceId,
            inboxItemId: itemId,
            contentType: "image/png",
            blobKey: "attachments/live-procedures-test",
            byteCount: 3,
            createdAt: new Date(),
          })
          .returning({ id: attachment.id });

        assert.ok(picture !== undefined);

        const threadId = commentThreadOf(
          yield* startMediaCommentThread(
            { actor: DESCRIPTION_COMMENT_ACTOR.MEMBER, userId: dana },
            { clientKey: randomUUID(), media: { id: picture.id }, words: "Crop the header." },
          ),
        ).id;

        const askPicture = (sync: string, hub?: SyncService) =>
          Effect.map(
            askHeld(dana, `/api/live/media-comments?id=${picture.id}`, sync, hub),
            (body) => Schema.decodeUnknownSync(MEDIA_COMMENTS_READ.answer)(body).queries,
          );

        const whole = yield* askPicture("");
        assert.deepEqual(idsOf(whole.threads), [threadId]);
        const past = whole.threads.sync?.next ?? assert.fail("no sync id");
        const waiting = yield* Queue.unbounded<void>();
        const wakes = yield* Queue.unbounded<void>();

        const hub: SyncService = {
          watch: () =>
            Effect.succeed({
              next: Effect.andThen(
                Queue.offer(waiting, undefined),
                Effect.as(Queue.take(wakes), []),
              ),
              nextOfAny: Effect.succeed(Effect.never),
              heardAt: Effect.succeed(Option.none()),
            }),
        };

        const unheld = Schema.decodeUnknownSync(MEDIA_COMMENTS_READ.answer)(
          yield* askHeld(
            dana,
            `/api/live/media-comments?id=${picture.id}&${LIVE_POLL.HOLD}=${LIVE_POLL.UNHELD}`,
            past,
            hub,
          ),
        ).queries;

        assert.equal(unheld.threads.sync?.past, past, "an unmoved read asked not to hold");
        assert.equal(yield* Queue.size(waiting), 0);

        const held = yield* Effect.forkChild(askPicture(past, hub));
        yield* Queue.take(waiting);
        yield* db.update(inboxItem).set({ taskId: elsewhere.id }).where(eq(inboxItem.id, itemId));
        yield* Queue.offer(wakes, undefined);
        yield* TestClock.adjust(LIVE_READ_HOLD);
        const answered = yield* Fiber.join(held);

        assert.equal(answered.threads.sync?.past, undefined, "answered whole");

        for (const part of Object.values(answered)) {
          assert.deepEqual([...idsOf(part), ...(part.gone ?? [])], [], JSON.stringify(part));
        }
      }),
  );
});

const askTaskInbox = (bearer: string, taskId: string, sync: string) =>
  Effect.map(
    askHeld(bearer, `/api/live/task-inbox?id=${taskId}`, sync),
    (body) => Schema.decodeUnknownSync(TASK_INBOX_READ.answer)(body).queries,
  );

const openThreads = (
  userId: string,
  on: { readonly taskId: string; readonly agentId: string },
  keys: readonly string[],
) =>
  Effect.forEach(keys, (key) =>
    Effect.map(
      postInboxThread({ userId, ...on }, { key, title: `Thread ${key}`, body: "It is up." }),
      (posted) => Result.getOrThrow(posted).id,
    ),
  );

const waitsOf = (part: { readonly rows?: readonly unknown[] }) =>
  (part.rows ?? []).map((row) => {
    // SAFETY: an items part's rows are the read's own rows, each carrying its id and who it waits on.
    const { id, waitsOn } = row as { readonly id: string; readonly waitsOn?: string };

    return [id, waitsOn];
  });

const selectedIds = (statement: Option.Option<LiveStatement> | undefined) =>
  Effect.gen(function* () {
    assert.ok(statement !== undefined && Option.isSome(statement));
    const sql = yield* SqlClient.SqlClient;

    const rows = yield* sql.unsafe<{ readonly id: string }>(statement.value.sql, [
      ...statement.value.params,
    ]);

    return rows.map((row) => row.id).toSorted();
  });

const itemsMoved = (ids: readonly string[]): SyncMoved => ({
  keys: (table) => (table === inboxItemSync ? ids : []),
  topics: () => [],
  named: () => [],
});

it.layer(getTestDB())("a task's inbox live read in delta mode", (it) => {
  it.effect(
    "a build that names no sync id is answered the inbox whole, as before; one past its sync id the item that moved alone, one moved off the task gone, nothing of another task's, and whole once an item is deleted",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const task = yield* startTask(dana, { name: "Teammate invitations" });
        const other = yield* startTask(dana, { name: "Billing" });
        const agentId = yield* openTaskAgent(dana, task.workspaceId, task.id);

        const [moving, offTask, standing] = yield* openThreads(dana, { taskId: task.id, agentId }, [
          "review",
          "deploy",
          "standup",
        ]);

        const elsewhere = yield* openItem(dana);
        assert.ok(moving !== undefined && offTask !== undefined && standing !== undefined);
        const withdrawn = randomUUID();
        yield* postInboxMessage(yield* memberDb(dana), standing, {
          text: "Wrong thread",
          clientKey: withdrawn,
        });
        yield* postInboxMessage(yield* memberDb(dana), standing, {
          text: "On it",
          clientKey: randomUUID(),
        });

        const released = yield* askScope({
          bearer: dana,
          path: "/api/live/task-inbox",
          id: task.id,
        });

        assert.equal(released.status, HOSTED_HTTP_STATUS.OK);
        const whole = Schema.decodeUnknownSync(TASK_INBOX_READ.answer)(released.body).queries;
        assert.deepEqual(idsOf(whole.items), [moving, offTask, standing].toSorted());
        assert.equal(whole.items.sync, undefined, "a build from before sync ids is told none");

        const first = yield* askTaskInbox(dana, task.id, "");
        assert.deepEqual(idsOf(first.items), idsOf(whole.items));
        const past = first.items.sync?.next;
        assert.ok(past !== undefined);

        yield* postInboxMessage(yield* memberDb(dana), moving, {
          text: "On it",
          clientKey: randomUUID(),
        });
        const db = yield* Database;
        yield* db.update(inboxItem).set({ taskId: other.id }).where(eq(inboxItem.id, offTask));
        yield* markInboxItemRead(yield* memberDb(dana), elsewhere);
        const moved = yield* askTaskInbox(dana, task.id, past);

        assert.deepEqual([idsOf(moved.items), moved.items.gone], [[moving], [offTask]]);
        assert.equal(moved.items.sync?.past, past);
        const next = moved.items.sync?.next;
        assert.ok(next !== undefined);

        yield* withdrawInboxMessage(yield* memberDb(dana), standing, withdrawn);
        const asked = yield* Effect.forkChild(askTaskInbox(dana, task.id, next));
        yield* TestClock.adjust(Duration.seconds(25));
        const unsaid = yield* Fiber.join(asked);
        assert.ok(idsOf(unsaid.items).includes(standing), "its item comes again");
        assert.ok(!clientKeysOf(unsaid.messages).includes(withdrawn), "without the message");
        const after = unsaid.items.sync?.next;
        assert.ok(after !== undefined);

        yield* db.delete(inboxItem).where(eq(inboxItem.id, moving));
        const deleted = yield* askTaskInbox(dana, task.id, after);

        assert.deepEqual(
          [deleted.items.sync?.past, idsOf(deleted.items), deleted.items.gone],
          [undefined, [standing], undefined],
          "a deleted item answers the inbox whole, its key named gone to no one",
        );
      }),
  );

  it.effect(
    "a private Manager's thread on a shared task reaches an open inbox once its reader is invited, and leaves it once they are taken off",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const invites = yield* startTask(dana, { name: "Teammate invitations" });
        yield* joinWorkspace(invites.workspaceId, eli);
        const manager = yield* openPrivateManager(dana, invites.workspaceId);

        const [thread] = yield* openThreads(dana, { taskId: invites.id, agentId: manager.id }, [
          "review",
        ]);

        assert.ok(thread !== undefined);
        const apart = yield* askTaskInbox(eli, invites.id, "");
        expect(idsOf(apart.items)).toEqual([]);

        yield* joinManager(manager.id, eli);
        const joined = yield* askTaskInbox(eli, invites.id, apart.items.sync?.next ?? "");
        expect(idsOf(joined.items)).toEqual([thread]);

        const db = yield* Database;
        yield* db.delete(managerMember).where(eq(managerMember.userId, eli));
        const left = yield* askTaskInbox(eli, invites.id, joined.items.sync?.next ?? "");
        expect([left.items.sync?.past, idsOf(left.items)]).toEqual([undefined, []]);
      }),
  );

  it.effect(
    "an ask whose addressee leaves the workspace comes again to wait on another; and a member is told no key of an item it does not see or that no longer stands, which answers the read whole",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const invites = yield* startTask(dana, { name: "Teammate invitations" });
        yield* joinWorkspace(invites.workspaceId, eli);
        const agentId = yield* openTaskAgent(dana, invites.workspaceId, invites.id);
        const [addressed] = yield* openThreads(dana, { taskId: invites.id, agentId }, ["review"]);
        assert.ok(addressed !== undefined);
        const db = yield* Database;
        yield* db.update(inboxItem).set({ addresseeId: eli }).where(eq(inboxItem.id, addressed));
        const whole = yield* askTaskInbox(dana, invites.id, "");
        assert.deepEqual(waitsOf(whole.items), [[addressed, eli]]);
        const past = whole.items.sync?.next;
        assert.ok(past !== undefined);

        yield* leaveWorkspace(invites.workspaceId, eli);
        const moved = yield* askTaskInbox(dana, invites.id, past);
        assert.deepEqual(waitsOf(moved.items), [[addressed, dana]]);
        const deleted = randomUUID();

        const withheld = (reader: string) =>
          taskInboxRead.delta?.withheld?.(
            { userId: reader, id: invites.id },
            itemsMoved([addressed, deleted]),
          ).items;

        assert.deepEqual(yield* selectedIds(withheld(eli)), [addressed, deleted].toSorted());
        assert.deepEqual(yield* selectedIds(withheld(dana)), [deleted]);

        assert.deepEqual(
          yield* selectedIds(
            taskInboxRead.delta?.lost?.(
              { userId: dana, id: invites.id },
              itemsMoved([addressed, deleted]),
            ),
          ),
          [deleted],
        );
      }),
  );
});

it.layer(getTestDB())("the task family's reads in delta mode", (it) => {
  it.effect(
    "a member past its sync id is answered its own sections, their tasks and agents and view choices that moved, a task taken out gone, and none of a teammate's, rows or gone",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;

        const { id: taskId, workspaceId } = yield* startTask(dana, {
          name: "Teammate invitations",
        });

        const agentId = yield* openTaskAgent(dana, workspaceId, taskId);
        yield* joinWorkspace(workspaceId, eli);
        const db = yield* Database;
        const now = new Date(yield* Clock.currentTimeMillis);

        const place = (
          userId: string,
          targetKind: SectionEntryTargetKind,
          targetId: string,
          sectionId: string,
        ) =>
          db.insert(sectionEntry).values({ userId, targetKind, targetId, sectionId, addedAt: now });

        const section = (userId: string, title: string) =>
          Effect.map(
            db
              .insert(taskSection)
              .values({
                id: randomUUID(),
                userId,
                organizationId: workspaceId,
                title,
                createdAt: now,
              })
              .returning({ id: taskSection.id }),
            ([row]) => row?.id ?? assert.fail("no section"),
          );

        const choice = (userId: string, key: ViewChoiceKey) =>
          Effect.gen(function* () {
            const id = randomUUID();
            yield* writeViewChoice(yield* memberDb(userId), {
              id,
              key,
              organizationId: workspaceId,
              value: true,
            });

            return id;
          });

        const danasSection = yield* section(dana, "Launch");
        const elisSection = yield* section(eli, "Billing");
        yield* place(dana, SECTION_ENTRY_TARGET.TASK, taskId, danasSection);
        yield* choice(eli, VIEW_CHOICE_KEY.SIDEBAR_PINNED_FOLDED);

        const sidebar = yield* askParts(SIDEBAR_READ, dana, "/api/live/sidebar", "");
        const choices = yield* askParts(VIEW_CHOICES_READ, dana, "/api/live/view-choices", "");
        assert.deepEqual(keysOf(sidebar.sections, "id"), [danasSection]);
        assert.deepEqual(keysOf(sidebar.entries, "taskId"), [taskId]);
        assert.deepEqual(keysOf(sidebar.agentEntries, "agentId"), []);
        assert.deepEqual(
          keysOf(sidebar.pins, "repository"),
          [],
          "a released client still reads the pins part, now always empty",
        );
        assert.deepEqual(keysOf(choices.choices, "id"), []);

        const danasNext = yield* section(dana, "Docs");
        yield* section(eli, "Hiring");
        yield* db
          .delete(sectionEntry)
          .where(and(eq(sectionEntry.userId, dana), eq(sectionEntry.targetId, taskId)));
        yield* place(dana, SECTION_ENTRY_TARGET.AGENT, agentId, danasSection);
        yield* place(eli, SECTION_ENTRY_TARGET.TASK, taskId, elisSection);
        const danasChoice = yield* choice(dana, VIEW_CHOICE_KEY.SIDEBAR_PINNED_FOLDED);
        yield* choice(eli, VIEW_CHOICE_KEY.SIDEBAR_FOLLOWING_FOLDED);

        const movedSidebar = yield* askParts(
          SIDEBAR_READ,
          dana,
          "/api/live/sidebar",
          sidebar.sections?.sync?.next ?? assert.fail("no sync id"),
        );

        const movedChoices = yield* askParts(
          VIEW_CHOICES_READ,
          dana,
          "/api/live/view-choices",
          choices.choices?.sync?.next ?? assert.fail("no sync id"),
        );

        assert.deepEqual(
          [
            keysOf(movedSidebar.sections, "id"),
            movedSidebar.sections?.gone,
            keysOf(movedSidebar.entries, "taskId"),
            movedSidebar.entries?.gone?.includes(taskId),
            keysOf(movedSidebar.agentEntries, "agentId"),
            keysOf(movedChoices.choices, "id"),
            movedChoices.choices?.gone,
          ],
          [[danasNext], undefined, [], true, [agentId], [danasChoice], undefined],
        );
      }),
  );

  it.effect(
    "a reader past its sync id is answered its task's record, revisions and pages that moved, and nothing of a task in another workspace",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const started = yield* startTask(dana, { name: "Teammate invitations" });
        const elis = yield* startTask(eli, { name: "Billing" });
        const agentId = yield* openTaskAgent(dana, started.workspaceId, started.id);
        const db = yield* Database;
        const now = new Date(yield* Clock.currentTimeMillis);

        const revise = (taskId: string, seq: number) =>
          db.insert(descriptionRevision).values({
            taskId,
            seq,
            actor: DESCRIPTION_ACTOR.DEVELOPER,
            userId: dana,
            description: `# Save ${seq}`,
            changes: 1,
            startedAt: now,
            at: now,
          });

        const show = (title: string) =>
          Effect.map(
            writePage(
              dana,
              taskPageOwner(started.id),
              { title, html: "<p>12 sent</p>" },
              { kind: PAGE_SHOWER.AGENT, agentId },
            ),
            (shown) => Option.getOrThrow(shown).id,
          );

        yield* revise(started.id, 1);
        const firstPage = yield* show("Invite funnel");
        const of = (read: string) => `/api/live/${read}?id=${started.id}`;
        const record = yield* askParts(TASK_RECORD_READ, dana, of("task-record"), "");
        const history = yield* askParts(TASK_HISTORY_READ, dana, of("task-history"), "");
        const pages = yield* askParts(TASK_PAGES_READ, dana, of("task-pages"), "");
        assert.deepEqual(keysOf(record.pages, "pageId"), [firstPage]);
        assert.deepEqual(keysOf(history.revisions, "seq"), ["1"]);

        const nextOf = (part: SealedLiveQueryWire | undefined) =>
          part?.sync?.next ?? assert.fail("no sync id");

        yield* revise(started.id, 2);
        yield* revise(elis.id, 1);
        const secondPage = yield* show("Expiry");
        yield* db.update(task).set({ name: "Invites" }).where(eq(task.id, started.id));
        yield* db.update(task).set({ name: "Invoices" }).where(eq(task.id, elis.id));

        const movedRecord = yield* askParts(
          TASK_RECORD_READ,
          dana,
          of("task-record"),
          nextOf(record.description),
        );

        const movedHistory = yield* askParts(
          TASK_HISTORY_READ,
          dana,
          of("task-history"),
          nextOf(history.revisions),
        );

        const movedPages = yield* askParts(
          TASK_PAGES_READ,
          dana,
          of("task-pages"),
          nextOf(pages.pages),
        );

        assert.deepEqual(
          [
            keysOf(movedRecord.description, "taskId"),
            keysOf(movedRecord.pages, "pageId"),
            keysOf(movedHistory.revisions, "seq"),
            movedHistory.revisions?.gone,
            keysOf(movedPages.pages, "id"),
          ],
          [[started.id], [secondPage], ["2"], undefined, [secondPage]],
        );
      }),
  );

  it.effect(
    "a held reader whom the task's GitHub access shuts out in the window its pages move is answered whole, with no page",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const { taskId, workspaceId } = yield* taskWithPages(dana, ["Invite funnel"]);
        yield* joinWorkspace(workspaceId, eli);
        const path = `/api/live/task-pages?id=${taskId}`;
        const whole = yield* askParts(TASK_PAGES_READ, eli, path, "");
        const past = whole.pages?.sync?.next ?? assert.fail("no sync id");
        const waiting = yield* Queue.unbounded<void>();
        const wake = yield* Deferred.make<void>();

        const hub: SyncService = {
          watch: () =>
            Effect.succeed({
              next: Effect.andThen(
                Queue.offer(waiting, undefined),
                Effect.as(Deferred.await(wake), []),
              ),
              nextOfAny: Effect.succeed(Effect.never),
              heardAt: Effect.succeed(Option.none()),
            }),
        };

        const held = yield* Effect.forkChild(askParts(TASK_PAGES_READ, eli, path, past, hub));
        yield* Queue.take(waiting);
        const db = yield* Database;
        yield* db
          .update(task)
          .set({ githubAccess: GITHUB_ACCESS.TOKEN })
          .where(eq(task.id, taskId));
        yield* Deferred.succeed(wake, undefined);
        const answered = yield* Fiber.join(held);

        assert.deepEqual(
          [answered.pages?.sync?.past, keysOf(answered.pages, "id")],
          [undefined, []],
        );
      }),
  );

  const pastOf = (part: SealedLiveQueryWire | undefined) =>
    part?.sync?.next ?? assert.fail("no sync id");

  const movedOf = (part: SealedLiveQueryWire | undefined) => ({
    rows: keysOf(part, "id"),
    gone: [...(part?.gone ?? [])].toSorted(),
  });

  it.effect(
    "an agent's set read past its sync id answers the task the agent moved to and the task it left as gone",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const left = yield* startTask(dana, { name: "Teammate invitations" });
        const joined = yield* startTask(dana, { name: "Billing" });
        const agentId = yield* openTaskAgent(dana, left.workspaceId, left.id);
        const path = `/api/live/task-rows?id=${agentId}`;
        const before = yield* askParts(TASK_ROWS_READ, dana, path, "");
        assert.deepEqual(keysOf(before.tasks, "id"), [left.id]);

        const db = yield* Database;
        yield* db.update(agentTable).set({ taskId: joined.id }).where(eq(agentTable.id, agentId));
        const moved = yield* askParts(TASK_ROWS_READ, dana, path, pastOf(before.tasks));

        assert.deepEqual(
          [movedOf(moved.tasks).rows, movedOf(moved.tasks).gone.includes(left.id)],
          [[joined.id], true],
        );
        assert.deepEqual(keysOf(moved.agents, "id"), [agentId]);
      }),
  );

  it.effect(
    "a task's relations past its sync id answer a blocker and a child that joined without their rows naming the task, and a blocker unlinked as gone",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const subject = yield* startTask(dana, { name: "Teammate invitations" });
        const blocker = yield* startTask(dana, { name: "Billing" });
        const child = yield* startTask(dana, { name: "Invite email" });
        const path = `/api/live/task-relations?id=${subject.id}`;
        const before = yield* askParts(TASK_RELATIONS_READ, dana, path, "");
        assert.deepEqual(keysOf(before.tasks, "id"), []);

        const db = yield* Database;
        yield* db
          .insert(taskBlock)
          .values({ blockerTaskId: blocker.id, blockedTaskId: subject.id });
        yield* db.update(task).set({ parentTaskId: subject.id }).where(eq(task.id, child.id));
        const joined = yield* askParts(TASK_RELATIONS_READ, dana, path, pastOf(before.tasks));
        assert.deepEqual(movedOf(joined.tasks).rows, [blocker.id, child.id].toSorted());

        yield* db.delete(taskBlock).where(eq(taskBlock.blockerTaskId, blocker.id));
        const unlinked = yield* askParts(TASK_RELATIONS_READ, dana, path, pastOf(joined.tasks));

        assert.deepEqual(
          [movedOf(unlinked.tasks).rows, movedOf(unlinked.tasks).gone.includes(blocker.id)],
          [[], true],
        );
      }),
  );

  it.effect(
    "a workspace's settled page past its sync id answers a task that settled, and the task as gone once it opens again",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const started = yield* startTask(dana, { name: "Teammate invitations" });
        const path = `/api/live/task-page?workspaceId=${started.workspaceId}`;
        const before = yield* askParts(TASK_PAGE_READ, dana, path, "");
        assert.deepEqual(keysOf(before.tasks, "id"), []);

        const db = yield* Database;
        const now = new Date(yield* Clock.currentTimeMillis);

        yield* db
          .update(task)
          .set({ status: TASK_STATUS.DONE, completedAt: now })
          .where(eq(task.id, started.id));

        const settled = yield* askParts(TASK_PAGE_READ, dana, path, pastOf(before.tasks));
        assert.deepEqual(movedOf(settled.tasks).rows, [started.id]);

        yield* db
          .update(task)
          .set({ status: TASK_STATUS.IN_PROGRESS, completedAt: null })
          .where(eq(task.id, started.id));

        const opened = yield* askParts(TASK_PAGE_READ, dana, path, pastOf(settled.tasks));

        assert.deepEqual(
          [movedOf(opened.tasks).rows, movedOf(opened.tasks).gone.includes(started.id)],
          [[], true],
        );
      }),
  );

  it.effect(
    "a person's page past its sync id answers a task of theirs that moved past its window, a task assigned to them, and the task as gone once assigned away",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const db = yield* Database;
        const now = yield* Clock.currentTimeMillis;
        const oldest = yield* startTask(dana, { name: "Oldest" });
        yield* joinWorkspace(oldest.workspaceId, eli);

        yield* db
          .update(task)
          .set({ updatedAt: new Date(now - 60_000) })
          .where(eq(task.id, oldest.id));

        for (const name of ["One", "Two", "Three", "Four", "Five"])
          yield* startTask(dana, { name });

        const page = (personId: string) =>
          `/api/live/person-page?workspaceId=${oldest.workspaceId}&personId=${personId}`;

        const danas = yield* askParts(PERSON_PAGE_READ, dana, page(dana), "");
        const elis = yield* askParts(PERSON_PAGE_READ, dana, page(eli), "");
        assert.equal(keysOf(danas.tasks, "id").includes(oldest.id), false, "past the window");

        yield* db
          .update(task)
          .set({ name: "Oldest, renamed", assigneeId: eli, updatedAt: new Date(now - 60_000) })
          .where(eq(task.id, oldest.id));

        const movedDanas = yield* askParts(PERSON_PAGE_READ, dana, page(dana), pastOf(danas.tasks));
        const movedElis = yield* askParts(PERSON_PAGE_READ, dana, page(eli), pastOf(elis.tasks));

        assert.deepEqual(
          [movedOf(movedDanas.tasks).rows, movedOf(movedElis.tasks).rows],
          [[oldest.id], [oldest.id]],
        );

        yield* db.update(task).set({ assigneeId: dana }).where(eq(task.id, oldest.id));
        const away = yield* askParts(PERSON_PAGE_READ, dana, page(eli), pastOf(movedElis.tasks));
        assert.equal(movedOf(away.tasks).gone.includes(oldest.id), true);
      }),
  );

  it.effect(
    "a person's page past its sync id names no task or agent of a teammate's the reader cannot see as gone when it moves",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const shared = yield* startTask(dana, { name: "Teammate invitations" });
        yield* joinWorkspace(shared.workspaceId, eli);

        const hidden = yield* createTask(eli, {
          name: "Payroll",
          organizationId: shared.workspaceId,
        });

        const agentId = yield* openTaskAgent(eli, shared.workspaceId, hidden.id);
        const db = yield* Database;

        yield* db
          .update(task)
          .set({ githubAccess: GITHUB_ACCESS.TOKEN })
          .where(eq(task.id, hidden.id));

        const path = `/api/live/person-page?workspaceId=${shared.workspaceId}&personId=${eli}`;
        const before = yield* askParts(PERSON_PAGE_READ, dana, path, "");
        yield* db.update(task).set({ name: "Payroll run" }).where(eq(task.id, hidden.id));
        yield* db.update(agentTable).set({ title: "Payroll" }).where(eq(agentTable.id, agentId));
        const moved = yield* askParts(PERSON_PAGE_READ, dana, path, pastOf(before.tasks));

        assert.deepEqual(
          [movedOf(moved.tasks), movedOf(moved.agents)],
          [
            { rows: [], gone: [] },
            { rows: [], gone: [] },
          ],
        );
      }),
  );

  it.effect(
    "a workspace's settled page past its sync id names no ownerless task the reader cannot see as gone when it moves",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const shared = yield* startTask(dana, { name: "Teammate invitations" });
        yield* joinWorkspace(shared.workspaceId, eli);

        const ownerless = yield* createTask(eli, {
          name: "Payroll",
          organizationId: shared.workspaceId,
        });

        const db = yield* Database;

        yield* db
          .update(task)
          .set({ githubAccess: GITHUB_ACCESS.TOKEN, userId: null })
          .where(eq(task.id, ownerless.id));

        const path = `/api/live/task-page?workspaceId=${shared.workspaceId}`;
        const before = yield* askParts(TASK_PAGE_READ, dana, path, "");
        yield* db.update(task).set({ name: "Payroll run" }).where(eq(task.id, ownerless.id));

        const asked = yield* Effect.forkChild(
          askParts(TASK_PAGE_READ, dana, path, pastOf(before.tasks)),
        );

        yield* TestClock.adjust(Duration.seconds(55));
        const moved = yield* Fiber.join(asked);
        assert.deepEqual(movedOf(moved.tasks), { rows: [], gone: [] });
      }),
  );

  it.effect(
    "a reader past its sync id is answered whole, without a teammate's task or its agent, once the teammate restricts the task",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const eli = yield* openUser;
        const shared = yield* startTask(dana, { name: "Teammate invitations" });
        yield* joinWorkspace(shared.workspaceId, eli);

        const restricted = yield* createTask(eli, {
          name: "Payroll",
          organizationId: shared.workspaceId,
        });

        const agentId = yield* openTaskAgent(eli, shared.workspaceId, restricted.id);
        const path = `/api/live/person-page?workspaceId=${shared.workspaceId}&personId=${eli}`;
        const list = yield* askTasks(dana, "");
        const page = yield* askParts(PERSON_PAGE_READ, dana, path, "");

        const seen = (
          tasks: SealedLiveQueryWire | undefined,
          agents: SealedLiveQueryWire | undefined,
        ) => [
          tasks?.sync?.past,
          keysOf(tasks, "id").includes(restricted.id),
          keysOf(agents, "id").includes(agentId),
        ];

        assert.deepEqual(
          [seen(list.tasks, list.agents), seen(page.tasks, page.agents)],
          [
            [undefined, true, true],
            [undefined, true, true],
          ],
        );

        const db = yield* Database;

        yield* db
          .update(task)
          .set({ githubAccess: GITHUB_ACCESS.TOKEN })
          .where(eq(task.id, restricted.id));

        const movedList = yield* askTasks(dana, pastOf(list.tasks));
        const movedPage = yield* askParts(PERSON_PAGE_READ, dana, path, pastOf(page.tasks));

        assert.deepEqual(
          [seen(movedList.tasks, movedList.agents), seen(movedPage.tasks, movedPage.agents)],
          [
            [undefined, false, false],
            [undefined, false, false],
          ],
        );
      }),
  );

  it.effect(
    "a person's page past its sync id answers their counts lowered once a task of theirs is deleted",
    () =>
      Effect.gen(function* () {
        const dana = yield* openUser;
        const kept = yield* startTask(dana, { name: "Teammate invitations" });
        const deleted = yield* startTask(dana, { name: "Billing" });
        const path = `/api/live/person-page?workspaceId=${kept.workspaceId}&personId=${dana}`;

        const createdOf = (part: SealedLiveQueryWire | undefined) =>
          Schema.decodeUnknownSync(PERSON_PAGE_READ.rows.fields.counts)(part?.rows ?? []).map(
            (row) => row.created,
          );

        const before = yield* askParts(PERSON_PAGE_READ, dana, path, "");
        const db = yield* Database;
        yield* db.delete(task).where(eq(task.id, deleted.id));
        const moved = yield* askParts(PERSON_PAGE_READ, dana, path, pastOf(before.counts));
        assert.deepEqual([createdOf(before.counts), createdOf(moved.counts)], [[2], [1]]);
      }),
  );
});
